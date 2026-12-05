begin;

-- Withdrawals remain auditable. Only the final requester may cause an
-- unacknowledged, unassigned case to close with the existing cancelled outcome.
create or replace function public.cancel_public_assistance_request(p_request_token_hash text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_request qralalay.case_request_credentials%rowtype;
  v_case qralalay.assistance_cases%rowtype;
  v_active_count integer;
  v_new_status text;
begin
  if p_request_token_hash is null or p_request_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception using errcode = '22023', message = 'Invalid request credential';
  end if;

  select * into v_request from qralalay.case_request_credentials r
    where r.request_token_hash = p_request_token_hash for update;
  if not found then raise exception using errcode = 'P0002', message = 'Request not found'; end if;
  if v_request.cancelled_at is not null then return true; end if;

  select * into v_case from qralalay.assistance_cases c where c.id = v_request.case_id for update;
  if not found or v_case.status = 'closed' then
    raise exception using errcode = '23514', message = 'Assistance has progressed; this request can no longer be cancelled.';
  end if;
  if v_request.cancellable_until is null or now() > v_request.cancellable_until then
    raise exception using errcode = '42501', message = 'The cancellation period has expired.';
  end if;
  if v_case.status not in ('new', 'escalated') or v_case.acknowledged_at is not null
    or exists (
      select 1 from qralalay.case_assignments a
      where a.case_id = v_case.id and a.status in ('pending_acceptance', 'accepted')
    ) then
    raise exception using errcode = '23514', message = 'Assistance has progressed; this request can no longer be cancelled.';
  end if;

  update qralalay.case_request_credentials set cancelled_at = now()
    where idempotency_key = v_request.idempotency_key;
  update qralalay.case_location_shares set stopped_at = coalesce(stopped_at, now()),
    latitude = null, longitude = null, accuracy_meters = null, last_shared_at = null
    where idempotency_key = v_request.idempotency_key;

  select count(*) into v_active_count from qralalay.case_request_credentials r
    where r.case_id = v_case.id and r.cancelled_at is null;

  if v_active_count = 0 then
    update qralalay.assistance_cases set status = 'closed', outcome = 'cancelled',
      closed_at = now(), closed_by = null,
      closure_reason = 'All public requesters withdrew before assistance was acknowledged.',
      version = version + 1, updated_at = now()
      where id = v_case.id and status <> 'closed';
    update qralalay.case_location_shares set stopped_at = coalesce(stopped_at, now()),
      latitude = null, longitude = null, accuracy_meters = null, last_shared_at = null
      where case_id = v_case.id;
    v_new_status := 'closed';
  else
    v_new_status := v_case.status;
  end if;

  insert into qralalay.case_events
    (barangay_id, case_id, actor_id, event_type, previous_status, new_status, reason)
  values (v_case.barangay_id, v_case.id, null,
    case when v_active_count = 0 then 'public_requesters_cancelled' else 'public_requester_withdrew' end,
    v_case.status, v_new_status,
    case when v_active_count = 0 then 'All public requesters withdrew; the unacknowledged case was closed with the cancelled outcome.'
      else 'One requester withdrew; another public request remains active.' end);

  insert into qralalay.audit_logs
    (barangay_id, actor_id, action, target_type, target_id, result, correlation_id)
  values (v_case.barangay_id, null, 'public_assistance.requester_withdrew', 'assistance_case', v_case.id,
    case when v_active_count = 0 then 'all_requesters_cancelled' else 'requester_cancelled' end,
    v_request.idempotency_key);

  return true;
end;
$function$;

revoke all on function public.cancel_public_assistance_request(text) from public, anon, authenticated;
grant execute on function public.cancel_public_assistance_request(text) to service_role;

commit;
