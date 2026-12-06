begin;

-- Fictional locations and policy approval exist only inside this rolled-back test.
select plan(87);

select ok(position('pg_advisory_xact_lock' in pg_get_functiondef(
      'public.record_public_location_consent_decision(text,uuid,text,text,uuid,text,boolean,text)'::regprocedure))>0
    and position('pg_advisory_xact_lock' in pg_get_functiondef(
      'public.create_public_assistance_request_with_consent(text,uuid,text,text,text,text,double precision,double precision,double precision,text,timestamptz,text)'::regprocedure))>0,
  'consent recording and request creation share a per-session lock to prevent races');

select ok(not has_table_privilege('anon','qralalay.case_location_consent_events','select'),
  'anonymous clients cannot read consent events directly');
select ok(not has_table_privilege('authenticated','qralalay.case_location_consent_events','select'),
  'authenticated clients cannot read consent events directly');
select ok(not has_table_privilege('anon','qralalay.case_location_history_points','select'),
  'anonymous clients cannot read precise history points directly');
select ok(not has_table_privilege('authenticated','qralalay.case_location_history_points','select'),
  'authenticated clients cannot read precise history points directly');
select ok(not has_function_privilege('anon',
    'public.record_public_location_consent_decision(text,uuid,text,text,uuid,text,boolean,text)','execute'),
  'anonymous clients cannot bypass the consent Edge Function');
select ok(has_function_privilege('service_role',
    'public.record_public_location_consent_decision(text,uuid,text,text,uuid,text,boolean,text)','execute'),
  'the capability Edge Function can record consent decisions');
select ok(not has_function_privilege('anon','public.get_public_initial_address_lookup_point(text)','execute'),
  'anonymous clients cannot retrieve precise points for geocoding');
select ok(has_function_privilege('service_role','public.get_public_initial_address_lookup_point(text)','execute'),
  'only the private Edge Function can retrieve a consented point for address lookup');
select ok(not has_function_privilege('anon',
    'public.cleanup_expired_location_consent_events(integer)','execute'),
  'anonymous clients cannot invoke consent-event cleanup');
select ok(not has_function_privilege('anon','public.list_case_location_history_with_addresses(uuid)','execute'),
  'anonymous clients cannot read address-bearing history');
select ok(has_function_privilege('authenticated','public.list_case_location_history_with_addresses(uuid)','execute'),
  'signed-in clients can call the role-scoped address history RPC');
select ok(has_function_privilege('authenticated','public.list_case_location_history_status(uuid)','execute')
    and not has_function_privilege('anon','public.list_case_location_history_status(uuid)','execute')
    and not has_function_privilege('service_role','public.list_case_location_history_status(uuid)','execute'),
  'location history status is callable only by signed-in clients through its authorization checks');
select ok((select status='pending_review' and retention_days is null
  from qralalay.location_retention_policy where singleton),
  'historical collection remains disabled until documented policy review');
select is((select count(*)::integer from cron.job
    where jobname='qralalay-location-cleanup' and schedule='*/5 * * * *'
      and command like '%cleanup_expired_location_consent_events(500)%'),1,
  'the existing single five-minute cleanup job also handles expired pre-request consent');

insert into auth.users(id,email,email_confirmed_at) values
  ('f1100000-0000-4000-8000-000000000051','[SYNTHETIC] address-official@example.test',now()),
  ('f1100000-0000-4000-8000-000000000052','[SYNTHETIC] address-outsider@example.test',now());
insert into qralalay.barangays(id,name,is_active) values
  ('f2200000-0000-4000-8000-000000000051','[SYNTHETIC] Address Barangay',true),
  ('f2200000-0000-4000-8000-000000000052','[SYNTHETIC] Other Barangay',true);
insert into qralalay.profiles(id,auth_user_id,barangay_id,full_name,role,is_active) values
  ('f3300000-0000-4000-8000-000000000051','f1100000-0000-4000-8000-000000000051',
    'f2200000-0000-4000-8000-000000000051','[SYNTHETIC] Address Official','official',true),
  ('f3300000-0000-4000-8000-000000000052','f1100000-0000-4000-8000-000000000052',
    'f2200000-0000-4000-8000-000000000052','[SYNTHETIC] Other Official','official',true);
