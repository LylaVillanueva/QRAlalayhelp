begin;

-- Enforce the two-point Assistance Location Summary data-minimization invariant:
-- each requester on an assistance case retains at most TWO historical points
-- under an approved, enabled policy:
--   1) Initial reported location (`record_type = 'initial'`), never overwritten.
--   2) Last shared location (`record_type <> 'initial'`), replaced in place on
--      each accepted live update (including across live-session renewals).
-- Intermediate GPS updates are never accumulated as permanent historical records.
--
-- Safety guard: never silently delete pre-existing rows. If an environment ever
-- accumulated >1 initial or >1 non-initial row per requester before this
-- migration, abort so an administrator can run the documented audited
-- minimization procedure first.
do $check$
begin
  if exists (
    select 1 from qralalay.case_location_history_points
    where record_type = 'initial'
    group by request_session_id
    having count(*) > 1
  ) or exists (
    select 1 from qralalay.case_location_history_points
    where record_type <> 'initial'
    group by request_session_id
    having count(*) > 1
  ) then
    raise exception 'Pre-existing intermediate rows detected in qralalay.case_location_history_points; run the documented audited minimization procedure before applying the two-point Location Summary constraint.';
  end if;
end
$check$;

create unique index if not exists case_location_history_one_initial_per_requester_idx
  on qralalay.case_location_history_points (request_session_id)
  where record_type = 'initial';

create unique index if not exists case_location_history_one_final_per_requester_idx
  on qralalay.case_location_history_points (request_session_id)
  where record_type <> 'initial';

comment on table qralalay.case_location_history_points is
  'Policy-gated, consented two-point Location Summary (at most one initial reported location and one last shared location per requester). Intermediate GPS updates and movement routes are not retained.';

comment on table qralalay.location_retention_policy is
  'Assistance Location Summary Retention Policy gate; remains disabled until documented adviser and responsible-controller approvals are recorded.';

-- Maintain the existing helper signature for full backward compatibility, while
-- enforcing two-point upsert semantics:
--   - `initial`: insert once per requester; never overwrite with later updates.
--   - `live_update` / `consent_baseline`: replace the single last-shared slot
--     for that requester whenever a newer point arrives, resetting any stale
--     estimated_address from the replaced point.
create or replace function qralalay.append_case_location_history_point(
  p_request_session_id uuid,
  p_location_session_id uuid,
  p_case_id uuid,
  p_barangay_id uuid,
  p_update_id uuid,
  p_sequence bigint,
  p_record_type text,
  p_latitude double precision,
  p_longitude double precision,
  p_accuracy_meters double precision,
  p_device_captured_at timestamptz,
  p_server_received_at timestamptz,
  p_source text,
  p_location_description text,
  p_policy_version text,
  p_retention_expires_at timestamptz
)
returns boolean
language plpgsql security definer set search_path = ''
as $function$
begin
  if p_record_type = 'initial' then
    insert into qralalay.case_location_history_points(
      request_session_id,location_session_id,case_id,barangay_id,update_id,sequence,record_type,
      latitude,longitude,accuracy_meters,device_captured_at,server_received_at,source,
      location_description,policy_version,retention_expires_at
    ) values (
      p_request_session_id,p_location_session_id,p_case_id,p_barangay_id,p_update_id,p_sequence,p_record_type,
      p_latitude,p_longitude,p_accuracy_meters,p_device_captured_at,p_server_received_at,p_source,
      p_location_description,p_policy_version,p_retention_expires_at
    ) on conflict (request_session_id) where record_type = 'initial' do nothing;
    return found;
  end if;

  insert into qralalay.case_location_history_points(
    request_session_id,location_session_id,case_id,barangay_id,update_id,sequence,record_type,
    latitude,longitude,accuracy_meters,device_captured_at,server_received_at,source,
    location_description,policy_version,retention_expires_at
  ) values (
    p_request_session_id,p_location_session_id,p_case_id,p_barangay_id,p_update_id,p_sequence,p_record_type,
    p_latitude,p_longitude,p_accuracy_meters,p_device_captured_at,p_server_received_at,p_source,
    p_location_description,p_policy_version,p_retention_expires_at
  ) on conflict (request_session_id) where record_type <> 'initial' do update set
    location_session_id = excluded.location_session_id,
    update_id = excluded.update_id,
    sequence = excluded.sequence,
    record_type = excluded.record_type,
    latitude = excluded.latitude,
    longitude = excluded.longitude,
    accuracy_meters = excluded.accuracy_meters,
    device_captured_at = excluded.device_captured_at,
    server_received_at = excluded.server_received_at,
    source = excluded.source,
    location_description = excluded.location_description,
    policy_version = excluded.policy_version,
    retention_expires_at = excluded.retention_expires_at,
    estimated_address = null
  where excluded.update_id is distinct from qralalay.case_location_history_points.update_id
    and (
      excluded.server_received_at > qralalay.case_location_history_points.server_received_at
      or (
        excluded.server_received_at = qralalay.case_location_history_points.server_received_at
        and (
          excluded.location_session_id <> qralalay.case_location_history_points.location_session_id
          or excluded.sequence >= qralalay.case_location_history_points.sequence
        )
      )
    );
  return found;
