begin;

-- Fictional records only. This suite enables history inside a transaction and
-- rolls everything back before a test database is reused.
select plan(60);

select ok(not has_table_privilege('anon','qralalay.case_location_history_points','select'),
  'anonymous clients cannot read precise history rows directly');
select ok(not has_table_privilege('authenticated','qralalay.case_location_history_points','select'),
  'authenticated clients cannot read precise history rows directly');
select ok(not has_table_privilege('anon','qralalay.case_location_update_receipts','select'),
  'anonymous clients cannot read update receipts directly');
select ok(not has_table_privilege('authenticated','qralalay.case_location_update_receipts','select'),
  'authenticated clients cannot read update receipts directly');
select ok(not has_function_privilege('anon','public.list_case_location_history(uuid)','execute'),
  'anonymous clients cannot invoke the history read RPC');
select ok(has_function_privilege('authenticated','public.list_case_location_history(uuid)','execute'),
  'signed-in clients can reach the role-scoped history RPC');
select ok(not has_function_privilege('anon','public.record_public_location_update(text,uuid,double precision,double precision,double precision,timestamp with time zone)','execute'),
  'anonymous clients cannot invoke the coordinate write RPC directly');
select ok(has_function_privilege('service_role','public.record_public_location_update(text,uuid,double precision,double precision,double precision,timestamp with time zone)','execute'),
  'the capability Edge Function can record updates through the service-only RPC');
select ok(not has_function_privilege('anon','public.create_public_assistance_request_with_location(text,uuid,text,text,text,text,double precision,double precision,double precision,text,timestamp with time zone)','execute'),
  'anonymous clients cannot bypass the public assistance Edge Function');
select ok(has_function_privilege('service_role','public.create_public_assistance_request_with_location(text,uuid,text,text,text,text,double precision,double precision,double precision,text,timestamp with time zone)','execute'),
  'the public assistance Edge Function can call the per-request capture wrapper');

insert into auth.users(id,email,email_confirmed_at) values
  ('f1100000-0000-4000-8000-000000000041','location-evidence-official@example.test',now()),
  ('f1100000-0000-4000-8000-000000000042','location-evidence-responder@example.test',now()),
  ('f1100000-0000-4000-8000-000000000043','location-evidence-outsider@example.test',now());
insert into qralalay.barangays(id,name,is_active) values
  ('f2200000-0000-4000-8000-000000000041','[SYNTHETIC] Evidence Barangay',true),
  ('f2200000-0000-4000-8000-000000000042','[SYNTHETIC] Other Barangay',true);
insert into qralalay.profiles(id,auth_user_id,barangay_id,full_name,role,is_active) values
  ('f3300000-0000-4000-8000-000000000041','f1100000-0000-4000-8000-000000000041','f2200000-0000-4000-8000-000000000041','[SYNTHETIC] Evidence Official','official',true),
  ('f3300000-0000-4000-8000-000000000042','f1100000-0000-4000-8000-000000000042','f2200000-0000-4000-8000-000000000041','[SYNTHETIC] Unassigned Responder','responder',true),
  ('f3300000-0000-4000-8000-000000000043','f1100000-0000-4000-8000-000000000043','f2200000-0000-4000-8000-000000000042','[SYNTHETIC] Other Official','official',true);
insert into qralalay.residents(id,barangay_id,full_name,created_by,registration_status)
values('f4400000-0000-4000-8000-000000000041','f2200000-0000-4000-8000-000000000041',
  '[SYNTHETIC] Evidence Resident','f3300000-0000-4000-8000-000000000041','active');
insert into qralalay.qr_cards(id,barangay_id,resident_id,token_hash,issued_by)
values('f5500000-0000-4000-8000-000000000041','f2200000-0000-4000-8000-000000000041',
  'f4400000-0000-4000-8000-000000000041',repeat('a',64),'f3300000-0000-4000-8000-000000000041');

set local role service_role;
select is((select case_status from public.create_public_assistance_request_with_location(
  repeat('a',64),'f6600000-0000-4000-8000-000000000041',repeat('b',64),repeat('c',64),repeat('1',64),
  '[SYNTHETIC] First requester',14.6101,120.9801,8,'[SYNTHETIC] North gate',now())),
  'new','an explicit first request creates one case with an optional initial location');
