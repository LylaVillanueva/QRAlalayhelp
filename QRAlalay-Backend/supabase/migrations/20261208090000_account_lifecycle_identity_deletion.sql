-- Account lifecycle, duplicate identity protection, and controlled removal of
-- unused accounts. Existing pending accounts are not retroactively marked as
-- pre-authorized; only an explicit official invitation can opt in to automatic
-- activation after email verification.
begin;

alter table qralalay.profiles
  add column activation_authorized_at timestamptz,
  add column activation_authorized_by uuid references qralalay.profiles(id),
  add column activation_blocked boolean not null default false,
  add column activation_blocked_at timestamptz,
  add column activation_blocked_by uuid references qralalay.profiles(id),
  add column activation_block_reason text,
  add column auto_activated_at timestamptz,
  add column deletion_requested_at timestamptz,
  add column deletion_requested_by uuid references qralalay.profiles(id);

alter table qralalay.profiles add constraint profiles_activation_authorization_pair
  check ((activation_authorized_at is null) = (activation_authorized_by is null));
alter table qralalay.profiles add constraint profiles_activation_block_state
  check (
    (not activation_blocked and activation_blocked_at is null
      and activation_blocked_by is null and activation_block_reason is null)
    or (activation_blocked and activation_blocked_at is not null
      and (activation_blocked_by is not null
        or activation_block_reason='pre-existing account suspension'))
  );
alter table qralalay.profiles add constraint profiles_deletion_request_pair
  check ((deletion_requested_at is null) = (deletion_requested_by is null));

-- A pre-existing audited suspension must not be mistaken for a fresh eligible
-- invitation. Other old pending accounts remain manual-activation only because
-- they have no activation_authorized_at value.
update qralalay.profiles p
set activation_blocked=true,
    activation_blocked_at=coalesce(p.updated_at,now()),
    activation_block_reason='pre-existing account suspension'
where not p.is_active
  and exists (
    select 1 from qralalay.audit_logs a
    where a.target_type='profile' and a.target_id=p.id
      and a.action='profile.deactivated'
  );

create or replace function public.normalize_qralalay_email(p_email text)
returns text language sql immutable parallel safe set search_path = ''
as $function$
  select nullif(lower(btrim(p_email)), '')
$function$;

create or replace function public.normalize_qralalay_phone(p_phone text)
returns text language plpgsql immutable parallel safe set search_path = ''
as $function$
declare v_digits text; v_trimmed text;
begin
  v_trimmed:=btrim(coalesce(p_phone,''));
  if v_trimmed='' then return null; end if;
  v_digits:=pg_catalog.regexp_replace(v_trimmed,'[^0-9]','','g');
  if v_digits like '00%' then v_digits:=pg_catalog.substr(v_digits,3); end if;
  if pg_catalog.length(v_digits) between 8 and 15 and v_trimmed like '+%' then
    if pg_catalog.substr(v_digits,1,1)='0' then return null; end if;
    return '+'||v_digits;
  end if;
  if pg_catalog.length(v_digits)=12 and v_digits like '63%' then return '+'||v_digits; end if;
  if pg_catalog.length(v_digits)=11 and v_digits like '09%' then return '+63'||pg_catalog.substr(v_digits,2); end if;
  if pg_catalog.length(v_digits)=10 and v_digits like '9%' then return '+63'||v_digits; end if;
  return null;
end;
$function$;

revoke all on function public.normalize_qralalay_email(text) from public,anon,authenticated;
revoke all on function public.normalize_qralalay_phone(text) from public,anon,authenticated;
grant execute on function public.normalize_qralalay_email(text) to authenticated,service_role,supabase_auth_admin;
grant execute on function public.normalize_qralalay_phone(text) to authenticated,service_role,supabase_auth_admin;

-- Unique normalized keys catch spacing/case and common Philippines mobile
-- formatting variants. Existing duplicates cause this migration to fail closed
-- for review; it never merges or deletes an account.
create unique index profile_invitation_email_normalized_unique
  on qralalay.profile_invitation_emails(public.normalize_qralalay_email(email));
create unique index profiles_phone_normalized_unique
  on qralalay.profiles(public.normalize_qralalay_phone(phone))
  where phone is not null and btrim(phone)<>'';
create unique index profile_invitation_phone_normalized_unique
  on qralalay.profile_invitation_phones(public.normalize_qralalay_phone(phone));
create unique index auth_users_email_normalized_unique
  on auth.users(public.normalize_qralalay_email(email))
  where email is not null and btrim(email)<>'';
create unique index auth_users_phone_normalized_unique
  on auth.users(public.normalize_qralalay_phone(phone))
  where phone is not null and btrim(phone)<>'';

