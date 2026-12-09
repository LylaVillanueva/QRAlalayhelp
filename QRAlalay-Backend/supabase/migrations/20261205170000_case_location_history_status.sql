begin;

-- Keep a coordinate-free marker that any live point was accepted. Update
-- receipts are intentionally short lived and may be erased on stop/cancel.
alter table qralalay.case_request_credentials
  add column location_submitted_at timestamptz;

update qralalay.case_request_credentials r
set location_submitted_at=coalesce(
  r.initial_location_submitted_at,
  (select min(receipt.accepted_at) from qralalay.case_location_update_receipts receipt
    where receipt.request_session_id=r.idempotency_key),
  (select s.last_shared_at from qralalay.case_location_shares s
    where s.idempotency_key=r.idempotency_key and s.case_id=r.case_id)
)
where r.location_submitted_at is null
  and (r.initial_location_submitted_at is not null
    or exists(select 1 from qralalay.case_location_update_receipts receipt
      where receipt.request_session_id=r.idempotency_key)
    or exists(select 1 from qralalay.case_location_shares s
      where s.idempotency_key=r.idempotency_key and s.case_id=r.case_id
        and s.last_shared_at is not null));

comment on column qralalay.case_request_credentials.location_submitted_at is
  'Coordinate-free timestamp showing that at least one live point was accepted; survives short-lived receipt and coordinate cleanup.';

create or replace function qralalay.mark_case_request_location_submitted()
returns trigger language plpgsql security definer set search_path = '' as $function$
begin
  update qralalay.case_request_credentials r
  set location_submitted_at=coalesce(r.location_submitted_at,new.accepted_at)
  where r.idempotency_key=new.request_session_id and r.case_id=new.case_id;
  return new;
end;
$function$;
revoke all on function qralalay.mark_case_request_location_submitted() from public,anon,authenticated,service_role;
drop trigger if exists case_request_location_submitted on qralalay.case_location_update_receipts;
create trigger case_request_location_submitted
  after insert on qralalay.case_location_update_receipts
  for each row execute function qralalay.mark_case_request_location_submitted();

-- Return a non-coordinate reason for an empty/current history view. The
-- address-history RPC remains the authority for case access and audit logging.
-- This function does not return coordinates, addresses, capabilities or
-- resident fields. Existing short-lived receipts are not needed to read status.
create or replace function public.list_case_location_history_status(p_case_id uuid)
returns table(requester_number integer,history_status text,location_submission_status text)
language plpgsql security definer set search_path = '' as $function$
declare
  v_actor record;
  v_case qralalay.assistance_cases%rowtype;
  v_policy qralalay.location_retention_policy%rowtype;
begin
  select * into v_actor from qralalay.current_profile();
  select * into v_case from qralalay.assistance_cases c where c.id=p_case_id;
  if not found or v_actor.profile_id is null
     or v_actor.role not in ('official','responder','guardian')
     or v_actor.barangay_id is distinct from v_case.barangay_id
     or not qralalay.can_view_case(p_case_id) then
    raise exception using errcode='42501',message='Not authorized for this case';
  end if;
  select * into v_policy from qralalay.location_retention_policy p where p.singleton;

  return query
  with request_rows as materialized (
    select r.idempotency_key,r.created_at,
      row_number() over(order by r.created_at,r.idempotency_key)::integer as requester_no,
      r.initial_location_submitted_at,r.location_submitted_at,
      s.history_consent_withdrawn_at,s.started_at,
      exists(select 1 from qralalay.audit_logs a
        where a.target_id=p_case_id and a.correlation_id=r.idempotency_key
          and a.action='public_location.initial_received') as initial_audited
    from qralalay.case_request_credentials r
    left join qralalay.case_location_shares s
      on s.idempotency_key=r.idempotency_key and s.case_id=p_case_id
    where r.case_id=p_case_id
  ), visible_points as materialized (
    -- Reuse the existing authorized read path. It does not filter on active
    -- requester count, so eligible evidence remains visible after withdrawal.
    select h.request_session_id,
      bool_or(h.policy_version is not null) as has_retained_history,
      bool_or(h.policy_version is null) as has_temporary_location
    from public.list_case_location_history_with_addresses(p_case_id) h
    group by h.request_session_id
  ), latest_decisions as (
    select distinct on (e.request_session_id) e.request_session_id,e.granted,
      e.policy_version,e.decided_at
    from qralalay.case_location_consent_events e
    where e.case_id=p_case_id and e.consent_type='historical_retention'
    order by e.request_session_id,e.decided_at desc,e.event_id desc
  ), lifecycle_audit as (
    select a.correlation_id,
      max(a.created_at) filter(where a.action in (
        'public_location.history_expired','public_location.history_points_expired'
      ) and a.result='erased') as expired_at,
      max(a.created_at) filter(where
        (a.action='public_location.history_consent_withdrawn' and a.result='evidence_erased')
        or (a.action in (
          'public_location.history_erased_request_cancelled',
          'public_location.history_erased_consent_withdrawn',
          'public_location.history_points_erased_cancelled',
          'public_location.history_points_erased_withdrawal'
        ) and a.result in ('erased','success'))
      ) as deleted_at
    from qralalay.audit_logs a
    join request_rows r on r.idempotency_key=a.correlation_id
    -- Correlation ID ties this audit to a requester session, and target_id
    -- ties it to this case. Do not depend on the legacy target_type spelling:
    -- older lifecycle writers used more than one value for the same case.
    where a.target_id=p_case_id
    group by a.correlation_id
  ), classified as (
    select r.requester_no,
      case
        when coalesce(v.has_retained_history,false) then 'history_available'
        when coalesce(v.has_temporary_location,false) then 'temporary_location_available'
        when coalesce(r.location_submitted_at,r.initial_location_submitted_at) is null
          and not r.initial_audited and r.started_at is null then 'no_location_submitted'
        when d.granted is false then 'retention_declined'
        -- Audit created_at uses transaction_timestamp(), while consent
        -- decisions use clock_timestamp(). Comparing them can reverse events
        -- performed in the same transaction. The scoped audit event itself
        -- is the durable evidence that expiry/deletion happened.
        when r.history_consent_withdrawn_at is not null and a.deleted_at is not null
          then 'evidence_deleted'
        when a.expired_at is not null then 'retention_expired'
        when a.deleted_at is not null then 'evidence_deleted'
        when r.history_consent_withdrawn_at is not null then 'retention_withdrawn'
        when v_policy.status is distinct from 'enabled'
          or (d.granted and d.policy_version is distinct from v_policy.policy_version)
          then 'retention_disabled'
        else 'history_unavailable'
      end::text as history_status,
      case
        when coalesce(r.location_submitted_at,r.initial_location_submitted_at) is not null
          or r.initial_audited or v.request_session_id is not null then 'submitted'
        when r.started_at is not null then 'unknown'
        else 'not_submitted'
      end::text as location_submission_status
    from request_rows r
    left join visible_points v on v.request_session_id=r.idempotency_key
    left join latest_decisions d on d.request_session_id=r.idempotency_key
    left join lifecycle_audit a on a.correlation_id=r.idempotency_key
  )
  select c.requester_no,c.history_status,c.location_submission_status
  from classified c order by c.requester_no;
end;
$function$;
revoke all on function public.list_case_location_history_status(uuid) from public,anon,service_role;
grant execute on function public.list_case_location_history_status(uuid) to authenticated;
comment on function public.list_case_location_history_status(uuid) is
  'Returns per-request history and location-submission states without coordinates or addresses, under the existing same-barangay case authorization and audited history read.';

commit;