reset role;
select is((select count(*)::integer from qralalay.assistance_cases
  where resident_id='f4400000-0000-4000-8000-000000000041'),1,'one request creates one incident');
select ok((select initial_latitude=14.6101 and initial_longitude=120.9801
    and initial_accuracy_meters=8 and initial_source='requester_reported_gps'
  from qralalay.case_location_shares where idempotency_key='f6600000-0000-4000-8000-000000000041'),
  'the initial fix is kept independently on its requester session');
select ok((select initial_device_captured_at is not null and initial_received_at is not null
    and initial_expires_at=expires_at and initial_sequence=1
  from qralalay.case_location_shares where idempotency_key='f6600000-0000-4000-8000-000000000041'),
  'the initial record carries device time, server time, sequence, and the original expiry');
select ok((select started_at is null and last_shared_at is null
  from qralalay.case_location_shares where idempotency_key='f6600000-0000-4000-8000-000000000041'),
  'submitting an initial fix does not start live sharing');
select is((select count(*)::integer from qralalay.case_location_update_receipts),0,
  'request submission creates no live update receipt');
select ok(exists(select 1 from qralalay.audit_logs where action='public_location.initial_received'
    and target_id=(select id from qralalay.assistance_cases where resident_id='f4400000-0000-4000-8000-000000000041')
    and correlation_id='f6600000-0000-4000-8000-000000000041'),
  'initial capture is audited with case and requester context');
select is((select count(*)::integer from qralalay.audit_logs where action='public_location.initial_received'
    and (coalesce(detail,'') like '%14.6101%' or coalesce(result,'') like '%120.9801%')),
  0,'ordinary audit data contains no precise coordinates');

set local role service_role;
select is((select joined_existing from public.create_public_assistance_request_with_location(
  repeat('a',64),'f6600000-0000-4000-8000-000000000042',repeat('d',64),repeat('e',64),repeat('2',64),
  '[SYNTHETIC] Second requester',null,null,null,null,null)),
  true,'a second explicit request joins the existing active incident');
reset role;
select ok((select initial_latitude is null and initial_update_id is null
  from qralalay.case_location_shares where idempotency_key='f6600000-0000-4000-8000-000000000042'),
  'a requester who submits without GPS does not inherit another requester position');
select is((select count(distinct location_session_id)::integer from qralalay.case_location_shares
  where case_id=(select id from qralalay.assistance_cases where resident_id='f4400000-0000-4000-8000-000000000041')),
  2,'each requester keeps a distinct location session');
select ok(not has_column_privilege('service_role','qralalay.case_location_history_points','select'),
  'the service role has no direct history table grant outside definer RPCs');

set local role service_role;
select ok(public.start_public_location_share(repeat('c',64)),'the first requester explicitly starts live sharing');
select is((public.record_public_location_update(repeat('c',64),'f7700000-0000-4000-8000-000000000041',
  14.611,120.981,9,now())->>'accepted'),'true','the first live update is accepted');
reset role;
select ok((select sequence=2 and latitude=14.611 and longitude=120.981
  from qralalay.case_location_update_receipts r join qralalay.case_location_shares s
    on s.location_session_id=r.location_session_id
  where r.update_id='f7700000-0000-4000-8000-000000000041'),
  'an accepted update receives its own server sequence without replacing the initial point');
set local role service_role;
select is((public.record_public_location_update(repeat('c',64),'f7700000-0000-4000-8000-000000000041',
  14.699,120.999,2,now())->>'duplicate'),'true','a repeated update ID is acknowledged idempotently');
reset role;
select ok((select latitude=14.611 and longitude=120.981 from qralalay.case_location_shares
  where idempotency_key='f6600000-0000-4000-8000-000000000041'),
  'a duplicate update ID cannot replace the first accepted coordinates');
set local role service_role;
select is((public.record_public_location_update(repeat('c',64),'f7700000-0000-4000-8000-000000000042',
  14.612,120.982,10,now())->>'reason'),'too_soon','the server rejects updates inside the 15-second limit');
reset role;
update qralalay.case_location_update_receipts set accepted_at=now()-interval '16 seconds'
where location_session_id=(select location_session_id from qralalay.case_location_shares
  where idempotency_key='f6600000-0000-4000-8000-000000000041');
