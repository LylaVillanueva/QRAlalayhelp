begin;

-- Last-known coordinates are available only after a separate, explicit
-- retention consent. Existing sessions remain non-retained by default.
alter table qralalay.case_location_shares
  add column retention_consent_at timestamptz,
  add column retention_withdrawn_at timestamptz;

-- Expiry removes the complete retained location bundle, including its
-- timestamp and accuracy metadata, while leaving non-sensitive audit events.
create or replace function public.cleanup_expired_location_shares(p_limit integer default 500)
returns integer
language plpgsql security definer set search_path = ''
as $function$
declare
  v_count integer;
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
  return v_count;
end;
$function$;

comment on function public.cleanup_expired_location_shares(integer) is
  'Physically erases expired location coordinates, accuracy, and last-shared timestamps in bounded batches; audit history is retained.';

create or replace function public.consent_public_location_retention(p_location_token_hash text)
returns boolean
language plpgsql security definer set search_path = ''
as $function$
declare
  v_share qralalay.case_location_shares%rowtype;
  v_case qralalay.assistance_cases%rowtype;
  v_request qralalay.case_request_credentials%rowtype;
begin
  if p_location_token_hash is null or p_location_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception using errcode='22023',message='Invalid location credential';
  end if;
  select * into v_share from qralalay.case_location_shares s
    where s.location_token_hash=p_location_token_hash for update;
  if not found or v_share.stopped_at is not null or v_share.expires_at<=now() then return false; end if;
  select * into v_case from qralalay.assistance_cases c where c.id=v_share.case_id for update;
  select * into v_request from qralalay.case_request_credentials r
    where r.idempotency_key=v_share.idempotency_key for update;
  if not found or v_case.status='closed' or v_request.cancelled_at is not null then return false; end if;

  if v_share.retention_consent_at is null or v_share.retention_withdrawn_at is not null then
    update qralalay.case_location_shares set retention_consent_at=now(),retention_withdrawn_at=null
      where location_token_hash=p_location_token_hash;
    insert into qralalay.case_events(barangay_id,case_id,actor_id,event_type,previous_status,new_status,reason)
      values(v_case.barangay_id,v_case.id,null,'public_location_retention_consented',v_case.status,v_case.status,
        'Requester explicitly consented to retain only the latest shared location until the session’s existing 30-minute expiry.');
    insert into qralalay.audit_logs(barangay_id,actor_id,action,target_type,target_id,result)
      values(v_case.barangay_id,null,'public_location.retention_consented','assistance_case',v_case.id,'success');
  end if;
  return true;
end;
$function$;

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
    latitude=case when v_keep_last_known then latitude else null end,
    longitude=case when v_keep_last_known then longitude else null end,
    accuracy_meters=case when v_keep_last_known then accuracy_meters else null end,
    last_shared_at=case when v_keep_last_known then last_shared_at else null end
    where location_token_hash=p_location_token_hash;
  -- The case-level coordinate is only the initial QR scan point. Once live
  -- sharing stops, the authorized latest-per-requester row is the sole source.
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

create or replace function public.withdraw_public_location_retention(p_location_token_hash text)
returns boolean
language plpgsql security definer set search_path = ''
as $function$
declare
  v_share qralalay.case_location_shares%rowtype;
  v_case qralalay.assistance_cases%rowtype;
begin
  if p_location_token_hash is null or p_location_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception using errcode='22023',message='Invalid location credential';
  end if;
  select * into v_share from qralalay.case_location_shares s
    where s.location_token_hash=p_location_token_hash for update;
  if not found then return true; end if;
  select * into v_case from qralalay.assistance_cases c where c.id=v_share.case_id for update;
  update qralalay.case_location_shares set stopped_at=coalesce(stopped_at,now()),
    retention_withdrawn_at=coalesce(retention_withdrawn_at,now()),
    latitude=null,longitude=null,accuracy_meters=null,last_shared_at=null
    where location_token_hash=p_location_token_hash;
  update qralalay.assistance_cases set latitude=null,longitude=null,accuracy_meters=null,location_captured_at=null
    where id=v_case.id and idempotency_key=v_share.idempotency_key;
  if v_share.retention_withdrawn_at is null then
    insert into qralalay.case_events(barangay_id,case_id,actor_id,event_type,previous_status,new_status,reason)
      values(v_case.barangay_id,v_case.id,null,'public_location_retention_withdrawn',v_case.status,v_case.status,
        'Requester withdrew location-retention consent; live sharing ended and precise coordinates were erased.');
    insert into qralalay.audit_logs(barangay_id,actor_id,action,target_type,target_id,result)
      values(v_case.barangay_id,null,'public_location.retention_withdrawn','assistance_case',v_case.id,'success');
  end if;
  return true;
