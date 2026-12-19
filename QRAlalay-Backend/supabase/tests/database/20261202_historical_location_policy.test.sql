begin;
select plan(50);

select ok((select status='pending_review' and retention_days is null
  from qralalay.location_retention_policy where singleton),
  'historical retention starts disabled pending adviser and controller review');
select is((select count(*)::integer from qralalay.case_historical_locations),0,
  'the migration does not backfill existing session locations');
select ok(not has_table_privilege('anon','qralalay.case_historical_locations','select'),
  'anonymous callers cannot read historical coordinates directly');
select ok(not has_table_privilege('authenticated','qralalay.case_historical_locations','select'),
  'signed-in callers cannot read historical coordinates directly');
select ok(not has_function_privilege('anon','public.list_case_historical_locations(uuid)','execute'),
  'anonymous callers cannot invoke the scoped history RPC');
select ok(has_function_privilege('authenticated','public.list_case_historical_locations(uuid)','execute'),
  'authenticated callers reach the authorization-checked history RPC');
select ok(not has_function_privilege('service_role','public.list_case_historical_locations(uuid)','execute'),
  'the service role cannot bypass user-scoped history reads');
select ok(not has_function_privilege('anon','public.record_public_location_history_consent(text,text)','execute'),
  'anonymous callers cannot invoke the history-consent database RPC directly');
select ok(has_function_privilege('service_role','public.record_public_location_history_consent(text,text)','execute'),
  'the capability Edge Function can record explicit consent');
select ok(not has_function_privilege('authenticated','public.withdraw_public_location_history_consent(text)','execute')
    and has_function_privilege('service_role','public.withdraw_public_location_history_consent(text)','execute'),
  'historical consent withdrawal is capability-scoped to the Edge Function');

insert into auth.users(id,email,email_confirmed_at) values
  ('f1100000-0000-4000-8000-000000000021','history-official@example.test',now()),
  ('f1100000-0000-4000-8000-000000000022','history-responder@example.test',now()),
  ('f1100000-0000-4000-8000-000000000023','history-guardian@example.test',now()),
  ('f1100000-0000-4000-8000-000000000024','history-outsider@example.test',now()),
  ('f1100000-0000-4000-8000-000000000025','history-unlinked@example.test',now());
insert into qralalay.barangays(id,name,is_active)
values('f2200000-0000-4000-8000-000000000021','[SYNTHETIC] Location History Barangay',true);
insert into qralalay.profiles(id,auth_user_id,barangay_id,full_name,role,is_active) values
  ('f3300000-0000-4000-8000-000000000021','f1100000-0000-4000-8000-000000000021','f2200000-0000-4000-8000-000000000021','[SYNTHETIC] Official','official',true),
  ('f3300000-0000-4000-8000-000000000022','f1100000-0000-4000-8000-000000000022','f2200000-0000-4000-8000-000000000021','[SYNTHETIC] Assigned responder','responder',true),
  ('f3300000-0000-4000-8000-000000000023','f1100000-0000-4000-8000-000000000023','f2200000-0000-4000-8000-000000000021','[SYNTHETIC] Linked guardian','guardian',true),
  ('f3300000-0000-4000-8000-000000000024','f1100000-0000-4000-8000-000000000024','f2200000-0000-4000-8000-000000000021','[SYNTHETIC] Unassigned responder','responder',true),
  ('f3300000-0000-4000-8000-000000000025','f1100000-0000-4000-8000-000000000025','f2200000-0000-4000-8000-000000000021','[SYNTHETIC] Unlinked guardian','guardian',true);
insert into qralalay.residents(id,barangay_id,full_name,created_by,public_disclosure_approved)
values('f4400000-0000-4000-8000-000000000021','f2200000-0000-4000-8000-000000000021',
  '[SYNTHETIC] Location History Resident','f3300000-0000-4000-8000-000000000021',false);
insert into qralalay.guardian_links(barangay_id,resident_id,guardian_id,relationship,status,verified_by,verified_at)
values('f2200000-0000-4000-8000-000000000021','f4400000-0000-4000-8000-000000000021',
  'f3300000-0000-4000-8000-000000000023','guardian','verified','f3300000-0000-4000-8000-000000000021',now());