do $migration_check$
begin
  if exists(select 1 from qralalay.profiles p where nullif(btrim(p.phone),'') is not null
      and public.normalize_qralalay_phone(p.phone) is null)
    or exists(select 1 from qralalay.profile_invitation_phones i
      where public.normalize_qralalay_phone(i.phone) is null)
    or exists(select 1 from auth.users u where nullif(btrim(u.phone),'') is not null
      and public.normalize_qralalay_phone(u.phone) is null) then
    raise exception 'Review existing non-empty account mobile values before enabling normalized uniqueness';
  end if;
  if exists(select 1 from qralalay.profile_invitation_emails i where
      public.normalize_qralalay_email(i.email) is null
      or public.normalize_qralalay_email(i.email) !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$')
    or exists(select 1 from auth.users u where u.email is not null and
      (public.normalize_qralalay_email(u.email) is null
        or public.normalize_qralalay_email(u.email) !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$')) then
    raise exception 'Review existing invalid account email values before enabling normalized uniqueness';
  end if;
  if exists(select 1 from qralalay.profiles a join qralalay.profiles b on a.id<b.id
      and public.normalize_qralalay_phone(a.phone)=public.normalize_qralalay_phone(b.phone)
      where a.phone is not null and b.phone is not null)
    or exists(select 1 from qralalay.profile_invitation_phones i join qralalay.profiles p
      on p.id<>i.profile_id and public.normalize_qralalay_phone(p.phone)=public.normalize_qralalay_phone(i.phone))
    or exists(select 1 from qralalay.profile_invitation_emails i join auth.users u
      on public.normalize_qralalay_email(u.email)=public.normalize_qralalay_email(i.email)
      left join qralalay.profiles p on p.auth_user_id=u.id where p.id is distinct from i.profile_id)
    or exists(select 1 from qralalay.profile_invitation_phones i join auth.users u
      on public.normalize_qralalay_phone(u.phone)=public.normalize_qralalay_phone(i.phone)
      left join qralalay.profiles p on p.auth_user_id=u.id where p.id is distinct from i.profile_id)
    or exists(select 1 from qralalay.profiles p join auth.users u
      on public.normalize_qralalay_phone(p.phone)=public.normalize_qralalay_phone(u.phone)
      left join qralalay.profiles linked on linked.auth_user_id=u.id where linked.id is distinct from p.id) then
    raise exception 'Review existing cross-account email or mobile duplicates before deploying account identity protection';
  end if;
end;
$migration_check$;

create or replace function qralalay.enforce_profile_phone_identity()
returns trigger language plpgsql security definer set search_path = ''
as $function$
declare v_phone text;
begin
  if tg_op='UPDATE' and new.phone is not distinct from old.phone then return new; end if;
  new.phone:=nullif(btrim(new.phone),'');
  if new.phone is null then return new; end if;
  v_phone:=public.normalize_qralalay_phone(new.phone);
  if v_phone is null then
    raise exception using errcode='22023',message='Enter a valid mobile number in international or Philippine format';
  end if;
  new.phone:=v_phone;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('qralalay:phone:'||v_phone,0));
  if exists(select 1 from qralalay.profiles p where p.id is distinct from new.id
      and public.normalize_qralalay_phone(p.phone)=v_phone)
    or exists(select 1 from qralalay.profile_invitation_phones i where i.profile_id is distinct from new.id
      and public.normalize_qralalay_phone(i.phone)=v_phone)
    or exists(select 1 from auth.users u where u.id is distinct from new.auth_user_id
      and public.normalize_qralalay_phone(u.phone)=v_phone) then
    raise exception using errcode='23505',message='This mobile number is already used by another QRAlalay account';
  end if;
  return new;
end;
$function$;

create or replace function qralalay.enforce_profile_invitation_email_identity()
returns trigger language plpgsql security definer set search_path = ''
as $function$
declare v_email text;
begin
  v_email:=public.normalize_qralalay_email(new.email);
  if v_email is null or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
    raise exception using errcode='22023',message='Enter a valid email address';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('qralalay:email:'||v_email,0));
  new.email:=v_email;
  if exists(select 1 from qralalay.profile_invitation_emails i
      where i.profile_id is distinct from new.profile_id
        and public.normalize_qralalay_email(i.email)=v_email)
    or exists(select 1 from auth.users u
      left join qralalay.profiles linked on linked.auth_user_id=u.id
      where public.normalize_qralalay_email(u.email)=v_email
        and linked.id is distinct from new.profile_id) then
    raise exception using errcode='23505',message='This email address is already used by another QRAlalay account';
  end if;
  return new;
end;
$function$;

create or replace function qralalay.enforce_profile_invitation_phone_identity()
returns trigger language plpgsql security definer set search_path = ''
as $function$
declare v_phone text;
begin
  v_phone:=public.normalize_qralalay_phone(new.phone);
  if v_phone is null then
    raise exception using errcode='22023',message='Enter a valid mobile number in international or Philippine format';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('qralalay:phone:'||v_phone,0));
  new.phone:=v_phone;
  if exists(select 1 from qralalay.profile_invitation_phones i
      where i.profile_id is distinct from new.profile_id
        and public.normalize_qralalay_phone(i.phone)=v_phone)
    or exists(select 1 from qralalay.profiles p where p.id is distinct from new.profile_id
      and public.normalize_qralalay_phone(p.phone)=v_phone)
    or exists(select 1 from auth.users u where public.normalize_qralalay_phone(u.phone)=v_phone
      and not exists(select 1 from qralalay.profiles linked
        where linked.id=new.profile_id and linked.auth_user_id=u.id)) then
    raise exception using errcode='23505',message='This mobile number is already used by another QRAlalay account';
  end if;
  return new;
end;
$function$;

