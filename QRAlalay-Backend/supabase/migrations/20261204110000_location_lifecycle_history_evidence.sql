begin;

-- Keep the request's first GPS capture separate from replaceable live updates.
-- These fields are temporary and expire with the original request share.
-- No existing coordinates are backfilled or reconstructed.
alter table qralalay.case_location_shares
  add column location_session_id uuid not null default pg_catalog.gen_random_uuid(),
  add column initial_location_session_id uuid,
  add column initial_update_id uuid,
  add column initial_sequence bigint,
  add column initial_latitude double precision,
  add column initial_longitude double precision,
  add column initial_accuracy_meters double precision,
  add column initial_device_captured_at timestamptz,
  add column initial_received_at timestamptz,
  add column initial_expires_at timestamptz,
  add column initial_source text,
  add column last_update_id uuid,
  add column last_sequence bigint not null default 0,
  add constraint case_location_initial_coordinate_pair
    check ((initial_latitude is null) = (initial_longitude is null)),
  add constraint case_location_initial_coordinate_bounds
    check (initial_latitude between -90 and 90 and initial_longitude between -180 and 180
      or initial_latitude is null),
  add constraint case_location_initial_accuracy_valid
    check (initial_accuracy_meters is null or
      (initial_latitude is not null and initial_accuracy_meters >= 0
        and initial_accuracy_meters < 'Infinity'::float8)),
  add constraint case_location_initial_bundle
    check ((initial_latitude is null) = (initial_update_id is null)
      and (initial_latitude is null) = (initial_sequence is null)
      and (initial_latitude is null) = (initial_location_session_id is null)
      and (initial_latitude is null) = (initial_device_captured_at is null)
      and (initial_latitude is null) = (initial_received_at is null)
      and (initial_latitude is null) = (initial_expires_at is null)
      and (initial_latitude is null) = (initial_source is null)),
  add constraint case_location_initial_sequence_positive
    check (initial_sequence is null or initial_sequence > 0),
  add constraint case_location_sequence_nonnegative check (last_sequence >= 0);

create unique index case_location_shares_session_id_unique
  on qralalay.case_location_shares(location_session_id);

-- Receipts contain no coordinates, capability hashes, request tokens, or
-- authentication material. They provide bounded update idempotency and
-- server-enforced rate limiting for the 30-minute location session.
create table qralalay.case_location_update_receipts (
  location_session_id uuid not null,
  update_id uuid not null,
  request_session_id uuid not null,
  case_id uuid not null,
  sequence bigint not null check (sequence > 0),
  device_captured_at timestamptz,
  accepted_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz not null,
  primary key(location_session_id, update_id),
  unique(location_session_id, sequence),
  foreign key(request_session_id, case_id)
    references qralalay.case_request_credentials(idempotency_key, case_id)
);
create index case_location_update_receipts_expiry_idx
  on qralalay.case_location_update_receipts(expires_at);
create index case_location_update_receipts_throttle_idx
  on qralalay.case_location_update_receipts(location_session_id, accepted_at desc);
alter table qralalay.case_location_update_receipts enable row level security;
revoke all on qralalay.case_location_update_receipts from public, anon, authenticated, service_role;
comment on table qralalay.case_location_update_receipts is
  'Temporary coordinate-free update receipts for 30-minute per-session idempotency, sequencing, and throttling.';

-- This append-only point store is populated only after both the enabled
-- retention policy and per-request explicit history consent are confirmed.
create table qralalay.case_location_history_points (
  record_id uuid primary key default pg_catalog.gen_random_uuid(),
  request_session_id uuid not null,
  location_session_id uuid not null,
  case_id uuid not null,
  barangay_id uuid not null,
  update_id uuid not null,
  sequence bigint not null check (sequence > 0),
  record_type text not null check (record_type in ('initial', 'live_update', 'consent_baseline')),
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  accuracy_meters double precision check (accuracy_meters is null or
    (accuracy_meters >= 0 and accuracy_meters < 'Infinity'::float8)),
  device_captured_at timestamptz,
  server_received_at timestamptz not null,
  source text not null check (source in ('requester_reported_gps', 'legacy_current_latest')),
  location_description text check (location_description is null or length(location_description) <= 500),
  policy_version text not null,
  retention_expires_at timestamptz not null,
  preservation_hold_until timestamptz,
  preservation_hold_reason text,
  created_at timestamptz not null default now(),
  unique(location_session_id, update_id),
  unique(location_session_id, sequence),
  foreign key(request_session_id, case_id)
    references qralalay.case_request_credentials(idempotency_key, case_id),
  foreign key(case_id, barangay_id)
    references qralalay.assistance_cases(id, barangay_id),
  check ((preservation_hold_until is null) = (preservation_hold_reason is null))
);
create index case_location_history_case_time_idx
  on qralalay.case_location_history_points(case_id, server_received_at, request_session_id, sequence);
