begin;

-- Address lookup is a separate, optional processing decision. It is not part
-- of one-time GPS, live sharing, or historical-retention consent.
alter table qralalay.case_location_consent_events
  drop constraint if exists case_location_consent_events_consent_type_check;
alter table qralalay.case_location_consent_events
  add constraint case_location_consent_events_consent_type_check
  check (consent_type in (
    'one_time_gps','live_location','temporary_last_known',
    'historical_retention','external_address_lookup'
  ));

create or replace function public.record_public_location_consent_decision(
  p_qr_token_hash text,p_request_session_id uuid,p_request_token_hash text,p_location_token_hash text,
  p_event_id uuid,p_consent_type text,p_granted boolean,p_policy_version text
)
returns jsonb language plpgsql security definer set search_path = '' as $function$
declare
  v_card qralalay.qr_cards%rowtype;
  v_resident qralalay.residents%rowtype;
  v_request qralalay.case_request_credentials%rowtype;
  v_policy qralalay.location_retention_policy%rowtype;
  v_existing qralalay.case_location_consent_events%rowtype;
  v_case_id uuid;
  v_now timestamptz := clock_timestamp();
begin
  if p_qr_token_hash is null or p_qr_token_hash !~ '^[0-9a-f]{64}$'
     or p_request_token_hash is null or p_request_token_hash !~ '^[0-9a-f]{64}$'
     or p_location_token_hash is null or p_location_token_hash !~ '^[0-9a-f]{64}$'
     or p_request_session_id is null or p_event_id is null or p_granted is null
     or p_consent_type not in ('one_time_gps','live_location','temporary_last_known','historical_retention','external_address_lookup')
     or p_policy_version is null or p_policy_version !~ '^[A-Za-z0-9._-]{1,80}$' then
    raise exception using errcode='22023',message='Invalid location consent decision';
  end if;
  select qc.* into v_card from qralalay.qr_cards qc where qc.token_hash=p_qr_token_hash and qc.status='active';
  if not found then raise exception using errcode='P0002',message='QR code is not active'; end if;
  select r.* into v_resident from qralalay.residents r
    where r.id=v_card.resident_id and r.barangay_id=v_card.barangay_id and r.registration_status='active';
  if not found then raise exception using errcode='P0002',message='QR code is not active'; end if;
  if p_consent_type='historical_retention' and p_granted then
    select * into v_policy from qralalay.location_retention_policy p where p.singleton;
    if not found or v_policy.status<>'enabled' or v_policy.policy_version is distinct from p_policy_version then
      return jsonb_build_object('recorded',false,'reason','policy_unavailable');
    end if;
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_request_session_id::text,0));
  select * into v_request from qralalay.case_request_credentials r where r.idempotency_key=p_request_session_id for update;
  if found then
    if v_request.request_token_hash is distinct from p_request_token_hash or v_request.location_token_hash is distinct from p_location_token_hash then
      raise exception using errcode='42501',message='Location consent session does not match';
    end if;
    select c.id into v_case_id from qralalay.assistance_cases c
      where c.id=v_request.case_id and c.resident_id=v_resident.id
        and c.barangay_id=v_card.barangay_id and c.qr_card_id=v_card.id;
    if not found then raise exception using errcode='42501',message='Location consent QR does not match the request'; end if;
  else
    delete from qralalay.case_location_consent_events e where e.case_id is null and e.expires_at<=v_now;
  end if;
  select * into v_existing from qralalay.case_location_consent_events e where e.event_id=p_event_id;
  if found then
    if v_existing.request_session_id is distinct from p_request_session_id
       or v_existing.request_token_hash is distinct from p_request_token_hash
       or v_existing.location_token_hash is distinct from p_location_token_hash
       or v_existing.qr_card_id is distinct from v_card.id or v_existing.resident_id is distinct from v_resident.id
       or v_existing.consent_type is distinct from p_consent_type or v_existing.granted is distinct from p_granted
       or v_existing.policy_version is distinct from p_policy_version then
      raise exception using errcode='22023',message='Consent event identifier was reused';
    end if;
    return jsonb_build_object('recorded',true,'granted',v_existing.granted,'decidedAt',v_existing.decided_at);
  end if;
  insert into qralalay.case_location_consent_events(
    event_id,request_session_id,case_id,qr_card_id,resident_id,barangay_id,request_token_hash,
    location_token_hash,consent_type,granted,policy_version,decided_at,expires_at
  ) values(p_event_id,p_request_session_id,v_case_id,v_card.id,v_resident.id,v_card.barangay_id,
    p_request_token_hash,p_location_token_hash,p_consent_type,p_granted,p_policy_version,v_now,
    case when v_case_id is null then v_now+interval '24 hours' else null end);
  if v_case_id is not null then
    insert into qralalay.audit_logs(barangay_id,actor_id,action,target_type,target_id,result,correlation_id)
    values(v_card.barangay_id,null,'public_location.consent_decision_recorded','assistance_case',v_case_id,
      p_consent_type||case when p_granted then ':granted' else ':declined' end,p_request_session_id);
  end if;
  return jsonb_build_object('recorded',true,'granted',p_granted,'decidedAt',v_now);
end;
$function$;
revoke all on function public.record_public_location_consent_decision(text,uuid,text,text,uuid,text,boolean,text) from public,anon,authenticated;
grant execute on function public.record_public_location_consent_decision(text,uuid,text,text,uuid,text,boolean,text) to service_role;

-- The Edge Function may send only a coarse position to the external geocoder,
-- and only after the matching requester capability recorded an explicit opt-in.
-- This RPC is service-role-only and returns coordinates only to that function.
create or replace function public.get_public_initial_address_lookup_point(p_location_token_hash text)
returns table(latitude double precision,longitude double precision)
language plpgsql security definer set search_path = '' as $function$
declare
  v_share qralalay.case_location_shares%rowtype;
  v_request qralalay.case_request_credentials%rowtype;
  v_case_status text;
  v_lookup_granted boolean;
begin
  if p_location_token_hash is null or p_location_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception using errcode='22023',message='Invalid location credential';
  end if;
  select s.* into v_share from qralalay.case_location_shares s
    where s.location_token_hash=p_location_token_hash;
  if not found then return; end if;
  select r.* into v_request from qralalay.case_request_credentials r
    where r.idempotency_key=v_share.idempotency_key;
  if not found or v_request.cancelled_at is not null then return; end if;
  select c.status into v_case_status from qralalay.assistance_cases c where c.id=v_request.case_id;
  if not found or v_case_status='closed' then return; end if;
  select e.granted into v_lookup_granted from qralalay.case_location_consent_events e
    where e.request_session_id=v_share.idempotency_key and e.case_id=v_request.case_id
      and e.request_token_hash=v_request.request_token_hash
      and e.location_token_hash=v_share.location_token_hash
      and e.consent_type='external_address_lookup'
    order by e.decided_at desc,e.event_id desc limit 1;
  if v_lookup_granted is distinct from true
     or v_share.initial_latitude is null or v_share.initial_longitude is null
     or v_share.initial_estimated_address is not null
     or v_share.initial_expires_at<=clock_timestamp()
     or v_share.retention_withdrawn_at is not null then
    return;
  end if;
  return query select v_share.initial_latitude,v_share.initial_longitude;
end;
$function$;
revoke all on function public.get_public_initial_address_lookup_point(text) from public,anon,authenticated;
grant execute on function public.get_public_initial_address_lookup_point(text) to service_role;
comment on function public.get_public_initial_address_lookup_point(text) is
  'Returns the active initial point only to the service Edge Function after the matching requester explicitly opted into external address lookup.';

commit;