create or replace function qralalay.enforce_auth_identity_update()
returns trigger language plpgsql security definer set search_path = ''
as $function$
declare v_email text; v_phone text;
begin
  if exists(select 1 from qralalay.profiles p where p.auth_user_id=new.id and p.deletion_requested_at is not null)
    and (new.email is distinct from old.email or new.phone is distinct from old.phone) then
    raise exception using errcode='23514',message='Account removal is in progress';
  end if;
  if new.email is distinct from old.email and new.email is not null then
    v_email:=public.normalize_qralalay_email(new.email);
    if v_email is null or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
      raise exception using errcode='22023',message='Enter a valid email address';
    end if;
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('qralalay:email:'||v_email,0));
    if exists(select 1 from qralalay.profile_invitation_emails i
        join qralalay.profiles p on p.id=i.profile_id
        where public.normalize_qralalay_email(i.email)=v_email and p.auth_user_id is distinct from new.id) then
      raise exception using errcode='23505',message='This email address is already used by another QRAlalay account';
    end if;
    new.email:=v_email;
  end if;
  if new.phone is distinct from old.phone and new.phone is not null then
    v_phone:=public.normalize_qralalay_phone(new.phone);
    if v_phone is null then
      raise exception using errcode='22023',message='Enter a valid mobile number in international or Philippine format';
    end if;
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('qralalay:phone:'||v_phone,0));
    if exists(select 1 from qralalay.profiles p where p.auth_user_id is distinct from new.id
        and public.normalize_qralalay_phone(p.phone)=v_phone)
      or exists(select 1 from qralalay.profile_invitation_phones i
        where public.normalize_qralalay_phone(i.phone)=v_phone
          and not exists(select 1 from qralalay.profiles p where p.id=i.profile_id and p.auth_user_id=new.id)) then
      raise exception using errcode='23505',message='This mobile number is already used by another QRAlalay account';
    end if;
    new.phone:=v_phone;
  end if;
  return new;
end;
$function$;

create or replace function qralalay.enforce_auth_identity_insert()
returns trigger language plpgsql security definer set search_path = ''
as $function$
declare v_profile_id uuid; v_email text; v_phone text;
begin
  begin v_profile_id:=nullif(new.raw_user_meta_data->>'qralalay_profile_id','')::uuid;
  exception when invalid_text_representation then v_profile_id:=null;
  end;
  v_email:=public.normalize_qralalay_email(new.email);
  v_phone:=public.normalize_qralalay_phone(new.phone);
  if v_email is not null then
    if v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
      raise exception using errcode='22023',message='Enter a valid email address';
    end if;
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('qralalay:email:'||v_email,0));
    if exists(select 1 from qralalay.profile_invitation_emails i
        where public.normalize_qralalay_email(i.email)=v_email
          and not exists(select 1 from qralalay.profiles p where p.id=i.profile_id
            and p.id=v_profile_id and p.auth_user_id is null and p.deletion_requested_at is null)) then
      raise exception using errcode='23505',message='This email address is already used by another QRAlalay account';
    end if;
    if exists(select 1 from qralalay.profile_invitation_emails i
        join qralalay.profiles p on p.id=i.profile_id
        where public.normalize_qralalay_email(i.email)=v_email and p.id=v_profile_id
          and (p.auth_user_id is not null or p.deletion_requested_at is not null)) then
      raise exception using errcode='23505',message='This email address is already used by another QRAlalay account';
    end if;
  elsif new.email is not null then
    raise exception using errcode='22023',message='Enter a valid email address';
  end if;
  if v_phone is not null then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('qralalay:phone:'||v_phone,0));
    -- Phone-only Auth sign-up has no profile metadata. Permit the single
    -- eligible, unclaimed invitation matching that verified phone; all other
    -- cross-account matches remain rejected.
    if exists(select 1 from qralalay.profiles p
        where public.normalize_qralalay_phone(p.phone)=v_phone
          and not exists(select 1 from qralalay.profile_invitation_phones i
            join qralalay.profiles invited on invited.id=i.profile_id
            where public.normalize_qralalay_phone(i.phone)=v_phone
              and invited.id=p.id and invited.auth_user_id is null
              and invited.deletion_requested_at is null
              and (v_profile_id is null or invited.id=v_profile_id)))
      or exists(select 1 from qralalay.profile_invitation_phones i
        where public.normalize_qralalay_phone(i.phone)=v_phone
          and not exists(select 1 from qralalay.profiles p where p.id=i.profile_id
            and p.auth_user_id is null and p.deletion_requested_at is null
            and (v_profile_id is null or p.id=v_profile_id))) then
      raise exception using errcode='23505',message='This mobile number is already used by another QRAlalay account';
    end if;
  elsif nullif(btrim(new.phone),'') is not null then
    raise exception using errcode='22023',message='Enter a valid mobile number in international or Philippine format';
  end if;
  if v_email is not null then new.email:=v_email; end if;
  if v_phone is not null then new.phone:=v_phone; end if;
  return new;
end;
$function$;

create or replace function qralalay.sync_auth_email_to_profile()
returns trigger language plpgsql security definer set search_path = ''
as $function$
declare v_profile_id uuid; v_email text;
begin
  if new.email is not distinct from old.email or new.email is null then return new; end if;
  v_email:=public.normalize_qralalay_email(new.email);
  select p.id into v_profile_id from qralalay.profiles p where p.auth_user_id=new.id for update;
  if v_profile_id is not null then
    insert into qralalay.profile_invitation_emails(profile_id,email)
      values(v_profile_id,v_email)
      on conflict(profile_id) do update set email=excluded.email,created_at=now();
  end if;
  return new;
end;
$function$;

drop trigger if exists profiles_enforce_phone_identity on qralalay.profiles;
create trigger profiles_enforce_phone_identity before insert or update of phone on qralalay.profiles
  for each row execute function qralalay.enforce_profile_phone_identity();
drop trigger if exists profile_invitation_emails_enforce_identity on qralalay.profile_invitation_emails;
create trigger profile_invitation_emails_enforce_identity before insert or update on qralalay.profile_invitation_emails
  for each row execute function qralalay.enforce_profile_invitation_email_identity();
drop trigger if exists profile_invitation_phones_enforce_identity on qralalay.profile_invitation_phones;
create trigger profile_invitation_phones_enforce_identity before insert or update on qralalay.profile_invitation_phones
  for each row execute function qralalay.enforce_profile_invitation_phone_identity();
