begin;

-- Longer-term location history is disabled until both adviser and controller
-- approvals are recorded by an administrator. This migration does not backfill
-- existing location rows or change the existing 30-minute session expiry.
create table qralalay.location_retention_policy (
  singleton boolean primary key default true check (singleton),
  status text not null default 'pending_review'
    check (status in ('pending_review','approved','enabled','disabled')),
  policy_version text check (policy_version is null or policy_version ~ '^[A-Za-z0-9._-]{1,80}$'),
  retention_days integer check (retention_days between 1 and 3650),
  policy_reference text check (length(policy_reference) <= 200),
  adviser_approved_at timestamptz,
  controller_approved_at timestamptz,
  updated_at timestamptz not null default now(),
  check (status not in ('approved','enabled') or
    (nullif(trim(policy_version),'') is not null and retention_days is not null
      and nullif(trim(policy_reference),'') is not null
      and adviser_approved_at is not null and controller_approved_at is not null))
);
insert into qralalay.location_retention_policy(singleton,status)
values (true,'pending_review');
alter table qralalay.location_retention_policy enable row level security;
revoke all on qralalay.location_retention_policy from public,anon,authenticated,service_role;
comment on table qralalay.location_retention_policy is
  'Historical precise location retention remains disabled until documented adviser and responsible-controller approvals are recorded.';

alter table qralalay.case_request_credentials
  add column location_description text check (length(location_description) <= 500);
alter table qralalay.case_request_credentials
  add constraint case_request_credentials_session_case_unique unique(idempotency_key,case_id);
alter table qralalay.case_location_shares
  add column history_consent_at timestamptz,
  add column history_policy_version text,
  add constraint case_location_history_consent_pair
    check ((history_consent_at is null) = (history_policy_version is null));

create table qralalay.case_historical_locations (
  request_session_id uuid primary key,
  case_id uuid not null,
  barangay_id uuid not null,
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  accuracy_meters double precision check (accuracy_meters is null or (accuracy_meters >= 0 and accuracy_meters < 'Infinity'::float8)),
  last_shared_at timestamptz not null,
  location_description text check (length(location_description) <= 500),
  archived_at timestamptz not null default now(),
  termination_reason text not null check (termination_reason in ('sharing_stopped','session_expired','case_closed')),
  policy_version text not null,
  retention_expires_at timestamptz not null,
  preservation_hold_until timestamptz,
  preservation_hold_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (request_session_id,case_id) references qralalay.case_request_credentials(idempotency_key,case_id),
  foreign key (case_id,barangay_id) references qralalay.assistance_cases(id,barangay_id),
  check ((preservation_hold_until is null) = (preservation_hold_reason is null))
);
create index case_historical_locations_case_retention_idx
  on qralalay.case_historical_locations(case_id,retention_expires_at);
alter table qralalay.case_historical_locations enable row level security;
revoke all on qralalay.case_historical_locations from public,anon,authenticated,service_role;
comment on table qralalay.case_historical_locations is
  'At most one latest location per requester session; no credentials or movement history. Writes and reads use audited definer RPCs.';

create or replace function public.get_public_location_retention_policy()
returns jsonb
language sql stable security definer set search_path = ''
as $function$
  select jsonb_build_object(
    'enabled', p.status='enabled',
    'policyVersion', case when p.status='enabled' then p.policy_version else null end,
    'retentionDays', case when p.status='enabled' then p.retention_days else null end
  )
  from qralalay.location_retention_policy p where p.singleton;
$function$;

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
    update qralalay.case_location_shares set history_consent_at=now(),history_policy_version=p_policy_version
      where location_token_hash=p_location_token_hash;
    insert into qralalay.case_events(barangay_id,case_id,actor_id,event_type,previous_status,new_status,reason)
    values(v_case.barangay_id,v_case.id,null,'public_location_history_consented',v_case.status,v_case.status,
      'Requester explicitly consented to retain one latest location snapshot under the enabled policy version.');
    insert into qralalay.audit_logs(barangay_id,actor_id,action,target_type,target_id,result)
    values(v_case.barangay_id,null,'public_location.history_consented','assistance_case',v_case.id,'success');
  end if;
  return true;
end;
$function$;

