-- Public calling exposes only numbers explicitly verified for the single
-- QRAlalay study area. Account notices use the same private inbox/outbox but
-- remain separate from case history and do not claim email delivery.
begin;

create or replace function public.list_public_study_area_contacts()
returns table(contact_id uuid, barangay_name text, label text, phone text, availability text, verified_at timestamptz)
language sql stable security definer set search_path = ''
as $function$
  with matching_barangays as (
    select b.id, b.name from qralalay.barangays b
    where b.name='Barangay 206' and b.is_active
  ), selected_barangay as (
    select m.id,m.name from matching_barangays m
    where (select count(*) from matching_barangays)=1
  )
  select c.id,b.name,c.label,c.phone,c.availability,c.verified_at
  from qralalay.barangay_contacts c
  join selected_barangay b on b.id=c.barangay_id
  where c.is_active and c.verified_by is not null and c.verified_at is not null
  order by c.is_primary desc,c.label,c.id;
$function$;
revoke all on function public.list_public_study_area_contacts() from public;
grant execute on function public.list_public_study_area_contacts() to anon,authenticated;

create table qralalay.profile_events (
  id uuid primary key default gen_random_uuid(),
  barangay_id uuid not null references qralalay.barangays(id),
  actor_id uuid not null,
  recipient_id uuid not null,
  resident_id uuid not null,
  event_type text not null check (event_type in ('guardian_invitation_created','guardian_relationship_approved')),
  created_at timestamptz not null default now(),
  foreign key (actor_id,barangay_id) references qralalay.profiles(id,barangay_id),
  foreign key (recipient_id,barangay_id) references qralalay.profiles(id,barangay_id),
  foreign key (resident_id,barangay_id) references qralalay.residents(id,barangay_id),
  unique (id,barangay_id,recipient_id)
);
alter table qralalay.profile_events enable row level security;
revoke all on qralalay.profile_events from public,anon,authenticated,service_role;

alter table qralalay.notifications alter column case_id drop not null;
alter table qralalay.notifications alter column event_id drop not null;
alter table qralalay.notifications add column profile_event_id uuid;
alter table qralalay.notifications
  add constraint notifications_one_event_source check (
    (case_id is not null and event_id is not null and profile_event_id is null)
    or (case_id is null and event_id is null and profile_event_id is not null)
  ),
  add constraint notifications_profile_event_recipient_fk
    foreign key(profile_event_id,barangay_id,recipient_id)
    references qralalay.profile_events(id,barangay_id,recipient_id),
  add constraint notifications_profile_event_recipient_key unique(profile_event_id,recipient_id);

create function qralalay.enqueue_profile_event_notification(
  p_barangay_id uuid,p_actor_id uuid,p_recipient_id uuid,p_resident_id uuid,p_event_type text
)
returns uuid language plpgsql security definer set search_path = ''
as $function$
declare
  v_event_id uuid;
  v_notification_id uuid;
begin
  if p_event_type not in ('guardian_invitation_created','guardian_relationship_approved') then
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

create or replace function public.approve_guardian_relationship(
  p_resident_id uuid,p_guardian_profile_id uuid,p_relationship text,p_context text
)
returns uuid language plpgsql security definer set search_path = ''
as $function$
declare
  v_actor record;
  v_link_id uuid;
  v_link_status text;
