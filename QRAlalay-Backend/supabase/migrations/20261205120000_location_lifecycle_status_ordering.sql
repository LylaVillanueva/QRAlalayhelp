begin;

-- Keep non-coordinate metadata after temporary points are erased so the public
-- request owner can distinguish a submitted initial fix from a retained one.
alter table qralalay.case_request_credentials
  add column initial_location_submitted_at timestamptz;

alter table qralalay.case_location_shares
  add column last_device_captured_at timestamptz,
  add column termination_reason text,
  add constraint case_location_termination_reason_valid check (
    termination_reason is null or termination_reason in (
      'manual_stop','session_expired','request_cancelled','case_closed',
      'safety_stopped','retention_withdrawal','other'
    )
  );

-- Recover submission-only metadata from the coordinate-free audit receipt.
-- This does not recreate a location that cleanup or cancellation erased.
update qralalay.case_request_credentials r
set initial_location_submitted_at = coalesce(
  r.initial_location_submitted_at,
  s.initial_received_at,
  (select min(a.created_at) from qralalay.audit_logs a
   where a.action='public_location.initial_received'
     and a.correlation_id=r.idempotency_key)
)
from qralalay.case_location_shares s
where s.idempotency_key=r.idempotency_key
  and (s.initial_update_id is not null or exists (
    select 1 from qralalay.audit_logs a
    where a.action='public_location.initial_received'
      and a.correlation_id=r.idempotency_key
  ));

-- Recover ordering metadata only from coordinate-free receipts already tied
-- to the current session. A session without such a receipt remains unknown.
update qralalay.case_location_shares s
set last_device_captured_at = coalesce(
  (select r.device_captured_at from qralalay.case_location_update_receipts r
   where r.location_session_id=s.location_session_id
   order by r.sequence desc limit 1),
  case when s.last_sequence=1 then s.initial_device_captured_at else null end
)
where s.last_shared_at is not null;

-- Existing stopped sessions predate persistent reason metadata. Keep their
-- reason explicitly unknown instead of guessing from current case state.
update qralalay.case_location_shares
set termination_reason='other'
where stopped_at is not null and termination_reason is null;

create or replace function qralalay.set_case_location_termination_reason()
returns trigger
language plpgsql security definer set search_path = ''
as $function$
begin
  if new.stopped_at is null then
    new.termination_reason := null;
  elsif old.stopped_at is null then
    if new.retention_withdrawn_at is not null then
      new.termination_reason := 'retention_withdrawal';
    elsif exists (select 1 from qralalay.assistance_cases c
      where c.id=new.case_id and c.status='closed') then
      new.termination_reason := 'case_closed';
    elsif exists (select 1 from qralalay.case_request_credentials r
      where r.idempotency_key=new.idempotency_key and r.cancelled_at is not null) then
      new.termination_reason := 'request_cancelled';
    elsif new.expires_at<=clock_timestamp() or new.stopped_at>=new.expires_at then
      new.termination_reason := 'session_expired';
    elsif new.termination_reason is null then
      new.termination_reason := 'other';
    end if;
  elsif new.termination_reason is null then
    new.termination_reason := 'other';
  end if;
  return new;
end;
$function$;
revoke all on function qralalay.set_case_location_termination_reason()
  from public,anon,authenticated,service_role;
drop trigger if exists case_location_termination_reason on qralalay.case_location_shares;
create trigger case_location_termination_reason
  before update of stopped_at,retention_withdrawn_at on qralalay.case_location_shares
  for each row execute function qralalay.set_case_location_termination_reason();

-- Preserve the original idempotent request flow. A successful first capture
-- writes only timestamp metadata in addition to the existing temporary point.
create or replace function public.create_public_assistance_request_with_location(
  p_token_hash text,
  p_idempotency_key uuid,
  p_request_token_hash text,
  p_location_token_hash text,
  p_payload_hash text,
  p_public_note text default null,
  p_latitude double precision default null,
  p_longitude double precision default null,
  p_accuracy_meters double precision default null,
  p_location_description text default null,
  p_device_captured_at timestamptz default null
)
returns table(case_id uuid,case_status text,joined_existing boolean,cancellable_until timestamptz)
language plpgsql security definer set search_path = ''
as $function$
declare
  v_result record;
  v_received_at timestamptz := clock_timestamp();
  v_update_id uuid := pg_catalog.gen_random_uuid();
