begin;
select plan(10);

insert into auth.users(id,email,email_confirmed_at) values
 ('d1700000-0000-4000-8000-000000000001','old-device@example.test',now()),
 ('d1700000-0000-4000-8000-000000000002','new-device@example.test',now()),
 ('d1700000-0000-4000-8000-000000000003','official@example.test',now()),
 ('d1700000-0000-4000-8000-000000000004','guardian@example.test',now());
insert into qralalay.barangays(id,name,is_active)
 values('d2700000-0000-4000-8000-000000000001','Synthetic Notification Test',true);
insert into qralalay.profiles(id,auth_user_id,barangay_id,full_name,role,is_active) values
 ('d3700000-0000-4000-8000-000000000001','d1700000-0000-4000-8000-000000000001','d2700000-0000-4000-8000-000000000001','Old Device Owner','responder',true),
 ('d3700000-0000-4000-8000-000000000002','d1700000-0000-4000-8000-000000000002','d2700000-0000-4000-8000-000000000001','New Device Owner','responder',true),
 ('d3700000-0000-4000-8000-000000000003','d1700000-0000-4000-8000-000000000003','d2700000-0000-4000-8000-000000000001','Synthetic Official','official',true),
 ('d3700000-0000-4000-8000-000000000004','d1700000-0000-4000-8000-000000000004','d2700000-0000-4000-8000-000000000001','Synthetic Guardian','guardian',true);
insert into qralalay.residents(id,barangay_id,full_name,created_by,public_disclosure_approved) values
 ('d4700000-0000-4000-8000-000000000001','d2700000-0000-4000-8000-000000000001','Synthetic Resident One','d3700000-0000-4000-8000-000000000003',false),
 ('d4700000-0000-4000-8000-000000000002','d2700000-0000-4000-8000-000000000001','Synthetic Resident Two','d3700000-0000-4000-8000-000000000003',false);
insert into qralalay.assistance_cases(id,barangay_id,resident_id,status,public_note) values
 ('d6700000-0000-4000-8000-000000000001','d2700000-0000-4000-8000-000000000001','d4700000-0000-4000-8000-000000000001','new','Synthetic test case');
insert into qralalay.case_events(id,barangay_id,case_id,actor_id,event_type)
 values('d7700000-0000-4000-8000-000000000001','d2700000-0000-4000-8000-000000000001','d6700000-0000-4000-8000-000000000001','d3700000-0000-4000-8000-000000000003','case_created');
insert into qralalay.notifications(id,barangay_id,recipient_id,case_id,event_id,event_type)
 values('d8700000-0000-4000-8000-000000000001','d2700000-0000-4000-8000-000000000001','d3700000-0000-4000-8000-000000000001','d6700000-0000-4000-8000-000000000001','d7700000-0000-4000-8000-000000000001','case_created');
insert into qralalay.device_tokens(id,barangay_id,user_id,expo_token,is_active) values
 ('d9700000-0000-4000-8000-000000000001','d2700000-0000-4000-8000-000000000001','d3700000-0000-4000-8000-000000000001','ExpoPushToken[synthetic_rebind_token_001]',true);
insert into qralalay.notification_outbox(id,notification_id,device_token_id,status)
 values('da700000-0000-4000-8000-000000000001','d8700000-0000-4000-8000-000000000001','d9700000-0000-4000-8000-000000000001','pending');
insert into qralalay.guardian_links(id,barangay_id,resident_id,guardian_id,relationship,status,verified_by,verified_at) values
 ('db700000-0000-4000-8000-000000000001','d2700000-0000-4000-8000-000000000001','d4700000-0000-4000-8000-000000000001','d3700000-0000-4000-8000-000000000004','parent','pending',null,null),
 ('db700000-0000-4000-8000-000000000002','d2700000-0000-4000-8000-000000000001','d4700000-0000-4000-8000-000000000002','d3700000-0000-4000-8000-000000000004','parent','verified','d3700000-0000-4000-8000-000000000003',now());

set local role authenticated;
select set_config('request.jwt.claim.sub','d1700000-0000-4000-8000-000000000002',true);
select ok(public.register_my_device_token('ExpoPushToken[synthetic_rebind_token_001]') is not null,
  'an active authenticated profile can rebind a token after a prior account used it');
reset role;
select is((select user_id from qralalay.device_tokens where id='d9700000-0000-4000-8000-000000000001'),
  'd3700000-0000-4000-8000-000000000002'::uuid,'the token is now scoped to the new profile');
select is((select status from qralalay.notification_outbox where id='da700000-0000-4000-8000-000000000001'),
  'cancelled'::text,'the previous profile outbox item is cancelled before token reassignment');
set local role service_role;
select is((select count(*) from public.claim_notification_batch(50)
  where expo_token='ExpoPushToken[synthetic_rebind_token_001]'),0::bigint,
  'the new profile cannot receive the previous profile notification');
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub','d1700000-0000-4000-8000-000000000003',true);
select ok(public.review_guardian_link('db700000-0000-4000-8000-000000000001','verified','synthetic approval'),
  'the official can approve a pending guardian relationship');
select ok(public.review_guardian_link('db700000-0000-4000-8000-000000000002','revoked','synthetic revocation'),
  'the official can revoke a guardian relationship');
select set_config('request.jwt.claim.sub','d1700000-0000-4000-8000-000000000003',true);
select ok(public.record_safety_observation('d6700000-0000-4000-8000-000000000001','not_safe','in_person',null) is not null,
  'the authorized official can record a synthetic safety observation');
reset role;
select is((select count(*) from qralalay.profile_events where event_type='guardian_relationship_approved'),1::bigint,
  'transitioning a pending link to verified creates one approval notification event');
select is((select count(*) from qralalay.profile_events where event_type='guardian_relationship_revoked'),1::bigint,
  'revoking a guardian link creates a relationship-revoked notification event');
select is((select result from qralalay.audit_logs where action='safety_observation.recorded'
  and target_id='d6700000-0000-4000-8000-000000000001' order by created_at desc limit 1),
  'not_safe'::text,'the audit record preserves the structured safety outcome');
select * from finish();
rollback;