create index case_location_history_expiry_idx
  on qralalay.case_location_history_points(retention_expires_at)
  where preservation_hold_until is null;
alter table qralalay.case_location_history_points enable row level security;
revoke all on qralalay.case_location_history_points from public, anon, authenticated, service_role;
comment on table qralalay.case_location_history_points is
  'Policy-gated, consented chronological assistance-location evidence. Contains no request or location capabilities.';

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
  insert into qralalay.case_location_history_points(
    request_session_id,location_session_id,case_id,barangay_id,update_id,sequence,record_type,
    latitude,longitude,accuracy_meters,device_captured_at,server_received_at,source,
    location_description,policy_version,retention_expires_at
  ) values (
    p_request_session_id,p_location_session_id,p_case_id,p_barangay_id,p_update_id,p_sequence,p_record_type,
    p_latitude,p_longitude,p_accuracy_meters,p_device_captured_at,p_server_received_at,p_source,
    p_location_description,p_policy_version,p_retention_expires_at
  ) on conflict(location_session_id,update_id) do nothing;
  return found;
end;
$function$;
revoke all on function qralalay.append_case_location_history_point(
  uuid,uuid,uuid,uuid,uuid,bigint,text,double precision,double precision,double precision,
  timestamptz,timestamptz,text,text,text,timestamptz
) from public,anon,authenticated,service_role;

-- The wrapper keeps the established idempotency and case-deduplication rules,
-- then records the initial position against the individual requester session.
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
        initial_source='requester_reported_gps',last_sequence=greatest(s.last_sequence,1)
      where s.idempotency_key=p_idempotency_key and s.initial_update_id is null;
    if found then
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
comment on function public.create_public_assistance_request_with_location(
  text,uuid,text,text,text,text,double precision,double precision,double precision,text,timestamptz
) is 'Uses the existing public request rules and stores the first reported GPS point per requester for the original 30-minute session.';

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

  if v_share.history_consent_at is null or v_share.history_policy_version is distinct from p_policy_version then
    update qralalay.case_location_shares
      set history_consent_at=now(),history_policy_version=p_policy_version
      where location_token_hash=p_location_token_hash;
    if v_share.initial_update_id is not null and v_share.initial_expires_at>now() then
      perform qralalay.append_case_location_history_point(
        v_share.idempotency_key,v_share.initial_location_session_id,v_case.id,v_case.barangay_id,
        v_share.initial_update_id,v_share.initial_sequence,'initial',v_share.initial_latitude,
        v_share.initial_longitude,v_share.initial_accuracy_meters,v_share.initial_device_captured_at,
        v_share.initial_received_at,v_share.initial_source,v_request.location_description,
        v_policy.policy_version,now()+make_interval(days=>v_policy.retention_days)
      );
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
        v_share.accuracy_meters,v_device_captured_at,
        v_share.last_shared_at,case when v_share.last_update_id is null then 'legacy_current_latest'
          else 'requester_reported_gps' end,v_request.location_description,
        v_policy.policy_version,now()+make_interval(days=>v_policy.retention_days)
      );
    end if;
    insert into qralalay.case_events(barangay_id,case_id,actor_id,event_type,previous_status,new_status,reason)
      values(v_case.barangay_id,v_case.id,null,'public_location_history_consented',v_case.status,v_case.status,
        'Requester explicitly consented to retain chronological location records under the enabled policy version.');
    insert into qralalay.audit_logs(barangay_id,actor_id,action,target_type,target_id,result)
      values(v_case.barangay_id,null,'public_location.history_consented','assistance_case',v_case.id,'success');
  end if;
  return true;
end;
$function$;
revoke all on function public.record_public_location_history_consent(text,text) from public,anon,authenticated;
grant execute on function public.record_public_location_history_consent(text,text) to service_role;

