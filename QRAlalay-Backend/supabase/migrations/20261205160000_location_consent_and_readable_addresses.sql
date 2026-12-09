begin;

-- Readable estimates are protected with the corresponding coordinates and
-- expire through the same existing location cleanup paths.
alter table qralalay.case_location_shares
  add column initial_estimated_address text check (initial_estimated_address is null or length(initial_estimated_address) <= 500),
  add column last_estimated_address text check (last_estimated_address is null or length(last_estimated_address) <= 500),
  add column live_consent_at timestamptz,
  add column live_consent_policy_version text;
alter table qralalay.case_location_history_points
  add column estimated_address text check (estimated_address is null or length(estimated_address) <= 500);
alter table qralalay.case_historical_locations
  add column estimated_address text check (estimated_address is null or length(estimated_address) <= 500);

comment on column qralalay.case_location_shares.initial_estimated_address is 'Device-resolved estimate paired with the initial point; cleared with that temporary point.';
comment on column qralalay.case_location_shares.last_estimated_address is 'Device-resolved estimate paired with the latest accepted point; cleared with that temporary point.';
comment on column qralalay.case_location_history_points.estimated_address is 'Estimated address paired with this policy-consented point; follows its bounded expiry and authorization.';
comment on column qralalay.case_historical_locations.estimated_address is 'Estimated address paired with the policy-consented latest snapshot; follows its bounded expiry and authorization.';

-- Append-only consent decisions. Pre-request rows contain no coordinates,
-- expire after 24 hours, and are linked to a case only by the matching request.
create table qralalay.case_location_consent_events (
  event_id uuid primary key,
  request_session_id uuid not null,
  case_id uuid references qralalay.assistance_cases(id),
  qr_card_id uuid not null references qralalay.qr_cards(id),
  resident_id uuid not null references qralalay.residents(id),
  barangay_id uuid not null,
  request_token_hash text not null check (request_token_hash ~ '^[0-9a-f]{64}$'),
  location_token_hash text not null check (location_token_hash ~ '^[0-9a-f]{64}$'),
  consent_type text not null check (consent_type in ('one_time_gps','live_location','temporary_last_known','historical_retention')),
  granted boolean not null,
  policy_version text not null check (policy_version ~ '^[A-Za-z0-9._-]{1,80}$'),
  decided_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz,
  created_at timestamptz not null default clock_timestamp(),
  foreign key (case_id,barangay_id) references qralalay.assistance_cases(id,barangay_id),
  check ((case_id is null) = (expires_at is not null))
);
create index case_location_consent_session_idx on qralalay.case_location_consent_events(request_session_id,consent_type,decided_at desc);
create index case_location_consent_orphan_expiry_idx on qralalay.case_location_consent_events(expires_at) where case_id is null;
alter table qralalay.case_location_consent_events enable row level security;
revoke all on qralalay.case_location_consent_events from public,anon,authenticated,service_role;
comment on table qralalay.case_location_consent_events is 'Capability-scoped consent history; no direct client access, no raw capabilities, and pre-request events expire.';

-- The existing five-minute cleanup job also purges unlinked, expired consent
-- events. Consent linked to a case remains as the non-coordinate audit record.
create or replace function public.cleanup_expired_location_consent_events(p_limit integer default 500)
returns integer language plpgsql security definer set search_path = '' as $function$
declare
  v_deleted integer;
begin
  if p_limit is null or p_limit not between 1 and 2000 then
    raise exception using errcode='22023',message='Invalid cleanup batch size';
  end if;
  with due as (
    select e.event_id from qralalay.case_location_consent_events e
    where e.case_id is null and e.expires_at<=clock_timestamp()
    order by e.expires_at,e.event_id for update skip locked limit p_limit
  )
  delete from qralalay.case_location_consent_events e using due d where e.event_id=d.event_id;
  get diagnostics v_deleted=row_count;
  return v_deleted;
end;
$function$;
revoke all on function public.cleanup_expired_location_consent_events(integer) from public,anon,authenticated,service_role;
grant execute on function public.cleanup_expired_location_consent_events(integer) to postgres;
comment on function public.cleanup_expired_location_consent_events(integer) is
  'Deletes expired pre-request consent rows in bounded batches; consent linked to cases remains as an audit record.';

