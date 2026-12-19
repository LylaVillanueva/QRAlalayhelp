-- Extend the existing verified public-contact registry to multiple methods.
-- Existing phone RPCs and fields remain available for older clients.
begin;

-- Keep the public study-area identity/location in the existing barangay row so
-- mobile and website clients read the same configuration.
alter table qralalay.barangays
  add column zone_number smallint,
  add column district_number smallint,
  add column locality text,
  add constraint barangays_zone_number_check check (zone_number is null or zone_number > 0),
  add constraint barangays_district_number_check check (district_number is null or district_number > 0),
  add constraint barangays_locality_length_check check (locality is null or length(trim(locality)) between 1 and 150);

do $study_area$
declare
  v_barangay_id uuid;
  v_count integer;
begin
  select count(*)::integer into v_count from qralalay.barangays
  where name='Barangay 206' and is_active;
  if v_count > 1 then
    raise exception 'More than one active Barangay 206 row exists; study-area configuration is ambiguous';
  elsif v_count = 1 then
    select id into v_barangay_id from qralalay.barangays where name='Barangay 206' and is_active;
    update qralalay.barangays set zone_number=19,district_number=2,locality='Tondo, Manila, Philippines'
    where id=v_barangay_id
      and (zone_number is distinct from 19 or district_number is distinct from 2
        or locality is distinct from 'Tondo, Manila, Philippines');
    if found then
      insert into qralalay.audit_logs(barangay_id,actor_id,action,target_type,target_id,result)
      values(v_barangay_id,null,'barangay.configuration_updated','barangay',v_barangay_id,
        'study_area_location_configured');
    end if;
  end if;
end;
$study_area$;

alter table qralalay.barangay_contacts
  add column contact_type text not null default 'phone',
  add column contact_value text;

update qralalay.barangay_contacts
set contact_value = phone;

