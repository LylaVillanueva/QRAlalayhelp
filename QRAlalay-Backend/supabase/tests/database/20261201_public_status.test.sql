begin;
select plan(9);

-- Synthetic fictional records only. The transaction rolls back every fixture.
insert into auth.users(id,email,email_confirmed_at)
values ('c1100000-0000-4000-8000-000000000001','public-status@example.test',now());
insert into qralalay.barangays(id,name,is_active)
values ('c2200000-0000-4000-8000-000000000001','Synthetic Status Barangay',true);
insert into qralalay.profiles(id,auth_user_id,barangay_id,full_name,role,is_active)
values ('c3300000-0000-4000-8000-000000000001','c1100000-0000-4000-8000-000000000001',
  'c2200000-0000-4000-8000-000000000001','Synthetic Status Official','official',true);
insert into qralalay.residents(id,barangay_id,full_name,created_by,registration_status)
values ('c4400000-0000-4000-8000-000000000001','c2200000-0000-4000-8000-000000000001',
  'Synthetic Status Resident','c3300000-0000-4000-8000-000000000001','active');
insert into qralalay.qr_cards(id,barangay_id,resident_id,token_hash,issued_by)
values ('c5500000-0000-4000-8000-000000000001','c2200000-0000-4000-8000-000000000001',
  'c4400000-0000-4000-8000-000000000001',repeat('a',64),'c3300000-0000-4000-8000-000000000001');

set local role service_role;
select is((select case_status from public.create_public_assistance_request(
  repeat('a',64),'c6600000-0000-4000-8000-000000000001',repeat('b',64),repeat('c',64),repeat('d',64),
  null,null,null,null,null)), 'new', 'request creation stores the requester capability hash and returns the new case status');
select is((select joined_existing from public.create_public_assistance_request(
  repeat('a',64),'c6600000-0000-4000-8000-000000000001',repeat('b',64),repeat('c',64),repeat('d',64),
  null,null,null,null,null)), false, 'idempotent retry returns the original requester result');
select is((select case_status from public.get_public_assistance_status(repeat('b',64))),
  'new', 'the matching valid requester capability retrieves its current status');
select is((select cancelled from public.get_public_assistance_status(repeat('b',64))),
  false, 'an active request is not reported as cancelled');
select is((select count(*)::integer from public.get_public_assistance_status(repeat('e',64))),
  0, 'a different capability hash cannot retrieve the request');
select ok(public.cancel_public_assistance_request(repeat('b',64)),
  'the matching requester capability can cancel the eligible request');
select is((select case_status||'|'||cancelled::text
  from public.get_public_assistance_status(repeat('b',64))),
  'closed|true', 'status retrieval reflects the authoritative cancelled case outcome');
select ok(public.cancel_public_assistance_request(repeat('b',64)),
  'a repeated cancellation remains idempotent');
reset role;
select is((select count(*)::integer from qralalay.case_events
  where case_id=(select case_id from qralalay.case_request_credentials
    where idempotency_key='c6600000-0000-4000-8000-000000000001')
    and event_type in ('public_requester_withdrew','public_requesters_cancelled')),
  1, 'status checks and repeated cancellation do not duplicate case history');
reset role;

select * from finish();
rollback;