begin
  if p_device_captured_at is not null and p_device_captured_at > v_received_at + interval '10 minutes' then
    raise exception using errcode='22023',message='Invalid device capture timestamp';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_idempotency_key::text,0));
  select * into v_result from public.create_public_assistance_request(
    p_token_hash,p_idempotency_key,p_request_token_hash,p_location_token_hash,p_payload_hash,
    p_public_note,p_latitude,p_longitude,p_accuracy_meters,p_location_description
  );
  if p_latitude is not null then
    update qralalay.case_location_shares s
      set initial_location_session_id=s.location_session_id,
        initial_update_id=v_update_id,initial_sequence=1,
        initial_latitude=p_latitude,initial_longitude=p_longitude,
        initial_accuracy_meters=p_accuracy_meters,
        initial_device_captured_at=p_device_captured_at,
        initial_received_at=v_received_at,initial_expires_at=s.expires_at,
        initial_source='requester_reported_gps',last_sequence=greatest(s.last_sequence,1),
        last_device_captured_at=p_device_captured_at
      where s.idempotency_key=p_idempotency_key
        and s.initial_update_id is null
        and not exists (select 1 from qralalay.case_request_credentials r
          where r.idempotency_key=p_idempotency_key
            and r.initial_location_submitted_at is not null);
    if found then
      update qralalay.case_request_credentials
        set initial_location_submitted_at=v_received_at
        where idempotency_key=p_idempotency_key
          and initial_location_submitted_at is null;
      insert into qralalay.audit_logs(barangay_id,actor_id,action,target_type,target_id,result,correlation_id)
      select c.barangay_id,null,'public_location.initial_received','assistance_case',c.id,'success',p_idempotency_key
      from qralalay.assistance_cases c where c.id=v_result.case_id;
    end if;
  end if;
  return query select v_result.case_id,v_result.case_status,v_result.joined_existing,v_result.cancellable_until;
end;
$function$;
revoke all on function public.create_public_assistance_request_with_location(
  text,uuid,text,text,text,text,double precision,double precision,double precision,text,timestamptz
) from public,anon,authenticated;
grant execute on function public.create_public_assistance_request_with_location(
  text,uuid,text,text,text,text,double precision,double precision,double precision,text,timestamptz
) to service_role;

-- Reasons are ordered against the latest accepted device capture before the
-- server sequence advances. Legacy clients without capture timestamps remain
-- usable only until the session has an authoritative device timestamp.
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

-- The status read is capability scoped and returns no coordinates or request
-- details. It synchronously applies the same terminal cleanup as scheduled work.
create or replace function public.get_public_location_share_status(p_location_token_hash text)
returns jsonb
language plpgsql security definer set search_path = ''
as $function$
declare
  v_share qralalay.case_location_shares%rowtype;
  v_request qralalay.case_request_credentials%rowtype;
  v_case qralalay.assistance_cases%rowtype;
  v_reason text;
  v_sharing boolean := false;
  v_terminated_at timestamptz;