insert into qralalay.assistance_cases(id,barangay_id,resident_id,status,cancellable_until)
values('f5500000-0000-4000-8000-000000000021','f2200000-0000-4000-8000-000000000021',
  'f4400000-0000-4000-8000-000000000021','new',now()+interval '5 minutes');
insert into qralalay.case_request_credentials(idempotency_key,case_id,request_token_hash,location_token_hash,
  payload_hash,cancellable_until,location_description)
values
  ('f6600000-0000-4000-8000-000000000021','f5500000-0000-4000-8000-000000000021',repeat('1',64),repeat('a',64),repeat('b',64),now()+interval '5 minutes','[SYNTHETIC] North gate'),
  ('f6600000-0000-4000-8000-000000000022','f5500000-0000-4000-8000-000000000021',repeat('2',64),repeat('c',64),repeat('d',64),now()+interval '5 minutes','[SYNTHETIC] East shelter'),
  ('f6600000-0000-4000-8000-000000000023','f5500000-0000-4000-8000-000000000021',repeat('3',64),repeat('e',64),repeat('f',64),now()+interval '5 minutes',null),
  ('f6600000-0000-4000-8000-000000000024','f5500000-0000-4000-8000-000000000021',repeat('4',64),repeat('0',64),repeat('9',64),now()+interval '5 minutes',null);
insert into qralalay.case_location_shares(location_token_hash,idempotency_key,case_id,started_at,expires_at,
  latitude,longitude,accuracy_meters,last_shared_at,retention_consent_at)
values
  (repeat('a',64),'f6600000-0000-4000-8000-000000000021','f5500000-0000-4000-8000-000000000021',now(),now()+interval '30 minutes',14.6201,120.9901,8,now(),now()),
  (repeat('c',64),'f6600000-0000-4000-8000-000000000022','f5500000-0000-4000-8000-000000000021',now(),now()+interval '30 minutes',14.6202,120.9902,9,now(),now()),
  (repeat('e',64),'f6600000-0000-4000-8000-000000000023','f5500000-0000-4000-8000-000000000021',now(),now()+interval '30 minutes',14.6203,120.9903,10,now(),now()),
  (repeat('0',64),'f6600000-0000-4000-8000-000000000024','f5500000-0000-4000-8000-000000000021',now(),now()+interval '30 minutes',14.6204,120.9904,11,now(),now());
insert into qralalay.case_assignments(id,barangay_id,case_id,responder_id,assigned_by,status,accepted_at,ended_at,end_reason)
values('f7700000-0000-4000-8000-000000000021','f2200000-0000-4000-8000-000000000021',
  'f5500000-0000-4000-8000-000000000021','f3300000-0000-4000-8000-000000000022',
  'f3300000-0000-4000-8000-000000000021','completed',now(),now(),'[SYNTHETIC] test fixture completed assignment');

set local role service_role;
select is(public.record_public_location_history_consent(repeat('a',64),'fictional-v1'),false,
  'the service capability cannot consent while the history policy is disabled');
reset role;

update qralalay.location_retention_policy set status='enabled',policy_version='fictional-v1',retention_days=30,
  policy_reference='[SYNTHETIC] test-only approval record',adviser_approved_at=now(),controller_approved_at=now(),updated_at=now()
where singleton;
set local role service_role;
select is(public.record_public_location_history_consent(repeat('a',64),'fictional-v1'),true,
  'explicit session consent is recorded only for the enabled policy version');
select ok(public.stop_public_location_share(repeat('a',64)),
  'stopping sharing succeeds and terminates the live session');
reset role;
select is((select count(*)::integer from qralalay.case_historical_locations),1,
  'only the separately consented requester location is archived');
select ok((select latitude=14.6201 and longitude=120.9901 and accuracy_meters=8
  and last_shared_at is not null and termination_reason='sharing_stopped'
  from qralalay.case_historical_locations where request_session_id='f6600000-0000-4000-8000-000000000021'),
  'the snapshot preserves one latest coordinate, accuracy, time, and termination reason');
select is((select location_description from qralalay.case_historical_locations
  where request_session_id='f6600000-0000-4000-8000-000000000021'),
  '[SYNTHETIC] North gate','the request-specific landmark is preserved without mixing another requester’s note');