drop trigger if exists auth_users_enforce_qralalay_identity on auth.users;
drop trigger if exists auth_users_enforce_qralalay_identity_insert on auth.users;
create trigger auth_users_enforce_qralalay_identity_insert before insert on auth.users
  for each row execute function qralalay.enforce_auth_identity_insert();
create trigger auth_users_enforce_qralalay_identity before update of email,phone on auth.users
  for each row execute function qralalay.enforce_auth_identity_update();
drop trigger if exists auth_users_sync_qralalay_email on auth.users;
create trigger auth_users_sync_qralalay_email after update of email on auth.users
  for each row execute function qralalay.sync_auth_email_to_profile();

revoke all on function qralalay.enforce_profile_phone_identity() from public,anon,authenticated,service_role;
revoke all on function qralalay.enforce_profile_invitation_email_identity() from public,anon,authenticated,service_role;
revoke all on function qralalay.enforce_profile_invitation_phone_identity() from public,anon,authenticated,service_role;
revoke all on function qralalay.enforce_auth_identity_update() from public,anon,authenticated,service_role;
revoke all on function qralalay.enforce_auth_identity_insert() from public,anon,authenticated,service_role;
revoke all on function qralalay.sync_auth_email_to_profile() from public,anon,authenticated,service_role;

-- Only invitations created by an active official are pre-authorized. Existing
-- Auth accounts and guardian relationship status are left untouched.
create or replace function public.create_profile_invitation(
  p_email text,p_full_name text,p_phone text,p_role text,p_ward_ids uuid[] default '{}',p_relationship text default null
)
returns uuid language plpgsql security definer set search_path = ''
as $function$
declare v_actor record; v_id uuid; v_email text; v_existing_auth_id uuid; v_existing_active boolean; v_resident_id uuid;
begin
  select * into v_actor from qralalay.current_profile();
  if not found or v_actor.role<>'official' then
    raise exception using errcode='42501',message='Active official profile required';
  end if;
  v_email:=public.normalize_qralalay_email(p_email);
  if v_email is null or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
     or length(trim(coalesce(p_full_name,''))) not between 1 and 200
     or p_role not in ('official','guardian','responder','resident')
     or length(coalesce(p_phone,''))>40
     or (coalesce(cardinality(p_ward_ids),0)>0 and (p_role<>'guardian' or length(trim(coalesce(p_relationship,''))) not between 1 and 100))
     or coalesce(cardinality(p_ward_ids),0)>25 then
    raise exception using errcode='22023',message='Invalid account invitation';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('qralalay:email:'||v_email,0));
  select ie.profile_id,p.auth_user_id,p.is_active into v_id,v_existing_auth_id,v_existing_active
    from qralalay.profile_invitation_emails ie join qralalay.profiles p on p.id=ie.profile_id
    where public.normalize_qralalay_email(ie.email)=v_email for update of p;
  if found then
    if v_existing_auth_id is not null or v_existing_active then
      raise exception using errcode='23505',message='This email already belongs to an active or linked profile';
    end if;
    update qralalay.profiles set full_name=trim(p_full_name),phone=nullif(trim(p_phone),''),role=p_role,
      activation_authorized_at=now(),activation_authorized_by=v_actor.profile_id,
      updated_at=now() where id=v_id and deletion_requested_at is null;
    if not found then raise exception using errcode='23514',message='This account is being removed'; end if;
  else
    if exists(select 1 from auth.users u where public.normalize_qralalay_email(u.email)=v_email) then
      raise exception using errcode='23505',message='This email address is already used by another QRAlalay account';
    end if;
    insert into qralalay.profiles(barangay_id,full_name,phone,role,is_active,
      activation_authorized_at,activation_authorized_by)
      values(v_actor.barangay_id,trim(p_full_name),nullif(trim(p_phone),''),p_role,false,now(),v_actor.profile_id)
      returning id into v_id;
    insert into qralalay.profile_invitation_emails(profile_id,email) values(v_id,v_email);
  end if;
  insert into qralalay.audit_logs(barangay_id,actor_id,action,target_type,target_id,result)
    values(v_actor.barangay_id,v_actor.profile_id,'profile.invitation_requested','profile',v_id,'pending; preauthorized email activation');
  if coalesce(cardinality(p_ward_ids),0)>0 then
    foreach v_resident_id in array p_ward_ids loop
      if not exists(select 1 from qralalay.residents r where r.id=v_resident_id and r.barangay_id=v_actor.barangay_id and r.registration_status='active') then
        raise exception using errcode='22023',message='Guardian relationship includes an unavailable resident';
      end if;
      insert into qralalay.guardian_links(barangay_id,resident_id,guardian_id,relationship,status)
        values(v_actor.barangay_id,v_resident_id,v_id,trim(p_relationship),'pending')
        on conflict (resident_id,guardian_id) where status in ('pending','verified') do update set relationship=excluded.relationship
          where qralalay.guardian_links.status='pending';
      insert into qralalay.audit_logs(barangay_id,actor_id,action,target_type,target_id,result)
        select v_actor.barangay_id,v_actor.profile_id,'guardian_link.invited','guardian_link',gl.id,'pending'
        from qralalay.guardian_links gl where gl.resident_id=v_resident_id and gl.guardian_id=v_id;
    end loop;
  end if;
  return v_id;
end;
$function$;