create or replace function qralalay.archive_public_location_if_eligible(
  p_idempotency_key uuid,p_termination_reason text
)
returns boolean
language plpgsql security definer set search_path = ''
as $function$
declare
  v_share qralalay.case_location_shares%rowtype;
  v_request qralalay.case_request_credentials%rowtype;
  v_case qralalay.assistance_cases%rowtype;
  v_policy qralalay.location_retention_policy%rowtype;
begin
  if p_termination_reason not in ('sharing_stopped','session_expired','case_closed') then
    raise exception using errcode='22023',message='Invalid location termination reason';
  end if;
  select * into v_share from qralalay.case_location_shares s where s.idempotency_key=p_idempotency_key;
  if not found or v_share.latitude is null or v_share.longitude is null or v_share.last_shared_at is null
     or v_share.history_consent_at is null or v_share.history_policy_version is null
     or v_share.retention_withdrawn_at is not null then return false; end if;
  select * into v_request from qralalay.case_request_credentials r where r.idempotency_key=p_idempotency_key;
  if not found or v_request.cancelled_at is not null then return false; end if;
  select * into v_case from qralalay.assistance_cases c where c.id=v_share.case_id;
  if not found then return false; end if;
  select * into v_policy from qralalay.location_retention_policy p where p.singleton;
  if not found or v_policy.status<>'enabled' or v_policy.policy_version<>v_share.history_policy_version then return false; end if;

  insert into qralalay.case_historical_locations(
    request_session_id,case_id,barangay_id,latitude,longitude,accuracy_meters,last_shared_at,
    location_description,archived_at,termination_reason,policy_version,retention_expires_at
  ) values (
    v_share.idempotency_key,v_case.id,v_case.barangay_id,v_share.latitude,v_share.longitude,
    v_share.accuracy_meters,v_share.last_shared_at,v_request.location_description,now(),
    p_termination_reason,v_policy.policy_version,now()+make_interval(days=>v_policy.retention_days)
  )
  on conflict (request_session_id) do update set
    case_id=excluded.case_id,barangay_id=excluded.barangay_id,latitude=excluded.latitude,
    longitude=excluded.longitude,accuracy_meters=excluded.accuracy_meters,last_shared_at=excluded.last_shared_at,
    location_description=excluded.location_description,archived_at=excluded.archived_at,
    termination_reason=excluded.termination_reason,policy_version=excluded.policy_version,
    retention_expires_at=excluded.retention_expires_at,updated_at=now();
  insert into qralalay.audit_logs(barangay_id,actor_id,action,target_type,target_id,result,correlation_id)
    values(v_case.barangay_id,null,'public_location.history_archived','assistance_case',v_case.id,
      p_termination_reason,p_idempotency_key);
  return true;
end;
$function$;
revoke all on function qralalay.archive_public_location_if_eligible(uuid,text) from public,anon,authenticated,service_role;

create or replace function qralalay.capture_public_location_history_before_stop()
returns trigger
language plpgsql security definer set search_path = ''
as $function$
declare
  v_reason text;
begin
  if old.stopped_at is null and new.stopped_at is not null
     and new.retention_withdrawn_at is null then
    if exists(select 1 from qralalay.assistance_cases c where c.id=old.case_id and c.status='closed') then
      v_reason := 'case_closed';
    elsif old.expires_at<=now() then
      v_reason := 'session_expired';
    else
      v_reason := 'sharing_stopped';
    end if;
    perform qralalay.archive_public_location_if_eligible(old.idempotency_key,v_reason);
  end if;
  return new;
end;
$function$;
revoke all on function qralalay.capture_public_location_history_before_stop() from public,anon,authenticated,service_role;
create trigger case_location_history_before_stop
  before update of stopped_at on qralalay.case_location_shares
  for each row execute function qralalay.capture_public_location_history_before_stop();

create or replace function qralalay.delete_cancelled_public_location_history()
returns trigger
language plpgsql security definer set search_path = ''
as $function$
declare
  v_history qralalay.case_historical_locations%rowtype;
begin
  if old.cancelled_at is null and new.cancelled_at is not null then
    delete from qralalay.case_historical_locations h where h.request_session_id=new.idempotency_key
      returning * into v_history;
    if found then
      insert into qralalay.audit_logs(barangay_id,actor_id,action,target_type,target_id,result,correlation_id)
      values(v_history.barangay_id,null,'public_location.history_erased_request_cancelled',
        'assistance_case',v_history.case_id,'success',new.idempotency_key);
    end if;
  end if;
  return new;