begin
  if p_location_token_hash is null or p_location_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception using errcode='22023',message='Invalid location credential';
  end if;
  select * into v_share from qralalay.case_location_shares s
    where s.location_token_hash=p_location_token_hash for update;
  if not found then
    return jsonb_build_object('sharing',false,'expiresAt',null,'terminatedAt',null,'terminationReason','unavailable');
  end if;
  select * into v_request from qralalay.case_request_credentials r
    where r.idempotency_key=v_share.idempotency_key for update;
  select * into v_case from qralalay.assistance_cases c where c.id=v_share.case_id for update;

  if v_share.stopped_at is not null then
    v_reason:=coalesce(v_share.termination_reason,'other');
  elsif v_case.status='closed' then
    v_reason:='case_closed';
  elsif v_request.cancelled_at is not null then
    v_reason:='request_cancelled';
  elsif v_share.retention_withdrawn_at is not null then
    v_reason:='retention_withdrawal';
  elsif v_share.expires_at<=clock_timestamp() then
    v_reason:='session_expired';
  elsif v_share.stopped_at is not null then
    v_reason:=coalesce(v_share.termination_reason,'other');
  end if;

  if v_reason is not null and v_share.stopped_at is null then
    update qralalay.case_location_shares set stopped_at=case when v_reason='session_expired'
        then expires_at else clock_timestamp() end,
      termination_reason=v_reason,
      latitude=null,longitude=null,accuracy_meters=null,last_shared_at=null,
      initial_update_id=case when v_reason in ('case_closed','request_cancelled','retention_withdrawal','session_expired') then null else initial_update_id end,
      initial_location_session_id=case when v_reason in ('case_closed','request_cancelled','retention_withdrawal','session_expired') then null else initial_location_session_id end,
      initial_sequence=case when v_reason in ('case_closed','request_cancelled','retention_withdrawal','session_expired') then null else initial_sequence end,
      initial_latitude=case when v_reason in ('case_closed','request_cancelled','retention_withdrawal','session_expired') then null else initial_latitude end,
      initial_longitude=case when v_reason in ('case_closed','request_cancelled','retention_withdrawal','session_expired') then null else initial_longitude end,
      initial_accuracy_meters=case when v_reason in ('case_closed','request_cancelled','retention_withdrawal','session_expired') then null else initial_accuracy_meters end,
      initial_device_captured_at=case when v_reason in ('case_closed','request_cancelled','retention_withdrawal','session_expired') then null else initial_device_captured_at end,
      initial_received_at=case when v_reason in ('case_closed','request_cancelled','retention_withdrawal','session_expired') then null else initial_received_at end,
      initial_expires_at=case when v_reason in ('case_closed','request_cancelled','retention_withdrawal','session_expired') then null else initial_expires_at end,
      initial_source=case when v_reason in ('case_closed','request_cancelled','retention_withdrawal','session_expired') then null else initial_source end
      where location_token_hash=p_location_token_hash;
    v_terminated_at:=case when v_reason='session_expired' then v_share.expires_at else clock_timestamp() end;
    if v_share.started_at is not null then
      insert into qralalay.audit_logs(barangay_id,actor_id,action,target_type,target_id,result,correlation_id)
      values(v_case.barangay_id,null,
        case when v_reason='session_expired' then 'public_location.expired'
          when v_reason='case_closed' then 'public_location.case_closed_stopped'
          when v_reason='request_cancelled' then 'public_location.request_cancelled_stopped'
          when v_reason='retention_withdrawal' then 'public_location.retention_withdrawn'
          else 'public_location.stopped' end,
        'assistance_case',v_share.case_id,v_reason,v_share.idempotency_key);
    end if;
  elsif v_share.stopped_at is not null then
    v_terminated_at:=v_share.stopped_at;
  elsif v_reason='session_expired' then
    v_terminated_at:=v_share.expires_at;
  end if;

  v_sharing:=v_reason is null and v_share.started_at is not null
    and v_share.stopped_at is null and v_share.expires_at>clock_timestamp();
  if v_sharing then v_reason:=null; end if;
  return jsonb_build_object('sharing',v_sharing,'expiresAt',v_share.expires_at,
    'terminatedAt',v_terminated_at,'terminationReason',v_reason);
end;
$function$;
revoke all on function public.get_public_location_share_status(text) from public,anon,authenticated;
grant execute on function public.get_public_location_share_status(text) to service_role;