alter table qralalay.barangay_contacts
  alter column phone drop not null,
  alter column contact_value set not null,
  add constraint barangay_contacts_type_check
    check (contact_type in ('phone','email','facebook','messenger')),
  add constraint barangay_contacts_value_check check (
    (contact_type = 'phone'
      and phone is not null and phone = contact_value
      and contact_value ~ '^\+?[0-9]{3,15}$'
      and regexp_replace(contact_value,'^\+','') <> '911')
    or (contact_type = 'email'
      and phone is null
      and contact_value ~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$')
    or (contact_type = 'facebook'
      and phone is null
      and contact_value ~* '^https://(www\.)?(facebook\.com|fb\.com)/[^[:space:]]+$')
    or (contact_type = 'messenger'
      and phone is null
      and contact_value ~* '^https://(www\.)?(m\.me|messenger\.com)/[^[:space:]]+$')
  );

create or replace function qralalay.sync_barangay_contact_value()
returns trigger
language plpgsql
set search_path = ''
as $function$
begin
  if new.contact_type = 'phone' then
    if tg_op = 'INSERT' or new.phone is distinct from old.phone then
      new.contact_value := new.phone;
    elsif new.contact_value is distinct from old.contact_value then
      new.phone := new.contact_value;
    end if;
  else
    new.phone := null;
  end if;
  return new;
end;
$function$;

create trigger barangay_contact_value_sync
before insert or update of phone,contact_type,contact_value
on qralalay.barangay_contacts
for each row execute function qralalay.sync_barangay_contact_value();

-- Canonicalize common Philippine mobile forms for duplicate detection.
create unique index barangay_contacts_unique_method_value
on qralalay.barangay_contacts (
  barangay_id,
  contact_type,
  lower(trim(case
    when contact_type = 'phone' and contact_value ~ '^09[0-9]{9}$'
      then '+63' || substr(contact_value,2)
    when contact_type = 'phone' and contact_value ~ '^9[0-9]{9}$'
      then '+63' || contact_value
    when contact_type = 'phone' and contact_value ~ '^639[0-9]{9}$'
      then '+' || contact_value
    else contact_value
  end))
);

create or replace function public.list_my_barangay_contacts()
returns table(
  contact_id uuid,
  label text,
  phone text,
  availability text,
  is_primary boolean,
  is_active boolean,
  verified_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_actor record;
begin
  select * into v_actor from qralalay.current_profile();
  if not found then
    raise exception using errcode='42501', message='Active QRAlalay profile required';
  end if;
  return query
    select c.id, c.label, c.phone, c.availability, c.is_primary, c.is_active, c.verified_at
    from qralalay.barangay_contacts c
    where c.barangay_id = v_actor.barangay_id and c.contact_type = 'phone'
      and (v_actor.role = 'official' or (c.is_active and c.verified_by is not null and c.verified_at is not null))
    order by c.is_primary desc, c.label;
end;
$function$;

create or replace function public.list_my_barangay_contact_methods()
returns table(
  contact_id uuid,
  label text,
  contact_type text,
  contact_value text,
  availability text,
  is_primary boolean,
  is_active boolean,
  verified_at timestamptz,
  zone_number smallint,
  district_number smallint,
  locality text
)
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_actor record;
begin
  select * into v_actor from qralalay.current_profile();
  if not found then
    raise exception using errcode='42501', message='Active QRAlalay profile required';
  end if;
  return query
    select c.id, c.label, c.contact_type, c.contact_value, c.availability,
      c.is_primary, c.is_active, c.verified_at, b.zone_number, b.district_number, b.locality
    from qralalay.barangay_contacts c
    join qralalay.barangays b on b.id=c.barangay_id
    where c.barangay_id = v_actor.barangay_id
      and (v_actor.role = 'official' or (c.is_active and c.verified_by is not null and c.verified_at is not null))
    order by c.is_primary desc, c.label, c.contact_type, c.id;
end;
$function$;

create or replace function public.save_barangay_contact_method(
  p_contact_id uuid,
  p_label text,
  p_contact_type text,
  p_contact_value text,
  p_availability text,
  p_is_primary boolean
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor record;
  v_contact qralalay.barangay_contacts%rowtype;
  v_label text := trim(coalesce(p_label,''));
  v_type text := lower(trim(coalesce(p_contact_type,'')));
  v_value text := trim(coalesce(p_contact_value,''));
begin
  select * into v_actor from qralalay.current_profile();
  if not found or v_actor.role <> 'official' then
    raise exception using errcode='42501', message='Active barangay official required';
  end if;
  if length(v_label) not between 1 and 100
    or length(coalesce(p_availability,'')) > 120
    or v_type not in ('phone','email','facebook','messenger') then
    raise exception using errcode='22023', message='Enter a valid contact label, type, and value';
  end if;

  if v_type = 'phone' then
    v_value := regexp_replace(v_value,'[^+0-9]','','g');
    if v_value ~ '^09[0-9]{9}$' then
      v_value := '+63' || substr(v_value,2);
    elsif v_value ~ '^9[0-9]{9}$' then
      v_value := '+63' || v_value;
    elsif v_value ~ '^639[0-9]{9}$' then
      v_value := '+' || v_value;
    end if;
    if v_value !~ '^\+?[0-9]{3,15}$' or regexp_replace(v_value,'^\+','') = '911' then
      raise exception using errcode='22023', message='Enter a valid phone number; 911 cannot be a barangay contact';
    end if;
  elsif v_type = 'email' then
    v_value := lower(v_value);
    if v_value !~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
      raise exception using errcode='22023', message='Enter a valid email address';
    end if;
  elsif v_type = 'facebook' then
    if v_value !~* '^https://(www\.)?(facebook\.com|fb\.com)/[^[:space:]]+$' then
      raise exception using errcode='22023', message='Enter a secure Facebook page URL';
    end if;
  elsif v_type = 'messenger' then
    if v_value !~* '^https://(www\.)?(m\.me|messenger\.com)/[^[:space:]]+$' then
      raise exception using errcode='22023', message='Enter a secure Messenger URL';
    end if;
  end if;

  -- Serialize this barangay/type before checking duplicates. The unique index
  -- remains the final guard for concurrent or out-of-band inserts.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext(v_actor.barangay_id::text), pg_catalog.hashtext(v_type));
  if exists (
    select 1 from qralalay.barangay_contacts c
    where c.barangay_id = v_actor.barangay_id and c.contact_type = v_type
      and c.id is distinct from p_contact_id
      and lower(trim(case
        when v_type = 'phone' and c.contact_value ~ '^09[0-9]{9}$'
          then '+63' || substr(c.contact_value,2)
        when v_type = 'phone' and c.contact_value ~ '^9[0-9]{9}$'
          then '+63' || c.contact_value
        when v_type = 'phone' and c.contact_value ~ '^639[0-9]{9}$'
          then '+' || c.contact_value
        else c.contact_value
      end)) = lower(v_value)
  ) then
    raise exception using errcode='23505', message='This contact method is already listed for the barangay';
  end if;

  if coalesce(p_is_primary,false) and v_type = 'phone' then
    update qralalay.barangay_contacts c set is_primary=false
    where c.barangay_id=v_actor.barangay_id and c.contact_type='phone'
      and c.id is distinct from p_contact_id and c.is_primary;
  end if;

  if p_contact_id is null then
    insert into qralalay.barangay_contacts(
      barangay_id,label,phone,contact_type,contact_value,availability,is_primary,is_active
    ) values (
      v_actor.barangay_id,v_label,case when v_type='phone' then v_value else null end,
      v_type,v_value,nullif(trim(p_availability),''),
      coalesce(p_is_primary,false) and v_type='phone',false
    ) returning * into v_contact;
    insert into qralalay.audit_logs(barangay_id,actor_id,action,target_type,target_id,result)
      values(v_actor.barangay_id,v_actor.profile_id,'barangay_contact.created','barangay_contact',v_contact.id,'unverified');
  else
    select * into v_contact from qralalay.barangay_contacts c
      where c.id=p_contact_id and c.barangay_id=v_actor.barangay_id for update;
    if not found then
      raise exception using errcode='22023', message='Contact is not available to this official';
    end if;
    if v_contact.contact_type is distinct from v_type
      or (case
        when v_contact.contact_type='phone' and v_contact.contact_value ~ '^09[0-9]{9}$'
          then '+63' || substr(v_contact.contact_value,2)
        when v_contact.contact_type='phone' and v_contact.contact_value ~ '^9[0-9]{9}$'
          then '+63' || v_contact.contact_value
        when v_contact.contact_type='phone' and v_contact.contact_value ~ '^639[0-9]{9}$'
          then '+' || v_contact.contact_value
        when v_contact.contact_type='email' then lower(v_contact.contact_value)
        else v_contact.contact_value
      end) is distinct from (case when v_type='email' then lower(v_value) else v_value end) then
      update qralalay.barangay_contacts c set label=v_label,
        phone=case when v_type='phone' then v_value else null end,
        contact_type=v_type,contact_value=v_value,
        availability=nullif(trim(p_availability),''),
        is_primary=coalesce(p_is_primary,false) and v_type='phone',
        is_active=false,verified_by=null,verified_at=null
      where c.id=v_contact.id returning * into v_contact;
    else
      update qralalay.barangay_contacts c set label=v_label,
        phone=case when v_type='phone' then v_value else null end,
        contact_value=v_value,
        availability=nullif(trim(p_availability),''),
        is_primary=coalesce(p_is_primary,false) and v_type='phone'
      where c.id=v_contact.id returning * into v_contact;
    end if;
    insert into qralalay.audit_logs(barangay_id,actor_id,action,target_type,target_id,result)
      values(v_actor.barangay_id,v_actor.profile_id,'barangay_contact.updated','barangay_contact',v_contact.id,
        case when v_contact.is_active then 'active' else 'verification_required' end);
  end if;
  return v_contact.id;
end;
$function$;

-- Preserve the old phone-only RPC for older app versions.
create or replace function public.save_barangay_contact(
  p_contact_id uuid,
  p_label text,
  p_phone text,
  p_availability text,
  p_is_primary boolean
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_phone text := regexp_replace(trim(coalesce(p_phone,'')),'[^+0-9]','','g');
begin
  if length(trim(coalesce(p_label,''))) not between 1 and 100
     or length(coalesce(p_availability,'')) > 120
     or v_phone !~ '^\+?[0-9]{3,15}$'
     or regexp_replace(v_phone,'^\+','') = '911' then
    raise exception using errcode='22023', message='Enter a valid contact label, phone number, and availability';
  end if;
  return public.save_barangay_contact_method(
    p_contact_id,p_label,'phone',p_phone,p_availability,p_is_primary
  );
end;
$function$;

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
  where c.contact_type='phone' and c.is_active and c.verified_by is not null and c.verified_at is not null
  order by c.is_primary desc,c.label,c.id;
$function$;

create or replace function public.list_public_study_area_contact_methods()
returns table(
  contact_id uuid,
  barangay_name text,
  label text,
  contact_type text,
  contact_value text,
  phone text,
  availability text,
  is_primary boolean,
  verified_at timestamptz,
  zone_number smallint,
  district_number smallint,
  locality text
)
language sql stable security definer set search_path = ''
as $function$
  with matching_barangays as (
    select b.id,b.name,b.zone_number,b.district_number,b.locality from qralalay.barangays b
    where b.name='Barangay 206' and b.is_active
  ), selected_barangay as (
    select m.id,m.name,m.zone_number,m.district_number,m.locality from matching_barangays m
    where (select count(*) from matching_barangays)=1
  )
  select c.id,b.name,c.label,c.contact_type,c.contact_value,c.phone,c.availability,c.is_primary,c.verified_at,
    b.zone_number,b.district_number,b.locality
  from qralalay.barangay_contacts c
  join selected_barangay b on b.id=c.barangay_id
  where c.is_active and c.verified_by is not null and c.verified_at is not null
  order by c.is_primary desc,c.label,c.contact_type,c.id;
$function$;

create or replace function public.get_public_qr_view(p_token_hash text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_result jsonb;
begin
  if p_token_hash !~ '^[0-9a-f]{64}$' then
    return jsonb_build_object('active', false);
  end if;
  select jsonb_build_object(
    'active', true,
    'barangayName', b.name,
    'barangayZoneNumber', b.zone_number,
    'barangayDistrictNumber', b.district_number,
    'barangayLocality', b.locality,
    'displayName', case when r.public_disclosure_approved then r.display_name else null end,
    'assistanceInstructions', case when r.public_disclosure_approved then r.assistance_instructions else null end,
    'contacts', coalesce((
      select jsonb_agg(jsonb_build_object(
        'label',bc.label,'contactType',bc.contact_type,'value',bc.contact_value,
        'phone',bc.phone,'availability',bc.availability
      ) order by bc.is_primary desc,bc.label,bc.contact_type)
      from qralalay.barangay_contacts bc
      where bc.barangay_id=b.id and bc.is_active and bc.verified_by is not null and bc.verified_at is not null
    ),'[]'::jsonb)
  ) into v_result
  from qralalay.qr_cards qc
  join qralalay.residents r on r.id=qc.resident_id and r.barangay_id=qc.barangay_id
  join qralalay.barangays b on b.id=qc.barangay_id
  where qc.token_hash=p_token_hash and qc.status='active'
    and r.registration_status='active' and b.is_active;
  return coalesce(v_result,jsonb_build_object('active',false));
end;
$function$;

revoke all on function public.list_my_barangay_contact_methods() from public,anon;
revoke all on function public.save_barangay_contact_method(uuid,text,text,text,text,boolean) from public,anon;
revoke all on function public.list_public_study_area_contact_methods() from public,service_role;
grant execute on function public.list_my_barangay_contact_methods() to authenticated;
grant execute on function public.save_barangay_contact_method(uuid,text,text,text,text,boolean) to authenticated;
grant execute on function public.list_public_study_area_contact_methods() to anon,authenticated;

-- Seed only the user-supplied public phone/email as inactive, unverified
-- records. An authorized official must review and activate each entry.
do $seed$
declare
  v_barangay_id uuid;
  v_barangay_count integer;
begin
  select count(*)::integer into v_barangay_count from qralalay.barangays
  where name='Barangay 206' and is_active;
  if v_barangay_count > 1 then
    raise exception 'More than one active Barangay 206 record exists; contact seed is ambiguous';
  elsif v_barangay_count = 1 then
    select id into v_barangay_id from qralalay.barangays where name='Barangay 206' and is_active;
    if not exists(select 1 from qralalay.barangay_contacts
      where barangay_id=v_barangay_id and contact_type='phone'
      and lower(trim(case
        when contact_value ~ '^09[0-9]{9}$' then '+63' || substr(contact_value,2)
        when contact_value ~ '^9[0-9]{9}$' then '+63' || contact_value
        when contact_value ~ '^639[0-9]{9}$' then '+' || contact_value
        else contact_value
      end))='+639284166000') then
      insert into qralalay.barangay_contacts(
        barangay_id,label,phone,contact_type,contact_value,is_primary,is_active
      ) values(v_barangay_id,'Barangay 206','+639284166000','phone','+639284166000',false,false);
    end if;
    if not exists(select 1 from qralalay.barangay_contacts
      where barangay_id=v_barangay_id and contact_type='email'
      and lower(contact_value)='oskee75@gmail.com') then
      insert into qralalay.barangay_contacts(
        barangay_id,label,phone,contact_type,contact_value,is_primary,is_active
      ) values(v_barangay_id,'Barangay 206',null,'email','oskee75@gmail.com',false,false);
    end if;
  end if;
end;
$seed$;

commit;