do $schedule$
declare
  v_job record;
  v_job_count integer;
  v_command text;
begin
  select count(*) into v_job_count from cron.job j
    where j.jobname='qralalay-location-cleanup' and j.username=current_user;
  if v_job_count<>1 then
    raise exception 'Expected exactly one existing qralalay-location-cleanup job owned by the migration role';
  end if;
  select * into v_job from cron.job j
    where j.jobname='qralalay-location-cleanup' and j.username=current_user;
  if not v_job.active or v_job.schedule<>'*/5 * * * *'
     or position('public.cleanup_expired_location_shares(500);' in v_job.command)=0
     or position('cron.job_run_details' in v_job.command)=0 then
    raise exception 'Existing qralalay-location-cleanup job has an unexpected schedule or command';
  end if;
  if position('public.cleanup_expired_location_consent_events(500);' in v_job.command)>0 then
    raise exception 'Location consent cleanup is already present in the existing job';
  end if;
  v_command:=replace(v_job.command,
    '  PERFORM public.cleanup_expired_location_shares(500);',
    '  PERFORM public.cleanup_expired_location_shares(500);'||E'\n  PERFORM public.cleanup_expired_location_consent_events(500);');
  if v_command=v_job.command then
    raise exception 'Could not safely extend the existing location cleanup job';
  end if;
  perform cron.schedule(v_job.jobname,v_job.schedule,v_command);
end
$schedule$;

-- An address must never survive replacement or erasure of its coordinate.
create or replace function qralalay.clear_unpaired_location_addresses()
returns trigger language plpgsql security definer set search_path = '' as $function$
begin
  if new.initial_latitude is null or new.initial_longitude is null
     or new.initial_latitude is distinct from old.initial_latitude
     or new.initial_longitude is distinct from old.initial_longitude then
    new.initial_estimated_address := null;
  end if;
  if new.latitude is null or new.longitude is null
     or new.latitude is distinct from old.latitude or new.longitude is distinct from old.longitude then
    new.last_estimated_address := null;
  end if;
  return new;
end;
$function$;
revoke all on function qralalay.clear_unpaired_location_addresses() from public,anon,authenticated,service_role;
create trigger case_location_clear_unpaired_addresses
  before update of initial_latitude,initial_longitude,latitude,longitude on qralalay.case_location_shares
  for each row execute function qralalay.clear_unpaired_location_addresses();

create or replace function qralalay.attach_snapshot_estimated_address()
returns trigger language plpgsql security definer set search_path = '' as $function$
begin
  if new.estimated_address is null then
    select s.last_estimated_address into new.estimated_address
    from qralalay.case_location_shares s
    where s.idempotency_key=new.request_session_id and s.case_id=new.case_id;
  end if;
  return new;
end;
$function$;
revoke all on function qralalay.attach_snapshot_estimated_address() from public,anon,authenticated,service_role;
create trigger case_historical_location_address before insert on qralalay.case_historical_locations
  for each row execute function qralalay.attach_snapshot_estimated_address();

-- Record an explicit choice before GPS capture. The QR, request session and
-- capability hashes are validated together; only hashes are persisted.
create or replace function public.record_public_location_consent_decision(
  p_qr_token_hash text,p_request_session_id uuid,p_request_token_hash text,p_location_token_hash text,
  p_event_id uuid,p_consent_type text,p_granted boolean,p_policy_version text
)
returns jsonb language plpgsql security definer set search_path = '' as $function$
declare
  v_card qralalay.qr_cards%rowtype;
  v_resident qralalay.residents%rowtype;
  v_request qralalay.case_request_credentials%rowtype;
  v_policy qralalay.location_retention_policy%rowtype;
  v_existing qralalay.case_location_consent_events%rowtype;
  v_case_id uuid;
  v_now timestamptz := clock_timestamp();
