begin;
select plan(15);

insert into auth.users(id,email,email_confirmed_at) values
  ('b1100000-0000-4000-8000-000000000001','cancel-official@example.test',now());
insert into qralalay.barangays(id,name,is_active)
values ('b2200000-0000-4000-8000-000000000001','Synthetic Cancellation Barangay',true);
insert into qralalay.profiles(id,auth_user_id,barangay_id,full_name,role,is_active) values
  ('b3300000-0000-4000-8000-000000000001','b1100000-0000-4000-8000-000000000001','b2200000-0000-4000-8000-000000000001','Synthetic Official','official',true);
insert into qralalay.residents(id,barangay_id,full_name,created_by,registration_status) values
  ('b4400000-0000-4000-8000-000000000001','b2200000-0000-4000-8000-000000000001','Synthetic Resident One','b3300000-0000-4000-8000-000000000001','active'),
  ('b4400000-0000-4000-8000-000000000002','b2200000-0000-4000-8000-000000000001','Synthetic Resident Two','b3300000-0000-4000-8000-000000000001','active'),
  ('b4400000-0000-4000-8000-000000000003','b2200000-0000-4000-8000-000000000001','Synthetic Resident Three','b3300000-0000-4000-8000-000000000001','active');
insert into qralalay.assistance_cases(id,barangay_id,resident_id,status,acknowledged_by,acknowledged_at) values
  ('b5500000-0000-4000-8000-000000000001','b2200000-0000-4000-8000-000000000001','b4400000-0000-4000-8000-000000000001','new',null,null),
  ('b5500000-0000-4000-8000-000000000002','b2200000-0000-4000-8000-000000000001','b4400000-0000-4000-8000-000000000002','in_progress','b3300000-0000-4000-8000-000000000001',now()),
  ('b5500000-0000-4000-8000-000000000003','b2200000-0000-4000-8000-000000000001','b4400000-0000-4000-8000-000000000003','new',null,null);
insert into qralalay.case_request_credentials(idempotency_key,case_id,request_token_hash,location_token_hash,payload_hash,cancellable_until)
values
  ('b6600000-0000-4000-8000-000000000001','b5500000-0000-4000-8000-000000000001',repeat('1',64),repeat('a',64),repeat('e',64),now()+interval '4 minutes'),
  ('b6600000-0000-4000-8000-000000000002','b5500000-0000-4000-8000-000000000001',repeat('2',64),repeat('b',64),repeat('f',64),now()+interval '4 minutes'),
  ('b6600000-0000-4000-8000-000000000003','b5500000-0000-4000-8000-000000000002',repeat('3',64),repeat('c',64),repeat('a',64),now()+interval '4 minutes'),
  ('b6600000-0000-4000-8000-000000000004','b5500000-0000-4000-8000-000000000003',repeat('4',64),repeat('d',64),repeat('b',64),now()-interval '1 minute');
insert into qralalay.case_location_shares(location_token_hash,idempotency_key,case_id,started_at,expires_at,latitude,longitude,accuracy_meters,last_shared_at)
values
  (repeat('a',64),'b6600000-0000-4000-8000-000000000001','b5500000-0000-4000-8000-000000000001',now(),now()+interval '30 minutes',14.6,120.97,15,now()),
  (repeat('b',64),'b6600000-0000-4000-8000-000000000002','b5500000-0000-4000-8000-000000000001',now(),now()+interval '30 minutes',14.6,120.97,15,now()),
  (repeat('c',64),'b6600000-0000-4000-8000-000000000003','b5500000-0000-4000-8000-000000000002',now(),now()+interval '30 minutes',14.6,120.97,15,now()),
  (repeat('d',64),'b6600000-0000-4000-8000-000000000004','b5500000-0000-4000-8000-000000000003',now(),now()+interval '30 minutes',14.6,120.97,15,now());

set local role service_role;
select throws_ok($test$select public.cancel_public_assistance_request(repeat('9',64))$test$,
  'P0002','Request not found','a credential not owned by any request cannot cancel a case');
select ok(public.cancel_public_assistance_request(repeat('1',64)),'the first requester can withdraw inside the cancellation window');
reset role;
select is((select status||'|'||coalesce(outcome,'none') from qralalay.assistance_cases where id='b5500000-0000-4000-8000-000000000001'),
  'new|none','one withdrawal leaves a case active while another requester remains');
select is((select stopped_at is not null and latitude is null and longitude is null from qralalay.case_location_shares where idempotency_key='b6600000-0000-4000-8000-000000000001'),
  true,'a withdrawn requester location session is stopped and precise coordinates are erased');

set local role service_role;
select ok(public.cancel_public_assistance_request(repeat('2',64)),'the final requester can withdraw inside the cancellation window');
reset role;
select is((select status||'|'||outcome||'|'||(closed_by is null)::text||'|'||(closed_at is not null)::text
  from qralalay.assistance_cases where id='b5500000-0000-4000-8000-000000000001'),
  'closed|cancelled|true|true','the final withdrawal closes an unacknowledged case using the existing cancelled outcome');
select is((select count(*)::integer from qralalay.case_events where case_id='b5500000-0000-4000-8000-000000000001' and event_type in ('public_requester_withdrew','public_requesters_cancelled')),
  2,'both withdrawals remain in case history');
select ok(exists(select 1 from qralalay.notifications n join qralalay.profiles p on p.id=n.recipient_id
  where n.case_id='b5500000-0000-4000-8000-000000000001' and n.event_type='public_requesters_cancelled' and p.role='official'),
  'the cancellation event enters the official notification and Realtime invalidation path');
set local role service_role;
select ok(public.cancel_public_assistance_request(repeat('2',64)),'repeated cancellation is idempotently confirmed');
reset role;
select is((select count(*)::integer from qralalay.case_events where case_id='b5500000-0000-4000-8000-000000000001'),
  2,'repeated cancellation does not duplicate history');

set local role service_role;
select throws_ok($test$select public.cancel_public_assistance_request(repeat('3',64))$test$,
  '23514','Assistance has progressed; this request can no longer be cancelled.','an acknowledged case cannot be cancelled');
select throws_ok($test$select public.cancel_public_assistance_request(repeat('4',64))$test$,
  '42501','The cancellation period has expired.','an expired cancellation window is rejected');
reset role;
select is((select count(*)::integer from qralalay.case_events where case_id in ('b5500000-0000-4000-8000-000000000002','b5500000-0000-4000-8000-000000000003')),
  0,'rejected cancellations leave progressed and expired cases unchanged');
select is((select count(*)::integer from qralalay.case_location_shares where case_id in ('b5500000-0000-4000-8000-000000000002','b5500000-0000-4000-8000-000000000003') and stopped_at is not null),
  0,'rejected cancellations do not alter unrelated location sessions');
select is((select count(*)::integer from qralalay.audit_logs where target_id='b5500000-0000-4000-8000-000000000001' and action='public_assistance.requester_withdrew'),
  2,'each successful withdrawal is audited once');

select * from finish();
rollback;
