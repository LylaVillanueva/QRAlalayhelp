begin;
select plan(11);

insert into auth.users(id,email,email_confirmed_at) values
  ('98100000-0000-4000-8000-000000000001','qr-resolver-official@example.test',now()),
  ('98100000-0000-4000-8000-000000000002','qr-resolver-guardian@example.test',now()),
  ('98100000-0000-4000-8000-000000000003','qr-resolver-foreign-official@example.test',now());
insert into qralalay.barangays(id,name,is_active) values
  ('98200000-0000-4000-8000-000000000001','QR Resolver Test One',true),
  ('98200000-0000-4000-8000-000000000002','QR Resolver Test Two',true);
insert into qralalay.profiles(id,auth_user_id,barangay_id,full_name,role,is_active) values
  ('98300000-0000-4000-8000-000000000001','98100000-0000-4000-8000-000000000001','98200000-0000-4000-8000-000000000001','Resolver Official','official',true),
  ('98300000-0000-4000-8000-000000000002','98100000-0000-4000-8000-000000000002','98200000-0000-4000-8000-000000000001','Resolver Guardian','guardian',true),
  ('98300000-0000-4000-8000-000000000003','98100000-0000-4000-8000-000000000003','98200000-0000-4000-8000-000000000002','Foreign Official','official',true);
insert into qralalay.residents(id,barangay_id,full_name,resident_category,created_by) values
  ('98400000-0000-4000-8000-000000000001','98200000-0000-4000-8000-000000000001','Resolver Resident One','Senior','98300000-0000-4000-8000-000000000001'),
  ('98400000-0000-4000-8000-000000000002','98200000-0000-4000-8000-000000000002','Resolver Resident Two','Senior','98300000-0000-4000-8000-000000000003');
insert into qralalay.qr_cards(id,barangay_id,resident_id,token_hash,issued_by) values
  ('98500000-0000-4000-8000-000000000001','98200000-0000-4000-8000-000000000001','98400000-0000-4000-8000-000000000001',repeat('a',64),'98300000-0000-4000-8000-000000000001'),
  ('98500000-0000-4000-8000-000000000002','98200000-0000-4000-8000-000000000002','98400000-0000-4000-8000-000000000002',repeat('b',64),'98300000-0000-4000-8000-000000000003');

select ok(has_function_privilege('authenticated','public.resolve_resident_qr(text)','EXECUTE'),'authenticated callers can use the scoped QR resolver');
select ok(not has_function_privilege('anon','public.resolve_resident_qr(text)','EXECUTE'),'anonymous callers cannot resolve resident identity');
select ok(not has_function_privilege('service_role','public.resolve_resident_qr(text)','EXECUTE'),'service_role has no unnecessary direct resolver grant');
select ok((select prosecdef and proconfig @> array['search_path=""'] from pg_catalog.pg_proc where oid='public.resolve_resident_qr(text)'::regprocedure),'resolver is a hardened SECURITY DEFINER function');

set local role authenticated;
select set_config('request.jwt.claim.sub','98100000-0000-4000-8000-000000000001',true);
select is(public.resolve_resident_qr(repeat('a',64)),'98400000-0000-4000-8000-000000000001'::uuid,'official resolves an active resident QR in their barangay');
reset role;
select ok(exists(select 1 from qralalay.audit_logs where action='qr_card.profile_viewed' and target_id='98400000-0000-4000-8000-000000000001'),'authorized QR profile access is audited');

set local role authenticated;
select set_config('request.jwt.claim.sub','98100000-0000-4000-8000-000000000002',true);
select throws_ok($test$select public.resolve_resident_qr(repeat('a',64))$test$,'42501','This resident is outside your authorized access','guardian cannot resolve an unrelated resident QR');
reset role;
insert into qralalay.guardian_links(barangay_id,resident_id,guardian_id,relationship,status,verified_by,verified_at)
  values('98200000-0000-4000-8000-000000000001','98400000-0000-4000-8000-000000000001','98300000-0000-4000-8000-000000000002','Parent','verified','98300000-0000-4000-8000-000000000001',now());
set local role authenticated;
select set_config('request.jwt.claim.sub','98100000-0000-4000-8000-000000000002',true);
select is(public.resolve_resident_qr(repeat('a',64)),'98400000-0000-4000-8000-000000000001'::uuid,'verified guardian resolves only their linked resident QR');
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','98100000-0000-4000-8000-000000000001',true);
select throws_ok($test$select public.resolve_resident_qr(repeat('b',64))$test$,'42501','This resident is outside your authorized access','official cannot resolve a QR from another barangay');
reset role;
update qralalay.qr_cards set status='revoked',revoked_at=now() where id='98500000-0000-4000-8000-000000000001';
set local role authenticated;
select set_config('request.jwt.claim.sub','98100000-0000-4000-8000-000000000001',true);
select throws_ok($test$select public.resolve_resident_qr(repeat('a',64))$test$,'P0002','QR code is not available','revoked resident QR cannot resolve a profile');
reset role;
set local role anon;
select throws_ok($test$select public.resolve_resident_qr(repeat('a',64))$test$,'42501','permission denied for function resolve_resident_qr','anonymous direct execution is denied');
reset role;

select * from finish();
rollback;