begin
  if p_qr_token_hash is null or p_qr_token_hash !~ '^[0-9a-f]{64}$'
     or p_request_token_hash is null or p_request_token_hash !~ '^[0-9a-f]{64}$'
     or p_location_token_hash is null or p_location_token_hash !~ '^[0-9a-f]{64}$'
     or p_request_session_id is null or p_event_id is null or p_granted is null
     or p_consent_type not in ('one_time_gps','live_location','temporary_last_known','historical_retention')
     or p_policy_version is null or p_policy_version !~ '^[A-Za-z0-9._-]{1,80}$' then
    raise exception using errcode='22023',message='Invalid location consent decision';
  end if;
  select qc.* into v_card from qralalay.qr_cards qc where qc.token_hash=p_qr_token_hash and qc.status='active';
  if not found then raise exception using errcode='P0002',message='QR code is not active'; end if;
  select r.* into v_resident from qralalay.residents r
    where r.id=v_card.resident_id and r.barangay_id=v_card.barangay_id and r.registration_status='active';
  if not found then raise exception using errcode='P0002',message='QR code is not active'; end if;
  if p_consent_type='historical_retention' and p_granted then
    select * into v_policy from qralalay.location_retention_policy p where p.singleton;
    if not found or v_policy.status<>'enabled' or v_policy.policy_version is distinct from p_policy_version then
      return jsonb_build_object('recorded',false,'reason','policy_unavailable');
    end if;
  end if;
  -- Serialize pre-request consent writes with request creation. Otherwise a
  -- racing consent can miss the request's linking pass and remain unlinked.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_request_session_id::text,0));
  select * into v_request from qralalay.case_request_credentials r where r.idempotency_key=p_request_session_id for update;
  if found then
    if v_request.request_token_hash is distinct from p_request_token_hash or v_request.location_token_hash is distinct from p_location_token_hash then
      raise exception using errcode='42501',message='Location consent session does not match';
    end if;
    select c.id into v_case_id from qralalay.assistance_cases c
      where c.id=v_request.case_id and c.resident_id=v_resident.id
        and c.barangay_id=v_card.barangay_id and c.qr_card_id=v_card.id;
    if not found then raise exception using errcode='42501',message='Location consent QR does not match the request'; end if;
  else
    delete from qralalay.case_location_consent_events e where e.case_id is null and e.expires_at<=v_now;
  end if;
  select * into v_existing from qralalay.case_location_consent_events e where e.event_id=p_event_id;
  if found then
    if v_existing.request_session_id is distinct from p_request_session_id
       or v_existing.request_token_hash is distinct from p_request_token_hash
       or v_existing.location_token_hash is distinct from p_location_token_hash
       or v_existing.qr_card_id is distinct from v_card.id or v_existing.resident_id is distinct from v_resident.id
       or v_existing.consent_type is distinct from p_consent_type or v_existing.granted is distinct from p_granted
       or v_existing.policy_version is distinct from p_policy_version then
      raise exception using errcode='22023',message='Consent event identifier was reused';
    end if;
    return jsonb_build_object('recorded',true,'granted',v_existing.granted,'decidedAt',v_existing.decided_at);
  end if;
  insert into qralalay.case_location_consent_events(
    event_id,request_session_id,case_id,qr_card_id,resident_id,barangay_id,request_token_hash,
    location_token_hash,consent_type,granted,policy_version,decided_at,expires_at
  ) values (p_event_id,p_request_session_id,v_case_id,v_card.id,v_resident.id,v_card.barangay_id,
    p_request_token_hash,p_location_token_hash,p_consent_type,p_granted,p_policy_version,v_now,
    case when v_case_id is null then v_now+interval '24 hours' else null end);
  if v_case_id is not null then
    insert into qralalay.audit_logs(barangay_id,actor_id,action,target_type,target_id,result,correlation_id)
    values(v_card.barangay_id,null,'public_location.consent_decision_recorded','assistance_case',v_case_id,
      p_consent_type||case when p_granted then ':granted' else ':declined' end,p_request_session_id);
  end if;
  return jsonb_build_object('recorded',true,'granted',p_granted,'decidedAt',v_now);
end;
$function$;
revoke all on function public.record_public_location_consent_decision(text,uuid,text,text,uuid,text,boolean,text) from public,anon,authenticated;
grant execute on function public.record_public_location_consent_decision(text,uuid,text,text,uuid,text,boolean,text) to service_role;