insert into qralalay.residents(id,barangay_id,full_name,created_by,registration_status)
values('f4400000-0000-4000-8000-000000000051','f2200000-0000-4000-8000-000000000051',
  '[SYNTHETIC] Address Resident','f3300000-0000-4000-8000-000000000051','active');
insert into qralalay.qr_cards(id,barangay_id,resident_id,token_hash,issued_by)
values('f5500000-0000-4000-8000-000000000051','f2200000-0000-4000-8000-000000000051',
  'f4400000-0000-4000-8000-000000000051',repeat('a',64),'f3300000-0000-4000-8000-000000000051');

update qralalay.location_retention_policy set status='enabled',policy_version='synthetic-address-v1',
  retention_days=90,policy_reference='[SYNTHETIC] isolated test approval',
  adviser_approved_at=clock_timestamp(),controller_approved_at=clock_timestamp(),updated_at=clock_timestamp()
where singleton;
select is((select retention_days from qralalay.location_retention_policy where singleton),90,
  'only the fictional isolated policy uses the proposed 90-day duration');

insert into qralalay.case_location_consent_events(
  event_id,request_session_id,qr_card_id,resident_id,barangay_id,request_token_hash,
  location_token_hash,consent_type,granted,policy_version,decided_at,expires_at
) values('f7700000-0000-4000-8000-000000000059','f6600000-0000-4000-8000-000000000059',
  'f5500000-0000-4000-8000-000000000051','f4400000-0000-4000-8000-000000000051',
  'f2200000-0000-4000-8000-000000000051',repeat('f',64),repeat('9',64),
  'one_time_gps',false,'location-consent-2026-12-v1',clock_timestamp()-interval '25 hours',
  clock_timestamp()-interval '1 second');
select is(public.cleanup_expired_location_consent_events(10),1,
  'the existing cleanup path erases expired unlinked consent without a second schedule');

set local role service_role;
select is((public.record_public_location_consent_decision(repeat('a',64),
    'f6600000-0000-4000-8000-000000000051',repeat('b',64),repeat('c',64),
    'f7700000-0000-4000-8000-000000000051','one_time_gps',true,'location-consent-2026-12-v1')->>'recorded')::boolean,
  true,'one-time GPS consent is recorded before the device fix is submitted');
select is((public.record_public_location_consent_decision(repeat('a',64),
    'f6600000-0000-4000-8000-000000000051',repeat('b',64),repeat('c',64),
    'f7700000-0000-4000-8000-000000000052','historical_retention',true,'synthetic-address-v1')->>'granted')::boolean,
  true,'historical retention is a separate affirmative policy-versioned decision');
select is((public.record_public_location_consent_decision(repeat('a',64),
    'f6600000-0000-4000-8000-000000000051',repeat('b',64),repeat('c',64),
    'f7700000-0000-4000-8000-000000000057','external_address_lookup',true,'location-consent-2026-12-v3')->>'granted')::boolean,
  true,'external address lookup has its own explicit consent decision');
select is((select history_retention_consented
  from public.create_public_assistance_request_with_consent(
    repeat('a',64),'f6600000-0000-4000-8000-000000000051',repeat('b',64),repeat('c',64),repeat('1',64),
    '[SYNTHETIC] Initial assistance request',14.6101,120.9801,8,'[SYNTHETIC] North entrance',clock_timestamp(),
    null)),
  true,'initial history can be retained without starting live sharing');
select is((public.record_public_location_consent_decision(repeat('a',64),
    'f6600000-0000-4000-8000-000000000051',repeat('b',64),repeat('c',64),
    'f7700000-0000-4000-8000-000000000056','temporary_last_known',false,'location-consent-2026-12-v1')->>'recorded')::boolean,
  true,'a consent decision that reaches the server after request creation is still recorded');
reset role;

select is((select initial_estimated_address from qralalay.case_location_shares
    where idempotency_key='f6600000-0000-4000-8000-000000000051'),null,
  'the fictional request sends no pre-resolved address before the private geocoder runs');
set local role service_role;
select is((select count(*)::integer from public.get_public_initial_address_lookup_point(repeat('c',64))),1,
  'an opted-in requester exposes one eligible initial point to the private address service');
