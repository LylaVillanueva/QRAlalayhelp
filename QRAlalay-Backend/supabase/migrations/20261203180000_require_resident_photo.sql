-- Resident photographs are required for active residents.
--
-- * A QR card (the step that completes registration) cannot be issued until
--   the resident has a private photo that is actually stored: the object must
--   exist in the private bucket as a non-empty JPEG, PNG or WebP image.
-- * A photo path is only accepted after its object has been uploaded.
-- * Officials cannot remove an active resident's photo; they replace it.
-- * Existing residents without a photo stay valid and keep their current QR
--   card, scans and cases. The first edit of their details, or a new QR card,
--   requires a photo to be added first.
--
-- Photos stay in the private profile-photos bucket under the existing storage
-- policies; nothing here exposes them to anonymous or public QR callers.
-- Function bodies are unchanged apart from the marked photo checks.
begin;

-- True only when the resident's photo path points at an object that is really
-- in the private bucket, is an allowed image type and is not empty. A path on
-- its own is not proof that the upload finished.
create or replace function qralalay.resident_photo_stored(p_resident_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $function$
  select exists(
    select 1
    from qralalay.residents r
    join storage.objects o on o.bucket_id='profile-photos' and o.name=r.photo_path
    where r.id=p_resident_id
      and r.photo_path is not null
      and coalesce((o.metadata->>'size')::bigint,0) > 0
      and o.metadata->>'mimetype' in ('image/jpeg','image/png','image/webp')
  );
$function$;
revoke all on function qralalay.resident_photo_stored(uuid) from public,anon,authenticated;

create or replace function public.update_resident_fields(p_resident_id uuid,p_changes jsonb)
returns table(
  resident_id uuid, full_name text, phone text, address text, resident_category text,
  display_name text, assistance_instructions text, registration_status text,
  date_of_birth date, public_disclosure_approved boolean, disclosure_reference text,
  disclosure_approved_by uuid, disclosure_approved_at timestamptz, photo_path text,
  guardian_id uuid, guardian_name text, guardian_phone text, guardian_relationship text,
  qr_card_id uuid, qr_card_issued_at timestamptz, qr_card_reexportable boolean
)
language plpgsql security definer set search_path = ''
as $function$
declare
  v_actor record;
  v_resident qralalay.residents%rowtype;
  v_field text;
  v_fields text;
  v_date_of_birth date;
begin
  select * into v_actor from qralalay.current_profile();
  if not found or v_actor.role <> 'official' then
    raise exception using errcode='42501', message='Active official profile required';
  end if;
  if p_changes is null or jsonb_typeof(p_changes) <> 'object' or p_changes = '{}'::jsonb then
    raise exception using errcode='22023', message='Resident changes must be a non-empty object';
  end if;
  if exists (
    select 1 from jsonb_object_keys(p_changes) as fields(field_name)
    where field_name not in (
      'full_name','phone','address','resident_category','display_name',
      'assistance_instructions','date_of_birth'
    )
  ) then
    raise exception using errcode='22023', message='Unsupported resident update field';
  end if;

  select * into v_resident from qralalay.residents r
    where r.id=p_resident_id and r.barangay_id=v_actor.barangay_id for update;
  if not found then raise exception using errcode='P0002', message='Resident not found'; end if;
  if v_resident.registration_status='active' and not qralalay.resident_photo_stored(v_resident.id) then
    raise exception using errcode='22023', message='Resident photo required';
  end if;

  if p_changes ? 'full_name' and (
    jsonb_typeof(p_changes->'full_name') <> 'string'
    or length(trim(p_changes->>'full_name')) not between 1 and 200
  ) then
    raise exception using errcode='22023', message='Invalid resident name';
  end if;
  foreach v_field in array array['phone','address','resident_category','display_name','assistance_instructions'] loop
    if p_changes ? v_field and jsonb_typeof(p_changes->v_field) not in ('string','null') then
      raise exception using errcode='22023', message='Invalid resident text field';
    end if;
  end loop;
  if p_changes ? 'address' and jsonb_typeof(p_changes->'address')='string'
     and length(p_changes->>'address') > 1000 then
    raise exception using errcode='22023', message='Invalid resident address';
  end if;
  if p_changes ? 'assistance_instructions' and jsonb_typeof(p_changes->'assistance_instructions')='string'
     and length(p_changes->>'assistance_instructions') > 1000 then
    raise exception using errcode='22023', message='Invalid assistance instructions';
  end if;
  if p_changes ? 'date_of_birth' then
    if jsonb_typeof(p_changes->'date_of_birth') not in ('string','null') then
      raise exception using errcode='22023', message='Invalid date of birth';
    end if;
    if jsonb_typeof(p_changes->'date_of_birth')='null' then
      v_date_of_birth := null;
    else
      begin
        v_date_of_birth := (p_changes->>'date_of_birth')::date;
      exception when others then
        raise exception using errcode='22023', message='Invalid date of birth';
      end;
      if v_date_of_birth > current_date then
        raise exception using errcode='22023', message='Date of birth cannot be in the future';
      end if;
    end if;
  end if;

  update qralalay.residents r set
    full_name = case when p_changes ? 'full_name' then trim(p_changes->>'full_name') else r.full_name end,
    phone = case when p_changes ? 'phone' then nullif(trim(p_changes->>'phone'),'') else r.phone end,
    address = case when p_changes ? 'address' then nullif(trim(p_changes->>'address'),'') else r.address end,
    resident_category = case when p_changes ? 'resident_category' then nullif(trim(p_changes->>'resident_category'),'') else r.resident_category end,
    display_name = case when p_changes ? 'display_name' then nullif(trim(p_changes->>'display_name'),'') else r.display_name end,
    assistance_instructions = case when p_changes ? 'assistance_instructions' then nullif(trim(p_changes->>'assistance_instructions'),'') else r.assistance_instructions end,
    date_of_birth = case when p_changes ? 'date_of_birth' then v_date_of_birth else r.date_of_birth end,
    updated_at = now()
  where r.id=p_resident_id;

  select string_agg(field_name,',' order by field_name) into v_fields
  from jsonb_object_keys(p_changes) as fields(field_name);
  insert into qralalay.audit_logs(barangay_id,actor_id,action,target_type,target_id,result)
    values(v_actor.barangay_id,v_actor.profile_id,'resident.updated','resident',p_resident_id,'fields:'||v_fields);
  return query select * from public.get_resident_edit_details(p_resident_id);
end;
$function$;

create or replace function public.issue_qr_card_secure(
  p_card_id uuid,p_resident_id uuid,p_token_hash text,p_encrypted_token text
)
returns uuid
language plpgsql security definer set search_path = ''
as $function$
declare v_actor record; v_resident qralalay.residents%rowtype;
begin
  select * into v_actor from qralalay.current_profile();
  if not found or v_actor.role <> 'official' then
    raise exception using errcode='42501', message='Active official profile required';
  end if;
  if p_card_id is null or p_token_hash !~ '^[0-9a-f]{64}$'
     or p_encrypted_token !~ '^v1\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{79}$' then
    raise exception using errcode='22023', message='Invalid QR credential';
  end if;
  select * into v_resident from qralalay.residents r
    where r.id=p_resident_id and r.barangay_id=v_actor.barangay_id
      and r.registration_status='active' for update;
  if not found then raise exception using errcode='P0002', message='Active resident not found'; end if;
  if v_resident.registration_status='active' and not qralalay.resident_photo_stored(v_resident.id) then
    raise exception using errcode='22023', message='Resident photo required';
  end if;
  update qralalay.qr_cards set status='revoked',revoked_at=now()
    where resident_id=p_resident_id and status='active';
  insert into qralalay.qr_cards(id,barangay_id,resident_id,token_hash,encrypted_token,issued_by)
    values(p_card_id,v_actor.barangay_id,p_resident_id,p_token_hash,p_encrypted_token,v_actor.profile_id);
  insert into qralalay.audit_logs(barangay_id,actor_id,action,target_type,target_id,result)
    values(v_actor.barangay_id,v_actor.profile_id,'qr_card.issued','resident',p_resident_id,'success');
  return p_card_id;
end;
$function$;

create or replace function public.set_resident_photo_path(p_resident_id uuid,p_path text)
returns text language plpgsql security definer set search_path = ''
as $function$
declare v_actor record; v_resident qralalay.residents%rowtype; v_previous text;
begin
  select * into v_actor from qralalay.current_profile();
  if not found then raise exception using errcode='42501',message='Active profile required'; end if;
  select * into v_resident from qralalay.residents r where r.id=p_resident_id for update;
  if not found or not public.can_change_resident_photo(
    'residents/'||p_resident_id::text||'/00000000-0000-4000-8000-000000000000.jpg'
  ) then raise exception using errcode='42501',message='Photo access denied'; end if;
  if p_path is not null and p_path !~ ('^residents/'||p_resident_id::text||'/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$') then
    raise exception using errcode='22023',message='Invalid photo path';
  end if;
  if p_path is null and v_resident.registration_status='active' then
    raise exception using errcode='22023', message='Resident photo required';
  end if;
  if p_path is not null and not exists(
    select 1 from storage.objects o
    where o.bucket_id='profile-photos' and o.name=p_path
      and coalesce((o.metadata->>'size')::bigint,0) > 0
      and o.metadata->>'mimetype' in ('image/jpeg','image/png','image/webp')
  ) then
    raise exception using errcode='22023', message='Resident photo not stored';
  end if;
  v_previous:=v_resident.photo_path;
  update qralalay.residents set photo_path=p_path,updated_at=now() where id=p_resident_id;
  insert into qralalay.audit_logs(barangay_id,actor_id,action,target_type,target_id,result)
    values(v_actor.barangay_id,v_actor.profile_id,'resident.photo_changed','resident',p_resident_id,
      case when p_path is null then 'removed' else 'updated' end);
  return v_previous;
end;
$function$;

comment on function public.issue_qr_card_secure(uuid,uuid,text,text) is
  'Issues a QR credential with a server-encrypted export copy and retains only its hash for public lookup. Requires a resident photo on file.';

commit;