-- Accept one coordinate update every 15 seconds, at most 120 per session,
-- using the server receipt time and a stable client update UUID. A repeated
-- update UUID is acknowledged without replacing the first accepted point.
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
  if not found or v_share.started_at is null or v_share.stopped_at is not null or v_share.expires_at<=v_now then
    return jsonb_build_object('accepted',false,'sharing',false,'reason','session_inactive');
  end if;
  select * into v_request from qralalay.case_request_credentials r
    where r.idempotency_key=v_share.idempotency_key for update;
  if not found or v_request.cancelled_at is not null then
    return jsonb_build_object('accepted',false,'sharing',false,'reason','request_inactive');
  end if;
  select * into v_case from qralalay.assistance_cases c where c.id=v_share.case_id for update;
  if not found or v_case.status='closed' then
    update qralalay.case_location_shares set stopped_at=coalesce(stopped_at,v_now),
      latitude=null,longitude=null,accuracy_meters=null,last_shared_at=null
      where location_token_hash=p_location_token_hash;
    return jsonb_build_object('accepted',false,'sharing',false,'reason','case_closed');
  end if;

  select * into v_duplicate from qralalay.case_location_update_receipts r
    where r.location_session_id=v_share.location_session_id and r.update_id=p_update_id;
  if found then
    return jsonb_build_object('accepted',true,'sharing',true,'duplicate',true,'updateId',v_duplicate.update_id,
      'sequence',v_duplicate.sequence,'serverReceivedAt',v_duplicate.accepted_at);
  end if;
  select max(r.accepted_at),count(*)::integer into v_last_accepted,v_count
    from qralalay.case_location_update_receipts r
    where r.location_session_id=v_share.location_session_id and r.expires_at>v_now;
  if v_count>=120 then return jsonb_build_object('accepted',false,'sharing',true,'reason','session_limit'); end if;
  if v_last_accepted is not null and v_last_accepted>v_now-interval '15 seconds' then
    return jsonb_build_object('accepted',false,'sharing',true,'reason','too_soon',
      'retryAfterSeconds',greatest(1,ceil(extract(epoch from (v_last_accepted+interval '15 seconds'-v_now)))::integer));
  end if;

  v_sequence:=v_share.last_sequence+1;
  insert into qralalay.case_location_update_receipts(
    location_session_id,update_id,request_session_id,case_id,sequence,device_captured_at,accepted_at,expires_at
  ) values(v_share.location_session_id,p_update_id,v_share.idempotency_key,v_case.id,v_sequence,
    p_device_captured_at,v_now,v_share.expires_at);
  update qralalay.case_location_shares set last_update_id=p_update_id,last_sequence=v_sequence,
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
  return jsonb_build_object('accepted',true,'sharing',true,'duplicate',false,'updateId',p_update_id,
    'sequence',v_sequence,'serverReceivedAt',v_now);
end;
$function$;
revoke all on function public.record_public_location_update(text,uuid,double precision,double precision,double precision,timestamptz)
  from public,anon,authenticated;
grant execute on function public.record_public_location_update(text,uuid,double precision,double precision,double precision,timestamptz)
  to service_role;

-- Preserve the existing RPC signature for deployed Edge Function versions.
-- It now gets the same server-side throttle and accepted-update recording.
create or replace function public.update_public_location_share(
  p_location_token_hash text,p_latitude double precision,p_longitude double precision,p_accuracy_meters double precision default null
)
returns boolean
language plpgsql security definer set search_path = ''
as $function$
declare v_result jsonb;
begin
  v_result:=public.record_public_location_update(
    p_location_token_hash,pg_catalog.gen_random_uuid(),p_latitude,p_longitude,p_accuracy_meters,null
  );
  return coalesce((v_result->>'accepted')::boolean,false);
end;
$function$;

-- Starting and renewing remain capability-protected service RPCs. Renewal
-- rotates the live location session so chronological evidence cannot mix a
-- prior stopped session with a newly authorized one.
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
    expires_at=now()+interval '30 minutes',latitude=null,longitude=null,accuracy_meters=null,last_shared_at=null,
    last_update_id=null,last_sequence=0,retention_consent_at=null,retention_withdrawn_at=null,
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