select ok((select latitude=14.6101 and longitude=120.9801
  from public.get_public_initial_address_lookup_point(repeat('c',64))),
  'the private address service reads the accepted initial GPS point, not the reported landmark');
select ok(public.record_public_location_address(repeat('c',64),null,'[SYNTHETIC] Photon address estimate'),
  'the resolved address is saved on the matching temporary initial point');
select is((select count(*)::integer from public.get_public_initial_address_lookup_point(repeat('c',64))),0,
  'a successfully saved estimate cannot trigger a duplicate Photon lookup');
reset role;
select ok((select initial_latitude=14.6101 and initial_longitude=120.9801
      and initial_estimated_address='[SYNTHETIC] Photon address estimate'
  from qralalay.case_location_shares where idempotency_key='f6600000-0000-4000-8000-000000000051'),
  'the readable estimate remains paired with its original coordinates');
select ok(exists(select 1 from qralalay.case_location_consent_events
    where request_session_id='f6600000-0000-4000-8000-000000000051'
      and consent_type='external_address_lookup' and granted
      and policy_version='location-consent-2026-12-v3' and case_id is not null),
  'the address-service choice is auditable and linked to its request');

select ok((select initial_latitude=14.6101 and initial_longitude=120.9801
      and initial_estimated_address='[SYNTHETIC] Photon address estimate'
  from qralalay.case_location_shares where idempotency_key='f6600000-0000-4000-8000-000000000051'),
  'the accepted initial coordinate and its estimate are stored as one temporary record');
select ok(exists(select 1 from qralalay.case_location_history_points
  where request_session_id='f6600000-0000-4000-8000-000000000051'
    and record_type='initial' and latitude=14.6101
    and estimated_address='[SYNTHETIC] Photon address estimate'),
  'the saved initial estimate is paired with the independently retained initial history point');
select ok(exists(select 1 from qralalay.case_location_consent_events e
  join qralalay.case_request_credentials r on r.idempotency_key=e.request_session_id
  where e.request_session_id='f6600000-0000-4000-8000-000000000051'
    and e.case_id=r.case_id and e.consent_type='historical_retention'
    and e.granted and e.policy_version='synthetic-address-v1' and e.decided_at is not null
    and length(e.request_token_hash)=64 and length(e.location_token_hash)=64),
  'consent stores a server timestamp, capabilities as hashes, session, case, and policy version');
select ok(exists(select 1 from qralalay.case_location_consent_events e
    join qralalay.case_request_credentials r on r.idempotency_key=e.request_session_id
    where e.event_id='f7700000-0000-4000-8000-000000000056' and e.case_id=r.case_id
      and e.consent_type='temporary_last_known' and not e.granted),
  'a post-request consent event is linked to its assistance case');
set local role service_role;
select is((select initial_location_retained from public.get_public_assistance_status_v2(repeat('b',64))),
  true,'request ownership status confirms the initial point was accepted');
select ok((select row_to_json(s)::text not like '%14.6101%' and row_to_json(s)::text not like '%120.9801%'
  from public.get_public_assistance_status_v2(repeat('b',64)) s),
  'the public status response never exposes coordinates');
select is((public.record_public_location_consent_decision(repeat('a',64),
    'f6600000-0000-4000-8000-000000000052',repeat('d',64),repeat('e',64),
    'f7700000-0000-4000-8000-000000000053','one_time_gps',false,'location-consent-2026-12-v1')->>'granted')::boolean,
  false,'a declined one-time GPS choice is recorded');
select is((public.record_public_location_consent_decision(repeat('a',64),
    'f6600000-0000-4000-8000-000000000052',repeat('d',64),repeat('e',64),
    'f7700000-0000-4000-8000-000000000055','historical_retention',false,'synthetic-address-v1')->>'granted')::boolean,
  false,'a declined historical-retention choice is recorded separately');
select is((public.record_public_location_consent_decision(repeat('a',64),
    'f6600000-0000-4000-8000-000000000052',repeat('d',64),repeat('e',64),
    'f7700000-0000-4000-8000-000000000058','external_address_lookup',false,'location-consent-2026-12-v3')->>'granted')::boolean,
  false,'declining external address lookup is recorded separately from GPS and history');