select is((select policy_version from qralalay.case_historical_locations
  where request_session_id='f6600000-0000-4000-8000-000000000021'),'fictional-v1',
  'the archived snapshot is bound to the consented policy version');
select ok((select retention_expires_at>now()+interval '29 days' and retention_expires_at<now()+interval '31 days'
  from qralalay.case_historical_locations where request_session_id='f6600000-0000-4000-8000-000000000021'),
  'the configured fictional retention period is applied to the archived record');

set local role authenticated;
select set_config('request.jwt.claim.sub','f1100000-0000-4000-8000-000000000021',true);
select is((select count(*)::integer from public.list_case_historical_locations('f5500000-0000-4000-8000-000000000021')),1,
  'an in-scope official can view the historical point');
select is(public.set_case_location_preservation_hold('f5500000-0000-4000-8000-000000000021',now()+interval '60 days',
  '[SYNTHETIC] fictional legal preservation test'),2,'an authorized official can hold both the legacy snapshot and chronological evidence');
reset role;
select is((select count(*)::integer from qralalay.audit_logs where actor_id='f3300000-0000-4000-8000-000000000021'
  and action='assistance_case.historical_location_viewed' and target_id='f5500000-0000-4000-8000-000000000021'),1,
  'a historical read creates a non-coordinate audit record');

set local role authenticated;
select set_config('request.jwt.claim.sub','f1100000-0000-4000-8000-000000000024',true);
select throws_ok($test$select * from public.list_case_historical_locations('f5500000-0000-4000-8000-000000000021')$test$,
  '42501','Not authorized for this case','an unassigned responder cannot view historical precise locations');
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','f1100000-0000-4000-8000-000000000025',true);
select throws_ok($test$select * from public.list_case_historical_locations('f5500000-0000-4000-8000-000000000021')$test$,
  '42501','Not authorized for this case','an unlinked guardian cannot view historical precise locations');
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','f1100000-0000-4000-8000-000000000023',true);
select is((select count(*)::integer from public.list_case_historical_locations('f5500000-0000-4000-8000-000000000021')),1,
  'only a verified linked guardian can view the associated resident case history');
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','f1100000-0000-4000-8000-000000000022',true);
select is((select count(*)::integer from public.list_case_historical_locations('f5500000-0000-4000-8000-000000000021')),1,
  'a responder with an authorized completed assignment can view the case history');
reset role;

update qralalay.case_historical_locations set retention_expires_at=now()-interval '1 minute'
where request_session_id='f6600000-0000-4000-8000-000000000021';
set local role service_role;
select is(public.cleanup_expired_location_shares(500),0,
  'scheduled cleanup still expires live-session data and leaves the active preservation hold intact');
reset role;
select is((select count(*)::integer from qralalay.case_historical_locations
  where request_session_id='f6600000-0000-4000-8000-000000000021'),1,
  'an active documented hold protects the historical point past normal retention expiry');
set local role authenticated;
select set_config('request.jwt.claim.sub','f1100000-0000-4000-8000-000000000021',true);
select is(public.clear_case_location_preservation_hold('f5500000-0000-4000-8000-000000000021',
  '[SYNTHETIC] fictional hold no longer required'),2,'an authorized official can clear both location evidence holds with a reason');
reset role;
set local role service_role;
select is(public.cleanup_expired_location_shares(500),0,
  'historical disposal does not change the live-cleanup row count');
reset role;
select is((select count(*)::integer from qralalay.case_historical_locations
  where request_session_id='f6600000-0000-4000-8000-000000000021'),0,
  'expired historical coordinates are physically erased when no hold remains');

set local role service_role;
select is(public.record_public_location_history_consent(repeat('c',64),'fictional-v1'),true,
  'a second requester provides independent history consent');
select ok(public.stop_public_location_share(repeat('c',64)),'the second requester can stop independently');
select is(public.cancel_public_assistance_request(repeat('2',64)),true,
  'the second request cancellation follows existing eligibility rules');
reset role;
select is((select count(*)::integer from qralalay.case_historical_locations
  where request_session_id='f6600000-0000-4000-8000-000000000022'),1,
  'cancelling one requester preserves only their independently consented bounded history');