-- Keep the phone-only invitation path compatible with the same canonical
-- identity rules. Reissued phone invitations update both profile and reserved
-- invitation identity atomically; Auth verification still does not activate
-- the profile automatically.
create or replace function public.create_profile_phone_invitation_with_work_info(
  p_phone text,p_full_name text,p_role text,p_ward_ids uuid[],
  p_relationship text,p_position text,p_home_address text
)
returns uuid language plpgsql security definer set search_path = ''
as $function$
declare v_actor record; v_profile_id uuid; v_phone text; v_resident_id uuid;
begin
  select * into v_actor from qralalay.current_profile();
  if not found or v_actor.role<>'official' then
    raise exception using errcode='42501',message='Active official profile required';
  end if;
  v_phone:=public.normalize_qralalay_phone(p_phone);
  if v_phone is null
    or length(trim(coalesce(p_full_name,''))) not between 1 and 200
    or p_role is null or p_role not in ('official','guardian','responder','resident')
    or coalesce(cardinality(p_ward_ids),0)>25
    or (coalesce(cardinality(p_ward_ids),0)>0 and
      (p_role<>'guardian' or length(trim(coalesce(p_relationship,''))) not between 1 and 100))
    or length(coalesce(p_position,''))>100 or length(coalesce(p_home_address,''))>300 then
    raise exception using errcode='22023',message='Invalid phone account invitation';
  end if;

  select p.id into v_profile_id
    from qralalay.profile_invitation_phones i
    join qralalay.profiles p on p.id=i.profile_id
    where public.normalize_qralalay_phone(i.phone)=v_phone
      and p.barangay_id=v_actor.barangay_id and p.auth_user_id is null
      and not p.is_active and p.deletion_requested_at is null
    for update of p;
  if found then
    update qralalay.profiles set full_name=trim(p_full_name),phone=v_phone,role=p_role,
      position=nullif(trim(p_position),''),home_address=nullif(trim(p_home_address),''),updated_at=now()
      where id=v_profile_id;
    update qralalay.profile_invitation_phones set phone=v_phone where profile_id=v_profile_id;
  else
    insert into qralalay.profiles(barangay_id,full_name,phone,role,is_active,"position",home_address)
      values(v_actor.barangay_id,trim(p_full_name),v_phone,p_role,false,
        nullif(trim(p_position),''),nullif(trim(p_home_address),'')) returning id into v_profile_id;
    insert into qralalay.profile_invitation_phones(profile_id,phone) values(v_profile_id,v_phone);
  end if;

  insert into qralalay.audit_logs(barangay_id,actor_id,action,target_type,target_id,result)
    values(v_actor.barangay_id,v_actor.profile_id,'profile.phone_invitation_requested','profile',v_profile_id,'pending');
  if coalesce(cardinality(p_ward_ids),0)>0 then
    foreach v_resident_id in array p_ward_ids loop
      if not exists(select 1 from qralalay.residents r where r.id=v_resident_id
        and r.barangay_id=v_actor.barangay_id and r.registration_status='active') then
        raise exception using errcode='22023',message='Guardian relationship includes an unavailable resident';
      end if;
      insert into qralalay.guardian_links(barangay_id,resident_id,guardian_id,relationship,status)
        values(v_actor.barangay_id,v_resident_id,v_profile_id,trim(p_relationship),'pending')
        on conflict (resident_id,guardian_id) where status in ('pending','verified')
        do update set relationship=excluded.relationship
        where qralalay.guardian_links.status='pending';
      insert into qralalay.audit_logs(barangay_id,actor_id,action,target_type,target_id,result)
        select v_actor.barangay_id,v_actor.profile_id,'guardian_link.invited','guardian_link',gl.id,'pending'
        from qralalay.guardian_links gl where gl.resident_id=v_resident_id and gl.guardian_id=v_profile_id;
    end loop;
  end if;
  return v_profile_id;
end;
$function$;

revoke all on function public.create_profile_phone_invitation_with_work_info(text,text,text,uuid[],text,text,text) from public,anon;
grant execute on function public.create_profile_phone_invitation_with_work_info(text,text,text,uuid[],text,text,text) to authenticated;

create or replace function public.try_activate_pre_authorized_profile(p_auth_user_id uuid)
returns boolean language plpgsql security definer set search_path = ''
as $function$
declare v_profile qralalay.profiles%rowtype; v_auth auth.users%rowtype;
begin
  select * into v_auth from auth.users u where u.id=p_auth_user_id;
  if not found or v_auth.email_confirmed_at is null
    or (v_auth.banned_until is not null and v_auth.banned_until>now()) then return false; end if;
  select p.* into v_profile from qralalay.profiles p
    join qralalay.profile_invitation_emails ie on ie.profile_id=p.id
    where p.auth_user_id=p_auth_user_id
      and public.normalize_qralalay_email(ie.email)=public.normalize_qralalay_email(v_auth.email)
      and p.activation_authorized_at is not null and p.activation_authorized_by is not null
      and not p.activation_blocked and p.deletion_requested_at is null
      and not p.is_active
    for update of p;
  if not found then return false; end if;
  update qralalay.profiles set is_active=true,auto_activated_at=now(),updated_at=now()
    where id=v_profile.id and not activation_blocked and deletion_requested_at is null and not is_active;
  if not found then return false; end if;
  insert into qralalay.audit_logs(barangay_id,actor_id,action,target_type,target_id,result)
    values(v_profile.barangay_id,null,'profile.automatically_activated','profile',v_profile.id,
      'authorized invitation; verified email');
  return true;
end;
$function$;

create or replace function qralalay.activate_after_auth_email_confirmation()
returns trigger language plpgsql security definer set search_path = ''
as $function$
begin
  if old.email_confirmed_at is null and new.email_confirmed_at is not null then
    perform public.try_activate_pre_authorized_profile(new.id);
  end if;
  return new;
end;
$function$;