end;
$function$;
revoke all on function qralalay.append_case_location_history_point(
  uuid,uuid,uuid,uuid,uuid,bigint,text,double precision,double precision,double precision,
  timestamptz,timestamptz,text,text,text,timestamptz
) from public,anon,authenticated,service_role;

-- Update live location ingestion so withdrawn history consent never re-writes
-- summary points while live sharing continues, and every accepted live update
-- replaces the single last-shared summary slot instead of accumulating rows.
create or replace function public.record_public_location_update(
  p_location_token_hash text,
  p_update_id uuid,
  p_latitude double precision,
  p_longitude double precision,
  p_accuracy_meters double precision default null,
  p_device_captured_at timestamptz default null
)
returns jsonb
language plpgsql security definer set search_path = ''
as $function$
declare
  v_share qralalay.case_location_shares%rowtype;
  v_request qralalay.case_request_credentials%rowtype;
  v_case qralalay.assistance_cases%rowtype;
  v_policy qralalay.location_retention_policy%rowtype;
  v_now timestamptz := clock_timestamp();
  v_sequence bigint;
  v_last_accepted timestamptz;
  v_count integer;
  v_duplicate qralalay.case_location_update_receipts%rowtype;
  v_reason text;
begin
  if p_location_token_hash is null or p_location_token_hash !~ '^[0-9a-f]{64}$'
     or p_update_id is null or p_latitude is null or p_longitude is null
     or p_latitude not between -90 and 90 or p_longitude not between -180 and 180
     or (p_accuracy_meters is not null and
       (p_accuracy_meters<0 or p_accuracy_meters>100000 or p_accuracy_meters>='Infinity'::float8))
     or (p_device_captured_at is not null and p_device_captured_at>v_now+interval '10 minutes') then
    raise exception using errcode='22023',message='Invalid location update';
  end if;
  select * into v_share from qralalay.case_location_shares s
    where s.location_token_hash=p_location_token_hash for update;
  if not found then
    return jsonb_build_object('accepted',false,'sharing',false,'duplicate',false,'reason','session_not_found');
  end if;
  select * into v_request from qralalay.case_request_credentials r
    where r.idempotency_key=v_share.idempotency_key for update;
  select * into v_case from qralalay.assistance_cases c where c.id=v_share.case_id for update;

  if v_share.stopped_at is not null then
    v_reason:=case v_share.termination_reason
      when 'manual_stop' then 'session_stopped'
      when 'case_closed' then 'case_closed'
      when 'request_cancelled' then 'request_cancelled'
      when 'session_expired' then 'session_expired'
      when 'safety_stopped' then 'safety_stopped'
      when 'retention_withdrawal' then 'retention_withdrawal'
      else 'session_stopped' end;
    return jsonb_build_object('accepted',false,'sharing',false,'duplicate',false,'reason',v_reason);
  end if;
  if not found or v_case.status='closed' then
    update qralalay.case_location_shares set stopped_at=coalesce(stopped_at,v_now),
      termination_reason='case_closed',latitude=null,longitude=null,accuracy_meters=null,last_shared_at=null,
      initial_update_id=null,initial_location_session_id=null,initial_sequence=null,
      initial_latitude=null,initial_longitude=null,initial_accuracy_meters=null,
      initial_device_captured_at=null,initial_received_at=null,initial_expires_at=null,initial_source=null
      where location_token_hash=p_location_token_hash;
    return jsonb_build_object('accepted',false,'sharing',false,'duplicate',false,'reason','case_closed');
  end if;
  if v_request.cancelled_at is not null then
    update qralalay.case_location_shares set stopped_at=coalesce(stopped_at,v_now),
      termination_reason='request_cancelled',latitude=null,longitude=null,accuracy_meters=null,last_shared_at=null
      where location_token_hash=p_location_token_hash;
    return jsonb_build_object('accepted',false,'sharing',false,'duplicate',false,'reason','request_cancelled');
  end if;
  if v_share.retention_withdrawn_at is not null then
    return jsonb_build_object('accepted',false,'sharing',false,'duplicate',false,'reason','retention_withdrawal');
  end if;
  if v_share.expires_at<=v_now then
    update qralalay.case_location_shares set stopped_at=coalesce(stopped_at,expires_at),
      termination_reason='session_expired',latitude=null,longitude=null,accuracy_meters=null,last_shared_at=null
      where location_token_hash=p_location_token_hash;
    return jsonb_build_object('accepted',false,'sharing',false,'duplicate',false,'reason','session_expired');
  end if;
  if v_share.started_at is null then
    return jsonb_build_object('accepted',false,'sharing',false,'duplicate',false,'reason','not_started');
  end if;

  select * into v_duplicate from qralalay.case_location_update_receipts r
    where r.location_session_id=v_share.location_session_id and r.update_id=p_update_id;
  if found then
    return jsonb_build_object('accepted',true,'sharing',true,'duplicate',true,'reason','duplicate',
      'updateId',v_duplicate.update_id,'sequence',v_duplicate.sequence,
      'serverReceivedAt',v_duplicate.accepted_at);
  end if;
  if v_share.last_device_captured_at is not null then
    if p_device_captured_at is null then
      return jsonb_build_object('accepted',false,'sharing',true,'duplicate',false,'reason','device_timestamp_unavailable');
    elsif p_device_captured_at<=v_share.last_device_captured_at then
      return jsonb_build_object('accepted',false,'sharing',true,'duplicate',false,'reason','out_of_order');
    end if;
  end if;
  select max(r.accepted_at),count(*)::integer into v_last_accepted,v_count
    from qralalay.case_location_update_receipts r
    where r.location_session_id=v_share.location_session_id and r.expires_at>v_now;
  if v_count>=120 then
    return jsonb_build_object('accepted',false,'sharing',true,'duplicate',false,'reason','session_limit');
  end if;
  if v_last_accepted is not null and v_last_accepted>v_now-interval '15 seconds' then
    return jsonb_build_object('accepted',false,'sharing',true,'duplicate',false,'reason','too_soon',
      'retryAfterSeconds',greatest(1,ceil(extract(epoch from (v_last_accepted+interval '15 seconds'-v_now)))::integer));
  end if;

  v_sequence:=v_share.last_sequence+1;
  insert into qralalay.case_location_update_receipts(
    location_session_id,update_id,request_session_id,case_id,sequence,device_captured_at,accepted_at,expires_at
  ) values(v_share.location_session_id,p_update_id,v_share.idempotency_key,v_case.id,v_sequence,
    p_device_captured_at,v_now,v_share.expires_at);
  update qralalay.case_location_shares set last_update_id=p_update_id,last_sequence=v_sequence,
    last_device_captured_at=coalesce(p_device_captured_at,last_device_captured_at),
    latitude=p_latitude,longitude=p_longitude,accuracy_meters=p_accuracy_meters,last_shared_at=v_now
    where location_token_hash=p_location_token_hash;

  select * into v_policy from qralalay.location_retention_policy p where p.singleton;
  if v_policy.status='enabled' and v_share.history_consent_at is not null
     and v_share.history_policy_version=v_policy.policy_version
     and v_share.history_consent_withdrawn_at is null
     and v_share.retention_withdrawn_at is null then
    perform qralalay.append_case_location_history_point(
      v_share.idempotency_key,v_share.location_session_id,v_case.id,v_case.barangay_id,
      p_update_id,v_sequence,'live_update',p_latitude,p_longitude,p_accuracy_meters,
      p_device_captured_at,v_now,'requester_reported_gps',v_request.location_description,
      v_policy.policy_version,v_now+make_interval(days=>v_policy.retention_days)
    );
  end if;
  return jsonb_build_object('accepted',true,'sharing',true,'duplicate',false,'reason','accepted',
    'updateId',p_update_id,'sequence',v_sequence,'serverReceivedAt',v_now);