select is((select history_retention_consented
  from public.create_public_assistance_request_with_consent(
    repeat('a',64),'f6600000-0000-4000-8000-000000000052',repeat('d',64),repeat('e',64),repeat('2',64),
    '[SYNTHETIC] No-location assistance request',14.6201,120.9901,10,'[SYNTHETIC] East shelter',clock_timestamp(),
    '[SYNTHETIC] Must not be saved')),
  false,'the request still succeeds when GPS and historical retention are declined');
reset role;
select ok((select initial_latitude is null and initial_longitude is null and initial_estimated_address is null
  from qralalay.case_location_shares where idempotency_key='f6600000-0000-4000-8000-000000000052'),
  'declined GPS coordinates and their estimate are discarded by the database');
select ok(exists(select 1 from qralalay.case_location_consent_events e
  join qralalay.case_request_credentials r on r.idempotency_key=e.request_session_id
  where e.request_session_id='f6600000-0000-4000-8000-000000000052'
    and e.case_id=r.case_id and e.consent_type='one_time_gps' and not e.granted)
  and exists(select 1 from qralalay.case_location_consent_events e
    join qralalay.case_request_credentials r on r.idempotency_key=e.request_session_id
    where e.request_session_id='f6600000-0000-4000-8000-000000000052'
      and e.case_id=r.case_id and e.consent_type='historical_retention' and not e.granted)
  and exists(select 1 from qralalay.case_location_consent_events e
    join qralalay.case_request_credentials r on r.idempotency_key=e.request_session_id
    where e.request_session_id='f6600000-0000-4000-8000-000000000052'
      and e.case_id=r.case_id and e.consent_type='external_address_lookup' and not e.granted),
  'declined GPS, history, and address choices remain linked to the resulting case');
set local role service_role;
select is((select count(*)::integer from public.get_public_initial_address_lookup_point(repeat('e',64))),0,
  'no point is returned to the address service when separate address lookup consent was not granted');
reset role;

set local role service_role;
select is((public.record_public_location_share_consent(repeat('c',64),
    'f7700000-0000-4000-8000-000000000054','live_location',true,'location-consent-2026-12-v1')->>'granted')::boolean,
  true,'live sharing consent is recorded separately from one-time and history choices');
select ok(public.start_public_location_share_with_consent(repeat('c',64)),
  'live location starts only after the matching live-consent event');
select is((public.record_public_location_update(repeat('c',64),'f8800000-0000-4000-8000-000000000051',
    14.6111,120.9811,7,clock_timestamp())->>'accepted')::boolean,
  true,'the server accepts a live point only while the consented session is active');
select ok(public.record_public_location_address(repeat('c',64),'f8800000-0000-4000-8000-000000000051',
    '[SYNTHETIC] Live estimated address'),
  'the intermediate estimate is saved only for its accepted live update ID');
reset role;
update qralalay.case_location_update_receipts set accepted_at=clock_timestamp()-interval '16 seconds'
where update_id='f8800000-0000-4000-8000-000000000051'
  and location_session_id=(select location_session_id from qralalay.case_location_shares
    where idempotency_key='f6600000-0000-4000-8000-000000000051');
set local role service_role;
select is((public.record_public_location_update(repeat('c',64),'f8800000-0000-4000-8000-000000000052',
    14.6112,120.9812,6,clock_timestamp())->>'accepted')::boolean,
  true,'the second post-consent update becomes the latest location');
select ok(public.record_public_location_address(repeat('c',64),'f8800000-0000-4000-8000-000000000052',
    '[SYNTHETIC] Latest live estimated address'),
  'the latest estimate is saved only for its accepted live update ID');
reset role;
select is((select count(distinct estimated_address)::integer
  from qralalay.case_location_history_points
  where request_session_id='f6600000-0000-4000-8000-000000000051'
    and estimated_address is not null),3,
  'initial, intermediate, and latest estimates remain paired with separate history points');
select ok((select location_submitted_at is not null from qralalay.case_request_credentials
    where idempotency_key='f6600000-0000-4000-8000-000000000051'),
  'an accepted live update leaves only a coordinate-free submission timestamp');

select set_config('qralalay.test_case_id',(select case_id::text from qralalay.case_request_credentials
  where idempotency_key='f6600000-0000-4000-8000-000000000051'),true);