create or replace function qralalay.activate_after_profile_auth_link()
returns trigger language plpgsql security definer set search_path = ''
as $function$
begin
  if old.auth_user_id is distinct from new.auth_user_id and new.auth_user_id is not null then
    perform public.try_activate_pre_authorized_profile(new.auth_user_id);
  end if;
  return new;
end;
$function$;

drop trigger if exists auth_users_activate_pre_authorized_profile on auth.users;
create trigger auth_users_activate_pre_authorized_profile after update of email_confirmed_at on auth.users
  for each row execute function qralalay.activate_after_auth_email_confirmation();
drop trigger if exists profiles_activate_after_auth_link on qralalay.profiles;
create trigger profiles_activate_after_auth_link after update of auth_user_id on qralalay.profiles
  for each row execute function qralalay.activate_after_profile_auth_link();
revoke all on function public.try_activate_pre_authorized_profile(uuid) from public,anon,authenticated;
revoke all on function qralalay.activate_after_auth_email_confirmation() from public,anon,authenticated,service_role;
revoke all on function qralalay.activate_after_profile_auth_link() from public,anon,authenticated,service_role;

-- Explicitly setting an account inactive creates a durable block against
-- automatic activation. Only a later explicit official activation clears it.
create or replace function public.set_profile_active(p_profile_id uuid,p_active boolean,p_reason text)
returns uuid language plpgsql security definer set search_path = ''
as $function$
declare v_actor record; v_target qralalay.profiles%rowtype; v_other_official_exists boolean;
begin
  select * into v_actor from qralalay.current_profile();
  if not found or v_actor.role<>'official' then raise exception using errcode='42501',message='Active official profile required'; end if;
  if length(trim(coalesce(p_reason,''))) not between 1 and 1000 then raise exception using errcode='22023',message='Account status reason required'; end if;
  select * into v_target from qralalay.profiles p where p.id=p_profile_id and p.barangay_id=v_actor.barangay_id for update;
  if not found then raise exception using errcode='P0002',message='Profile not found'; end if;
  if v_target.deletion_requested_at is not null then raise exception using errcode='23514',message='This account is being removed'; end if;
  if p_active and (v_target.auth_user_id is null or not exists(
      select 1 from auth.users u where u.id=v_target.auth_user_id
        and (u.email_confirmed_at is not null or (u.phone_confirmed_at is not null and exists(
          select 1 from qralalay.profile_invitation_phones i
          where i.profile_id=v_target.id
            and public.normalize_qralalay_phone(i.phone)=public.normalize_qralalay_phone(u.phone)
        ))) and (u.banned_until is null or u.banned_until<=now())
    )) then raise exception using errcode='23514',message='The invited user must verify their email or phone before activation'; end if;
  if not p_active then
    if v_target.id=v_actor.profile_id then raise exception using errcode='23514',message='An official cannot deactivate their own account'; end if;
    if v_target.role='official' and v_target.is_active then
      select exists(select 1 from qralalay.profiles p where p.barangay_id=v_actor.barangay_id and p.role='official' and p.is_active and p.id<>v_target.id)
        into v_other_official_exists;
      if not v_other_official_exists then raise exception using errcode='23514',message='Keep at least one active official'; end if;
    end if;
    if v_target.role='guardian' and exists(select 1 from qralalay.guardian_links gl where gl.guardian_id=v_target.id and gl.status='verified') then
      raise exception using errcode='23514',message='Reassign or revoke verified guardian links first';
    end if;
    if v_target.role='responder' and exists(select 1 from qralalay.case_assignments ca where ca.responder_id=v_target.id and ca.status in ('pending_acceptance','accepted')) then
      raise exception using errcode='23514',message='Reassign active responder cases first';
    end if;
  end if;
  update qralalay.profiles set is_active=p_active,activation_blocked=not p_active,
    activation_blocked_at=case when p_active then null else now() end,
    activation_blocked_by=case when p_active then null else v_actor.profile_id end,
    activation_block_reason=case when p_active then null else trim(p_reason) end,
    activation_authorized_at=case when p_active then coalesce(activation_authorized_at,now()) else activation_authorized_at end,
    activation_authorized_by=case when p_active then coalesce(activation_authorized_by,v_actor.profile_id) else activation_authorized_by end,
    updated_at=now() where id=p_profile_id;
  insert into qralalay.audit_logs(barangay_id,actor_id,action,target_type,target_id,result)
    values(v_actor.barangay_id,v_actor.profile_id,case when p_active then 'profile.activated' else 'profile.deactivated' end,'profile',p_profile_id,trim(p_reason));
  return v_target.auth_user_id;
end;
$function$;

create table qralalay.profile_deletion_requests (
  id uuid primary key default gen_random_uuid(),
  target_profile_id uuid not null unique,
  target_auth_user_id uuid,
  actor_profile_id uuid not null,
  barangay_id uuid not null,
  profile_photo_path text,
  reason text not null check (length(trim(reason)) between 3 and 500),
  status text not null default 'pending' check (status in ('pending','completed')),
  requested_at timestamptz not null default now(),
  completed_at timestamptz
);
alter table qralalay.profile_deletion_requests enable row level security;
revoke all on qralalay.profile_deletion_requests from public,anon,authenticated,service_role;
create index profile_deletion_requests_status_idx on qralalay.profile_deletion_requests(status,requested_at);