end;
$function$;
revoke all on function public.record_public_location_update(text,uuid,double precision,double precision,double precision,timestamptz)
  from public,anon,authenticated;
grant execute on function public.record_public_location_update(text,uuid,double precision,double precision,double precision,timestamptz)
  to service_role;

-- Measure each summary point's retention expiration from its own server receipt
-- timestamp so neither the initial nor the last shared location exceeds the
-- approved retention duration, while preserving already-resolved estimated
-- addresses from 20261207090000.
create or replace function public.record_public_location_history_consent(
  p_location_token_hash text,p_policy_version text
)
returns boolean
language plpgsql security definer set search_path = ''
as $function$
declare
  v_share qralalay.case_location_shares%rowtype;
  v_request qralalay.case_request_credentials%rowtype;
  v_case qralalay.assistance_cases%rowtype;
  v_policy qralalay.location_retention_policy%rowtype;
  v_update_id uuid;
  v_sequence bigint;
  v_device_captured_at timestamptz;
begin
  if p_location_token_hash is null or p_location_token_hash !~ '^[0-9a-f]{64}$'
     or nullif(trim(p_policy_version),'') is null then
    raise exception using errcode='22023',message='Invalid location retention consent';
  end if;
  select * into v_policy from qralalay.location_retention_policy p where p.singleton;
  if not found or v_policy.status<>'enabled' or v_policy.policy_version<>p_policy_version then return false; end if;
  select * into v_share from qralalay.case_location_shares s
    where s.location_token_hash=p_location_token_hash for update;
  if not found or v_share.stopped_at is not null or v_share.expires_at<=now()
     or v_share.retention_withdrawn_at is not null then return false; end if;
  select * into v_request from qralalay.case_request_credentials r
    where r.idempotency_key=v_share.idempotency_key for update;
  if not found or v_request.cancelled_at is not null then return false; end if;
  select * into v_case from qralalay.assistance_cases c where c.id=v_share.case_id for update;
  if not found or v_case.status='closed' then return false; end if;

  if v_share.history_consent_at is null or v_share.history_policy_version is distinct from p_policy_version
     or v_share.history_consent_withdrawn_at is not null then
    update qralalay.case_location_shares set history_consent_at=clock_timestamp(),
      history_policy_version=p_policy_version,history_consent_withdrawn_at=null
      where location_token_hash=p_location_token_hash;
    if v_share.initial_update_id is not null and v_share.initial_expires_at>now() then
      perform qralalay.append_case_location_history_point(
        v_share.idempotency_key,v_share.initial_location_session_id,v_case.id,v_case.barangay_id,
        v_share.initial_update_id,v_share.initial_sequence,'initial',v_share.initial_latitude,
        v_share.initial_longitude,v_share.initial_accuracy_meters,v_share.initial_device_captured_at,
        v_share.initial_received_at,v_share.initial_source,v_request.location_description,
        v_policy.policy_version,
        coalesce(v_share.initial_received_at,clock_timestamp())+make_interval(days=>v_policy.retention_days)
      );
      if v_share.initial_estimated_address is not null then
        update qralalay.case_location_history_points h
          set estimated_address=v_share.initial_estimated_address
          where h.request_session_id=v_share.idempotency_key
            and h.case_id=v_case.id
            and h.location_session_id=v_share.initial_location_session_id
            and h.update_id=v_share.initial_update_id
            and h.estimated_address is null;
      end if;
    end if;
    if v_share.latitude is not null and v_share.longitude is not null and v_share.last_shared_at is not null then
      v_update_id:=coalesce(v_share.last_update_id,pg_catalog.gen_random_uuid());
      v_sequence:=case when v_share.last_update_id is null then v_share.last_sequence+1 else v_share.last_sequence end;
      select r.device_captured_at into v_device_captured_at
        from qralalay.case_location_update_receipts r
        where r.location_session_id=v_share.location_session_id and r.update_id=v_update_id;
      if v_share.last_update_id is null then
        update qralalay.case_location_shares set last_update_id=v_update_id,last_sequence=v_sequence
          where location_token_hash=p_location_token_hash;
      end if;
      perform qralalay.append_case_location_history_point(
        v_share.idempotency_key,v_share.location_session_id,v_case.id,v_case.barangay_id,
        v_update_id,v_sequence,'consent_baseline',v_share.latitude,v_share.longitude,
        v_share.accuracy_meters,v_device_captured_at,v_share.last_shared_at,
        case when v_share.last_update_id is null then 'legacy_current_latest' else 'requester_reported_gps' end,
        v_request.location_description,v_policy.policy_version,
        coalesce(v_share.last_shared_at,clock_timestamp())+make_interval(days=>v_policy.retention_days)
      );
      if v_share.last_estimated_address is not null then
        update qralalay.case_location_history_points h
          set estimated_address=v_share.last_estimated_address
          where h.request_session_id=v_share.idempotency_key
            and h.case_id=v_case.id
            and h.location_session_id=v_share.location_session_id
            and h.update_id=v_update_id
            and h.estimated_address is null;
      end if;
    end if;
    insert into qralalay.case_events(barangay_id,case_id,actor_id,event_type,previous_status,new_status,reason)
      values(v_case.barangay_id,v_case.id,null,'public_location_history_consented',v_case.status,v_case.status,
        'Requester explicitly consented to retain the initial and last shared location summary under the enabled policy version.');
    insert into qralalay.audit_logs(barangay_id,actor_id,action,target_type,target_id,result,correlation_id)
      values(v_case.barangay_id,null,'public_location.history_consented','assistance_case',v_case.id,
        'success',v_share.idempotency_key);
  end if;
  return true;