-- Preserve every accepted update and the first fix. Keep current operational
-- coordinates available only through the original 30-minute share session.
create or replace function public.cleanup_expired_location_shares(p_limit integer default 500)
returns integer
language plpgsql security definer set search_path = ''
as $function$
declare
  v_count integer;
  v_scan_count integer;
  v_snapshot qralalay.case_historical_locations%rowtype;
begin
  if p_limit is null or p_limit not between 1 and 2000 then
    raise exception using errcode='22023',message='Invalid cleanup batch size';
  end if;
  with expired as (
    select s.location_token_hash from qralalay.case_location_shares s
    where (s.expires_at<=now() and (s.latitude is not null or s.longitude is not null
      or s.accuracy_meters is not null or s.last_shared_at is not null or s.stopped_at is null))
      or (s.initial_expires_at<=now() and s.initial_latitude is not null)
    order by least(s.expires_at,coalesce(s.initial_expires_at,s.expires_at)) for update skip locked limit p_limit
  )
  update qralalay.case_location_shares s set
    latitude=case when s.expires_at<=now() then null else s.latitude end,
    longitude=case when s.expires_at<=now() then null else s.longitude end,
    accuracy_meters=case when s.expires_at<=now() then null else s.accuracy_meters end,
    last_shared_at=case when s.expires_at<=now() then null else s.last_shared_at end,
    stopped_at=case when s.expires_at<=now() then coalesce(s.stopped_at,s.expires_at) else s.stopped_at end,
    initial_location_session_id=case when s.initial_expires_at<=now() then null else s.initial_location_session_id end,
    initial_update_id=case when s.initial_expires_at<=now() then null else s.initial_update_id end,
    initial_sequence=case when s.initial_expires_at<=now() then null else s.initial_sequence end,
    initial_latitude=case when s.initial_expires_at<=now() then null else s.initial_latitude end,
    initial_longitude=case when s.initial_expires_at<=now() then null else s.initial_longitude end,
    initial_accuracy_meters=case when s.initial_expires_at<=now() then null else s.initial_accuracy_meters end,
    initial_device_captured_at=case when s.initial_expires_at<=now() then null else s.initial_device_captured_at end,
    initial_received_at=case when s.initial_expires_at<=now() then null else s.initial_received_at end,
    initial_expires_at=case when s.initial_expires_at<=now() then null else s.initial_expires_at end,
    initial_source=case when s.initial_expires_at<=now() then null else s.initial_source end
  from expired e where s.location_token_hash=e.location_token_hash;
  get diagnostics v_count=row_count;

  with expired_scan as (
    select c.id from qralalay.assistance_cases c
    where c.location_captured_at<=now()-interval '30 minutes'
      and (c.latitude is not null or c.longitude is not null or c.accuracy_meters is not null)
    order by c.location_captured_at for update skip locked limit greatest(0,p_limit-v_count)
  )
  update qralalay.assistance_cases c set latitude=null,longitude=null,accuracy_meters=null,location_captured_at=null
  from expired_scan e where c.id=e.id;
  get diagnostics v_scan_count=row_count;
  v_count:=v_count+v_scan_count;

  delete from qralalay.case_location_update_receipts r
  where r.location_session_id in (
    select due.location_session_id from qralalay.case_location_update_receipts due
    where due.expires_at<=now() order by due.expires_at limit p_limit
  );

  with due as (
    select h.record_id from qralalay.case_location_history_points h
    where h.retention_expires_at<=now()
      and (h.preservation_hold_until is null or h.preservation_hold_until<=now())
    order by h.retention_expires_at,h.record_id limit p_limit
  ), deleted as (
    delete from qralalay.case_location_history_points h using due d
    where h.record_id=d.record_id
    returning h.request_session_id,h.case_id,h.barangay_id
  )
  insert into qralalay.audit_logs(barangay_id,actor_id,action,target_type,target_id,result,correlation_id)
  select distinct d.barangay_id,null::uuid,'public_location.history_points_expired','assistance_case',d.case_id,
    'erased',d.request_session_id from deleted d;

  for v_snapshot in
    select h.* from qralalay.case_historical_locations h
    where h.retention_expires_at<=now() and (h.preservation_hold_until is null or h.preservation_hold_until<=now())
    order by h.retention_expires_at for update skip locked limit p_limit
  loop
    -- Retain the existing latest-snapshot cleanup path alongside the new
    -- chronological records. Its audit record contains no coordinates.
    insert into qralalay.audit_logs(barangay_id,actor_id,action,target_type,target_id,result,correlation_id)
      values(v_snapshot.barangay_id,null,'public_location.history_expired','assistance_case',v_snapshot.case_id,
        'erased',v_snapshot.request_session_id);
    delete from qralalay.case_historical_locations h where h.request_session_id=v_snapshot.request_session_id;
  end loop;
  return v_count;
