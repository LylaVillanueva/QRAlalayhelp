-- Keep an auditable record that consent was confirmed before a resident photo
-- is uploaded. This is an operator attestation with its source and method; it
-- is not represented as independent proof or a legal determination.
begin;

create table qralalay.resident_photo_consents (
  id uuid primary key default gen_random_uuid(),
  barangay_id uuid not null references qralalay.barangays(id),
  resident_id uuid not null,
  photo_path text not null unique,
  consent_source text not null check (consent_source in ('resident','authorized_representative')),
  confirmation_method text not null check (confirmation_method in ('in_person_verbal','written_consent')),
  notice_version text not null check (notice_version = 'resident-photo-consent-v1'),
  consent_confirmed boolean not null check (consent_confirmed),
  source_and_authority_confirmed boolean not null check (source_and_authority_confirmed),
  recorded_by uuid not null,
  recorded_at timestamptz not null default now(),
  foreign key (resident_id,barangay_id) references qralalay.residents(id,barangay_id),
  foreign key (recorded_by,barangay_id) references qralalay.profiles(id,barangay_id),
  check (photo_path ~ ('^residents/'||resident_id::text||'/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$'))
);

alter table qralalay.resident_photo_consents enable row level security;
revoke all on table qralalay.resident_photo_consents from public,anon,authenticated,service_role;

create function public.record_resident_photo_consent(
  p_resident_id uuid,
  p_photo_path text,
  p_consent_source text,
  p_confirmation_method text,
  p_notice_version text,
  p_consent_confirmed boolean,
  p_source_and_authority_confirmed boolean
)
returns uuid
language plpgsql security definer set search_path = ''
as $function$
declare
  v_actor record;
  v_resident qralalay.residents%rowtype;
  v_consent qralalay.resident_photo_consents%rowtype;
  v_inserted_id uuid;
  v_created boolean;
begin
  select * into v_actor from qralalay.current_profile();
  if not found then
    raise exception using errcode='42501',message='Active profile required';
  end if;
  if p_resident_id is null or p_photo_path is null
     or p_consent_source is null or p_consent_source not in ('resident','authorized_representative')
     or p_confirmation_method is null or p_confirmation_method not in ('in_person_verbal','written_consent')
     or p_notice_version is null or p_notice_version <> 'resident-photo-consent-v1'
     or p_consent_confirmed is not true
     or p_source_and_authority_confirmed is not true
     or p_photo_path !~ ('^residents/'||p_resident_id::text||'/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$') then
    raise exception using errcode='22023',message='Invalid photo consent';
  end if;

  select * into v_resident from qralalay.residents r
    where r.id=p_resident_id and r.barangay_id=v_actor.barangay_id for update;
  if not found or not public.can_change_resident_photo(p_photo_path) then
    raise exception using errcode='42501',message='Photo access denied';
  end if;
  if v_actor.role='guardian' and p_consent_source<>'authorized_representative' then
    raise exception using errcode='42501',message='Guardian consent source must be authorized representative';
  end if;

  insert into qralalay.resident_photo_consents(
    barangay_id,resident_id,photo_path,consent_source,confirmation_method,
    notice_version,consent_confirmed,source_and_authority_confirmed,recorded_by
  ) values (
    v_actor.barangay_id,p_resident_id,p_photo_path,p_consent_source,
    p_confirmation_method,p_notice_version,p_consent_confirmed,p_source_and_authority_confirmed,v_actor.profile_id
  ) on conflict (photo_path) do nothing returning id into v_inserted_id;
  v_created:=found;

  select * into v_consent from qralalay.resident_photo_consents c where c.photo_path=p_photo_path;
  if not found then raise exception using errcode='23505',message='Photo consent record conflict'; end if;
  if v_consent.resident_id<>p_resident_id or v_consent.recorded_by<>v_actor.profile_id
     or v_consent.consent_source<>p_consent_source
     or v_consent.confirmation_method<>p_confirmation_method
     or v_consent.notice_version<>p_notice_version
     or not v_consent.consent_confirmed or not v_consent.source_and_authority_confirmed then
    raise exception using errcode='23505',message='Photo consent record conflict';
  end if;

  if v_created then
    insert into qralalay.audit_logs(barangay_id,actor_id,action,target_type,target_id,result)
      values(v_actor.barangay_id,v_actor.profile_id,'resident.photo_consent_recorded','resident',p_resident_id,
        'source:'||p_consent_source||';method:'||p_confirmation_method||';notice:'||p_notice_version);
  end if;
  return v_consent.id;
end;
$function$;

revoke all on function public.record_resident_photo_consent(uuid,text,text,text,text,boolean,boolean) from public,anon,authenticated,service_role;
grant execute on function public.record_resident_photo_consent(uuid,text,text,text,text,boolean,boolean) to authenticated;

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
    raise exception using errcode='22023',message='Resident photo required';
  end if;
  if p_path is not null and not exists(
    select 1 from qralalay.resident_photo_consents c
    where c.resident_id=p_resident_id and c.photo_path=p_path
      and c.recorded_by=v_actor.profile_id and c.notice_version='resident-photo-consent-v1'
      and c.consent_confirmed and c.source_and_authority_confirmed
  ) then
    raise exception using errcode='22023',message='Resident photo consent required';
  end if;
  if p_path is not null and not exists(
    select 1 from storage.objects o
    where o.bucket_id='profile-photos' and o.name=p_path
      and coalesce((o.metadata->>'size')::bigint,0) > 0
      and o.metadata->>'mimetype' in ('image/jpeg','image/png','image/webp')
  ) then
    raise exception using errcode='22023',message='Resident photo not stored';
  end if;
  v_previous:=v_resident.photo_path;
  update qralalay.residents set photo_path=p_path,updated_at=now() where id=p_resident_id;
  insert into qralalay.audit_logs(barangay_id,actor_id,action,target_type,target_id,result)
    values(v_actor.barangay_id,v_actor.profile_id,'resident.photo_changed','resident',p_resident_id,
      case when p_path is null then 'removed' else 'updated' end);
  return v_previous;
end;
$function$;

revoke all on function public.set_resident_photo_path(uuid,text) from public,anon,service_role;
grant execute on function public.set_resident_photo_path(uuid,text) to authenticated;

comment on table qralalay.resident_photo_consents is
  'Append-only operator attestations of consent source, confirmation method, notice version, recorder and timestamp. These records do not claim independent proof or legal determination.';
comment on function public.record_resident_photo_consent(uuid,text,text,text,text,boolean,boolean) is
  'Records a scoped operator attestation before upload; photo path must match the resident, confirmation source/method and notice version are audited.';

commit;
