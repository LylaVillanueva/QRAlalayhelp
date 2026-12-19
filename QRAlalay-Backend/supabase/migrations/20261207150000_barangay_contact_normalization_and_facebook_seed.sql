-- Extend contact-value normalization after the original contact migration was
-- applied. Never edit 20261207110000 in place: it is part of hosted history.
begin;

create or replace function qralalay.normalized_barangay_contact_value(p_type text,p_value text)
returns text
language sql
immutable
strict
set search_path = ''
as $function$
  select lower(trim(case
    when p_type='phone' and p_value ~ '^09[0-9]{9}$' then '+63' || substr(p_value,2)
    when p_type='phone' and p_value ~ '^9[0-9]{9}$' then '+63' || p_value
    when p_type='phone' and p_value ~ '^639[0-9]{9}$' then '+' || p_value
    when p_type in ('facebook','messenger')
      then regexp_replace(regexp_replace(trim(p_value),'^https://www[.]','https://','i'),'/+$','')
    else trim(p_value)
  end));
$function$;

revoke all on function qralalay.normalized_barangay_contact_value(text,text)
  from public,anon,authenticated,service_role;

do $duplicate_check$
begin
  if exists (
    select 1
    from qralalay.barangay_contacts c
    group by c.barangay_id,c.contact_type,
      qralalay.normalized_barangay_contact_value(c.contact_type,c.contact_value)
    having count(*) > 1
  ) then
    raise exception 'Contact normalization found duplicate existing methods; resolve duplicates before applying this migration';
  end if;
end;
$duplicate_check$;

drop index qralalay.barangay_contacts_unique_method_value;
create unique index barangay_contacts_unique_method_value
  on qralalay.barangay_contacts (
    barangay_id,
    contact_type,
    qralalay.normalized_barangay_contact_value(contact_type,contact_value)
  );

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

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext(v_actor.barangay_id::text),pg_catalog.hashtext(v_type)
  );
  if exists (
    select 1 from qralalay.barangay_contacts c
    where c.barangay_id=v_actor.barangay_id and c.contact_type=v_type
      and c.id is distinct from p_contact_id
      and qralalay.normalized_barangay_contact_value(c.contact_type,c.contact_value)
        = qralalay.normalized_barangay_contact_value(v_type,v_value)
  ) then
    raise exception using errcode='23505', message='This contact method is already listed for the barangay';
  end if;

  if coalesce(p_is_primary,false) and v_type='phone' then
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
      values(v_actor.barangay_id,v_actor.profile_id,'barangay_contact.created',
        'barangay_contact',v_contact.id,'unverified');
  else
    select * into v_contact from qralalay.barangay_contacts c
      where c.id=p_contact_id and c.barangay_id=v_actor.barangay_id for update;
    if not found then
      raise exception using errcode='22023', message='Contact is not available to this official';
    end if;
    if v_contact.contact_type is distinct from v_type
      or qralalay.normalized_barangay_contact_value(v_contact.contact_type,v_contact.contact_value)
        is distinct from qralalay.normalized_barangay_contact_value(v_type,v_value) then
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
        contact_value=v_value,availability=nullif(trim(p_availability),''),
        is_primary=coalesce(p_is_primary,false) and v_type='phone'
      where c.id=v_contact.id returning * into v_contact;
    end if;
    insert into qralalay.audit_logs(barangay_id,actor_id,action,target_type,target_id,result)
      values(v_actor.barangay_id,v_actor.profile_id,'barangay_contact.updated',
        'barangay_contact',v_contact.id,
        case when v_contact.is_active then 'active' else 'verification_required' end);
  end if;
  return v_contact.id;
end;
$function$;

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
    select id into v_barangay_id from qralalay.barangays
    where name='Barangay 206' and is_active;
    if not exists (
      select 1 from qralalay.barangay_contacts c
      where c.barangay_id=v_barangay_id and c.contact_type='facebook'
        and qralalay.normalized_barangay_contact_value(c.contact_type,c.contact_value)
          ='https://www.facebook.com/profile.php?id=100063981734646'
    ) then
      insert into qralalay.barangay_contacts(
        barangay_id,label,phone,contact_type,contact_value,is_primary,is_active
      ) values(
        v_barangay_id,'Barangay 206',null,'facebook',
        'https://www.facebook.com/profile.php?id=100063981734646',false,false
      );
    end if;
  end if;
end;
$seed$;

commit;