-- Capability-scoped decisions after request creation, including optional
-- live-sharing and last-known choices.
create or replace function public.record_public_location_share_consent(
  p_location_token_hash text,p_event_id uuid,p_consent_type text,p_granted boolean,p_policy_version text
)
returns jsonb language plpgsql security definer set search_path = '' as $function$
declare
  v_share qralalay.case_location_shares%rowtype;
  v_request qralalay.case_request_credentials%rowtype;
  v_case qralalay.assistance_cases%rowtype;
  v_policy qralalay.location_retention_policy%rowtype;
  v_existing qralalay.case_location_consent_events%rowtype;
  v_now timestamptz := clock_timestamp();
begin
  if p_location_token_hash is null or p_location_token_hash !~ '^[0-9a-f]{64}$'
     or p_event_id is null or p_consent_type not in ('live_location','temporary_last_known','historical_retention')
     or p_granted is null or p_policy_version is null or p_policy_version !~ '^[A-Za-z0-9._-]{1,80}$' then
    raise exception using errcode='22023',message='Invalid location consent decision';
  end if;
  select * into v_share from qralalay.case_location_shares s where s.location_token_hash=p_location_token_hash for update;
  if not found then raise exception using errcode='P0002',message='Location session is not available'; end if;
  select * into v_request from qralalay.case_request_credentials r where r.idempotency_key=v_share.idempotency_key for update;
  select * into v_case from qralalay.assistance_cases c where c.id=v_share.case_id for update;
  if not found or v_request.cancelled_at is not null or v_case.status='closed' then
    return jsonb_build_object('recorded',false,'reason','request_inactive');
  end if;
  if p_consent_type='historical_retention' and p_granted then
    select * into v_policy from qralalay.location_retention_policy p where p.singleton;
    if not found or v_policy.status<>'enabled' or v_policy.policy_version is distinct from p_policy_version then
      return jsonb_build_object('recorded',false,'reason','policy_unavailable');
    end if;
  end if;
  insert into qralalay.case_location_consent_events(
    event_id,request_session_id,case_id,qr_card_id,resident_id,barangay_id,request_token_hash,
    location_token_hash,consent_type,granted,policy_version,decided_at,expires_at
  ) values(p_event_id,v_request.idempotency_key,v_case.id,v_case.qr_card_id,v_case.resident_id,
    v_case.barangay_id,v_request.request_token_hash,p_location_token_hash,p_consent_type,p_granted,
    p_policy_version,v_now,null) on conflict(event_id) do nothing;
  if not found then
    select * into v_existing from qralalay.case_location_consent_events e where e.event_id=p_event_id;
    if not found or v_existing.request_session_id is distinct from v_request.idempotency_key
       or v_existing.location_token_hash is distinct from p_location_token_hash
       or v_existing.consent_type is distinct from p_consent_type or v_existing.granted is distinct from p_granted
       or v_existing.policy_version is distinct from p_policy_version then
      raise exception using errcode='22023',message='Consent event identifier was reused';
    end if;
    return jsonb_build_object('recorded',true,'granted',p_granted,'decidedAt',v_existing.decided_at,'duplicate',true);
  end if;
  insert into qralalay.audit_logs(barangay_id,actor_id,action,target_type,target_id,result,correlation_id)
    values(v_case.barangay_id,null,'public_location.consent_decision_recorded','assistance_case',v_case.id,
      p_consent_type||case when p_granted then ':granted' else ':declined' end,v_request.idempotency_key);
  return jsonb_build_object('recorded',true,'granted',p_granted,'decidedAt',v_now);
end;
$function$;
revoke all on function public.record_public_location_share_consent(text,uuid,text,boolean,text) from public,anon,authenticated;
grant execute on function public.record_public_location_share_consent(text,uuid,text,boolean,text) to service_role;

