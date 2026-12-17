-- A guardian account invitation is separate from approval of any guardian
-- relationship. Allow an authorized official to resend an eligible pending
-- account invitation even when no resident link exists yet.
begin;

create or replace function public.prepare_profile_invitation_resend(p_profile_id uuid)
returns table(request_id uuid,email text,auth_user_id uuid,full_name text,role text,barangay_name text)
language plpgsql security definer set search_path = ''
as $function$
declare v_actor record; v_request_id uuid; v_email text; v_auth_user_id uuid;
  v_full_name text; v_role text; v_barangay_name text; v_attempts integer;
begin
  select * into v_actor from qralalay.current_profile();
  if not found or v_actor.role<>'official' then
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
      and p.deletion_requested_at is null
      and u.invited_at is not null and u.email_confirmed_at is null
      and (u.banned_until is null or u.banned_until<=now())
    for update of p;
  if not found then
    raise exception using errcode='P0002',message='Eligible pending account invitation not found';
  end if;
  if exists(select 1 from qralalay.audit_logs a where a.target_type='profile' and a.target_id=p_profile_id
      and a.action='profile_invitation.resend_requested' and a.created_at>now()-interval '5 minutes') then
    raise exception using errcode='22023',message='Please wait before requesting another invitation';
  end if;
  select count(*)::integer into v_attempts from qralalay.audit_logs a
    where a.target_type='profile' and a.target_id=p_profile_id
      and a.action='profile_invitation.resend_requested' and a.created_at>now()-interval '24 hours';
  if v_attempts>=3 then
    raise exception using errcode='22023',message='Invitation resend limit reached';
  end if;
  insert into qralalay.audit_logs(barangay_id,actor_id,action,target_type,target_id,result)
    values(v_actor.barangay_id,v_actor.profile_id,'profile_invitation.resend_requested','profile',p_profile_id,'requested')
    returning id into v_request_id;
  return query select v_request_id,v_email,v_auth_user_id,v_full_name,v_role,v_barangay_name;
end;
$function$;

revoke all on function public.prepare_profile_invitation_resend(uuid) from public,anon;
grant execute on function public.prepare_profile_invitation_resend(uuid) to authenticated;

commit;