end;
$function$;
revoke all on function qralalay.delete_cancelled_public_location_history() from public,anon,authenticated,service_role;
create trigger case_request_history_cancelled
  after update of cancelled_at on qralalay.case_request_credentials
  for each row execute function qralalay.delete_cancelled_public_location_history();

create or replace function qralalay.delete_withdrawn_public_location_history()
returns trigger
language plpgsql security definer set search_path = ''
as $function$
declare
  v_history qralalay.case_historical_locations%rowtype;
begin
  if old.retention_withdrawn_at is null and new.retention_withdrawn_at is not null then
    delete from qralalay.case_historical_locations h where h.request_session_id=new.idempotency_key
      returning * into v_history;
    if found then
      insert into qralalay.audit_logs(barangay_id,actor_id,action,target_type,target_id,result,correlation_id)
      values(v_history.barangay_id,null,'public_location.history_erased_consent_withdrawn',
        'assistance_case',v_history.case_id,'success',new.idempotency_key);
    end if;
    -- Withdrawal is final for this sharing session. Renewing live sharing
    -- must not silently restore the separate history consent.
    update qralalay.case_location_shares
      set history_consent_at=null,history_policy_version=null
      where idempotency_key=new.idempotency_key
        and (history_consent_at is not null or history_policy_version is not null);
  end if;
  return new;
end;
$function$;
revoke all on function qralalay.delete_withdrawn_public_location_history() from public,anon,authenticated,service_role;
create trigger case_location_history_consent_withdrawn
  after update of retention_withdrawn_at on qralalay.case_location_shares
  for each row execute function qralalay.delete_withdrawn_public_location_history();

-- Keep the previously approved duplicate-request behavior and retain the
-- requester's optional landmark separately from other requesters in the case.
create or replace function public.create_public_assistance_request(
  p_token_hash text,p_idempotency_key uuid,p_request_token_hash text,p_location_token_hash text,
  p_payload_hash text,p_public_note text default null,p_latitude double precision default null,
  p_longitude double precision default null,p_accuracy_meters double precision default null,
  p_location_description text default null
)
returns table(case_id uuid,case_status text,joined_existing boolean,cancellable_until timestamptz)
language plpgsql security definer set search_path = ''
as $function$
declare
  v_existing qralalay.case_request_credentials%rowtype;
  v_card qralalay.qr_cards%rowtype;
  v_resident qralalay.residents%rowtype;
  v_case qralalay.assistance_cases%rowtype;
  v_joined boolean := false;
  v_cancel_until timestamptz;
  v_previous_status text;
