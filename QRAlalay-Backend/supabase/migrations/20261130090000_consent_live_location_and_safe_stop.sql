begin;

-- The public client only receives transient, per-session capabilities. Staff
-- continue to read a location through the existing case authorization scope.
create or replace function public.get_case_live_location(p_case_id uuid)
returns table(
  share_state text,
  latitude double precision,
  longitude double precision,
  accuracy_meters double precision,
  last_shared_at timestamptz,
  expires_at timestamptz
)
language plpgsql volatile security definer set search_path = ''
as $function$
declare v_actor record; v_share qralalay.case_location_shares%rowtype; v_cancelled boolean; v_case_status text;
begin
  select * into v_actor from qralalay.current_profile();
  if not found or not qralalay.can_view_case(p_case_id) then
    raise exception using errcode='42501',message='Not authorized for this case';
  end if;
  select c.status into v_case_status from qralalay.assistance_cases c where c.id=p_case_id;
  select s.* into v_share from qralalay.case_location_shares s
    where s.case_id=p_case_id
    order by case when s.started_at is not null and s.stopped_at is null
      and s.expires_at>now() and s.last_shared_at>now()-interval '30 minutes' then 0 else 1 end,
      s.last_shared_at desc nulls last,s.created_at desc limit 1;
  if not found then
    return query select 'unavailable'::text,null::double precision,null::double precision,
      null::double precision,null::timestamptz,null::timestamptz;
    return;
  end if;
  select coalesce(r.cancelled_at is not null,false) into v_cancelled
    from qralalay.case_request_credentials r where r.idempotency_key=v_share.idempotency_key;
  if v_cancelled or v_case_status='closed' or v_share.expires_at<=now() then
    update qralalay.case_location_shares set stopped_at=coalesce(stopped_at,now()),
      latitude=null,longitude=null,accuracy_meters=null,last_shared_at=null
      where location_token_hash=v_share.location_token_hash and stopped_at is null;
    if found and v_share.started_at is not null and not v_cancelled and v_case_status<>'closed' then
      insert into qralalay.case_events(barangay_id,case_id,actor_id,event_type,previous_status,new_status,reason)
        select c.barangay_id,c.id,null,'public_location_sharing_expired',c.status,c.status,
          'Temporary location-sharing session expired; precise coordinates were cleared.'
        from qralalay.assistance_cases c where c.id=v_share.case_id;
      insert into qralalay.audit_logs(barangay_id,actor_id,action,target_type,target_id,result)
        select c.barangay_id,null,'public_location.expired','assistance_case',c.id,'success'
        from qralalay.assistance_cases c where c.id=v_share.case_id;
    end if;
    return query select case when v_cancelled or v_case_status='closed' then 'stopped'
      when v_share.started_at is null then 'unavailable' else 'expired' end::text,
      null::double precision,null::double precision,null::double precision,v_share.last_shared_at,v_share.expires_at;
    return;
  end if;
  return query select
    case when v_share.stopped_at is not null then 'stopped'
      when v_share.last_shared_at is null then 'unavailable'
      when v_share.last_shared_at<=now()-interval '2 minutes' then 'stale'
      else 'active' end::text,
    v_share.latitude,v_share.longitude,v_share.accuracy_meters,v_share.last_shared_at,v_share.expires_at;
end;
$function$;

-- A fresh explicit consent session rotates the location capability. The prior
-- capability ceases to resolve after the stored hash is replaced.
create or replace function public.renew_public_location_share(p_request_token_hash text,p_location_token_hash text)
returns boolean
language plpgsql security definer set search_path = ''
as $function$
declare v_request qralalay.case_request_credentials%rowtype; v_case qralalay.assistance_cases%rowtype; v_share qralalay.case_location_shares%rowtype;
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
    latitude=null,longitude=null,accuracy_meters=null,last_shared_at=null
    where idempotency_key=v_request.idempotency_key;
  insert into qralalay.case_events(barangay_id,case_id,actor_id,event_type,previous_status,new_status,reason)
    values(v_case.barangay_id,v_case.id,null,'public_location_sharing_renewed',v_case.status,v_case.status,
      'Bystander provided fresh consent for a new temporary location-sharing session.');
  insert into qralalay.audit_logs(barangay_id,actor_id,action,target_type,target_id,result)
    values(v_case.barangay_id,null,'public_location.renewed','assistance_case',v_case.id,'success');
  return true;
end;
$function$;

create or replace function public.check_public_location_share(p_location_token_hash text)
returns boolean
language plpgsql security definer set search_path = ''
as $function$
declare v_share qralalay.case_location_shares%rowtype; v_case_status text; v_cancelled boolean;
begin
  if p_location_token_hash is null or p_location_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception using errcode='22023',message='Invalid location credential';
  end if;
  select * into v_share from qralalay.case_location_shares s
    where s.location_token_hash=p_location_token_hash for update;
  if not found or v_share.started_at is null or v_share.stopped_at is not null then return false; end if;
  select c.status into v_case_status from qralalay.assistance_cases c where c.id=v_share.case_id for update;
  select r.cancelled_at is not null into v_cancelled from qralalay.case_request_credentials r
    where r.idempotency_key=v_share.idempotency_key;
  if v_case_status is null or v_case_status='closed' or v_cancelled or v_share.expires_at<=now() then
    update qralalay.case_location_shares set stopped_at=coalesce(stopped_at,now()),
      latitude=null,longitude=null,accuracy_meters=null,last_shared_at=null
      where location_token_hash=p_location_token_hash;
    return false;
  end if;
  return true;
end;
$function$;