end;
$function$;
revoke all on function public.cleanup_expired_location_shares(integer) from public,anon,authenticated;
grant execute on function public.cleanup_expired_location_shares(integer) to service_role;

-- Location evidence is returned only to same-barangay officials, assigned
-- responders, and verified linked guardians. Every read is audited without
-- adding coordinates to the audit record.
create or replace function public.list_case_location_history(p_case_id uuid)
returns table(
  record_id uuid,
  update_id uuid,
  request_session_id uuid,
  location_session_id uuid,
  requester_number integer,
  active_request_count integer,
  record_type text,
  sequence bigint,
  latitude double precision,
  longitude double precision,
  accuracy_meters double precision,
  device_captured_at timestamptz,
  server_received_at timestamptz,
  source text,
  location_description text,
  record_state text,
  policy_version text,
  retention_expires_at timestamptz
)
language plpgsql security definer set search_path = ''
as $function$
declare
  v_actor record;
  v_case qralalay.assistance_cases%rowtype;
begin
  select * into v_actor from qralalay.current_profile();
  select * into v_case from qralalay.assistance_cases c where c.id=p_case_id;
  if not found or v_actor.profile_id is null
     or v_actor.role not in ('official','responder','guardian')
     or v_actor.barangay_id is distinct from v_case.barangay_id
     or not qralalay.can_view_case(p_case_id) then
    raise exception using errcode='42501',message='Not authorized for this case';
  end if;
  if not exists(select 1 from qralalay.audit_logs a where a.actor_id=v_actor.profile_id
      and a.action='assistance_case.location_history_viewed' and a.target_id=p_case_id
      and a.created_at>now()-interval '5 minutes') then
    insert into qralalay.audit_logs(barangay_id,actor_id,action,target_type,target_id,result)
      values(v_case.barangay_id,v_actor.profile_id,'assistance_case.location_history_viewed',
        'assistance_case',p_case_id,'success');
  end if;

  return query
  with request_rows as (
    select r.*,row_number() over(order by r.created_at,r.idempotency_key)::integer as requester_no,
      count(*) filter(where r.cancelled_at is null and v_case.status<>'closed') over()::integer as active_total,
      s.location_session_id,s.started_at,s.stopped_at,s.expires_at,s.latitude as latest_latitude,
      s.longitude as latest_longitude,s.accuracy_meters as latest_accuracy,s.last_shared_at,
      s.last_update_id,s.last_sequence,s.initial_update_id,s.initial_location_session_id,s.initial_sequence,s.initial_latitude,
      s.initial_longitude,s.initial_accuracy_meters,s.initial_device_captured_at,s.initial_received_at,
      s.initial_expires_at,s.initial_source,s.retention_consent_at,s.retention_withdrawn_at
    from qralalay.case_request_credentials r
    left join qralalay.case_location_shares s on s.idempotency_key=r.idempotency_key and s.case_id=r.case_id
    where r.case_id=p_case_id and r.cancelled_at is null
  ), evidence as (
    select h.record_id,h.update_id,h.request_session_id,h.location_session_id,rr.requester_no,
      rr.active_total,h.record_type,h.sequence,h.latitude,h.longitude,h.accuracy_meters,
      h.device_captured_at,h.server_received_at,h.source,h.location_description,
      case when h.record_type='initial' then 'initial'
        when rr.location_session_id=h.location_session_id and rr.last_update_id=h.update_id
          and rr.stopped_at is null and rr.expires_at>now() and v_case.status<>'closed'
          and h.server_received_at>now()-interval '2 minutes' then 'live'
        when rr.location_session_id=h.location_session_id and rr.last_update_id=h.update_id
          and rr.stopped_at is null and rr.expires_at>now() and v_case.status<>'closed' then 'stale'
        when rr.location_session_id=h.location_session_id and rr.last_update_id=h.update_id
          and rr.stopped_at is not null and rr.retention_withdrawn_at is null then 'last_known'
        else 'historical' end::text as record_state,
      h.policy_version,h.retention_expires_at,h.server_received_at as sort_time
    from qralalay.case_location_history_points h
    join request_rows rr on rr.idempotency_key=h.request_session_id and rr.case_id=h.case_id
    where (h.retention_expires_at>now() or h.preservation_hold_until>now())
      and rr.retention_withdrawn_at is null

    union all

    select null::uuid,rr.initial_update_id,rr.idempotency_key,rr.initial_location_session_id,rr.requester_no,
      rr.active_total,'initial'::text,rr.initial_sequence,rr.initial_latitude,rr.initial_longitude,
      rr.initial_accuracy_meters,rr.initial_device_captured_at,rr.initial_received_at,
      coalesce(rr.initial_source,'requester_reported_gps'),rr.location_description,'initial'::text,
      null::text,rr.initial_expires_at,rr.initial_received_at
    from request_rows rr
    where v_case.status<>'closed' and rr.initial_update_id is not null
      and rr.initial_expires_at>now() and rr.retention_withdrawn_at is null
      and not exists(select 1 from qralalay.case_location_history_points h
        where h.location_session_id=rr.location_session_id and h.update_id=rr.initial_update_id
          and (h.retention_expires_at>now() or h.preservation_hold_until>now()))

    union all

    select null::uuid,rr.last_update_id,rr.idempotency_key,rr.location_session_id,rr.requester_no,
      rr.active_total,'latest'::text,rr.last_sequence,rr.latest_latitude,rr.latest_longitude,
      rr.latest_accuracy,receipt.device_captured_at,rr.last_shared_at,
      case when rr.last_update_id is null then 'legacy_current_latest' else 'requester_reported_gps' end,
      rr.location_description,
      case when rr.stopped_at is not null and rr.retention_withdrawn_at is null then 'last_known'
        when rr.last_shared_at>now()-interval '2 minutes' then 'live' else 'stale' end::text,
      null::text,rr.expires_at,rr.last_shared_at
    from request_rows rr
    left join qralalay.case_location_update_receipts receipt
      on receipt.location_session_id=rr.location_session_id and receipt.update_id=rr.last_update_id
    where v_case.status<>'closed' and rr.retention_withdrawn_at is null
      and rr.latest_latitude is not null and rr.latest_longitude is not null
      and rr.last_shared_at is not null and rr.expires_at>now()
      and (rr.stopped_at is null or rr.retention_consent_at is not null)
      and not exists(select 1 from qralalay.case_location_history_points h
        where h.location_session_id=rr.location_session_id and h.update_id=rr.last_update_id
          and (h.retention_expires_at>now() or h.preservation_hold_until>now()))

    union all

    select null::uuid,null::uuid,rr.idempotency_key,null::uuid,rr.requester_no,rr.active_total,
      'legacy_snapshot'::text,1::bigint,h.latitude,h.longitude,h.accuracy_meters,h.last_shared_at,
      h.last_shared_at,'legacy_current_latest'::text,h.location_description,'historical'::text,
      h.policy_version,h.retention_expires_at,h.last_shared_at
    from qralalay.case_historical_locations h
    join request_rows rr on rr.idempotency_key=h.request_session_id and rr.case_id=h.case_id
    where rr.retention_withdrawn_at is null
      and (h.retention_expires_at>now() or h.preservation_hold_until>now())
      and not exists(select 1 from qralalay.case_location_history_points hp
        where hp.request_session_id=h.request_session_id
          and (hp.retention_expires_at>now() or hp.preservation_hold_until>now()))
  )
  select e.record_id,e.update_id,e.request_session_id,e.location_session_id,e.requester_no,e.active_total,
    e.record_type,e.sequence,e.latitude,e.longitude,e.accuracy_meters,e.device_captured_at,
    e.server_received_at,e.source,e.location_description,e.record_state,e.policy_version,e.retention_expires_at
  from evidence e order by e.requester_no,e.sort_time,e.sequence,e.update_id;