begin
  if p_token_hash is null or p_request_token_hash is null or p_location_token_hash is null or p_payload_hash is null
     or p_token_hash !~ '^[0-9a-f]{64}$' or p_request_token_hash !~ '^[0-9a-f]{64}$'
     or p_location_token_hash !~ '^[0-9a-f]{64}$' or p_payload_hash !~ '^[0-9a-f]{64}$' then
    raise exception using errcode='22023',message='Invalid request credential';
  end if;
  if p_idempotency_key is null or length(coalesce(p_public_note,''))>1000
     or length(coalesce(p_location_description,''))>500
     or ((p_latitude is null)<>(p_longitude is null))
     or (p_latitude is not null and (p_latitude not between -90 and 90 or p_longitude not between -180 and 180))
     or (p_accuracy_meters is not null and (p_latitude is null or p_accuracy_meters<0 or p_accuracy_meters>='Infinity'::float8)) then
    raise exception using errcode='22023',message='Invalid assistance request';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_idempotency_key::text,0));
  select * into v_existing from qralalay.case_request_credentials r where r.idempotency_key=p_idempotency_key for update;
  if found then
    if v_existing.request_token_hash<>p_request_token_hash or v_existing.location_token_hash<>p_location_token_hash
       or v_existing.payload_hash<>p_payload_hash then
      raise exception using errcode='22023',message='Idempotency key was used for another request';
    end if;
    return query select c.id,c.status,v_existing.joined_existing_case,v_existing.cancellable_until
      from qralalay.assistance_cases c where c.id=v_existing.case_id;
    return;
  end if;
  select * into v_card from qralalay.qr_cards qc where qc.token_hash=p_token_hash and qc.status='active';
  if not found then raise exception using errcode='P0002',message='QR code is not active'; end if;
  select * into v_resident from qralalay.residents r where r.id=v_card.resident_id
    and r.barangay_id=v_card.barangay_id and r.registration_status='active' for update;
  if not found then raise exception using errcode='P0002',message='QR code is not active'; end if;
  select * into v_case from qralalay.assistance_cases c
    where c.resident_id=v_resident.id and c.status in ('new','in_progress','escalated')
    order by c.created_at desc limit 1 for update;
  if found then
    v_joined:=true;
    v_previous_status:=v_case.status;
    v_cancel_until:=v_case.cancellable_until;
    insert into qralalay.case_events(barangay_id,case_id,actor_id,event_type,previous_status,new_status,reason)
      values(v_case.barangay_id,v_case.id,null,'repeat_public_request',v_previous_status,v_case.status,
        'An additional bystander explicitly submitted a request. Case urgency is unchanged pending official review.');
  else
    v_cancel_until:=now()+interval '5 minutes';
    insert into qralalay.assistance_cases(barangay_id,resident_id,qr_card_id,status,public_note,latitude,longitude,
      accuracy_meters,location_description,location_captured_at,idempotency_key,request_token_hash,request_payload_hash,cancellable_until)
    values(v_resident.barangay_id,v_resident.id,v_card.id,'new',nullif(trim(p_public_note),''),p_latitude,p_longitude,
      p_accuracy_meters,nullif(trim(p_location_description),''),case when p_latitude is not null then now() else null end,
      p_idempotency_key,p_request_token_hash,p_payload_hash,v_cancel_until)
    returning * into v_case;
    insert into qralalay.case_events(barangay_id,case_id,actor_id,event_type,previous_status,new_status,reason)
      values(v_case.barangay_id,v_case.id,null,'public_assistance_requested',null,'new','Public QR assistance request.');
  end if;
  insert into qralalay.case_request_credentials(idempotency_key,case_id,request_token_hash,location_token_hash,
    payload_hash,cancellable_until,joined_existing_case,location_description)
  values(p_idempotency_key,v_case.id,p_request_token_hash,p_location_token_hash,p_payload_hash,v_cancel_until,
    v_joined,nullif(trim(p_location_description),''));
  insert into qralalay.case_location_shares(location_token_hash,idempotency_key,case_id,expires_at)
    values(p_location_token_hash,p_idempotency_key,v_case.id,now()+interval '30 minutes');
  insert into qralalay.audit_logs(barangay_id,actor_id,action,target_type,target_id,result,correlation_id)
    values(v_case.barangay_id,null,'public_assistance.requested','assistance_case',v_case.id,'success',p_idempotency_key);
  return query select v_case.id,v_case.status,v_joined,v_cancel_until;
end;
$function$;

create or replace function public.cleanup_expired_location_shares(p_limit integer default 500)
returns integer
language plpgsql security definer set search_path = ''
as $function$
declare
  v_count integer;
  v_scan_count integer;
  v_history qralalay.case_historical_locations%rowtype;
begin
  if p_limit is null or p_limit not between 1 and 2000 then
    raise exception using errcode='22023',message='Invalid cleanup batch size';
  end if;
  with expired as (
    select s.location_token_hash from qralalay.case_location_shares s
    where s.expires_at<=now() and (s.latitude is not null or s.longitude is not null
      or s.accuracy_meters is not null or s.last_shared_at is not null or s.stopped_at is null)
    order by s.expires_at for update skip locked limit p_limit
  )
  update qralalay.case_location_shares s set latitude=null,longitude=null,accuracy_meters=null,
    last_shared_at=null,stopped_at=coalesce(s.stopped_at,s.expires_at)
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

  for v_history in
    select h.* from qralalay.case_historical_locations h
    where h.retention_expires_at<=now() and (h.preservation_hold_until is null or h.preservation_hold_until<=now())
    order by h.retention_expires_at for update skip locked limit p_limit
  loop
    insert into qralalay.audit_logs(barangay_id,actor_id,action,target_type,target_id,result,correlation_id)
      values(v_history.barangay_id,null,'public_location.history_expired','assistance_case',v_history.case_id,'erased',v_history.request_session_id);
    delete from qralalay.case_historical_locations h where h.request_session_id=v_history.request_session_id;
  end loop;
  return v_count;