-- The existing scheduled notification worker calls this service-only cleanup.
-- Retain the prior share cleanup result semantics and additionally erase the
-- one-time QR scan coordinates 30 minutes after capture, preserving the
-- bystander's manual landmark and the non-coordinate audit event.
create or replace function public.cleanup_expired_location_shares(p_limit integer default 500)
returns integer
language plpgsql security definer set search_path = ''
as $function$
declare v_count integer; v_scan_count integer;
begin
  if p_limit not between 1 and 2000 then raise exception using errcode='22023',message='Invalid cleanup batch size'; end if;
  with expired as (
    select s.location_token_hash,s.case_id,s.started_at,s.stopped_at from qralalay.case_location_shares s
    where s.expires_at<=now() and (s.latitude is not null or s.stopped_at is null)
    order by s.expires_at for update skip locked limit p_limit
  ), stopped as (
    update qralalay.case_location_shares s set latitude=null,longitude=null,accuracy_meters=null,
      stopped_at=coalesce(s.stopped_at,s.expires_at)
    from expired e where s.location_token_hash=e.location_token_hash
    returning s.case_id,e.started_at,e.stopped_at as prev_stopped_at
  ), events as (
    insert into qralalay.case_events(barangay_id,case_id,actor_id,event_type,previous_status,new_status,reason)
    select c.barangay_id,c.id,null,'public_location_sharing_expired',c.status,c.status,
      'Temporary location-sharing session expired; precise coordinates were cleared.'
    from stopped x join qralalay.assistance_cases c on c.id=x.case_id where x.started_at is not null and x.prev_stopped_at is null
    returning case_id
  ), audit as (
    insert into qralalay.audit_logs(barangay_id,actor_id,action,target_type,target_id,result)
    select c.barangay_id,null,'public_location.expired','assistance_case',c.id,'success'
    from stopped x join qralalay.assistance_cases c on c.id=x.case_id where x.started_at is not null and x.prev_stopped_at is null
    returning target_id
  )
  select count(*) into v_count from stopped;

  with expired as (
    select c.id,c.barangay_id from qralalay.assistance_cases c
    where c.location_captured_at<=now()-interval '30 minutes'
      and (c.latitude is not null or c.longitude is not null or c.accuracy_meters is not null)
    order by c.location_captured_at for update skip locked limit p_limit
  ), erased as (
    update qralalay.assistance_cases c set latitude=null,longitude=null,accuracy_meters=null,location_captured_at=null
    from expired e where c.id=e.id returning c.id,c.barangay_id
  )
  insert into qralalay.audit_logs(barangay_id,actor_id,action,target_type,target_id,result)
    select e.barangay_id,null,'public_location.scan_coordinates_expired','assistance_case',e.id,
      'precise QR scan coordinates erased after 30-minute retention' from erased e;
  get diagnostics v_scan_count=row_count;
  return v_count;
end;
$function$;

-- Stop current shares only when the exact independent safety gates used by the
-- closure workflow are satisfied. This never closes a case or ends assignment.
create or replace function qralalay.stop_eligible_public_location_shares(p_case_id uuid)
returns integer
language plpgsql security definer set search_path = ''
as $function$
declare v_case qralalay.assistance_cases%rowtype; v_assignment qralalay.case_assignments%rowtype;
  v_has_guardian boolean; v_guardian_safe boolean; v_guardian_unsafe boolean; v_responder_safe boolean; v_stopped integer;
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
    latitude=null,longitude=null,accuracy_meters=null,last_shared_at=null
    where s.case_id=p_case_id and s.started_at is not null and s.stopped_at is null
      and s.expires_at>now();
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

create or replace function qralalay.stop_location_shares_after_observation()
returns trigger language plpgsql security definer set search_path = ''
as $function$
begin
  perform qralalay.stop_eligible_public_location_shares(new.case_id);
  return new;
end;
$function$;
create or replace function qralalay.stop_location_shares_after_guardian_unreachable()
returns trigger language plpgsql security definer set search_path = ''
as $function$
begin
  if old.guardian_unreachable_at is null and new.guardian_unreachable_at is not null then
    perform qralalay.stop_eligible_public_location_shares(new.id);
  end if;
  return new;
end;
$function$;

create trigger safety_observation_maybe_stop_location
  after insert on qralalay.safety_observations
  for each row execute function qralalay.stop_location_shares_after_observation();
create trigger guardian_unreachable_maybe_stop_location
  after update of guardian_unreachable_at on qralalay.assistance_cases
  for each row execute function qralalay.stop_location_shares_after_guardian_unreachable();

revoke all on function public.get_case_live_location(uuid) from public,anon;
grant execute on function public.get_case_live_location(uuid) to authenticated;
revoke all on function public.renew_public_location_share(text,text) from public,anon,authenticated;
grant execute on function public.renew_public_location_share(text,text) to service_role;
revoke all on function public.check_public_location_share(text) from public,anon,authenticated;
grant execute on function public.check_public_location_share(text) to service_role;
revoke all on function qralalay.stop_eligible_public_location_shares(uuid) from public,anon,authenticated,service_role;
revoke all on function qralalay.stop_location_shares_after_observation() from public,anon,authenticated,service_role;
revoke all on function qralalay.stop_location_shares_after_guardian_unreachable() from public,anon,authenticated,service_role;

comment on function public.get_case_live_location(uuid) is
  'Returns only the latest consented temporary location for a caller authorized to view the case; automatically expires and clears old coordinates.';
comment on function public.renew_public_location_share(text,text) is
  'Rotates a bystander location capability only after its prior session ended, with a new 30-minute expiry and a new consent audit event.';
comment on function public.cleanup_expired_location_shares(integer) is
  'Service-worker cleanup erases expired live coordinates and one-time QR scan coordinates after 30 minutes; keeps manual landmarks and audit events.';

commit;