create or replace function qralalay.profile_deletion_block_reason(p_profile_id uuid)
returns text language plpgsql stable security definer set search_path = ''
as $function$
declare v_profile qralalay.profiles%rowtype;
begin
  select * into v_profile from qralalay.profiles p where p.id=p_profile_id;
  if not found then return 'Account not found'; end if;
  if v_profile.is_active then return 'Deactivate this account before removal'; end if;
  if v_profile.auth_user_id is not null and exists(select 1 from auth.users u
      where u.id=v_profile.auth_user_id and u.last_sign_in_at is not null) then
    return 'This account has signed in; keep it and deactivate it instead';
  end if;
  if exists(select 1 from qralalay.guardian_links gl where gl.guardian_id=p_profile_id or gl.verified_by=p_profile_id)
    or exists(select 1 from qralalay.residents r where r.user_id=p_profile_id or r.created_by=p_profile_id or r.disclosure_approved_by=p_profile_id)
    or exists(select 1 from qralalay.barangay_contacts c where c.verified_by=p_profile_id)
    or exists(select 1 from qralalay.qr_cards q where q.issued_by=p_profile_id)
    or exists(select 1 from qralalay.assistance_cases c where c.acknowledged_by=p_profile_id or c.closed_by=p_profile_id)
    or exists(select 1 from qralalay.case_assignments a where a.responder_id=p_profile_id or a.assigned_by=p_profile_id)
    or exists(select 1 from qralalay.safety_observations o where o.observer_id=p_profile_id)
    or exists(select 1 from qralalay.case_reports r where r.submitted_by=p_profile_id or r.reviewed_by=p_profile_id)
    or exists(select 1 from qralalay.case_events e where e.actor_id=p_profile_id)
    or exists(select 1 from qralalay.profile_events e where e.actor_id=p_profile_id or e.recipient_id=p_profile_id)
    or exists(select 1 from qralalay.notifications n where n.recipient_id=p_profile_id)
    or exists(select 1 from qralalay.device_tokens d where d.user_id=p_profile_id)
    or exists(select 1 from qralalay.audit_logs a where a.actor_id=p_profile_id)
    or exists(select 1 from qralalay.resident_photo_consents e where e.recorded_by=p_profile_id) then
    return 'This account is referenced by relationships, operational records, or audit history';
  end if;
  if exists(select 1 from qralalay.profiles p where p.activation_authorized_by=p_profile_id
      or p.activation_blocked_by=p_profile_id or p.deletion_requested_by=p_profile_id) then
    return 'This account is referenced by another account lifecycle record';
  end if;
  return null;
end;
$function$;
revoke all on function qralalay.profile_deletion_block_reason(uuid) from public,anon,authenticated,service_role;

create function public.list_barangay_account_management_status()
returns table(profile_id uuid,email_confirmed boolean,phone_confirmed boolean,has_auth_user boolean,
  activation_preauthorized boolean,activation_verification_satisfied boolean,
  can_delete boolean,delete_block_reason text,deletion_pending boolean)
language plpgsql stable security definer set search_path = ''
as $function$
declare v_actor record;
begin
  select * into v_actor from qralalay.current_profile();
  if not found or v_actor.role<>'official' then raise exception using errcode='42501',message='Active official profile required'; end if;
  return query select p.id,coalesce(u.email_confirmed_at is not null,false),
    coalesce(u.phone_confirmed_at is not null,false),(u.id is not null),
    p.activation_authorized_at is not null and not p.activation_blocked,
    coalesce(u.email_confirmed_at is not null,false) or coalesce(
      u.phone_confirmed_at is not null and exists(
        select 1 from qralalay.profile_invitation_phones i
        where i.profile_id=p.id
          and public.normalize_qralalay_phone(i.phone)=public.normalize_qralalay_phone(u.phone)
      ),false),
    p.deletion_requested_at is not null or qralalay.profile_deletion_block_reason(p.id) is null,
    qralalay.profile_deletion_block_reason(p.id),p.deletion_requested_at is not null
  from qralalay.profiles p left join auth.users u on u.id=p.auth_user_id
  where p.barangay_id=v_actor.barangay_id order by p.full_name,p.id;
end;
$function$;

-- A profile marked for removal cannot receive another confirmation email.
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
      and (p.role<>'guardian' or exists(
        select 1 from qralalay.guardian_links gl
        where gl.guardian_id=p.id and gl.status in ('pending','verified')
      ))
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

create function public.prepare_profile_account_deletion(p_profile_id uuid,p_reason text)
returns uuid
language plpgsql security definer set search_path = ''
as $function$
declare v_actor record; v_target qralalay.profiles%rowtype; v_request qralalay.profile_deletion_requests%rowtype; v_block text;
begin
  select * into v_actor from qralalay.current_profile();
  if not found or v_actor.role<>'official' then raise exception using errcode='42501',message='Active official profile required'; end if;
  if length(trim(coalesce(p_reason,''))) not between 3 and 500 then raise exception using errcode='22023',message='A deletion reason is required'; end if;
  select * into v_target from qralalay.profiles p where p.id=p_profile_id and p.barangay_id=v_actor.barangay_id for update;
  if not found or v_target.id=v_actor.profile_id then raise exception using errcode='P0002',message='Eligible account not found'; end if;
  v_block:=qralalay.profile_deletion_block_reason(v_target.id);
  if v_block is not null then
    raise exception using errcode='23514',message=v_block;
  end if;
  select * into v_request from qralalay.profile_deletion_requests d
    where d.target_profile_id=v_target.id and d.status='pending' for update;
  if found then
    if v_request.barangay_id<>v_actor.barangay_id then raise exception using errcode='42501',message='Account removal is not available'; end if;
    return v_request.id;
  end if;
  insert into qralalay.profile_deletion_requests(target_profile_id,target_auth_user_id,actor_profile_id,barangay_id,profile_photo_path,reason)
    values(v_target.id,v_target.auth_user_id,v_actor.profile_id,v_actor.barangay_id,v_target.photo_path,trim(p_reason))
    returning * into v_request;
  update qralalay.profiles set deletion_requested_at=now(),deletion_requested_by=v_actor.profile_id,
    activation_blocked=true,activation_blocked_at=now(),activation_blocked_by=v_actor.profile_id,
    activation_block_reason='account removal in progress',updated_at=now()
    where id=v_target.id;
  insert into qralalay.audit_logs(barangay_id,actor_id,action,target_type,target_id,result,correlation_id)
    values(v_actor.barangay_id,v_actor.profile_id,'profile.account_deletion_requested','profile',v_target.id,trim(p_reason),v_request.id);
  return v_request.id;