end;
$function$;
revoke all on function public.list_case_location_history(uuid) from public,anon,service_role;
grant execute on function public.list_case_location_history(uuid) to authenticated;
comment on function public.list_case_location_history(uuid) is
  'Returns current per-request initial/latest coordinates and consented, unexpired chronological points only to a same-barangay official, assigned responder, or verified linked guardian; reads are audited.';

-- Withdrawal and request cancellation erase every precise point for that
-- request, while preserving only non-coordinate audit metadata.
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
      initial_update_id=null,initial_location_session_id=null,initial_sequence=null,initial_latitude=null,initial_longitude=null,
      initial_accuracy_meters=null,initial_device_captured_at=null,initial_received_at=null,
      initial_expires_at=null,initial_source=null,latitude=null,longitude=null,accuracy_meters=null,last_shared_at=null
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
drop trigger if exists case_request_history_points_cancelled on qralalay.case_request_credentials;
create trigger case_request_history_points_cancelled after update of cancelled_at on qralalay.case_request_credentials
  for each row execute function qralalay.erase_cancelled_case_location_history();

create or replace function qralalay.erase_withdrawn_case_location_history()
returns trigger language plpgsql security definer set search_path = ''
as $function$
declare v_deleted integer;
begin
  if old.retention_withdrawn_at is null and new.retention_withdrawn_at is not null then
    delete from qralalay.case_location_history_points h where h.request_session_id=new.idempotency_key;
    get diagnostics v_deleted=row_count;
    delete from qralalay.case_location_update_receipts r where r.request_session_id=new.idempotency_key;
    update qralalay.case_location_shares s set
      initial_update_id=null,initial_location_session_id=null,initial_sequence=null,initial_latitude=null,initial_longitude=null,
      initial_accuracy_meters=null,initial_device_captured_at=null,initial_received_at=null,
      initial_expires_at=null,initial_source=null
    where s.idempotency_key=new.idempotency_key;
    if v_deleted>0 then
      insert into qralalay.audit_logs(barangay_id,actor_id,action,target_type,target_id,result,correlation_id)
      select c.barangay_id,null,'public_location.history_points_erased_withdrawal','assistance_case',c.id,
        'erased',new.idempotency_key from qralalay.assistance_cases c where c.id=new.case_id;
    end if;
  end if;
  return new;
