begin;

-- 1. Preserve separate historical-retention consent across temporary live-share
-- renewals. Only explicit history-consent withdrawal may clear it.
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
    retention_consent_at=null,retention_withdrawn_at=null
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

-- 2. When historical-retention consent is recorded after initial or live points
-- already have saved estimated addresses, copy those addresses onto the newly
-- appended historical rows so they survive temporary-coordinate erasure on
-- request withdrawal or case closure.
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
        v_policy.policy_version,now()+make_interval(days=>v_policy.retention_days)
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
        now()+make_interval(days=>v_policy.retention_days)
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
        'Requester explicitly consented to retain chronological location records under the enabled policy version.');
    insert into qralalay.audit_logs(barangay_id,actor_id,action,target_type,target_id,result,correlation_id)
      values(v_case.barangay_id,null,'public_location.history_consented','assistance_case',v_case.id,
        'success',v_share.idempotency_key);
  end if;
  return true;
end;
$function$;
revoke all on function public.record_public_location_history_consent(text,text) from public,anon,authenticated;
grant execute on function public.record_public_location_history_consent(text,text) to service_role;

-- 3. Service-role helper allowing location-share live updates to check whether
-- the requester explicitly opted into external address lookup (valid across
-- live-sharing renewals for the same request session).
create or replace function public.has_public_external_address_lookup_consent(p_location_token_hash text)
returns boolean
language plpgsql security definer set search_path = ''
as $function$
declare
  v_share qralalay.case_location_shares%rowtype;
  v_request qralalay.case_request_credentials%rowtype;
  v_case_status text;
  v_lookup_granted boolean;
begin
  if p_location_token_hash is null or p_location_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception using errcode='22023',message='Invalid location credential';
  end if;
  select s.* into v_share from qralalay.case_location_shares s
    where s.location_token_hash=p_location_token_hash;
  if not found or v_share.stopped_at is not null or v_share.expires_at<=clock_timestamp()
     or v_share.retention_withdrawn_at is not null then
    return false;
  end if;
  select r.* into v_request from qralalay.case_request_credentials r
    where r.idempotency_key=v_share.idempotency_key;
  if not found or v_request.cancelled_at is not null then return false; end if;
  select c.status into v_case_status from qralalay.assistance_cases c where c.id=v_request.case_id;
  if not found or v_case_status='closed' then return false; end if;
  select e.granted into v_lookup_granted from qralalay.case_location_consent_events e
    where e.request_session_id=v_share.idempotency_key
      and e.case_id=v_request.case_id
      and e.request_token_hash=v_request.request_token_hash
      and e.consent_type='external_address_lookup'
    order by e.decided_at desc,e.event_id desc limit 1;
  return v_lookup_granted is true;
end;
$function$;
revoke all on function public.has_public_external_address_lookup_consent(text) from public,anon,authenticated;
grant execute on function public.has_public_external_address_lookup_consent(text) to service_role;

-- 4. Additive case-scoped live location RPC that includes the saved estimated
-- address and reported landmark alongside the active/last-known point.
create or replace function public.get_case_live_location_with_address(p_case_id uuid)
returns table(
  share_state text,latitude double precision,longitude double precision,
  accuracy_meters double precision,last_shared_at timestamptz,expires_at timestamptz,
  estimated_address text,location_description text
)
language plpgsql security definer set search_path = ''
as $function$
declare
  v_actor record;
  v_case qralalay.assistance_cases%rowtype;
  v_share qralalay.case_location_shares%rowtype;
  v_landmark text;