set local role authenticated;
select set_config('request.jwt.claim.sub','f1100000-0000-4000-8000-000000000051',true);
select ok((select bool_or(record_type='initial' and estimated_address='[SYNTHETIC] Photon address estimate')
    and bool_or(update_id='f8800000-0000-4000-8000-000000000051'
      and estimated_address='[SYNTHETIC] Live estimated address')
    and bool_or(update_id='f8800000-0000-4000-8000-000000000052'
      and estimated_address='[SYNTHETIC] Latest live estimated address')
  from public.list_case_location_history_with_addresses(current_setting('qralalay.test_case_id')::uuid)),
  'authorized case history returns stored addresses directly with their coordinates');
select set_config('request.jwt.claim.sub','f1100000-0000-4000-8000-000000000052',true);
select throws_ok($test$select * from public.list_case_location_history_with_addresses(
    current_setting('qralalay.test_case_id')::uuid)$test$,
  '42501','Not authorized for this case','another barangay cannot read the addresses or coordinates');
reset role;

set local role service_role;
select ok(public.stop_public_location_share(repeat('c',64)),
  'stopping live sharing ends collection');
select ok(not (public.record_public_location_update(repeat('c',64),'f8800000-0000-4000-8000-000000000052',
    14.6122,120.9822,9,clock_timestamp())->>'sharing')::boolean,
  'no subsequent coordinate update is accepted after live sharing stops');
select ok(public.cancel_public_assistance_request(repeat('b',64)),
  'the first requester can withdraw assistance independently of history consent');
reset role;
select is((select count(*)::integer from qralalay.case_request_credentials
    where case_id=(select case_id from qralalay.case_request_credentials
      where idempotency_key='f6600000-0000-4000-8000-000000000051') and cancelled_at is null),1,
  'the other active requester keeps the assistance case open');
set local role service_role;
select ok(public.cancel_public_assistance_request(repeat('d',64)),
  'the remaining requester can independently withdraw');
reset role;
select is((select status from qralalay.assistance_cases
  where resident_id='f4400000-0000-4000-8000-000000000051'),
  'closed','final requester withdrawal closes assistance while remaining a separate history choice');
select is((select count(*)::integer from qralalay.case_location_history_points
    where request_session_id='f6600000-0000-4000-8000-000000000051'
      and estimated_address is not null),3,
  'explicitly consented addresses remain available after assistance withdrawal');
set local role authenticated;
select set_config('request.jwt.claim.sub','f1100000-0000-4000-8000-000000000051',true);
select is((select count(*)::integer from public.list_case_location_history_with_addresses(
    current_setting('qralalay.test_case_id')::uuid)
    where active_request_count=0 and estimated_address is not null),3,
  'authorized history remains readable after final withdrawal when active request count is zero');
select is((select history_status||'|'||location_submission_status
    from public.list_case_location_history_status(current_setting('qralalay.test_case_id')::uuid)
    where requester_number=1),'history_available|submitted',
  'history status remains available after final withdrawal and zero active requesters');
select is((select history_status||'|'||location_submission_status
    from public.list_case_location_history_status(current_setting('qralalay.test_case_id')::uuid)
    where requester_number=2),'no_location_submitted|not_submitted',
  'a requester who declined GPS is distinguished from an RPC error or erased evidence');
select set_config('request.jwt.claim.sub','f1100000-0000-4000-8000-000000000052',true);
select throws_ok($test$select * from public.list_case_location_history_status(
    current_setting('qralalay.test_case_id')::uuid)$test$,
  '42501','Not authorized for this case','the history status RPC rejects an official from another barangay');
select set_config('request.jwt.claim.sub','f1100000-0000-4000-8000-000000000051',true);
reset role;
select ok((select count(*)=3
      and bool_and(retention_expires_at>clock_timestamp()+interval '89 days')
      and bool_or(record_type='initial' and latitude=14.6101 and longitude=120.9801
        and estimated_address='[SYNTHETIC] Photon address estimate')
      and bool_or(update_id='f8800000-0000-4000-8000-000000000051'
        and latitude=14.6111 and longitude=120.9811
        and estimated_address='[SYNTHETIC] Live estimated address')
      and bool_or(update_id='f8800000-0000-4000-8000-000000000052'
        and latitude=14.6112 and longitude=120.9812
        and estimated_address='[SYNTHETIC] Latest live estimated address')
  from qralalay.case_location_history_points
  where request_session_id='f6600000-0000-4000-8000-000000000051'),
  'initial, intermediate, and latest coordinates and addresses survive final withdrawal under the bounded 90-day test policy');