-- Version the request-status shape so older deployed clients and RPC callers
-- retain their original four-column contract.
create or replace function public.get_public_assistance_status_v2(p_request_token_hash text)
returns table(
  case_status text,
  case_created_at timestamptz,
  cancellable_until timestamptz,
  cancelled boolean,
  initial_location_submitted boolean,
  initial_location_retained boolean
)
language sql security definer set search_path = ''
as $function$
  select c.status,c.created_at,r.cancellable_until,r.cancelled_at is not null,
    r.initial_location_submitted_at is not null,
    coalesce(s.initial_latitude is not null and s.initial_longitude is not null
      and s.initial_expires_at>now() and s.expires_at>now()
      and r.cancelled_at is null and c.status<>'closed'
      and s.retention_withdrawn_at is null,false)
  from qralalay.case_request_credentials r
  join qralalay.assistance_cases c on c.id=r.case_id
  left join qralalay.case_location_shares s
    on s.idempotency_key=r.idempotency_key and s.case_id=r.case_id
  where r.request_token_hash=p_request_token_hash
    and p_request_token_hash ~ '^[0-9a-f]{64}$';
$function$;
revoke all on function public.get_public_assistance_status_v2(text) from public,anon,authenticated;
grant execute on function public.get_public_assistance_status_v2(text) to service_role;

-- Keep stop authorization and the separately consented last-known point rules.
create or replace function public.stop_public_location_share(p_location_token_hash text)
returns boolean
language plpgsql security definer set search_path = ''
as $function$
declare
  v_share qralalay.case_location_shares%rowtype;
  v_case qralalay.assistance_cases%rowtype;
  v_request qralalay.case_request_credentials%rowtype;
  v_keep_last_known boolean;
begin
  if p_location_token_hash is null or p_location_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception using errcode='22023',message='Invalid location credential';
  end if;
  select * into v_share from qralalay.case_location_shares s
    where s.location_token_hash=p_location_token_hash for update;
  if not found then return true; end if;
  select * into v_case from qralalay.assistance_cases c where c.id=v_share.case_id for update;
  select * into v_request from qralalay.case_request_credentials r
    where r.idempotency_key=v_share.idempotency_key for update;
  v_keep_last_known := v_case.status<>'closed'
    and v_request.cancelled_at is null
    and v_share.expires_at>now()
    and v_share.retention_consent_at is not null
    and v_share.retention_withdrawn_at is null
    and v_share.latitude is not null and v_share.longitude is not null
    and v_share.last_shared_at>now()-interval '30 minutes';
  update qralalay.case_location_shares set stopped_at=coalesce(stopped_at,now()),
    termination_reason=case when stopped_at is null and started_at is not null then 'manual_stop' else termination_reason end,
    latitude=case when v_keep_last_known then latitude else null end,
    longitude=case when v_keep_last_known then longitude else null end,
    accuracy_meters=case when v_keep_last_known then accuracy_meters else null end,
    last_shared_at=case when v_keep_last_known then last_shared_at else null end
    where location_token_hash=p_location_token_hash;
  update qralalay.assistance_cases set latitude=null,longitude=null,accuracy_meters=null,location_captured_at=null
    where id=v_case.id and idempotency_key=v_share.idempotency_key;
  if v_share.started_at is not null and v_share.stopped_at is null then
    insert into qralalay.case_events(barangay_id,case_id,actor_id,event_type,previous_status,new_status,reason)
      values(v_case.barangay_id,v_case.id,null,'public_location_sharing_stopped',v_case.status,v_case.status,
        case when v_keep_last_known then
          'Requester stopped live updates; the latest location remains visible to authorized viewers until the existing session expiry.'
        else 'Requester stopped live updates; precise coordinates were cleared.' end);
    insert into qralalay.audit_logs(barangay_id,actor_id,action,target_type,target_id,result)
      values(v_case.barangay_id,null,'public_location.stopped','assistance_case',v_case.id,'success');
  end if;
  return true;
end;
$function$;
revoke all on function public.stop_public_location_share(text) from public,anon,authenticated;
grant execute on function public.stop_public_location_share(text) to service_role;