select ok(exists(select 1 from qralalay.audit_logs where action='public_location.request_cancelled_stopped'
    and target_id='f5500000-0000-4000-8000-000000000021'
    and correlation_id='f6600000-0000-4000-8000-000000000022'
    and result='consented_history_retained'),
  'cancellation audit records that this requester history was retained under consent');

set local role service_role;
select is(public.record_public_location_history_consent(repeat('e',64),'fictional-v1'),true,
  'a third requester provides independent history consent');
select ok(public.stop_public_location_share(repeat('e',64)),'the third requester can stop independently');
select ok(public.withdraw_public_location_retention(repeat('e',64)),
  'a requester can withdraw location retention using the existing private capability');
reset role;
select ok((select stopped_at is not null and latitude is null and longitude is null
  from qralalay.case_location_shares where idempotency_key='f6600000-0000-4000-8000-000000000023'),
  'temporary last-known withdrawal stops sharing and clears the current point');
select ok((select retention_withdrawn_at is not null and history_consent_at is not null
    and history_policy_version='fictional-v1' and latitude is null and longitude is null
  from qralalay.case_location_shares where idempotency_key='f6600000-0000-4000-8000-000000000023'),
  'last-known withdrawal is distinct from explicit historical-consent withdrawal');
select is((select count(*)::integer from qralalay.case_historical_locations
    where request_session_id='f6600000-0000-4000-8000-000000000023'),1,
  'withdrawal of the temporary last-known point preserves consented bounded history');
set local role service_role;
select ok(public.withdraw_public_location_history_consent(repeat('c',64)),
  'a requester can separately withdraw historical retention consent');
reset role;
select is((select count(*)::integer from qralalay.case_historical_locations h
    where h.request_session_id='f6600000-0000-4000-8000-000000000022')
    +(select count(*)::integer from qralalay.case_location_history_points h
      where h.request_session_id='f6600000-0000-4000-8000-000000000022'),
  0,'explicit history withdrawal erases both retained evidence formats');
select ok(exists(select 1 from qralalay.audit_logs where action='public_location.history_consent_withdrawn'
    and target_id='f5500000-0000-4000-8000-000000000021'
    and correlation_id='f6600000-0000-4000-8000-000000000022' and result='evidence_erased')
    and (select history_consent_withdrawn_at is not null and history_consent_at is null
      and history_policy_version is null from qralalay.case_location_shares
      where idempotency_key='f6600000-0000-4000-8000-000000000022'),
  'the withdrawal is audited with its result and consent cannot silently resume');
set local role service_role;
select ok(public.withdraw_public_location_history_consent(repeat('0',64)),
  'history withdrawal is accepted even when this requester has no history rows');
reset role;
select ok(exists(select 1 from qralalay.audit_logs where action='public_location.history_consent_withdrawn'
    and target_id='f5500000-0000-4000-8000-000000000021'
    and correlation_id='f6600000-0000-4000-8000-000000000024' and result='no_history_to_erase'),
  'history withdrawal receives an audit record even when no location row exists');

set local role service_role;
select is(public.record_public_location_history_consent(repeat('0',64),'fictional-v1'),true,
  'an active requester explicitly consents before case closure');
reset role;
update qralalay.assistance_cases set status='closed',outcome='assisted_independently',closed_by='f3300000-0000-4000-8000-000000000021',
  closed_at=now(),closure_reason='[SYNTHETIC] fictional closure for history test'
where id='f5500000-0000-4000-8000-000000000021';
update qralalay.case_location_shares set stopped_at=coalesce(stopped_at,now()),latitude=null,longitude=null,
  accuracy_meters=null,last_shared_at=null where case_id='f5500000-0000-4000-8000-000000000021';
select is((select count(*)::integer from qralalay.case_historical_locations
  where request_session_id='f6600000-0000-4000-8000-000000000024'),1,
  'case closure stops live sharing and archives its separately consented latest point');
select ok((select termination_reason='case_closed' and latitude=14.6204 and longitude=120.9904
  from qralalay.case_historical_locations where request_session_id='f6600000-0000-4000-8000-000000000024'),
  'closed-case locations are labelled historical with their last received position');
select is((select count(*)::integer from qralalay.case_historical_locations
  where request_session_id='f6600000-0000-4000-8000-000000000024'),1,
  'only one latest point is retained per requester session, not a movement history');

select * from finish();
rollback;