end;
$function$;
revoke all on function public.record_public_location_history_consent(text,text) from public,anon,authenticated;
grant execute on function public.record_public_location_history_consent(text,text) to service_role;

-- Case closure clears temporary operational coordinates and short-lived update
-- receipts immediately while preserving separately consented two-point summaries.
create or replace function qralalay.stop_case_location_shares_on_close()
returns trigger language plpgsql security definer set search_path = ''
as $function$
declare
  v_sessions integer;
  v_stopped integer;
begin
  if new.status='closed' and old.status is distinct from 'closed' then
    select count(*)::integer into v_sessions from qralalay.case_location_shares s where s.case_id=new.id;
    delete from qralalay.case_location_update_receipts r where r.case_id=new.id;
    update qralalay.case_location_shares s set stopped_at=coalesce(s.stopped_at,clock_timestamp()),
      termination_reason=case when s.stopped_at is null then 'case_closed' else s.termination_reason end,
      latitude=null,longitude=null,accuracy_meters=null,last_shared_at=null,
      initial_update_id=null,initial_location_session_id=null,initial_sequence=null,
      initial_latitude=null,initial_longitude=null,initial_accuracy_meters=null,
      initial_device_captured_at=null,initial_received_at=null,initial_expires_at=null,initial_source=null
    where s.case_id=new.id
      and (s.stopped_at is null or s.latitude is not null or s.initial_latitude is not null);
    get diagnostics v_stopped=row_count;
    if v_sessions>0 then
      insert into qralalay.audit_logs(barangay_id,actor_id,action,target_type,target_id,result)
        values(new.barangay_id,new.closed_by,'public_location.case_closed_stopped','assistance_case',new.id,
          case when v_stopped>0 then 'sessions_stopped' else 'no_active_location_session' end);
    end if;
  end if;
  return new;
end;
$function$;
revoke all on function qralalay.stop_case_location_shares_on_close() from public,anon,authenticated,service_role;

commit;