set local role service_role;
select is((public.record_public_location_update(repeat('c',64),'f7700000-0000-4000-8000-000000000043',
  14.612,120.982,10,now())->>'accepted'),'true','an update is accepted after the throttle window');
reset role;
select is((select count(*)::integer from qralalay.case_location_history_points),0,
  'accepted GPS updates are not retained chronologically while the long-term policy is disabled');

update qralalay.location_retention_policy set status='enabled',policy_version='[SYNTHETIC]-v1',
  retention_days=2,policy_reference='[SYNTHETIC] isolated test approval',
  adviser_approved_at=now(),controller_approved_at=now(),updated_at=now() where singleton;
set local role service_role;
select ok(public.record_public_location_history_consent(repeat('c',64),'[SYNTHETIC]-v1'),
  'history begins only after the explicitly enabled policy and session consent');
reset role;
select is((select count(*)::integer from qralalay.case_location_history_points
  where request_session_id='f6600000-0000-4000-8000-000000000041'),2,
  'consent records the initial point and the current latest point, but not earlier unconsented updates');
select ok(exists(select 1 from qralalay.case_location_history_points where request_session_id='f6600000-0000-4000-8000-000000000041'
    and record_type='initial' and latitude=14.6101 and longitude=120.9801 and sequence=1),
  'the initial point remains distinct from later updates');
select ok((select device_captured_at is not null and server_received_at is not null
    and source='requester_reported_gps' and policy_version='[SYNTHETIC]-v1'
    and retention_expires_at>now()+interval '1 day'
  from qralalay.case_location_history_points where request_session_id='f6600000-0000-4000-8000-000000000041'
    and record_type='initial'),
  'retained evidence includes both clocks, source, policy version, and expiry');
select is((select location_description from qralalay.case_location_history_points
  where request_session_id='f6600000-0000-4000-8000-000000000041' and record_type='initial'),
  '[SYNTHETIC] North gate','the requester landmark is kept with their own location evidence');
select is((select count(*)::integer from information_schema.columns
  where table_schema='qralalay' and table_name='case_location_update_receipts'
    and column_name in ('latitude','longitude','location_token_hash','request_token_hash')),
  0,'temporary idempotency receipts contain no coordinate or capability columns');

update qralalay.case_location_update_receipts set accepted_at=now()-interval '16 seconds'
where location_session_id=(select location_session_id from qralalay.case_location_shares
  where idempotency_key='f6600000-0000-4000-8000-000000000041');
set local role service_role;
select is((public.record_public_location_update(repeat('c',64),'f7700000-0000-4000-8000-000000000044',
  14.613,120.983,7,now())->>'accepted'),'true','a consented subsequent location update is accepted');
reset role;
select is((select count(*)::integer from qralalay.case_location_history_points
  where request_session_id='f6600000-0000-4000-8000-000000000041'),3,
  'each accepted post-consent update appends one chronological evidence row');
select is((select string_agg(sequence::text,',' order by sequence) from qralalay.case_location_history_points
  where request_session_id='f6600000-0000-4000-8000-000000000041'),
  '1,3,4','server sequence preserves ordering and exposes the gap before consent without inventing points');
select ok((select initial_latitude=14.6101 and latitude=14.613 and longitude=120.983
  from qralalay.case_location_shares where idempotency_key='f6600000-0000-4000-8000-000000000041'),
  'later updates replace only the current latest point and do not overwrite the initial capture');
select is((select count(*)::integer from qralalay.case_location_update_receipts
  where location_session_id=(select location_session_id from qralalay.case_location_shares
    where idempotency_key='f6600000-0000-4000-8000-000000000041')),
  3,'each accepted update ID is retained only as a short-lived coordinate-free receipt');

set local role authenticated;
select set_config('request.jwt.claim.sub','f1100000-0000-4000-8000-000000000041',true);
select is((select count(*)::integer from public.list_case_location_history(
  (select id from qralalay.assistance_cases where resident_id='f4400000-0000-4000-8000-000000000041'))),
  3,'a same-barangay official sees the requester initial and consented update history');