begin
  select * into v_actor from qralalay.current_profile();
  select * into v_case from qralalay.assistance_cases c where c.id=p_case_id;
  if not found or v_actor.profile_id is null
     or v_actor.role not in ('official','responder','guardian')
     or v_actor.barangay_id is distinct from v_case.barangay_id
     or not qralalay.can_view_case(p_case_id) then
    raise exception using errcode='42501',message='Not authorized for this case';
  end if;
  if v_case.status='closed' then
    return query select 'unavailable'::text,null::double precision,null::double precision,
      null::double precision,null::timestamptz,null::timestamptz,null::text,v_case.location_description;
    return;
  end if;
  select s.* into v_share
    from qralalay.case_location_shares s
    join qralalay.case_request_credentials r on r.idempotency_key=s.idempotency_key
    where s.case_id=p_case_id and r.cancelled_at is null and s.retention_withdrawn_at is null
      and (
        (s.latitude is not null and s.longitude is not null and s.expires_at>now()
          and (s.stopped_at is null or s.retention_consent_at is not null))
        or (s.initial_latitude is not null and s.initial_longitude is not null and s.initial_expires_at>now())
      )
    order by
      case when s.stopped_at is null and s.started_at is not null and s.latitude is not null then 0
        when s.latitude is not null and s.retention_consent_at is not null then 1
        else 2 end,
      coalesce(s.last_shared_at,s.initial_received_at) desc nulls last
    limit 1;
  if not found then
    return query select 'unavailable'::text,null::double precision,null::double precision,
      null::double precision,null::timestamptz,null::timestamptz,null::text,v_case.location_description;
    return;
  end if;
  select r.location_description into v_landmark
    from qralalay.case_request_credentials r where r.idempotency_key=v_share.idempotency_key;
  if v_share.latitude is not null and v_share.longitude is not null and v_share.expires_at>now()
     and (v_share.stopped_at is null or v_share.retention_consent_at is not null) then
    return query select
      case when v_share.stopped_at is not null then 'last_known'
        when v_share.last_shared_at is null or v_share.last_shared_at<now()-interval '2 minutes' then 'stale'
        else 'live' end,
      v_share.latitude,v_share.longitude,v_share.accuracy_meters,v_share.last_shared_at,v_share.expires_at,
      v_share.last_estimated_address,coalesce(v_landmark,v_case.location_description);
    return;
  end if;
  return query select 'initial'::text,v_share.initial_latitude,v_share.initial_longitude,
    v_share.initial_accuracy_meters,v_share.initial_received_at,v_share.initial_expires_at,
    v_share.initial_estimated_address,coalesce(v_landmark,v_case.location_description);
end;
$function$;
revoke all on function public.get_case_live_location_with_address(uuid) from public,anon,service_role;
grant execute on function public.get_case_live_location_with_address(uuid) to authenticated;
comment on function public.get_case_live_location_with_address(uuid) is
  'Returns the authorized active/last-known/initial case location together with its paired estimated address and landmark.';

