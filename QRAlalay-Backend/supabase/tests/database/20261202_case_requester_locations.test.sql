begin;
select plan(18);

insert into auth.users(id,email,email_confirmed_at) values
  ('f1100000-0000-4000-8000-000000000001','location-list-official@example.test',now()),
  ('f1100000-0000-4000-8000-000000000002','location-list-responder@example.test',now()),
  ('f1100000-0000-4000-8000-000000000003','location-list-resident@example.test',now()),
  ('f1100000-0000-4000-8000-000000000004','location-list-outsider@example.test',now());
insert into qralalay.barangays(id,name,is_active)
values('f2200000-0000-4000-8000-000000000001','Synthetic Location List Barangay',true);
insert into qralalay.profiles(id,auth_user_id,barangay_id,full_name,role,is_active) values
  ('f3300000-0000-4000-8000-000000000001','f1100000-0000-4000-8000-000000000001','f2200000-0000-4000-8000-000000000001','Synthetic Location Official','official',true),
  ('f3300000-0000-4000-8000-000000000002','f1100000-0000-4000-8000-000000000002','f2200000-0000-4000-8000-000000000001','Synthetic Location Responder','responder',true),
  ('f3300000-0000-4000-8000-000000000003','f1100000-0000-4000-8000-000000000003','f2200000-0000-4000-8000-000000000001','Synthetic Location Resident','resident',true),
  ('f3300000-0000-4000-8000-000000000004','f1100000-0000-4000-8000-000000000004','f2200000-0000-4000-8000-000000000001','Synthetic Unassigned Responder','responder',true);
insert into qralalay.residents(id,barangay_id,full_name,created_by,user_id,public_disclosure_approved)
values('f4400000-0000-4000-8000-000000000001','f2200000-0000-4000-8000-000000000001','[SYNTHETIC] Location List Resident',
  'f3300000-0000-4000-8000-000000000001','f3300000-0000-4000-8000-000000000003',false);
insert into qralalay.assistance_cases(id,barangay_id,resident_id,status)
values('f5500000-0000-4000-8000-000000000001','f2200000-0000-4000-8000-000000000001',
  'f4400000-0000-4000-8000-000000000001','new');
insert into qralalay.case_request_credentials(idempotency_key,case_id,request_token_hash,location_token_hash,payload_hash,created_at)
values
  ('f6600000-0000-4000-8000-000000000001','f5500000-0000-4000-8000-000000000001',repeat('1',64),repeat('a',64),repeat('b',64),now()-interval '4 minutes'),
  ('f6600000-0000-4000-8000-000000000002','f5500000-0000-4000-8000-000000000001',repeat('2',64),repeat('c',64),repeat('d',64),now()-interval '3 minutes'),
  ('f6600000-0000-4000-8000-000000000003','f5500000-0000-4000-8000-000000000001',repeat('3',64),repeat('e',64),repeat('f',64),now()-interval '2 minutes'),
  ('f6600000-0000-4000-8000-000000000004','f5500000-0000-4000-8000-000000000001',repeat('4',64),repeat('0',64),repeat('9',64),now()-interval '1 minute');
insert into qralalay.case_location_shares(location_token_hash,idempotency_key,case_id,started_at,stopped_at,expires_at,latitude,longitude,accuracy_meters,last_shared_at)
values
  (repeat('a',64),'f6600000-0000-4000-8000-000000000001','f5500000-0000-4000-8000-000000000001',now()-interval '3 minutes',null,now()+interval '27 minutes',14.6001,120.9701,11,now()),
  (repeat('c',64),'f6600000-0000-4000-8000-000000000002','f5500000-0000-4000-8000-000000000001',now()-interval '8 minutes',null,now()+interval '22 minutes',14.6101,120.9801,16,now()-interval '5 minutes'),
  (repeat('e',64),'f6600000-0000-4000-8000-000000000003','f5500000-0000-4000-8000-000000000001',now()-interval '2 minutes',now()-interval '1 minute',now()+interval '28 minutes',null,null,null,null),
  (repeat('0',64),'f6600000-0000-4000-8000-000000000004','f5500000-0000-4000-8000-000000000001',null,null,now()+interval '29 minutes',null,null,null,null);