-- Initial coordinates reach the established request transaction only if the
-- most recent recorded one-time GPS choice was granted for this exact QR and
-- capability pair. Without consent, the assistance request still succeeds.
create or replace function public.create_public_assistance_request_with_consent(
  p_token_hash text,p_idempotency_key uuid,p_request_token_hash text,p_location_token_hash text,
  p_payload_hash text,p_public_note text default null,p_latitude double precision default null,
  p_longitude double precision default null,p_accuracy_meters double precision default null,
  p_location_description text default null,p_device_captured_at timestamptz default null,
  p_initial_estimated_address text default null
)
returns table(case_id uuid,case_status text,joined_existing boolean,cancellable_until timestamptz,
  history_retention_consented boolean)
language plpgsql security definer set search_path = '' as $function$
declare
  v_card qralalay.qr_cards%rowtype;
  v_request qralalay.case_request_credentials%rowtype;
  v_result record;
  v_granted boolean := false;
  v_event record;
  v_history_granted boolean;
  v_history_policy_version text;
  v_history_applied boolean := false;
  v_address text := nullif(trim(p_initial_estimated_address),'');
begin
  if p_initial_estimated_address is not null and length(p_initial_estimated_address)>500 then
    raise exception using errcode='22023',message='Invalid estimated address';
  end if;
  -- Read consent and create the request under the same lock used by consent
  -- recording so accepted GPS and its decision cannot race each other.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_idempotency_key::text,0));
  select * into v_card from qralalay.qr_cards qc where qc.token_hash=p_token_hash and qc.status='active';
  if not found then raise exception using errcode='P0002',message='QR code is not active'; end if;
  select coalesce((select e.granted from qralalay.case_location_consent_events e
    where e.request_session_id=p_idempotency_key and e.request_token_hash=p_request_token_hash
      and e.location_token_hash=p_location_token_hash and e.qr_card_id=v_card.id
      and e.resident_id=v_card.resident_id and e.barangay_id=v_card.barangay_id
      and e.consent_type='one_time_gps'
      and (e.case_id is null or e.case_id=(select r.case_id from qralalay.case_request_credentials r where r.idempotency_key=p_idempotency_key))
      and (e.expires_at is null or e.expires_at>clock_timestamp())
    order by e.decided_at desc,e.event_id desc limit 1),false) into v_granted;

  select * into v_result from public.create_public_assistance_request_with_location(
    p_token_hash,p_idempotency_key,p_request_token_hash,p_location_token_hash,p_payload_hash,
    p_public_note,case when v_granted then p_latitude else null end,
    case when v_granted then p_longitude else null end,
    case when v_granted then p_accuracy_meters else null end,p_location_description,
    case when v_granted then p_device_captured_at else null end
  );
  select * into v_request from qralalay.case_request_credentials r where r.idempotency_key=p_idempotency_key;
  if not found then raise exception using errcode='P0002',message='Assistance request was not created'; end if;

  for v_event in
    update qralalay.case_location_consent_events e set case_id=v_request.case_id,expires_at=null
    where e.request_session_id=p_idempotency_key and e.case_id is null
      and e.request_token_hash=p_request_token_hash and e.location_token_hash=p_location_token_hash
      and e.qr_card_id=v_card.id and e.resident_id=v_card.resident_id and e.barangay_id=v_card.barangay_id
      and (e.expires_at is null or e.expires_at>clock_timestamp())
    returning e.consent_type,e.granted,e.event_id
  loop
    insert into qralalay.audit_logs(barangay_id,actor_id,action,target_type,target_id,result,correlation_id)
      values(v_card.barangay_id,null,'public_location.consent_decision_recorded','assistance_case',v_request.case_id,
        v_event.consent_type||case when v_event.granted then ':granted' else ':declined' end,p_idempotency_key);
  end loop;
  select e.granted,e.policy_version into v_history_granted,v_history_policy_version
    from qralalay.case_location_consent_events e
    where e.request_session_id=p_idempotency_key and e.case_id=v_request.case_id
      and e.request_token_hash=p_request_token_hash and e.location_token_hash=p_location_token_hash
      and e.qr_card_id=v_card.id and e.resident_id=v_card.resident_id
      and e.barangay_id=v_card.barangay_id and e.consent_type='historical_retention'
    order by e.decided_at desc,e.event_id desc limit 1;
  if coalesce(v_history_granted,false) then
    v_history_applied:=public.record_public_location_history_consent(
      p_location_token_hash,v_history_policy_version);
  end if;
  if v_granted and v_address is not null then
    perform public.record_public_location_address(p_location_token_hash,null,v_address);
  end if;
  return query select v_result.case_id,v_result.case_status,v_result.joined_existing,
    v_result.cancellable_until,v_history_applied;