end;
$function$;
revoke all on function public.cleanup_expired_location_shares(integer) from public,anon,authenticated;
grant execute on function public.cleanup_expired_location_shares(integer) to service_role;
comment on function public.cleanup_expired_location_shares(integer) is
  'Expires live requester coordinates and initial scan points after 30 minutes; snapshots only explicitly consented latest locations when the separate reviewed policy is enabled, and removes snapshots at policy expiry unless a documented hold is active.';

create or replace function public.list_case_historical_locations(p_case_id uuid)
returns table(
  requester_number integer,active_request_count integer,sharing_status text,location_status text,
  latitude double precision,longitude double precision,accuracy_meters double precision,
  last_shared_at timestamptz,location_description text,termination_reason text,retention_expires_at timestamptz
)
language plpgsql security definer set search_path = ''
as $function$
declare
  v_actor record;
  v_case qralalay.assistance_cases%rowtype;
begin
  select * into v_actor from qralalay.current_profile();
  select * into v_case from qralalay.assistance_cases c where c.id=p_case_id;
  if v_actor.profile_id is null
     or not (qralalay.can_view_case(p_case_id)) then
    raise exception using errcode='42501',message='Not authorized for this case';
  end if;
  if v_actor.role not in ('official','responder','guardian') then
    raise exception using errcode='42501',message='Not authorized for this case';
  end if;
  if not exists(select 1 from qralalay.audit_logs a where a.actor_id=v_actor.profile_id
      and a.action='assistance_case.historical_location_viewed' and a.target_id=p_case_id
      and a.created_at>now()-interval '5 minutes') then
    insert into qralalay.audit_logs(barangay_id,actor_id,action,target_type,target_id,result)
    values(v_case.barangay_id,v_actor.profile_id,'assistance_case.historical_location_viewed',
      'assistance_case',v_case.id,'success');
  end if;
  return query
  with active_count as (
    select count(*) filter (where r.cancelled_at is null and c.status<>'closed')::integer as total
    from qralalay.case_request_credentials r join qralalay.assistance_cases c on c.id=r.case_id
    where r.case_id=p_case_id
  )
  select row_number() over(order by r.created_at,r.idempotency_key)::integer,ac.total,
    'stopped'::text,'historical'::text,h.latitude,h.longitude,h.accuracy_meters,h.last_shared_at,
    h.location_description,h.termination_reason,h.retention_expires_at
  from qralalay.case_historical_locations h
  join qralalay.case_request_credentials r on r.idempotency_key=h.request_session_id
  cross join active_count ac
  where h.case_id=p_case_id and r.cancelled_at is null
    and (h.retention_expires_at>now() or h.preservation_hold_until>now())
  order by r.created_at,r.idempotency_key;
end;
$function$;
revoke all on function public.list_case_historical_locations(uuid) from public,anon,service_role;
grant execute on function public.list_case_historical_locations(uuid) to authenticated;

create or replace function public.set_case_location_preservation_hold(
  p_case_id uuid,p_hold_until timestamptz,p_reason text
)
returns integer
language plpgsql security definer set search_path = ''
as $function$
declare
  v_actor record;
  v_case qralalay.assistance_cases%rowtype;
  v_count integer;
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
returns integer
language plpgsql security definer set search_path = ''
as $function$
declare
  v_actor record;
  v_case qralalay.assistance_cases%rowtype;
  v_count integer;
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
    preservation_hold_reason=null,updated_at=now() where h.case_id=p_case_id and h.preservation_hold_until is not null;
  get diagnostics v_count=row_count;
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

revoke all on function public.get_public_location_retention_policy() from public,anon,authenticated;
grant execute on function public.get_public_location_retention_policy() to service_role;
revoke all on function public.record_public_location_history_consent(text,text) from public,anon,authenticated;
grant execute on function public.record_public_location_history_consent(text,text) to service_role;
comment on function public.list_case_historical_locations(uuid) is
  'Returns only unexpired, explicitly consented latest requester locations to scoped officials, assigned responders, and verified linked guardians; successful reads are audited.';

commit;
