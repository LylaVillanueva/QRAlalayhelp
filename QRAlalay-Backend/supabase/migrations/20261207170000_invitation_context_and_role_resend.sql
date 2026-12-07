-- Supply trusted profile context to Supabase Auth templates and allow an
-- authorized official to resend an existing pending account invitation for
-- guardians, responders, and officials without creating another Auth user.
begin;

create function public.get_profile_invitation_email_context(p_profile_id uuid)
returns table(
  profile_id uuid,
  full_name text,
  role text,
  barangay_name text,
  has_auth_user boolean,
  email_confirmed boolean,
  auth_invited boolean
)
language plpgsql stable security definer set search_path = ''
as $function$
declare
  v_actor record;
  v_context record;
begin
  select * into v_actor from qralalay.current_profile();
  if not found or v_actor.role <> 'official' then
    raise exception using errcode='42501',message='Active official profile required';
  end if;

  select p.id as profile_id,p.full_name,p.role,b.name as barangay_name,
      (p.auth_user_id is not null) as has_auth_user,
      coalesce(u.email_confirmed_at is not null,false) as email_confirmed,
      coalesce(u.invited_at is not null,false) as auth_invited
    into v_context
    from qralalay.profiles p
    join qralalay.barangays b on b.id=p.barangay_id and b.is_active
    left join auth.users u on u.id=p.auth_user_id
    where p.id=p_profile_id and p.barangay_id=v_actor.barangay_id
      and not p.is_active and p.role in ('official','responder','guardian','resident');
  if not found then
    raise exception using errcode='P0002',message='Pending account invitation not found';
  end if;

  return query select v_context.profile_id,v_context.full_name,v_context.role,v_context.barangay_name,
      v_context.has_auth_user,v_context.email_confirmed,v_context.auth_invited;
end;
$function$;

create function public.prepare_profile_invitation_resend(p_profile_id uuid)
returns table(
  request_id uuid,
  email text,
  auth_user_id uuid,
  full_name text,
  role text,
  barangay_name text
)
language plpgsql security definer set search_path = ''
as $function$
declare
  v_actor record;
  v_request_id uuid;
  v_email text;
  v_auth_user_id uuid;
  v_full_name text;
  v_role text;
  v_barangay_name text;
  v_attempts integer;
begin
  select * into v_actor from qralalay.current_profile();
  if not found or v_actor.role <> 'official' then
    raise exception using errcode='42501',message='Active official profile required';
  end if;

  select ie.email,u.id,p.full_name,p.role,b.name
    into v_email,v_auth_user_id,v_full_name,v_role,v_barangay_name
    from qralalay.profiles p
    join qralalay.barangays b on b.id=p.barangay_id and b.is_active
    join qralalay.profile_invitation_emails ie on ie.profile_id=p.id
    join auth.users u on u.id=p.auth_user_id and lower(u.email)=lower(ie.email)
    where p.id=p_profile_id and p.barangay_id=v_actor.barangay_id
      and p.role in ('official','responder','guardian') and not p.is_active
      and u.invited_at is not null and u.email_confirmed_at is null
      and (u.banned_until is null or u.banned_until <= now())
      and (p.role <> 'guardian' or exists(
        select 1 from qralalay.guardian_links gl
        where gl.guardian_id=p.id and gl.status in ('pending','verified')
      ))
    for update of p;
  if not found then
    raise exception using errcode='P0002',message='Eligible pending account invitation not found';
  end if;

  if exists(
    select 1 from qralalay.audit_logs a
    where a.target_type='profile' and a.target_id=p_profile_id
      and a.action='profile_invitation.resend_requested'
      and a.created_at > now()-interval '5 minutes'
  ) then
    raise exception using errcode='22023',message='Please wait before requesting another invitation';
  end if;
  select count(*)::integer into v_attempts from qralalay.audit_logs a
    where a.target_type='profile' and a.target_id=p_profile_id
      and a.action='profile_invitation.resend_requested'
      and a.created_at > now()-interval '24 hours';
  if v_attempts >= 3 then
    raise exception using errcode='22023',message='Invitation resend limit reached';
  end if;

  insert into qralalay.audit_logs(barangay_id,actor_id,action,target_type,target_id,result)
    values(v_actor.barangay_id,v_actor.profile_id,'profile_invitation.resend_requested',
      'profile',p_profile_id,'requested') returning id into v_request_id;
  return query select v_request_id,v_email,v_auth_user_id,v_full_name,v_role,v_barangay_name;
end;
$function$;

create function public.complete_profile_invitation_resend(
  p_request_id uuid,p_profile_id uuid,p_auth_user_id uuid,p_result text
)
returns boolean
language plpgsql security definer set search_path = ''
as $function$
declare v_request qralalay.audit_logs%rowtype;
begin
  if p_result is null or p_result not in ('auth_accepted','auth_rejected') then
    raise exception using errcode='22023',message='Invalid invitation resend result';
  end if;
  select * into v_request from qralalay.audit_logs a
    where a.id=p_request_id and a.action='profile_invitation.resend_requested'
      and a.target_type='profile' and a.target_id=p_profile_id for update;
  if not found then
    raise exception using errcode='P0002',message='Invitation resend request not found';
  end if;
  if not exists(
    select 1 from qralalay.profiles p
    where p.id=p_profile_id and p.auth_user_id=p_auth_user_id and not p.is_active
  ) then
    raise exception using errcode='23514',message='Invitation account changed during resend';
  end if;
  insert into qralalay.audit_logs(barangay_id,actor_id,action,target_type,target_id,result,correlation_id)
    values(v_request.barangay_id,v_request.actor_id,
      case when p_result='auth_accepted' then 'profile_invitation.resend_accepted'
        else 'profile_invitation.resend_failed' end,
      'profile',p_profile_id,p_result,p_request_id);
  return true;
end;
$function$;

revoke all on function public.get_profile_invitation_email_context(uuid) from public,anon;
revoke all on function public.prepare_profile_invitation_resend(uuid) from public,anon;
revoke all on function public.complete_profile_invitation_resend(uuid,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.get_profile_invitation_email_context(uuid) to authenticated;
grant execute on function public.prepare_profile_invitation_resend(uuid) to authenticated;
grant execute on function public.complete_profile_invitation_resend(uuid,uuid,uuid,text) to service_role;

commit;