update qralalay.case_location_history_points set retention_expires_at=clock_timestamp()-interval '1 second'
where request_session_id='f6600000-0000-4000-8000-000000000051' and record_type='initial';
set local role service_role;
select public.cleanup_expired_location_shares(500);
reset role;
select ok(not exists(select 1 from qralalay.case_location_history_points
    where request_session_id='f6600000-0000-4000-8000-000000000051' and record_type='initial')
  and exists(select 1 from qralalay.audit_logs where action='public_location.history_points_expired'
    and correlation_id='f6600000-0000-4000-8000-000000000051'),
  'expiry deletes the point and address while preserving a non-coordinate audit event');
set local role service_role;
select ok(public.withdraw_public_location_history_consent(repeat('c',64)),
  'the requester can separately withdraw historical retention');
reset role;
select ok(not exists(select 1 from qralalay.case_location_history_points
    where request_session_id='f6600000-0000-4000-8000-000000000051')
  and exists(select 1 from qralalay.audit_logs where action='public_location.history_consent_withdrawn'
    and correlation_id='f6600000-0000-4000-8000-000000000051'),
  'history withdrawal erases remaining addresses and coordinates but retains its audit event');
set local role authenticated;
select set_config('request.jwt.claim.sub','f1100000-0000-4000-8000-000000000051',true);
select is((select history_status||'|'||location_submission_status
    from public.list_case_location_history_status(current_setting('qralalay.test_case_id')::uuid)
    where requester_number=1),'evidence_deleted|submitted',
  'the state distinguishes erased precise evidence from declined consent and an empty RPC result');
reset role;

set local role service_role;
select public.record_public_location_consent_decision(repeat('a',64),
    'f6600000-0000-4000-8000-000000000053',repeat('8',64),repeat('7',64),
    'f7700000-0000-4000-8000-000000000060','one_time_gps',true,'location-consent-2026-12-v1');
select public.record_public_location_consent_decision(repeat('a',64),
    'f6600000-0000-4000-8000-000000000053',repeat('8',64),repeat('7',64),
    'f7700000-0000-4000-8000-000000000061','historical_retention',true,'synthetic-address-v1');
select is((select case_status from public.create_public_assistance_request_with_consent(
    repeat('a',64),'f6600000-0000-4000-8000-000000000053',repeat('8',64),repeat('7',64),repeat('3',64),
    '[SYNTHETIC] Official closure location test',14.6301,120.9701,8,'[SYNTHETIC] Closure entrance',clock_timestamp(),
    '[SYNTHETIC] Closure estimate')), 'new',
  'a separate fictional request stores its consented initial address before official case closure');
reset role;
set local role service_role;
select is((public.record_public_location_share_consent(repeat('7',64),
    'f7700000-0000-4000-8000-000000000062','live_location',true,'location-consent-2026-12-v1')->>'granted')::boolean,
  true,'the official-closure fixture separately consents to live collection');
select ok(public.start_public_location_share_with_consent(repeat('7',64)),
  'the official-closure fixture starts only after explicit live consent');
select is((public.record_public_location_update(repeat('7',64),'f8800000-0000-4000-8000-000000000053',
    14.6311,120.9711,9,clock_timestamp())->>'accepted')::boolean,
  true,'the intermediate point is accepted for the consented closure fixture');
select ok(public.record_public_location_address(repeat('7',64),'f8800000-0000-4000-8000-000000000053',
    '[SYNTHETIC] Closure intermediate address'),
  'the closure fixture stores its intermediate address with that accepted point');
reset role;
update qralalay.case_location_update_receipts set accepted_at=clock_timestamp()-interval '16 seconds'
where update_id='f8800000-0000-4000-8000-000000000053'
  and location_session_id=(select location_session_id from qralalay.case_location_shares
    where idempotency_key='f6600000-0000-4000-8000-000000000053');