-- A new explicitly approved session rotates the capability and ordering clock.
create or replace function public.renew_public_location_share(p_request_token_hash text,p_location_token_hash text)
returns boolean
language plpgsql security definer set search_path = ''
as $function$
declare
  v_request qralalay.case_request_credentials%rowtype;
  v_case qralalay.assistance_cases%rowtype;
  v_share qralalay.case_location_shares%rowtype;
begin
  if p_request_token_hash is null or p_request_token_hash !~ '^[0-9a-f]{64}$'
     or p_location_token_hash is null or p_location_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception using errcode='22023',message='Invalid location credential';
  end if;
  select * into v_request from qralalay.case_request_credentials r
    where r.request_token_hash=p_request_token_hash for update;
  if not found or v_request.cancelled_at is not null then return false; end if;
  select * into v_case from qralalay.assistance_cases c where c.id=v_request.case_id for update;
  if not found or v_case.status='closed' then return false; end if;
  select * into v_share from qralalay.case_location_shares s
    where s.idempotency_key=v_request.idempotency_key for update;
  if not found or (v_share.stopped_at is null and v_share.expires_at>now()) then return false; end if;
  update qralalay.case_request_credentials set location_token_hash=p_location_token_hash
    where idempotency_key=v_request.idempotency_key;
  update qralalay.case_location_shares set location_token_hash=p_location_token_hash,
    location_session_id=pg_catalog.gen_random_uuid(),started_at=null,stopped_at=null,
    termination_reason=null,expires_at=now()+interval '30 minutes',
    latitude=null,longitude=null,accuracy_meters=null,last_shared_at=null,
    last_update_id=null,last_sequence=0,last_device_captured_at=null,
    retention_consent_at=null,retention_withdrawn_at=null,
    history_consent_at=null,history_policy_version=null
    where idempotency_key=v_request.idempotency_key;
  insert into qralalay.case_events(barangay_id,case_id,actor_id,event_type,previous_status,new_status,reason)
    values(v_case.barangay_id,v_case.id,null,'public_location_sharing_renewed',v_case.status,v_case.status,
      'Requester provided fresh authorization for a new temporary location-sharing session.');
  insert into qralalay.audit_logs(barangay_id,actor_id,action,target_type,target_id,result)
    values(v_case.barangay_id,null,'public_location.renewed','assistance_case',v_case.id,'success');
  return true;
end;
$function$;
revoke all on function public.renew_public_location_share(text,text) from public,anon,authenticated;
grant execute on function public.renew_public_location_share(text,text) to service_role;

-- Cancellation continues to erase the request's coordinates and receipts,
-- while preserving only its non-coordinate submission timestamp.
create or replace function qralalay.erase_cancelled_case_location_history()
returns trigger language plpgsql security definer set search_path = ''
as $function$
declare v_deleted integer;
begin
  if old.cancelled_at is null and new.cancelled_at is not null then
    delete from qralalay.case_location_history_points h where h.request_session_id=new.idempotency_key;
    get diagnostics v_deleted=row_count;
    delete from qralalay.case_location_update_receipts r where r.request_session_id=new.idempotency_key;
    update qralalay.case_location_shares s set
      stopped_at=coalesce(s.stopped_at,now()),
      termination_reason=case when s.stopped_at is null and s.started_at is not null then 'request_cancelled' else s.termination_reason end,
      initial_update_id=null,initial_location_session_id=null,initial_sequence=null,
      initial_latitude=null,initial_longitude=null,initial_accuracy_meters=null,
      initial_device_captured_at=null,initial_received_at=null,initial_expires_at=null,
      initial_source=null,latitude=null,longitude=null,accuracy_meters=null,last_shared_at=null
    where s.idempotency_key=new.idempotency_key;
    if v_deleted>0 then
      insert into qralalay.audit_logs(barangay_id,actor_id,action,target_type,target_id,result,correlation_id)
      select c.barangay_id,null,'public_location.history_points_erased_cancelled','assistance_case',c.id,
        'erased',new.idempotency_key from qralalay.assistance_cases c where c.id=new.case_id;
    end if;
  end if;
  return new;
end;
$function$;
revoke all on function qralalay.erase_cancelled_case_location_history() from public,anon,authenticated,service_role;