end;
$function$;

create or replace function public.check_public_location_share(p_location_token_hash text)
returns boolean
language plpgsql security definer set search_path = ''
as $function$
declare
  v_share qralalay.case_location_shares%rowtype;
  v_case_status text;
  v_cancelled boolean;
begin
  if p_location_token_hash is null or p_location_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception using errcode='22023',message='Invalid location credential';
  end if;
  select * into v_share from qralalay.case_location_shares s
    where s.location_token_hash=p_location_token_hash for update;
  if not found then return false; end if;
  select c.status into v_case_status from qralalay.assistance_cases c where c.id=v_share.case_id for update;
  select r.cancelled_at is not null into v_cancelled from qralalay.case_request_credentials r
    where r.idempotency_key=v_share.idempotency_key;
  if v_case_status is null or v_case_status='closed' or coalesce(v_cancelled,false)
     or v_share.expires_at<=now() or v_share.retention_withdrawn_at is not null then
    update qralalay.case_location_shares set stopped_at=coalesce(stopped_at,now()),
      latitude=null,longitude=null,accuracy_meters=null,last_shared_at=null
      where location_token_hash=p_location_token_hash
        and (stopped_at is null or latitude is not null or longitude is not null);
    return false;
  end if;
  return v_share.started_at is not null and v_share.stopped_at is null;
end;
$function$;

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
    started_at=null,stopped_at=null,expires_at=now()+interval '30 minutes',
    latitude=null,longitude=null,accuracy_meters=null,last_shared_at=null,
    retention_consent_at=null,retention_withdrawn_at=null
    where idempotency_key=v_request.idempotency_key;
  insert into qralalay.case_events(barangay_id,case_id,actor_id,event_type,previous_status,new_status,reason)
    values(v_case.barangay_id,v_case.id,null,'public_location_sharing_renewed',v_case.status,v_case.status,
      'Requester provided fresh consent for a new temporary location-sharing session.');
  insert into qralalay.audit_logs(barangay_id,actor_id,action,target_type,target_id,result)
    values(v_case.barangay_id,null,'public_location.renewed','assistance_case',v_case.id,'success');
  return true;
end;
$function$;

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
  select exists(select 1 from qralalay.guardian_links gl where gl.resident_id=v_case.resident_id and gl.status='verified')
    into v_has_guardian;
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
    latitude=case when s.retention_consent_at is not null and s.retention_withdrawn_at is null
        and s.expires_at>now() and s.last_shared_at>now()-interval '30 minutes' then s.latitude else null end,
    longitude=case when s.retention_consent_at is not null and s.retention_withdrawn_at is null
        and s.expires_at>now() and s.last_shared_at>now()-interval '30 minutes' then s.longitude else null end,
    accuracy_meters=case when s.retention_consent_at is not null and s.retention_withdrawn_at is null
        and s.expires_at>now() and s.last_shared_at>now()-interval '30 minutes' then s.accuracy_meters else null end,
    last_shared_at=case when s.retention_consent_at is not null and s.retention_withdrawn_at is null
        and s.expires_at>now() and s.last_shared_at>now()-interval '30 minutes' then s.last_shared_at else null end
    where s.case_id=p_case_id and s.started_at is not null and s.stopped_at is null
      and s.expires_at>now();
  get diagnostics v_stopped=row_count;
  if v_stopped>0 then
    insert into qralalay.case_events(barangay_id,case_id,actor_id,event_type,previous_status,new_status,reason)
      values(v_case.barangay_id,p_case_id,null,'public_location_sharing_safety_stopped',v_case.status,v_case.status,
        'Location sharing ended after required independent safety observations; only consented latest locations remain visible until their existing expiry.');
    insert into qralalay.audit_logs(barangay_id,actor_id,action,target_type,target_id,result)
      values(v_case.barangay_id,null,'public_location.safety_stopped','assistance_case',p_case_id,'success');
  end if;
  return v_stopped;
end;
$function$;

drop function public.list_case_request_locations(uuid);
create function public.list_case_request_locations(p_case_id uuid)
returns table(
  requester_number integer,
  active_request_count integer,
  sharing_status text,
  location_status text,
  latitude double precision,
  longitude double precision,
  accuracy_meters double precision,
  last_shared_at timestamptz,
  expires_at timestamptz
)
language plpgsql stable security definer set search_path = ''
as $function$
declare
  v_actor record;
  v_case_status text;
