begin;

-- Rebinding an Expo token is safe only when stale messages for its previous
-- owner are cancelled in the same transaction before the token owner changes.
create or replace function public.register_my_device_token(p_expo_token text)
returns uuid
language plpgsql security definer set search_path = ''
as $function$
declare
  v_actor record;
  v_id uuid;
  v_previous_user uuid;
begin
  select * into v_actor from qralalay.current_profile();
  if not found then raise exception using errcode='42501',message='Active profile required'; end if;
  if p_expo_token is null or length(p_expo_token) not between 20 and 512
     or p_expo_token !~ '^(ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_-]+\]$' then
    raise exception using errcode='22023',message='Invalid push token';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_expo_token, 0));
  select dt.id,dt.user_id into v_id,v_previous_user
    from qralalay.device_tokens dt where dt.expo_token=p_expo_token for update;
  if found then
    if v_previous_user is distinct from v_actor.profile_id then
      update qralalay.notification_outbox o
        set status='cancelled',last_error_code='device_token_reassigned',
            lease_token=null,lease_until=null,provider_ticket_id=null,updated_at=now()
      where o.device_token_id=v_id
        and o.status in ('pending','processing','awaiting_receipt');
    end if;
    update qralalay.device_tokens dt set barangay_id=v_actor.barangay_id,
      user_id=v_actor.profile_id,is_active=true,updated_at=now()
      where dt.id=v_id;
  else
    insert into qralalay.device_tokens(barangay_id,user_id,expo_token,is_active)
      values(v_actor.barangay_id,v_actor.profile_id,p_expo_token,true) returning id into v_id;
  end if;
  return v_id;
end;
$function$;

-- Defense in depth: queued notifications must still belong to the current
-- token owner, even if a stale outbox row escaped an earlier cancellation.
create or replace function public.claim_notification_batch(p_limit integer default 50)
returns table(outbox_id uuid,lease_token uuid,expo_token text,event_id uuid,event_type text)
language plpgsql security definer set search_path = ''
as $function$
begin
  if p_limit not between 1 and 100 then raise exception using errcode='22023',message='Invalid batch size'; end if;
  update qralalay.notification_outbox o
    set status='cancelled',last_error_code='inactive_or_mismatched_device_token',
        lease_token=null,lease_until=null,updated_at=now()
  where (o.status='pending' or (o.status='processing' and o.lease_until<now() and o.provider_ticket_id is null))
    and not exists(
      select 1 from qralalay.device_tokens dt
      join qralalay.profiles p on p.id=dt.user_id and p.is_active
      join qralalay.notifications n on n.id=o.notification_id and n.recipient_id=dt.user_id
      where dt.id=o.device_token_id and dt.is_active
    );
  return query
  with picked as (
    select o.id from qralalay.notification_outbox o
    where ((o.status='pending' and o.next_attempt_at<=now())
       or (o.status='processing' and o.lease_until<now() and o.provider_ticket_id is null))
      and exists(
        select 1 from qralalay.device_tokens dt
        join qralalay.profiles p on p.id=dt.user_id and p.is_active
        join qralalay.notifications n on n.id=o.notification_id and n.recipient_id=dt.user_id
        where dt.id=o.device_token_id and dt.is_active
      )
    order by o.next_attempt_at,o.created_at
    for update skip locked limit p_limit
  ), claimed as (
    update qralalay.notification_outbox o set status='processing',attempts=o.attempts+1,
      lease_token=gen_random_uuid(),lease_until=now()+interval '2 minutes',updated_at=now()
    from picked p where o.id=p.id
    returning o.id,o.lease_token,o.notification_id
  )
  select c.id,c.lease_token,dt.expo_token,coalesce(n.event_id,n.profile_event_id),n.event_type
  from claimed c
  join qralalay.notifications n on n.id=c.notification_id
  join qralalay.device_tokens dt
    on dt.id=(select o.device_token_id from qralalay.notification_outbox o where o.id=c.id)
    and dt.is_active and dt.user_id=n.recipient_id
  join qralalay.profiles p on p.id=dt.user_id and p.is_active;
end;
$function$;
revoke all on function public.claim_notification_batch(integer) from public,anon,authenticated;
grant execute on function public.claim_notification_batch(integer) to service_role;

alter table qralalay.profile_events drop constraint if exists profile_events_event_type_check;
alter table qralalay.profile_events add constraint profile_events_event_type_check
  check (event_type in ('guardian_invitation_created','guardian_relationship_approved','guardian_relationship_revoked'));

create or replace function qralalay.enqueue_profile_event_notification(
  p_barangay_id uuid,p_actor_id uuid,p_recipient_id uuid,p_resident_id uuid,p_event_type text
)
returns uuid language plpgsql security definer set search_path = ''
as $function$
declare v_event_id uuid; v_notification_id uuid;
begin
  if p_event_type not in ('guardian_invitation_created','guardian_relationship_approved','guardian_relationship_revoked') then
    raise exception using errcode='22023',message='Invalid profile notification event';
  end if;
  insert into qralalay.profile_events(barangay_id,actor_id,recipient_id,resident_id,event_type)
    values(p_barangay_id,p_actor_id,p_recipient_id,p_resident_id,p_event_type)
    returning id into v_event_id;
  insert into qralalay.notifications(barangay_id,recipient_id,case_id,event_id,event_type,profile_event_id)
    values(p_barangay_id,p_recipient_id,null,null,p_event_type,v_event_id)
    returning id into v_notification_id;
  insert into qralalay.notification_outbox(notification_id,device_token_id)
    select v_notification_id,dt.id
    from qralalay.profiles p
    join qralalay.device_tokens dt on dt.user_id=p.id and dt.barangay_id=p.barangay_id and dt.is_active
    where p.id=p_recipient_id and p.barangay_id=p_barangay_id and p.is_active
    on conflict(notification_id,device_token_id) do nothing;
  return v_event_id;