set local role service_role;
select is((public.record_public_location_update(repeat('7',64),'f8800000-0000-4000-8000-000000000054',
    14.6321,120.9721,7,clock_timestamp())->>'accepted')::boolean,
  true,'the latest point is accepted independently before official closure');
select ok(public.record_public_location_address(repeat('7',64),'f8800000-0000-4000-8000-000000000054',
    '[SYNTHETIC] Closure latest address'),
  'the closure fixture stores its latest address with that accepted point');
reset role;
select set_config('qralalay.test_closed_address_case_id',(select case_id::text from qralalay.case_request_credentials
  where idempotency_key='f6600000-0000-4000-8000-000000000053'),true);
update qralalay.assistance_cases set status='closed',outcome='assisted_independently',
  closed_by='f3300000-0000-4000-8000-000000000051',closed_at=clock_timestamp(),
  closure_reason='[SYNTHETIC] fictional official closure'
where id=current_setting('qralalay.test_closed_address_case_id')::uuid;
select ok((select status='closed' from qralalay.assistance_cases
      where id=current_setting('qralalay.test_closed_address_case_id')::uuid)
    and (select initial_latitude is null and initial_estimated_address is null
      from qralalay.case_location_shares where idempotency_key='f6600000-0000-4000-8000-000000000053'),
  'official case closure stops collection and clears the temporary initial location and address');
select ok((select count(*)=3
      and bool_and(retention_expires_at>clock_timestamp()+interval '89 days')
      and bool_or(record_type='initial' and latitude=14.6301 and longitude=120.9701
        and estimated_address='[SYNTHETIC] Closure estimate')
      and bool_or(update_id='f8800000-0000-4000-8000-000000000053'
        and latitude=14.6311 and longitude=120.9711
        and estimated_address='[SYNTHETIC] Closure intermediate address')
      and bool_or(update_id='f8800000-0000-4000-8000-000000000054'
        and latitude=14.6321 and longitude=120.9721
        and estimated_address='[SYNTHETIC] Closure latest address')
  from qralalay.case_location_history_points
  where request_session_id='f6600000-0000-4000-8000-000000000053'),
  'initial, intermediate, and latest coordinates and addresses survive official closure under the bounded 90-day test policy');
set local role authenticated;
select set_config('request.jwt.claim.sub','f1100000-0000-4000-8000-000000000051',true);
select is((select count(*)::integer from public.list_case_location_history_with_addresses(
    current_setting('qralalay.test_closed_address_case_id')::uuid)
    where estimated_address in ('[SYNTHETIC] Closure estimate',
      '[SYNTHETIC] Closure intermediate address','[SYNTHETIC] Closure latest address')),
  3,'authorized case details return all saved addresses after closure without another geocoding lookup');
select is((select history_status||'|'||location_submission_status
    from public.list_case_location_history_status(current_setting('qralalay.test_closed_address_case_id')::uuid)
    where requester_number=1),'history_available|submitted',
  'consented address history remains available after official case closure');
reset role;
set local role service_role;
select ok(not (public.record_public_location_update(repeat('7',64),'f8800000-0000-4000-8000-000000000053',
    14.6311,120.9711,9,clock_timestamp())->>'sharing')::boolean,
  'no new location is accepted after official closure');
reset role;

update qralalay.case_location_history_points set retention_expires_at=clock_timestamp()-interval '1 second'
where request_session_id='f6600000-0000-4000-8000-000000000053';
update qralalay.case_historical_locations set retention_expires_at=clock_timestamp()-interval '1 second'
where request_session_id='f6600000-0000-4000-8000-000000000053';
set local role service_role;
select public.cleanup_expired_location_shares(500);
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','f1100000-0000-4000-8000-000000000051',true);
select is((select history_status||'|'||location_submission_status
    from public.list_case_location_history_status(current_setting('qralalay.test_closed_address_case_id')::uuid)
    where requester_number=1),'retention_expired|submitted',
  'closed-case status distinguishes policy expiry from an empty history response');
reset role;

-- A submitted fix whose separate history choice was declined.
set local role service_role;
select public.record_public_location_consent_decision(repeat('a',64),
    'f6600000-0000-4000-8000-000000000054',repeat('4',64),repeat('5',64),
    'f7700000-0000-4000-8000-000000000063','one_time_gps',true,'location-consent-2026-12-v1');