end;
$function$;
revoke all on function qralalay.erase_withdrawn_case_location_history() from public,anon,authenticated,service_role;
drop trigger if exists case_location_history_points_withdrawn on qralalay.case_location_shares;
create trigger case_location_history_points_withdrawn after update of retention_withdrawn_at on qralalay.case_location_shares
  for each row execute function qralalay.erase_withdrawn_case_location_history();

-- Official case closure ends any active location session immediately. The
-- pre-existing stop trigger can archive its permitted latest snapshot first;
-- this action then clears all live/temporary coordinates.
create or replace function qralalay.stop_case_location_shares_on_close()
returns trigger language plpgsql security definer set search_path = ''
as $function$
declare v_stopped integer;
begin
  if new.status='closed' and old.status is distinct from 'closed' then
    update qralalay.case_location_shares s set stopped_at=coalesce(s.stopped_at,now()),
      latitude=null,longitude=null,accuracy_meters=null,last_shared_at=null,
      initial_update_id=null,initial_location_session_id=null,initial_sequence=null,initial_latitude=null,initial_longitude=null,
      initial_accuracy_meters=null,initial_device_captured_at=null,initial_received_at=null,
      initial_expires_at=null,initial_source=null
    where s.case_id=new.id
      and (s.stopped_at is null or s.latitude is not null or s.initial_latitude is not null);
    get diagnostics v_stopped=row_count;
    if v_stopped>0 then
      insert into qralalay.audit_logs(barangay_id,actor_id,action,target_type,target_id,result)
      values(new.barangay_id,new.closed_by,'public_location.case_closed_stopped','assistance_case',new.id,'success');
    end if;
  end if;
  return new;
end;
$function$;
revoke all on function qralalay.stop_case_location_shares_on_close() from public,anon,authenticated,service_role;
drop trigger if exists assistance_case_stop_locations_on_close on qralalay.assistance_cases;
create trigger assistance_case_stop_locations_on_close after update of status on qralalay.assistance_cases
  for each row when (new.status='closed' and old.status is distinct from 'closed')
  execute function qralalay.stop_case_location_shares_on_close();