-- 5. Return active, unexpired initial GPS points from list_case_request_locations
-- when live sharing has not started (or has no retained live point), without
-- changing the 9-column return shape or implying live sharing is active.
create or replace function public.list_case_request_locations(p_case_id uuid)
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
        when v_case_status='closed' or r.cancelled_at is not null
          or s.retention_withdrawn_at is not null then 'unavailable'
        when s.location_token_hash is not null and s.started_at is not null
          and s.latitude is not null and s.longitude is not null and s.last_shared_at is not null
          and s.stopped_at is not null and s.retention_consent_at is not null
          and s.expires_at>now() and s.last_shared_at>now()-interval '30 minutes' then 'last_known'
        when s.location_token_hash is not null and s.started_at is not null
          and s.latitude is not null and s.longitude is not null and s.last_shared_at is not null
          and s.stopped_at is null and s.expires_at>now()
          and s.last_shared_at>now()-interval '30 minutes'
          and s.last_shared_at<=now()-interval '2 minutes' then 'stale'
        when s.location_token_hash is not null and s.started_at is not null
          and s.latitude is not null and s.longitude is not null and s.last_shared_at is not null
          and s.stopped_at is null and s.expires_at>now()
          and s.last_shared_at>now()-interval '2 minutes' then 'live'
        when s.initial_latitude is not null and s.initial_longitude is not null
          and s.initial_received_at is not null and s.initial_expires_at>now() then 'initial'
        else 'unavailable'
      end as point_state,
      s.latitude,s.longitude,s.accuracy_meters,s.last_shared_at,s.expires_at,
      s.initial_latitude,s.initial_longitude,s.initial_accuracy_meters,
      s.initial_received_at,s.initial_expires_at
    from qralalay.case_request_credentials r
    cross join active_count ac
    left join qralalay.case_location_shares s
      on s.idempotency_key=r.idempotency_key and s.case_id=p_case_id
    where r.case_id=p_case_id
  )
  select s.requester_no,s.total,s.share_state,s.point_state,
    case when s.point_state in ('live','stale','last_known') then s.latitude
      when s.point_state='initial' then s.initial_latitude else null end,
    case when s.point_state in ('live','stale','last_known') then s.longitude
      when s.point_state='initial' then s.initial_longitude else null end,
    case when s.point_state in ('live','stale','last_known') then s.accuracy_meters
      when s.point_state='initial' then s.initial_accuracy_meters else null end,
    case when s.point_state in ('live','stale','last_known') then s.last_shared_at
      when s.point_state='initial' then s.initial_received_at else null end,
    case when s.point_state='initial' then s.initial_expires_at else s.expires_at end
  from session_rows s
  union all
  select null::integer,ac.total,'unavailable'::text,'unavailable'::text,null::double precision,
    null::double precision,null::double precision,null::timestamptz,null::timestamptz
  from active_count ac
  where not exists (select 1 from qralalay.case_request_credentials r where r.case_id=p_case_id)
  order by 1 nulls last;
end;
$function$;
revoke all on function public.list_case_request_locations(uuid) from public,anon,service_role;
grant execute on function public.list_case_request_locations(uuid) to authenticated;
comment on function public.list_case_request_locations(uuid) is
  'Returns each requester''s live, stale, consented last-known, active initial, stopped, or unavailable location to same-barangay officials, assigned responders, and verified linked guardians. No request credentials or movement history are exposed.';

-- 6. Default missing initial device capture timestamp to server receipt time so
-- valid initial GPS points never fail the case_location_initial_bundle check.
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
  v_captured_at timestamptz;
  v_update_id uuid := pg_catalog.gen_random_uuid();
begin
  if p_device_captured_at is not null and p_device_captured_at > v_received_at + interval '10 minutes' then
    raise exception using errcode='22023',message='Invalid device capture timestamp';
  end if;
  v_captured_at := coalesce(p_device_captured_at, v_received_at);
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
        initial_device_captured_at=v_captured_at,
        initial_received_at=v_received_at,initial_expires_at=s.expires_at,
        initial_source='requester_reported_gps',last_sequence=greatest(s.last_sequence,1),
        last_device_captured_at=v_captured_at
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

