begin;
select plan(12);

insert into auth.users(id,email) values
  ('91000000-0000-4000-8000-000000000001','location-official@example.test'),
  ('91000000-0000-4000-8000-000000000002','location-responder@example.test'),
  ('91000000-0000-4000-8000-000000000003','location-guardian@example.test'),
  ('91000000-0000-4000-8000-000000000004','location-outsider@example.test');
insert into qralalay.barangays(id,name,is_active)
values('92000000-0000-4000-8000-000000000001','Synthetic Location Test Barangay',true);
insert into qralalay.profiles(id,auth_user_id,barangay_id,full_name,role,is_active) values
  ('93000000-0000-4000-8000-000000000001','91000000-0000-4000-8000-000000000001','92000000-0000-4000-8000-000000000001','Synthetic Official','official',true),
  ('93000000-0000-4000-8000-000000000002','91000000-0000-4000-8000-000000000002','92000000-0000-4000-8000-000000000001','Synthetic Responder','responder',true),
  ('93000000-0000-4000-8000-000000000003','91000000-0000-4000-8000-000000000003','92000000-0000-4000-8000-000000000001','Synthetic Guardian','guardian',true),
  ('93000000-0000-4000-8000-000000000004','91000000-0000-4000-8000-000000000004','92000000-0000-4000-8000-000000000001','Synthetic Outsider','resident',true);
insert into qralalay.residents(id,barangay_id,full_name,created_by,public_disclosure_approved)
values('94000000-0000-4000-8000-000000000001','92000000-0000-4000-8000-000000000001','Synthetic Resident','93000000-0000-4000-8000-000000000001',false);
insert into qralalay.guardian_links(barangay_id,resident_id,guardian_id,relationship,status,verified_by,verified_at)
values('92000000-0000-4000-8000-000000000001','94000000-0000-4000-8000-000000000001','93000000-0000-4000-8000-000000000003','guardian','verified','93000000-0000-4000-8000-000000000001',now());
insert into qralalay.assistance_cases(id,barangay_id,resident_id,status,latitude,longitude,accuracy_meters,location_captured_at)
values('95000000-0000-4000-8000-000000000001','92000000-0000-4000-8000-000000000001','94000000-0000-4000-8000-000000000001','new',14.6200,120.9700,18,now());
insert into qralalay.case_request_credentials(idempotency_key,case_id,request_token_hash,location_token_hash,payload_hash)
values('96000000-0000-4000-8000-000000000001','95000000-0000-4000-8000-000000000001',repeat('a',64),repeat('b',64),repeat('c',64));
insert into qralalay.case_location_shares(location_token_hash,idempotency_key,case_id,expires_at)
values(repeat('b',64),'96000000-0000-4000-8000-000000000001','95000000-0000-4000-8000-000000000001',now()+interval '30 minutes');

set local role authenticated;
select set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',true);
select set_config('qralalay.test_assignment_id',public.assign_responder(
  '95000000-0000-4000-8000-000000000001','93000000-0000-4000-8000-000000000002',1)::text,true);
reset role;

set local role service_role;
select ok(public.start_public_location_share(repeat('b',64)),'a new location session can be started');
select ok(public.update_public_location_share(repeat('b',64),14.6201,120.9701,12),'the consented session accepts a validated location update');
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',true);
select is((select share_state from public.get_case_live_location('95000000-0000-4000-8000-000000000001')),'active',
  'an in-scope official can read the active bystander location status');
select set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000004',true);
select throws_ok($test$select * from public.get_case_live_location('95000000-0000-4000-8000-000000000001')$test$,
  '42501','Not authorized for this case','an unrelated account cannot read case location');
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000002',true);
select ok(public.respond_to_assignment(current_setting('qralalay.test_assignment_id')::uuid,'accepted',null),
  'the synthetic responder accepts the assignment');
select ok(public.record_safety_observation('95000000-0000-4000-8000-000000000001','safe','in_person',null) is not null,
  'the accepted responder records an independent observation');
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000003',true);
select ok(public.record_safety_observation('95000000-0000-4000-8000-000000000001','safe','in_person',null) is not null,
  'the verified guardian records an independent observation');
reset role;
set local role service_role;
select ok(not public.update_public_location_share(repeat('b',64),14.6202,120.9702,10),
  'the previous location credential is rejected after automatic safety termination');
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',true);
select is((select latitude from public.get_case_live_location('95000000-0000-4000-8000-000000000001')),null::double precision,
  'automatic termination erases the precise shared coordinate');
reset role;

set local role service_role;
select ok(not public.check_public_location_share(repeat('b',64)),
  'status check reports stopped after automatic safety termination');
select ok(public.renew_public_location_share(repeat('a',64),repeat('d',64)),
  'fresh consent rotates the location capability after a stopped session');
select ok(public.start_public_location_share(repeat('d',64)) and not public.start_public_location_share(repeat('b',64)),
  'the renewed capability starts while the prior capability stays invalid');
reset role;

select * from finish();
rollback;