select ok(not has_function_privilege('anon','public.list_case_request_locations(uuid)','execute'),
  'anonymous callers cannot list locations');
select ok(has_function_privilege('authenticated','public.list_case_request_locations(uuid)','execute'),
  'signed-in callers can reach the authorization-checked location list');
select ok(not has_function_privilege('service_role','public.list_case_request_locations(uuid)','execute'),
  'service-role direct execution is not granted');

set local role authenticated;
select set_config('request.jwt.claim.sub','f1100000-0000-4000-8000-000000000002',true);
select throws_ok($test$select * from public.list_case_request_locations('f5500000-0000-4000-8000-000000000001')$test$,
  '42501','Not authorized for this case','an unassigned responder cannot inspect locations');
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub','f1100000-0000-4000-8000-000000000001',true);
select is((select count(*)::integer from public.list_case_request_locations('f5500000-0000-4000-8000-000000000001')),
  4,'an in-scope official sees one row for each independent requester');
select is((select max(active_request_count) from public.list_case_request_locations('f5500000-0000-4000-8000-000000000001')),
  4,'the list reports the number of active assistance requests');
select is((select count(*)::integer from public.list_case_request_locations('f5500000-0000-4000-8000-000000000001') where sharing_status='live'),
  1,'a recent consented update is reported live');
select is((select count(*)::integer from public.list_case_request_locations('f5500000-0000-4000-8000-000000000001') where sharing_status='stale'),
  1,'an older but retained consented update is reported stale');
select is((select count(*)::integer from public.list_case_request_locations('f5500000-0000-4000-8000-000000000001') where sharing_status='stopped'),
  1,'a stopped requester is reported stopped');
select is((select count(*)::integer from public.list_case_request_locations('f5500000-0000-4000-8000-000000000001') where sharing_status='unavailable'),
  1,'a session without consented location is reported unavailable');
select is((select count(*)::integer from public.list_case_request_locations('f5500000-0000-4000-8000-000000000001')
  where latitude is not null and longitude is not null),2,'only live and stale authorized coordinates are returned');
select ok((select latitude=14.6001 and longitude=120.9701 and accuracy_meters=11
  from public.list_case_request_locations('f5500000-0000-4000-8000-000000000001') where requester_number=1),
  'the first request location and accuracy remain independent');
select ok((select latitude=14.6101 and longitude=120.9801 and accuracy_meters=16
  from public.list_case_request_locations('f5500000-0000-4000-8000-000000000001') where requester_number=2),
  'the second request location and accuracy remain independent');
select ok((select last_shared_at is not null from public.list_case_request_locations('f5500000-0000-4000-8000-000000000001') where requester_number=1),
  'each displayed location includes its last successful update time');
select ok((select latitude is null and longitude is null and accuracy_meters is null and last_shared_at is null
  from public.list_case_request_locations('f5500000-0000-4000-8000-000000000001') where requester_number=3),
  'stopped sessions expose no precise location');
select throws_ok($test$select * from public.list_case_request_locations('f5500000-0000-4000-8000-000000000099')$test$,
  '42501','Not authorized for this case','an out-of-scope case is not disclosed');
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub','f1100000-0000-4000-8000-000000000001',true);
select public.assign_responder('f5500000-0000-4000-8000-000000000001','f3300000-0000-4000-8000-000000000002',1);
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','f1100000-0000-4000-8000-000000000002',true);
select is((select count(*)::integer from public.list_case_request_locations('f5500000-0000-4000-8000-000000000001')),
  4,'an assigned responder sees the same authorized requester locations');
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub','f1100000-0000-4000-8000-000000000003',true);
select throws_ok($test$select * from public.list_case_request_locations('f5500000-0000-4000-8000-000000000001')$test$,
  '42501','Not authorized for this case','resident-role clients cannot list bystander locations');
reset role;

select * from finish();
rollback;