-- Preserve the existing preservation hold controls for both the old single
-- snapshot and each new chronological point. Return the number of records
-- affected, and audit only case metadata.
create or replace function public.set_case_location_preservation_hold(
  p_case_id uuid,p_hold_until timestamptz,p_reason text
)
returns integer language plpgsql security definer set search_path = ''
as $function$
declare v_actor record; v_case qralalay.assistance_cases%rowtype; v_count integer; v_records integer;
begin
  select * into v_actor from qralalay.current_profile();
  if not found or v_actor.role<>'official' then
    raise exception using errcode='42501',message='Active official profile required';
  end if;
  if length(trim(coalesce(p_reason,''))) not between 5 and 1000
     or p_hold_until<=now() or p_hold_until>now()+interval '365 days' then
    raise exception using errcode='22023',message='A reason and hold date within 365 days are required';
  end if;
  select * into v_case from qralalay.assistance_cases c
    where c.id=p_case_id and c.barangay_id=v_actor.barangay_id;
  if not found then raise exception using errcode='42501',message='Not authorized for this case'; end if;
  update qralalay.case_historical_locations h set preservation_hold_until=p_hold_until,
    preservation_hold_reason=trim(p_reason),updated_at=now()
  where h.case_id=p_case_id and h.retention_expires_at<=p_hold_until;
  get diagnostics v_count=row_count;
  update qralalay.case_location_history_points h set preservation_hold_until=p_hold_until,
    preservation_hold_reason=trim(p_reason)
  where h.case_id=p_case_id and h.retention_expires_at<=p_hold_until;
  get diagnostics v_records=row_count;
  v_count:=v_count+v_records;
  if v_count>0 then
    insert into qralalay.audit_logs(barangay_id,actor_id,action,target_type,target_id,result)
      values(v_case.barangay_id,v_actor.profile_id,'assistance_case.location_preservation_hold_set',
        'assistance_case',p_case_id,'success');
  end if;
  return v_count;
end;
$function$;
revoke all on function public.set_case_location_preservation_hold(uuid,timestamptz,text) from public,anon,service_role;
grant execute on function public.set_case_location_preservation_hold(uuid,timestamptz,text) to authenticated;

create or replace function public.clear_case_location_preservation_hold(p_case_id uuid,p_reason text)
returns integer language plpgsql security definer set search_path = ''
as $function$
declare v_actor record; v_case qralalay.assistance_cases%rowtype; v_count integer; v_records integer;
begin
  select * into v_actor from qralalay.current_profile();
  if not found or v_actor.role<>'official' then
    raise exception using errcode='42501',message='Active official profile required';
  end if;
  if length(trim(coalesce(p_reason,''))) not between 5 and 1000 then
    raise exception using errcode='22023',message='A reason is required';
  end if;
  select * into v_case from qralalay.assistance_cases c
    where c.id=p_case_id and c.barangay_id=v_actor.barangay_id;
  if not found then raise exception using errcode='42501',message='Not authorized for this case'; end if;
  update qralalay.case_historical_locations h set preservation_hold_until=null,
    preservation_hold_reason=null,updated_at=now()
  where h.case_id=p_case_id and h.preservation_hold_until is not null;
  get diagnostics v_count=row_count;
  update qralalay.case_location_history_points h set preservation_hold_until=null,
    preservation_hold_reason=null
  where h.case_id=p_case_id and h.preservation_hold_until is not null;
  get diagnostics v_records=row_count;
  v_count:=v_count+v_records;
  if v_count>0 then
    insert into qralalay.audit_logs(barangay_id,actor_id,action,target_type,target_id,result)
      values(v_case.barangay_id,v_actor.profile_id,'assistance_case.location_preservation_hold_cleared',
        'assistance_case',p_case_id,'success');
  end if;
  return v_count;
end;
$function$;
revoke all on function public.clear_case_location_preservation_hold(uuid,text) from public,anon,service_role;
grant execute on function public.clear_case_location_preservation_hold(uuid,text) to authenticated;

comment on column qralalay.case_location_shares.initial_latitude is
  'First requester-reported GPS point, held only until initial_expires_at unless separately retained by explicit policy consent.';
comment on column qralalay.case_location_shares.location_session_id is
  'Random per live-share generation; rotates on explicit renewal and contains no capability.';

commit;