begin
  select * into v_actor from qralalay.current_profile();
  if not found or v_actor.role not in ('official','responder','guardian')
     or not qralalay.can_view_case(p_case_id) then
    raise exception using errcode='42501',message='Not authorized for this case';
  end if;
  select c.status into v_case_status from qralalay.assistance_cases c where c.id=p_case_id;
  if not found then raise exception using errcode='42501',message='Not authorized for this case'; end if;

  return query
  with active_count as (
    select count(*) filter (where r.cancelled_at is null and v_case_status<>'closed')::integer as total
    from qralalay.case_request_credentials r where r.case_id=p_case_id
  ), session_rows as (
    select row_number() over (order by r.created_at,r.idempotency_key)::integer as requester_no,
      ac.total,
      case
        when v_case_status='closed' or r.cancelled_at is not null or s.expires_at<=now()
          or s.stopped_at is not null or s.last_shared_at<=now()-interval '30 minutes' then 'stopped'
        when s.location_token_hash is null or s.started_at is null then 'unavailable'
        when s.latitude is null or s.longitude is null or s.last_shared_at is null then 'unavailable'
        when s.last_shared_at<=now()-interval '2 minutes' then 'stale'
        else 'live'
      end as share_state,
      case
        when v_case_status='closed' or r.cancelled_at is not null or s.expires_at<=now()
          or s.retention_withdrawn_at is not null then 'unavailable'
        when s.location_token_hash is null or s.started_at is null
          or s.latitude is null or s.longitude is null or s.last_shared_at is null then 'unavailable'
        when s.stopped_at is not null and s.retention_consent_at is not null
          and s.expires_at>now() and s.last_shared_at>now()-interval '30 minutes' then 'last_known'
        when s.stopped_at is null and s.last_shared_at>now()-interval '30 minutes'
          and s.last_shared_at<=now()-interval '2 minutes' then 'stale'
        when s.stopped_at is null and s.expires_at>now()
          and s.last_shared_at>now()-interval '2 minutes' then 'live'
        else 'unavailable'
      end as point_state,
      s.latitude,s.longitude,s.accuracy_meters,s.last_shared_at,s.expires_at
    from qralalay.case_request_credentials r
    cross join active_count ac
    left join qralalay.case_location_shares s
      on s.idempotency_key=r.idempotency_key and s.case_id=p_case_id
    where r.case_id=p_case_id
  )
  select s.requester_no,s.total,s.share_state,s.point_state,
    case when s.point_state in ('live','stale','last_known') then s.latitude else null end,
    case when s.point_state in ('live','stale','last_known') then s.longitude else null end,
    case when s.point_state in ('live','stale','last_known') then s.accuracy_meters else null end,
    case when s.point_state in ('live','stale','last_known') then s.last_shared_at else null end,
    s.expires_at
  from session_rows s
  union all
  select null::integer,ac.total,'unavailable'::text,'unavailable'::text,null::double precision,
    null::double precision,null::double precision,null::timestamptz,null::timestamptz
  from active_count ac
  where not exists (select 1 from qralalay.case_request_credentials r where r.case_id=p_case_id)
  order by 1 nulls last;
end;
$function$;

revoke all on function public.consent_public_location_retention(text) from public,anon,authenticated;
grant execute on function public.consent_public_location_retention(text) to service_role;
revoke all on function public.withdraw_public_location_retention(text) from public,anon,authenticated;
grant execute on function public.withdraw_public_location_retention(text) to service_role;
revoke all on function public.stop_public_location_share(text) from public,anon,authenticated;
grant execute on function public.stop_public_location_share(text) to service_role;
revoke all on function public.check_public_location_share(text) from public,anon,authenticated;
grant execute on function public.check_public_location_share(text) to service_role;
revoke all on function public.renew_public_location_share(text,text) from public,anon,authenticated;
grant execute on function public.renew_public_location_share(text,text) to service_role;
revoke all on function public.list_case_request_locations(uuid) from public,anon,service_role;
grant execute on function public.list_case_request_locations(uuid) to authenticated;

comment on function public.list_case_request_locations(uuid) is
  'Returns each requester’s live, stale, consented last-known, stopped, or unavailable location to same-barangay officials, assigned responders, and verified linked guardians. No request credentials or movement history are exposed.';
comment on function public.consent_public_location_retention(text) is
  'Records explicit requester consent to retain only the latest precise coordinate until the existing maximum 30-minute session expiry.';
comment on function public.withdraw_public_location_retention(text) is
  'Capability-authorized withdrawal ends this requester’s location session and immediately erases its precise coordinates.';

commit;