end;
$function$;

create function public.get_profile_account_deletion_context(p_request_id uuid)
returns table(target_profile_id uuid,auth_user_id uuid,profile_photo_path text)
language plpgsql stable security definer set search_path = ''
as $function$
begin
  return query select d.target_profile_id,d.target_auth_user_id,d.profile_photo_path
    from qralalay.profile_deletion_requests d where d.id=p_request_id and d.status='pending';
end;
$function$;

create function public.finalize_profile_account_deletion(p_request_id uuid)
returns boolean language plpgsql security definer set search_path = ''
as $function$
declare v_request qralalay.profile_deletion_requests%rowtype; v_target qralalay.profiles%rowtype; v_block text;
begin
  select * into v_request from qralalay.profile_deletion_requests d where d.id=p_request_id and d.status='pending' for update;
  if not found then raise exception using errcode='P0002',message='Pending account removal was not found'; end if;
  select * into v_target from qralalay.profiles p where p.id=v_request.target_profile_id for update;
  if not found or v_target.is_active or v_target.deletion_requested_at is null then
    raise exception using errcode='23514',message='The account is no longer eligible for removal';
  end if;
  if v_request.target_auth_user_id is not null and exists(select 1 from auth.users u where u.id=v_request.target_auth_user_id) then
    raise exception using errcode='23514',message='The Auth account has not been removed';
  end if;
  if v_request.profile_photo_path is not null and exists(select 1 from storage.objects o
      where o.bucket_id='profile-photos' and o.name=v_request.profile_photo_path) then
    raise exception using errcode='23514',message='The profile photograph has not been removed';
  end if;
  v_block:=qralalay.profile_deletion_block_reason(v_target.id);
  if v_block is not null then raise exception using errcode='23514',message=v_block; end if;
  insert into qralalay.audit_logs(barangay_id,actor_id,action,target_type,target_id,result,correlation_id)
    values(v_request.barangay_id,v_request.actor_profile_id,'profile.account_deleted','profile',v_target.id,v_request.reason,v_request.id);
  delete from qralalay.profiles where id=v_target.id;
  update qralalay.profile_deletion_requests set status='completed',completed_at=now(),
    target_auth_user_id=null,profile_photo_path=null where id=v_request.id;
  return true;
end;
$function$;

revoke all on function public.list_barangay_account_management_status() from public,anon;
revoke all on function public.prepare_profile_account_deletion(uuid,text) from public,anon;
revoke all on function public.get_profile_account_deletion_context(uuid) from public,anon,authenticated;
revoke all on function public.finalize_profile_account_deletion(uuid) from public,anon,authenticated;
grant execute on function public.list_barangay_account_management_status() to authenticated;
grant execute on function public.prepare_profile_account_deletion(uuid,text) to authenticated;
grant execute on function public.get_profile_account_deletion_context(uuid) to service_role;
grant execute on function public.finalize_profile_account_deletion(uuid) to service_role;

create or replace function qralalay.prevent_guardian_link_during_profile_deletion()
returns trigger language plpgsql security definer set search_path = ''
as $function$
begin
  if new.status in ('pending','verified') and exists(select 1 from qralalay.profiles p
      where p.id=new.guardian_id and p.deletion_requested_at is not null) then
    raise exception using errcode='23514',message='This guardian account is being removed';
  end if;
  return new;
end;
$function$;
drop trigger if exists guardian_links_block_deleting_profile on qralalay.guardian_links;
create trigger guardian_links_block_deleting_profile before insert or update of guardian_id,status on qralalay.guardian_links
  for each row execute function qralalay.prevent_guardian_link_during_profile_deletion();
revoke all on function qralalay.prevent_guardian_link_during_profile_deletion() from public,anon,authenticated,service_role;

create or replace function qralalay.prevent_profile_edit_during_deletion()
returns trigger language plpgsql security definer set search_path = ''
as $function$
begin
  if old.deletion_requested_at is not null and (
    new.deletion_requested_at is distinct from old.deletion_requested_at
    or new.deletion_requested_by is distinct from old.deletion_requested_by
    or new.full_name is distinct from old.full_name
    or new.phone is distinct from old.phone
    or new.role is distinct from old.role
    or new.barangay_id is distinct from old.barangay_id
    or new.position is distinct from old.position
    or new.home_address is distinct from old.home_address
    or new.photo_path is distinct from old.photo_path
    or new.is_active is distinct from old.is_active
    or (old.auth_user_id is null and new.auth_user_id is not null)
  ) then
    raise exception using errcode='23514',message='Account removal is in progress';
  end if;
  return new;
end;
$function$;
drop trigger if exists profiles_block_edit_during_deletion on qralalay.profiles;
create trigger profiles_block_edit_during_deletion before update on qralalay.profiles
  for each row execute function qralalay.prevent_profile_edit_during_deletion();
revoke all on function qralalay.prevent_profile_edit_during_deletion() from public,anon,authenticated,service_role;

commit;