begin
  select * into v_actor from qralalay.current_profile();
  if not found or v_actor.role <> 'official' then
    raise exception using errcode='42501',message='Active official profile required';
  end if;
  if length(trim(coalesce(p_relationship,''))) not between 1 and 100
    or p_context is null or p_context not in ('registration','linking','pending_review') then
    raise exception using errcode='22023',message='Invalid guardian relationship approval';
  end if;
  perform 1 from qralalay.residents r where r.id=p_resident_id and r.barangay_id=v_actor.barangay_id
    and r.registration_status='active' for update;
  if not found then raise exception using errcode='P0002',message='Active resident not found'; end if;
  perform 1 from qralalay.profiles p where p.id=p_guardian_profile_id and p.barangay_id=v_actor.barangay_id
    and p.role='guardian' and p.auth_user_id is not null;
  if not found then raise exception using errcode='P0002',message='Eligible guardian not found'; end if;

  select gl.id,gl.status into v_link_id,v_link_status from qralalay.guardian_links gl
    where gl.resident_id=p_resident_id and gl.guardian_id=p_guardian_profile_id
      and gl.status in ('pending','verified') for update;
  if found and v_link_status='verified' then return v_link_id;
  elsif found then
    update qralalay.guardian_links set relationship=trim(p_relationship),status='verified',
      verified_by=v_actor.profile_id,verified_at=now(),revoked_at=null where id=v_link_id;
  else
    insert into qralalay.guardian_links(barangay_id,resident_id,guardian_id,relationship,status,verified_by,verified_at)
      values(v_actor.barangay_id,p_resident_id,p_guardian_profile_id,trim(p_relationship),'verified',v_actor.profile_id,now())
      returning id into v_link_id;
  end if;
  insert into qralalay.audit_logs(barangay_id,actor_id,action,target_type,target_id,result)
    values(v_actor.barangay_id,v_actor.profile_id,'guardian_link.approved','guardian_link',v_link_id,
      'context='||p_context||'; relationship='||trim(p_relationship));
  perform qralalay.enqueue_profile_event_notification(v_actor.barangay_id,v_actor.profile_id,
    p_guardian_profile_id,p_resident_id,'guardian_relationship_approved');
  return v_link_id;
end;
$function$;
revoke all on function public.approve_guardian_relationship(uuid,uuid,text,text) from public,anon;
grant execute on function public.approve_guardian_relationship(uuid,uuid,text,text) to authenticated;

create or replace function public.create_guardian_invitation_with_approved_links(
  p_email text,p_full_name text,p_phone text,p_resident_ids uuid[],p_relationship text,p_position text,p_home_address text
)
returns uuid language plpgsql security definer set search_path = ''
as $function$
declare
  v_actor record;
  v_profile_id uuid;
  v_resident_id uuid;
  v_link_id uuid;
  v_link_status text;
begin
  select * into v_actor from qralalay.current_profile();
  if not found or v_actor.role <> 'official' then
    raise exception using errcode='42501',message='Active official profile required';
  end if;
  if coalesce(cardinality(p_resident_ids),0) not between 1 and 25
    or length(trim(coalesce(p_relationship,''))) not between 1 and 100 then
    raise exception using errcode='22023',message='Guardian relationship approval is required';
  end if;
  if exists(select 1 from qralalay.profile_invitation_emails ie join qralalay.profiles p on p.id=ie.profile_id
      where lower(ie.email)=lower(trim(coalesce(p_email,''))) and p.barangay_id<>v_actor.barangay_id)
    or exists(select 1 from auth.users u join qralalay.profiles p on p.auth_user_id=u.id
      where lower(u.email)=lower(trim(coalesce(p_email,''))) and p.barangay_id<>v_actor.barangay_id) then
    raise exception using errcode='42501',message='Guardian invitation is not available';
  end if;
  if exists(select 1 from qralalay.profile_invitation_emails ie join qralalay.profiles p on p.id=ie.profile_id
      where lower(ie.email)=lower(trim(coalesce(p_email,''))) and p.role<>'guardian') then
    raise exception using errcode='23505',message='This email is already assigned to another QRAlalay account role';
  end if;

  v_profile_id := public.create_profile_invitation_with_work_info(
    p_email,p_full_name,p_phone,'guardian','{}'::uuid[],null,p_position,p_home_address
  );
  for v_resident_id in select distinct resident_id from unnest(p_resident_ids) as ids(resident_id) loop
    perform 1 from qralalay.residents r where r.id=v_resident_id and r.barangay_id=v_actor.barangay_id
      and r.registration_status='active' for update;
    if not found then raise exception using errcode='22023',message='Guardian relationship includes an unavailable resident'; end if;
    select gl.id,gl.status into v_link_id,v_link_status from qralalay.guardian_links gl
      where gl.resident_id=v_resident_id and gl.guardian_id=v_profile_id and gl.status in ('pending','verified') for update;
    if found and v_link_status='verified' then continue;
    elsif found then
      update qralalay.guardian_links set relationship=trim(p_relationship),status='verified',
        verified_by=v_actor.profile_id,verified_at=now(),revoked_at=null where id=v_link_id;
    else
      insert into qralalay.guardian_links(barangay_id,resident_id,guardian_id,relationship,status,verified_by,verified_at)
        values(v_actor.barangay_id,v_resident_id,v_profile_id,trim(p_relationship),'verified',v_actor.profile_id,now())
        returning id into v_link_id;
    end if;
    insert into qralalay.audit_logs(barangay_id,actor_id,action,target_type,target_id,result)
      values(v_actor.barangay_id,v_actor.profile_id,'guardian_link.approved_during_registration',
        'guardian_link',v_link_id,'relationship='||trim(p_relationship));
    perform qralalay.enqueue_profile_event_notification(v_actor.barangay_id,v_actor.profile_id,
      v_profile_id,v_resident_id,'guardian_relationship_approved');
    perform qralalay.enqueue_profile_event_notification(v_actor.barangay_id,v_actor.profile_id,
      v_profile_id,v_resident_id,'guardian_invitation_created');
  end loop;
  return v_profile_id;