end;
$function$;
revoke all on function qralalay.enqueue_profile_event_notification(uuid,uuid,uuid,uuid,text) from public,anon,authenticated,service_role;

create or replace function public.review_guardian_link(p_link_id uuid,p_decision text,p_reason text)
returns boolean
language plpgsql security definer set search_path = ''
as $function$
declare
  v_actor record;
  v_link qralalay.guardian_links%rowtype;
  v_previous_status text;
begin
  select * into v_actor from qralalay.current_profile();
  if not found or v_actor.role <> 'official' then raise exception using errcode='42501',message='Active official profile required'; end if;
  if p_decision not in ('verified','revoked') or length(trim(coalesce(p_reason,''))) not between 1 and 1000 then
    raise exception using errcode='22023',message='Invalid guardian-link decision';
  end if;
  select * into v_link from qralalay.guardian_links gl
    where gl.id=p_link_id and gl.barangay_id=v_actor.barangay_id for update;
  if not found then raise exception using errcode='P0002',message='Guardian link not found'; end if;
  if v_link.status='revoked' then raise exception using errcode='23514',message='Revoked guardian link cannot be restored'; end if;
  v_previous_status := v_link.status;
  update qralalay.guardian_links set status=p_decision,
    verified_by=case when p_decision='verified' then v_actor.profile_id else verified_by end,
    verified_at=case when p_decision='verified' then now() else verified_at end,
    revoked_at=case when p_decision='revoked' then now() end
  where id=p_link_id;
  insert into qralalay.audit_logs(barangay_id,actor_id,action,target_type,target_id,result)
    values(v_actor.barangay_id,v_actor.profile_id,'guardian_link.'||p_decision,'guardian_link',p_link_id,trim(p_reason));
  if p_decision='revoked' then
    perform qralalay.enqueue_profile_event_notification(v_actor.barangay_id,v_actor.profile_id,
      v_link.guardian_id,v_link.resident_id,'guardian_relationship_revoked');
  elsif p_decision='verified' and v_previous_status='pending' then
    perform qralalay.enqueue_profile_event_notification(v_actor.barangay_id,v_actor.profile_id,
      v_link.guardian_id,v_link.resident_id,'guardian_relationship_approved');
  end if;
  return true;
end;
$function$;

create or replace function public.record_safety_observation(p_case_id uuid,p_observation text,p_basis text,p_note text default null)
returns uuid
language plpgsql security definer set search_path = ''
as $function$
declare v_actor record; v_case qralalay.assistance_cases%rowtype; v_assignment uuid; v_role text; v_id uuid;
begin
  select * into v_actor from qralalay.current_profile();
  if not found then raise exception using errcode='42501',message='Active profile required'; end if;
  if p_observation not in ('safe','not_safe','unable_to_verify') or p_basis not in ('in_person','remote_communication','third_party','unknown')
     or length(coalesce(p_note,''))>2000 then raise exception using errcode='22023',message='Invalid safety observation'; end if;
  select * into v_case from qralalay.assistance_cases c where c.id=p_case_id for update;
  if not found or v_case.status='closed' then raise exception using errcode='P0002',message='Open case not found'; end if;
  if v_actor.role='official' and v_actor.barangay_id=v_case.barangay_id then v_role:='official';
  elsif v_actor.role='guardian' and exists(select 1 from qralalay.guardian_links gl where gl.resident_id=v_case.resident_id and gl.guardian_id=v_actor.profile_id and gl.status='verified') then v_role:='guardian';
  elsif v_actor.role='responder' then
    select ca.id into v_assignment from qralalay.case_assignments ca where ca.case_id=v_case.id and ca.responder_id=v_actor.profile_id and ca.status='accepted' for update;
    if found then v_role:='responder'; end if;
  end if;
  if v_role is null then raise exception using errcode='42501',message='Not authorized for this case'; end if;
  insert into qralalay.safety_observations(barangay_id,case_id,observer_id,observer_role,assignment_id,observation,basis,note,observed_at)
    values(v_case.barangay_id,v_case.id,v_actor.profile_id,v_role,v_assignment,p_observation,p_basis,nullif(trim(p_note),''),now()) returning id into v_id;
  insert into qralalay.case_events(barangay_id,case_id,actor_id,event_type,previous_status,new_status,reason)
    values(v_case.barangay_id,v_case.id,v_actor.profile_id,'safety_observation_recorded',v_case.status,v_case.status,v_role||':'||p_observation);
  insert into qralalay.audit_logs(barangay_id,actor_id,action,target_type,target_id,result)
    values(v_case.barangay_id,v_actor.profile_id,'safety_observation.recorded','assistance_case',v_case.id,p_observation);
  return v_id;
end;
$function$;

commit;