end;
$function$;
revoke all on function public.create_public_assistance_request_with_consent(
  text,uuid,text,text,text,text,double precision,double precision,double precision,text,timestamptz,text
) from public,anon,authenticated;
grant execute on function public.create_public_assistance_request_with_consent(
  text,uuid,text,text,text,text,double precision,double precision,double precision,text,timestamptz,text
) to service_role;
comment on function public.create_public_assistance_request_with_consent(
  text,uuid,text,text,text,text,double precision,double precision,double precision,text,timestamptz,text
) is 'Preserves existing request rules but stores an initial GPS point only after a matching explicit consent event.';

create or replace function public.start_public_location_share_with_consent(p_location_token_hash text)
returns boolean language plpgsql security definer set search_path = '' as $function$
declare
  v_share qralalay.case_location_shares%rowtype;
  v_event qralalay.case_location_consent_events%rowtype;
  v_started boolean;
begin
  select * into v_share from qralalay.case_location_shares s where s.location_token_hash=p_location_token_hash for update;
  if not found then return false; end if;
  select * into v_event from qralalay.case_location_consent_events e
    where e.request_session_id=v_share.idempotency_key and e.location_token_hash=p_location_token_hash
      and e.consent_type='live_location' order by e.decided_at desc,e.event_id desc limit 1;
  if not found or not v_event.granted then return false; end if;
  v_started:=public.start_public_location_share(p_location_token_hash);
  if v_started then
    update qralalay.case_location_shares set live_consent_at=v_event.decided_at,
      live_consent_policy_version=v_event.policy_version where location_token_hash=p_location_token_hash;
  end if;
  return v_started;
end;
$function$;
revoke all on function public.start_public_location_share_with_consent(text) from public,anon,authenticated;
grant execute on function public.start_public_location_share_with_consent(text) to service_role;

-- Attach a native estimated address only while the matching initial/update ID
-- remains eligible. A delayed geocoder response cannot replace a newer point.
create or replace function public.record_public_location_address(
  p_location_token_hash text,p_update_id uuid,p_estimated_address text
)
returns boolean language plpgsql security definer set search_path = '' as $function$
declare
  v_share qralalay.case_location_shares%rowtype;
  v_request qralalay.case_request_credentials%rowtype;
  v_temporary_updated integer := 0;
  v_history_updated integer := 0;
  v_address text := nullif(trim(p_estimated_address),'');