-- Preserve the existing safety gate exactly; only the termination reason is
-- now recorded alongside the same stop and audit events.
create or replace function qralalay.stop_eligible_public_location_shares(p_case_id uuid)
returns integer
language plpgsql security definer set search_path = ''
as $function$
declare
  v_case qralalay.assistance_cases%rowtype;
  v_assignment qralalay.case_assignments%rowtype;
  v_has_guardian boolean;
  v_guardian_safe boolean;
  v_guardian_unsafe boolean;
  v_responder_safe boolean;
  v_stopped integer;
begin
  select * into v_case from qralalay.assistance_cases c where c.id=p_case_id for update;
  if not found or v_case.status='closed' then return 0; end if;
  select * into v_assignment from qralalay.case_assignments ca
    where ca.case_id=p_case_id and ca.status='accepted' order by ca.assigned_at desc limit 1;
  if not found then return 0; end if;
  select exists(select 1 from qralalay.guardian_links gl
    where gl.resident_id=v_case.resident_id and gl.status='verified') into v_has_guardian;
  select exists(select 1 from (
    select so.observation from qralalay.safety_observations so
    where so.case_id=p_case_id and so.assignment_id=v_assignment.id
      and so.observer_id=v_assignment.responder_id and so.observer_role='responder'
    order by so.observed_at desc,so.created_at desc limit 1
  ) latest where latest.observation='safe') into v_responder_safe;
  select exists(select 1 from (
    select distinct on (so.observer_id) so.observation from qralalay.safety_observations so
    join qralalay.guardian_links gl on gl.resident_id=v_case.resident_id
      and gl.guardian_id=so.observer_id and gl.status='verified'
    where so.case_id=p_case_id and so.observer_role='guardian'
    order by so.observer_id,so.observed_at desc,so.created_at desc
  ) latest where latest.observation='safe') into v_guardian_safe;
  select exists(select 1 from (
    select distinct on (so.observer_id) so.observation from qralalay.safety_observations so
    join qralalay.guardian_links gl on gl.resident_id=v_case.resident_id
      and gl.guardian_id=so.observer_id and gl.status='verified'
    where so.case_id=p_case_id and so.observer_role='guardian'
    order by so.observer_id,so.observed_at desc,so.created_at desc
  ) latest where latest.observation='not_safe') into v_guardian_unsafe;
  if not v_responder_safe or v_guardian_unsafe
     or (v_has_guardian and v_case.guardian_unreachable_at is null and not v_guardian_safe) then return 0; end if;
  update qralalay.case_location_shares s set stopped_at=coalesce(s.stopped_at,now()),
    termination_reason=case when s.stopped_at is null then 'safety_stopped' else s.termination_reason end,
    latitude=null,longitude=null,accuracy_meters=null,last_shared_at=null
    where s.case_id=p_case_id and s.started_at is not null and s.stopped_at is null and s.expires_at>now();
  get diagnostics v_stopped=row_count;
  if v_stopped>0 then
    insert into qralalay.case_events(barangay_id,case_id,actor_id,event_type,previous_status,new_status,reason)
      values(v_case.barangay_id,p_case_id,null,'public_location_sharing_safety_stopped',v_case.status,v_case.status,
        'Location sharing ended after required independent safety observations; the case remains open for official review.');
    insert into qralalay.audit_logs(barangay_id,actor_id,action,target_type,target_id,result)
      values(v_case.barangay_id,null,'public_location.safety_stopped','assistance_case',p_case_id,'success');
  end if;
  return v_stopped;
end;
$function$;
revoke all on function qralalay.stop_eligible_public_location_shares(uuid) from public,anon,authenticated,service_role;

comment on function public.get_public_location_share_status(text) is
  'Returns capability-scoped sharing state, expiry, termination time, and non-coordinate termination reason to the location Edge Function only.';
comment on function public.get_public_assistance_status_v2(text) is
  'Returns a request-owner status plus initial-location submission and retention booleans; never returns coordinates.';

commit;
