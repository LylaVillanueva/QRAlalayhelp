-- Resolve a resident QR to an internal profile only for an active official in
-- the issuing barangay. Public and unrelated callers receive no resident ID.
begin;

create or replace function public.resolve_resident_qr(p_token_hash text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor record;
  v_resident_id uuid;
begin
  select * into v_actor from qralalay.current_profile();
  if not found or v_actor.role not in ('official','guardian','responder') then
    raise exception using errcode='42501', message='Active account required';
  end if;
  if p_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception using errcode='22023', message='Invalid QR credential';
  end if;

  select r.id into v_resident_id
  from qralalay.qr_cards qc
  join qralalay.residents r on r.id=qc.resident_id and r.barangay_id=qc.barangay_id
  join qralalay.barangays b on b.id=qc.barangay_id
  where qc.token_hash=p_token_hash and qc.status='active'
    and r.registration_status='active' and b.is_active;
  if not found then
    raise exception using errcode='P0002', message='QR code is not available';
  end if;
  if not qralalay.can_view_resident(v_resident_id) then
    raise exception using errcode='42501', message='This resident is outside your authorized access';
  end if;

  insert into qralalay.audit_logs(barangay_id,actor_id,action,target_type,target_id,result)
    values(v_actor.barangay_id,v_actor.profile_id,'qr_card.profile_viewed','resident',v_resident_id,'success');
  return v_resident_id;
end;
$function$;

revoke all on function public.resolve_resident_qr(text) from public, anon, service_role;
grant execute on function public.resolve_resident_qr(text) to authenticated;
commit;