select is((select count(*)::integer from qralalay.audit_logs where action='assistance_case.location_history_viewed'
  and actor_id='f3300000-0000-4000-8000-000000000041'),1,
  'a history read creates a case-scoped, non-coordinate audit record');
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','f1100000-0000-4000-8000-000000000042',true);
select throws_ok($test$select * from public.list_case_location_history(
  (select id from qralalay.assistance_cases where resident_id='f4400000-0000-4000-8000-000000000041'))$test$,
  '42501','Not authorized for this case','an unassigned responder cannot read requester history');
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','f1100000-0000-4000-8000-000000000043',true);
select throws_ok($test$select * from public.list_case_location_history(
  (select id from qralalay.assistance_cases where resident_id='f4400000-0000-4000-8000-000000000041'))$test$,
  '42501','Not authorized for this case','an official from another barangay cannot read requester history');
reset role;

update qralalay.case_location_shares set initial_expires_at=now()-interval '1 second'
where idempotency_key='f6600000-0000-4000-8000-000000000041';
set local role service_role;
select is(public.cleanup_expired_location_shares(500),1,
  'scheduled cleanup removes an expired one-time initial point even if the live share has a later expiry');
reset role;
select ok((select initial_latitude is null and initial_location_session_id is null
  from qralalay.case_location_shares where idempotency_key='f6600000-0000-4000-8000-000000000041'),
  'expired temporary initial coordinates and identifiers are physically cleared');
select is((select count(*)::integer from qralalay.case_location_history_points
  where request_session_id='f6600000-0000-4000-8000-000000000041' and record_type='initial'),
  1,'authorized historical initial evidence survives temporary session cleanup');

set local role service_role;
select ok(public.stop_public_location_share(repeat('c',64)),'the first requester can stop only their live session');
reset role;
select ok((select stopped_at is not null and latitude is null and longitude is null
  from qralalay.case_location_shares where idempotency_key='f6600000-0000-4000-8000-000000000041'),
  'stopping live sharing clears its operational latest point');
select is((select count(*)::integer from qralalay.case_location_history_points
  where request_session_id='f6600000-0000-4000-8000-000000000041'),3,
  'stopping live sharing preserves separately consented history');
set local role service_role;
select ok(public.cancel_public_assistance_request(repeat('b',64)),'a requester can withdraw their own request');
reset role;
select is((select status from qralalay.assistance_cases
  where resident_id='f4400000-0000-4000-8000-000000000041'),'new',
  'partial cancellation keeps the incident active while another requester remains');
select is((select count(*)::integer from qralalay.case_location_history_points
  where request_session_id='f6600000-0000-4000-8000-000000000041'),0,
  'cancellation immediately erases only that requester history');
select ok((select cancelled_at is not null from qralalay.case_request_credentials
  where idempotency_key='f6600000-0000-4000-8000-000000000041')
  and (select cancelled_at is null from qralalay.case_request_credentials
    where idempotency_key='f6600000-0000-4000-8000-000000000042'),
  'the other request and its independent ownership remain intact');
select ok((select initial_latitude is null and latitude is null
  from qralalay.case_location_shares where idempotency_key='f6600000-0000-4000-8000-000000000041'),
  'cancellation clears that request initial and latest coordinates');

set local role service_role;
select ok(public.start_public_location_share(repeat('e',64)),'the remaining requester can start a separate live session');
select is((public.record_public_location_update(repeat('e',64),'f7700000-0000-4000-8000-000000000045',
  14.62,120.99,13,now())->>'accepted'),'true','the remaining requester location updates independently');
reset role;
update qralalay.assistance_cases set status='closed',outcome='assisted_independently',
  closed_by='f3300000-0000-4000-8000-000000000041',closed_at=now(),
  closure_reason='[SYNTHETIC] fictional closure test'
where resident_id='f4400000-0000-4000-8000-000000000041';
select ok((select bool_and(stopped_at is not null and latitude is null and longitude is null
    and initial_latitude is null)
  from qralalay.case_location_shares where case_id=(select id from qralalay.assistance_cases
    where resident_id='f4400000-0000-4000-8000-000000000041')),
  'case closure stops and clears every remaining live and temporary location');
select is((select status from qralalay.assistance_cases
  where resident_id='f4400000-0000-4000-8000-000000000041'),'closed',
  'case closure remains a separate official workflow action');

select * from finish();
rollback;