-- 7. Deduplicate active initial points against initial_location_session_id so
-- renewing live sharing never duplicates the initial row in history output.
create or replace function public.list_case_location_history(p_case_id uuid)
returns table(
  record_id uuid,update_id uuid,request_session_id uuid,location_session_id uuid,
  requester_number integer,active_request_count integer,record_type text,sequence bigint,
  latitude double precision,longitude double precision,accuracy_meters double precision,
  device_captured_at timestamptz,server_received_at timestamptz,source text,
  location_description text,record_state text,policy_version text,retention_expires_at timestamptz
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
      s.last_update_id,s.last_sequence,s.initial_update_id,s.initial_location_session_id,s.initial_sequence,
      s.initial_latitude,s.initial_longitude,s.initial_accuracy_meters,s.initial_device_captured_at,
      s.initial_received_at,s.initial_expires_at,s.initial_source,s.retention_consent_at,
      s.retention_withdrawn_at,s.history_consent_at,s.history_policy_version,s.history_consent_withdrawn_at
    from qralalay.case_request_credentials r
    left join qralalay.case_location_shares s on s.idempotency_key=r.idempotency_key and s.case_id=r.case_id
    where r.case_id=p_case_id
  ), evidence as (
    select h.record_id,h.update_id,h.request_session_id,h.location_session_id,rr.requester_no,
      rr.active_total,h.record_type,h.sequence,h.latitude,h.longitude,h.accuracy_meters,
      h.device_captured_at,h.server_received_at,h.source,h.location_description,
      case when rr.cancelled_at is not null then 'historical'
        when h.record_type='initial' then 'initial'
        when rr.location_session_id=h.location_session_id and rr.last_update_id=h.update_id
          and rr.stopped_at is null and rr.expires_at>now() and v_case.status<>'closed'
          and h.server_received_at>now()-interval '2 minutes' then 'live'
        when rr.location_session_id=h.location_session_id and rr.last_update_id=h.update_id
          and rr.stopped_at is null and rr.expires_at>now() and v_case.status<>'closed' then 'stale'
        when rr.location_session_id=h.location_session_id and rr.last_update_id=h.update_id
          and rr.stopped_at is not null then 'last_known'
        else 'historical' end::text as record_state,
      h.policy_version,h.retention_expires_at,h.server_received_at as sort_time
    from qralalay.case_location_history_points h
    join request_rows rr on rr.idempotency_key=h.request_session_id and rr.case_id=h.case_id
    where (h.retention_expires_at>now() or h.preservation_hold_until>now())
      and rr.history_consent_withdrawn_at is null
      and (rr.cancelled_at is null or (rr.history_consent_at is not null
        and rr.history_policy_version=h.policy_version))

    union all

    select null::uuid,rr.initial_update_id,rr.idempotency_key,rr.initial_location_session_id,rr.requester_no,
      rr.active_total,'initial'::text,rr.initial_sequence,rr.initial_latitude,rr.initial_longitude,
      rr.initial_accuracy_meters,rr.initial_device_captured_at,rr.initial_received_at,
      coalesce(rr.initial_source,'requester_reported_gps'),rr.location_description,'initial'::text,
      null::text,rr.initial_expires_at,rr.initial_received_at
    from request_rows rr
    where rr.cancelled_at is null and v_case.status<>'closed' and rr.initial_update_id is not null
      and rr.initial_expires_at>now() and rr.retention_withdrawn_at is null
      and not exists(select 1 from qralalay.case_location_history_points h
        where h.location_session_id=rr.initial_location_session_id and h.update_id=rr.initial_update_id
          and (h.retention_expires_at>now() or h.preservation_hold_until>now()))

    union all

    select null::uuid,rr.last_update_id,rr.idempotency_key,rr.location_session_id,rr.requester_no,
      rr.active_total,'latest'::text,rr.last_sequence,rr.latest_latitude,rr.latest_longitude,
      rr.latest_accuracy,receipt.device_captured_at,rr.last_shared_at,
      case when rr.last_update_id is null then 'legacy_current_latest' else 'requester_reported_gps' end,
      rr.location_description,
      case when rr.stopped_at is not null then 'last_known'
        when rr.last_shared_at>now()-interval '2 minutes' then 'live' else 'stale' end::text,
      null::text,rr.expires_at,rr.last_shared_at
    from request_rows rr
    left join qralalay.case_location_update_receipts receipt
      on receipt.location_session_id=rr.location_session_id and receipt.update_id=rr.last_update_id
    where rr.cancelled_at is null and v_case.status<>'closed' and rr.retention_withdrawn_at is null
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
    where rr.history_consent_withdrawn_at is null
      and (h.retention_expires_at>now() or h.preservation_hold_until>now())
      and (rr.cancelled_at is null or (rr.history_consent_at is not null
        and rr.history_policy_version=h.policy_version))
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

commit;