select public.record_public_location_consent_decision(repeat('a',64),
    'f6600000-0000-4000-8000-000000000054',repeat('4',64),repeat('5',64),
    'f7700000-0000-4000-8000-000000000064','historical_retention',false,'synthetic-address-v1');
select public.create_public_assistance_request_with_consent(
    repeat('a',64),'f6600000-0000-4000-8000-000000000054',repeat('4',64),repeat('5',64),repeat('4',64),
    '[SYNTHETIC] Retention declined status',14.6401,120.9601,8,'[SYNTHETIC] West entrance',clock_timestamp(),
    '[SYNTHETIC] Declined estimate');
select ok(public.cancel_public_assistance_request(repeat('4',64)),
  'the fictional no-history request can close without storing its precise location');
reset role;
select set_config('qralalay.test_declined_case_id',(select case_id::text from qralalay.case_request_credentials
  where idempotency_key='f6600000-0000-4000-8000-000000000054'),true);
set local role authenticated;
select set_config('request.jwt.claim.sub','f1100000-0000-4000-8000-000000000051',true);
select is((select history_status||'|'||location_submission_status
    from public.list_case_location_history_status(current_setting('qralalay.test_declined_case_id')::uuid)
    where requester_number=1),'retention_declined|submitted',
  'a submitted location with declined historical retention is identified accurately');
reset role;

-- A submitted request while historical retention is disabled has a separate state.
update qralalay.location_retention_policy set status='pending_review',policy_version=null,
  retention_days=null,policy_reference=null,adviser_approved_at=null,controller_approved_at=null,updated_at=now()
where singleton;
set local role service_role;
select public.record_public_location_consent_decision(repeat('a',64),
    'f6600000-0000-4000-8000-000000000055',repeat('2',64),repeat('3',64),
    'f7700000-0000-4000-8000-000000000065','one_time_gps',true,'location-consent-2026-12-v1');
select public.create_public_assistance_request_with_consent(
    repeat('a',64),'f6600000-0000-4000-8000-000000000055',repeat('2',64),repeat('3',64),repeat('5',64),
    '[SYNTHETIC] Retention disabled status',14.6501,120.9501,9,'[SYNTHETIC] South entrance',clock_timestamp(),
    '[SYNTHETIC] Disabled estimate');
reset role;
select set_config('qralalay.test_disabled_case_id',(select case_id::text from qralalay.case_request_credentials
  where idempotency_key='f6600000-0000-4000-8000-000000000055'),true);
set local role authenticated;
select set_config('request.jwt.claim.sub','f1100000-0000-4000-8000-000000000051',true);
select ok((select count(*)=1 and bool_and(record_type='initial' and latitude=14.6501 and longitude=120.9501
      and accuracy_meters=9 and device_captured_at is not null and retention_expires_at>clock_timestamp()
      and estimated_address='[SYNTHETIC] Disabled estimate')
    from public.list_case_location_history_with_addresses(current_setting('qralalay.test_disabled_case_id')::uuid)),
  'an authorized official can read the unexpired one-time location and saved address while historical retention is disabled');
select is((select history_status||'|'||location_submission_status
    from public.list_case_location_history_status(current_setting('qralalay.test_disabled_case_id')::uuid)
    where requester_number=1),'temporary_location_available|submitted',
  'an active one-time location is reported separately from historical-retention approval');
reset role;
set local role service_role;
select ok(public.cancel_public_assistance_request(repeat('2',64)),
  'the fictional request closes while historical retention is disabled');
reset role;
select set_config('qralalay.test_disabled_case_id',(select case_id::text from qralalay.case_request_credentials
  where idempotency_key='f6600000-0000-4000-8000-000000000055'),true);
set local role authenticated;
select set_config('request.jwt.claim.sub','f1100000-0000-4000-8000-000000000051',true);
select is((select history_status||'|'||location_submission_status
    from public.list_case_location_history_status(current_setting('qralalay.test_disabled_case_id')::uuid)
    where requester_number=1),'retention_disabled|submitted',
  'a submitted location with no enabled retention policy is not mislabeled as erased or expired');
reset role;

select * from finish();
rollback;