end;
$function$;
revoke all on function public.create_guardian_invitation_with_approved_links(text,text,text,uuid[],text,text,text) from public,anon;
grant execute on function public.create_guardian_invitation_with_approved_links(text,text,text,uuid[],text,text,text) to authenticated;

create or replace function public.list_my_notifications(p_limit integer default 50)
returns table(notification_id uuid,case_id uuid,event_id uuid,event_type text,created_at timestamptz,read_at timestamptz)
language plpgsql stable security definer set search_path = ''
as $function$
declare v_actor record;
begin
  select * into v_actor from qralalay.current_profile();
  if not found then raise exception using errcode='42501',message='Active profile required'; end if;
  if p_limit not between 1 and 100 then raise exception using errcode='22023',message='Invalid notification limit'; end if;
  return query select n.id,n.case_id,coalesce(n.event_id,n.profile_event_id),n.event_type,n.created_at,n.read_at
    from qralalay.notifications n where n.recipient_id=v_actor.profile_id
    order by n.created_at desc,n.id desc limit p_limit;
end;
$function$;
revoke all on function public.list_my_notifications(integer) from public,anon;
grant execute on function public.list_my_notifications(integer) to authenticated;

create or replace function public.claim_notification_batch(p_limit integer default 50)
returns table(outbox_id uuid,lease_token uuid,expo_token text,event_id uuid,event_type text)
language plpgsql security definer set search_path = ''
as $function$
begin
  if p_limit not between 1 and 100 then raise exception using errcode='22023',message='Invalid batch size'; end if;
  update qralalay.notification_outbox o set status='cancelled',last_error_code='inactive_device_token',
    lease_token=null,lease_until=null,updated_at=now()
  where (o.status='pending' or (o.status='processing' and o.lease_until<now() and o.provider_ticket_id is null))
    and not exists(select 1 from qralalay.device_tokens dt join qralalay.profiles p on p.id=dt.user_id
      and p.is_active where dt.id=o.device_token_id and dt.is_active);
  return query
  with picked as (
    select o.id from qralalay.notification_outbox o
    where ((o.status='pending' and o.next_attempt_at<=now())
       or (o.status='processing' and o.lease_until<now() and o.provider_ticket_id is null))
      and exists(select 1 from qralalay.device_tokens dt join qralalay.profiles p on p.id=dt.user_id
        and p.is_active where dt.id=o.device_token_id and dt.is_active)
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
  join qralalay.device_tokens dt on dt.id=(select o.device_token_id from qralalay.notification_outbox o where o.id=c.id)
    and dt.is_active
  join qralalay.profiles p on p.id=dt.user_id and p.is_active;
end;
$function$;
revoke all on function public.claim_notification_batch(integer) from public,anon,authenticated;
grant execute on function public.claim_notification_batch(integer) to service_role;

commit;