begin
  if p_location_token_hash is null or p_location_token_hash !~ '^[0-9a-f]{64}$'
     or v_address is null or length(v_address)>500 then
    raise exception using errcode='22023',message='Invalid estimated address';
  end if;
  select * into v_share from qralalay.case_location_shares s where s.location_token_hash=p_location_token_hash for update;
  if not found then return false; end if;
  select * into v_request from qralalay.case_request_credentials r where r.idempotency_key=v_share.idempotency_key for update;
  if not found then return false; end if;

  if p_update_id is null then
    update qralalay.case_location_shares s set initial_estimated_address=v_address
      where s.location_token_hash=p_location_token_hash and s.initial_update_id is not null
        and s.initial_latitude is not null and s.initial_expires_at>clock_timestamp()
        and s.retention_withdrawn_at is null and v_request.cancelled_at is null;
    get diagnostics v_temporary_updated=row_count;

    -- An asynchronous native geocoder may finish after the temporary point
    -- ended. Update only a still-eligible, explicitly retained matching row.
    update qralalay.case_location_history_points h set estimated_address=v_address
      where h.request_session_id=v_share.idempotency_key and h.case_id=v_share.case_id
        and h.record_type='initial'
        and (v_share.initial_location_session_id is null or h.location_session_id=v_share.initial_location_session_id)
        and (v_share.initial_update_id is null or h.update_id=v_share.initial_update_id)
        and (h.retention_expires_at>clock_timestamp() or h.preservation_hold_until>clock_timestamp())
        and v_share.history_consent_at is not null and v_share.history_consent_withdrawn_at is null
        and h.policy_version=v_share.history_policy_version;
    get diagnostics v_history_updated=row_count;
  else
    update qralalay.case_location_shares s set last_estimated_address=v_address
      where s.location_token_hash=p_location_token_hash and s.last_update_id=p_update_id
        and s.latitude is not null and s.longitude is not null and s.expires_at>clock_timestamp()
        and s.retention_withdrawn_at is null and v_request.cancelled_at is null;
    get diagnostics v_temporary_updated=row_count;

    update qralalay.case_location_history_points h set estimated_address=v_address
      where h.request_session_id=v_share.idempotency_key and h.location_session_id=v_share.location_session_id
        and h.case_id=v_share.case_id and h.update_id=p_update_id
        and (h.retention_expires_at>clock_timestamp() or h.preservation_hold_until>clock_timestamp())
        and v_share.history_consent_at is not null and v_share.history_consent_withdrawn_at is null
        and h.policy_version=v_share.history_policy_version;
    get diagnostics v_history_updated=row_count;

    if v_history_updated=1 and v_share.last_update_id=p_update_id then
      update qralalay.case_historical_locations h set estimated_address=v_address,updated_at=clock_timestamp()
        where h.request_session_id=v_share.idempotency_key and h.case_id=v_share.case_id
          and (h.retention_expires_at>clock_timestamp() or h.preservation_hold_until>clock_timestamp())
          and exists(select 1 from qralalay.case_location_history_points hp
            where hp.request_session_id=h.request_session_id and hp.case_id=h.case_id
              and hp.update_id=p_update_id and hp.policy_version=v_share.history_policy_version);
    end if;
  end if;
  return v_temporary_updated=1 or v_history_updated=1;
end;
$function$;
revoke all on function public.record_public_location_address(text,uuid,text) from public,anon,authenticated;
grant execute on function public.record_public_location_address(text,uuid,text) to service_role;

-- The established history RPC still enforces case/role/barangay access and
-- records the view audit. This additive RPC returns the stored estimate with
-- each already-authorized point.
create or replace function public.list_case_location_history_with_addresses(p_case_id uuid)
returns table(
  record_id uuid,update_id uuid,request_session_id uuid,location_session_id uuid,
  requester_number integer,active_request_count integer,record_type text,sequence bigint,
  latitude double precision,longitude double precision,accuracy_meters double precision,
  device_captured_at timestamptz,server_received_at timestamptz,source text,
  location_description text,record_state text,policy_version text,retention_expires_at timestamptz,
  estimated_address text
)
language plpgsql security definer set search_path = '' as $function$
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
  return query
  select h.record_id,h.update_id,h.request_session_id,h.location_session_id,
    h.requester_number,h.active_request_count,h.record_type,h.sequence,h.latitude,h.longitude,
    h.accuracy_meters,h.device_captured_at,h.server_received_at,h.source,h.location_description,
    h.record_state,h.policy_version,h.retention_expires_at,
    coalesce(hp.estimated_address,
      case when h.record_type='initial' then s.initial_estimated_address
        when h.record_type in ('latest','live_update','consent_baseline') and h.update_id=s.last_update_id
          then s.last_estimated_address else null end,
      snapshot.estimated_address)
  from public.list_case_location_history(p_case_id) h
  left join qralalay.case_location_shares s
    on s.idempotency_key=h.request_session_id and s.case_id=p_case_id
  left join qralalay.case_location_history_points hp
    on hp.request_session_id=h.request_session_id and hp.case_id=p_case_id
      and hp.location_session_id=h.location_session_id and hp.update_id=h.update_id
  left join qralalay.case_historical_locations snapshot
    on snapshot.request_session_id=h.request_session_id and snapshot.case_id=p_case_id
      and h.record_type='legacy_snapshot';
end;
$function$;
revoke all on function public.list_case_location_history_with_addresses(uuid) from public,anon,service_role;
grant execute on function public.list_case_location_history_with_addresses(uuid) to authenticated;
comment on function public.list_case_location_history_with_addresses(uuid) is
  'Returns stored estimated addresses only with the existing authorized and audited case location history.';

commit;
