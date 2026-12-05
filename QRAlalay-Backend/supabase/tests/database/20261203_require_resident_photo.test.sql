begin;
select plan(32);

insert into auth.users(id,email,email_confirmed_at) values
  ('a1000000-0000-4000-8000-000000000001','photo-rule-official@example.test',now());
insert into qralalay.barangays(id,name,is_active)
values ('a2000000-0000-4000-8000-000000000001','Photo Rule Test Barangay',true);
insert into qralalay.profiles(id,auth_user_id,barangay_id,full_name,role,is_active)
values ('a3000000-0000-4000-8000-000000000001','a1000000-0000-4000-8000-000000000001',
  'a2000000-0000-4000-8000-000000000001','Photo Rule Official','official',true);
-- A resident registered before photos were required, with a working QR card.
insert into qralalay.residents(id,barangay_id,full_name,created_by)
values ('a4000000-0000-4000-8000-000000000001','a2000000-0000-4000-8000-000000000001',
  'Legacy Resident Without Photo','a3000000-0000-4000-8000-000000000001');
insert into qralalay.qr_cards(id,barangay_id,resident_id,token_hash,issued_by)
values ('a5000000-0000-4000-8000-000000000001','a2000000-0000-4000-8000-000000000001',
  'a4000000-0000-4000-8000-000000000001',repeat('c',64),'a3000000-0000-4000-8000-000000000001');
-- A resident whose photo is stored in the private bucket.
insert into qralalay.residents(id,barangay_id,full_name,created_by,photo_path)
values ('a4000000-0000-4000-8000-000000000002','a2000000-0000-4000-8000-000000000001',
  'Resident With Photo','a3000000-0000-4000-8000-000000000001',
  'residents/a4000000-0000-4000-8000-000000000002/a6000000-0000-4000-8000-000000000001.jpg');
-- A resident whose path was recorded but whose upload never finished.
insert into qralalay.residents(id,barangay_id,full_name,created_by,photo_path)
values ('a4000000-0000-4000-8000-000000000003','a2000000-0000-4000-8000-000000000001',
  'Resident With Missing Upload','a3000000-0000-4000-8000-000000000001',
  'residents/a4000000-0000-4000-8000-000000000003/a6000000-0000-4000-8000-000000000009.jpg');
insert into storage.objects(bucket_id,name,metadata) values
  ('profile-photos','residents/a4000000-0000-4000-8000-000000000002/a6000000-0000-4000-8000-000000000001.jpg',
    '{"mimetype":"image/jpeg","size":2048}'::jsonb),
  ('profile-photos','residents/a4000000-0000-4000-8000-000000000002/a6000000-0000-4000-8000-000000000002.jpg',
    '{"mimetype":"image/jpeg","size":3072}'::jsonb),
  ('profile-photos','residents/a4000000-0000-4000-8000-000000000001/a6000000-0000-4000-8000-000000000003.jpg',
    '{"mimetype":"image/jpeg","size":2560}'::jsonb),
  ('profile-photos','residents/a4000000-0000-4000-8000-000000000001/a6000000-0000-4000-8000-000000000004.jpg',
    '{"mimetype":"image/jpeg","size":0}'::jsonb);
insert into auth.users(id,email,email_confirmed_at) values
  ('a1000000-0000-4000-8000-000000000009','photo-rule-other-official@example.test',now());
insert into qralalay.barangays(id,name,is_active)
values ('a2000000-0000-4000-8000-000000000009','Other Photo Rule Barangay',true);
insert into qralalay.profiles(id,auth_user_id,barangay_id,full_name,role,is_active)
values ('a3000000-0000-4000-8000-000000000009','a1000000-0000-4000-8000-000000000009',
  'a2000000-0000-4000-8000-000000000009','Other Official','official',true);
insert into qralalay.residents(id,barangay_id,full_name,created_by)
values ('a4000000-0000-4000-8000-000000000009','a2000000-0000-4000-8000-000000000009',
  'Other Barangay Resident','a3000000-0000-4000-8000-000000000009');

select is((select status from qralalay.qr_cards where id='a5000000-0000-4000-8000-000000000001'),
  'active','an existing resident without a photo keeps their active QR card');

set local role authenticated;
select set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000001',true);

select throws_ok($test$select * from public.update_resident_fields(
  'a4000000-0000-4000-8000-000000000001','{"address":"New address"}'::jsonb)$test$,
  '22023','Resident photo required','editing a resident without a photo requires one first');
select throws_ok($test$select public.issue_qr_card_secure(
  'a5000000-0000-4000-8000-000000000002','a4000000-0000-4000-8000-000000000001',
  repeat('d',64),'v1.'||repeat('A',16)||'.'||repeat('B',79))$test$,
  '22023','Resident photo required','a QR card cannot be issued without a resident photo');
select throws_ok($test$select public.issue_qr_card_secure(
  'a5000000-0000-4000-8000-000000000004','a4000000-0000-4000-8000-000000000003',
  repeat('f',64),'v1.'||repeat('A',16)||'.'||repeat('B',79))$test$,
  '22023','Resident photo required','a recorded path without a stored photo does not complete registration');
select throws_ok($test$select public.set_resident_photo_path('a4000000-0000-4000-8000-000000000002',null)$test$,
  '22023','Resident photo required','an active resident photo cannot be removed, only replaced');
select throws_ok($test$select public.set_resident_photo_path('a4000000-0000-4000-8000-000000000002',
  'residents/a4000000-0000-4000-8000-000000000002/a6000000-0000-4000-8000-000000000002.jpg')$test$,
  '22023','Resident photo consent required','a stored upload cannot be linked without a consent record');
select set_config('qralalay.test_photo_consent_id',public.record_resident_photo_consent(
  'a4000000-0000-4000-8000-000000000002',
  'residents/a4000000-0000-4000-8000-000000000002/a6000000-0000-4000-8000-000000000002.jpg',
  'resident','in_person_verbal','resident-photo-consent-v1',true,true)::text,true);
select ok(current_setting('qralalay.test_photo_consent_id') <> '',
  'an authorized official can record confirmed resident consent');
reset role;
select is((select consent_source from qralalay.resident_photo_consents where photo_path=
  'residents/a4000000-0000-4000-8000-000000000002/a6000000-0000-4000-8000-000000000002.jpg'),
  'resident','consent source is recorded');
select is((select confirmation_method from qralalay.resident_photo_consents where photo_path=
  'residents/a4000000-0000-4000-8000-000000000002/a6000000-0000-4000-8000-000000000002.jpg'),
  'in_person_verbal','confirmation method is recorded');
select is((select notice_version from qralalay.resident_photo_consents where photo_path=
  'residents/a4000000-0000-4000-8000-000000000002/a6000000-0000-4000-8000-000000000002.jpg'),
  'resident-photo-consent-v1','notice version is recorded');
select is((select recorded_by from qralalay.resident_photo_consents where photo_path=
  'residents/a4000000-0000-4000-8000-000000000002/a6000000-0000-4000-8000-000000000002.jpg'),
  'a3000000-0000-4000-8000-000000000001'::uuid,'the recording official is recorded');
select ok((select recorded_at is not null and consent_confirmed and source_and_authority_confirmed from qralalay.resident_photo_consents where photo_path=
  'residents/a4000000-0000-4000-8000-000000000002/a6000000-0000-4000-8000-000000000002.jpg'),
  'the confirmation and server timestamp are recorded');
select ok(exists(select 1 from qralalay.audit_logs where action='resident.photo_consent_recorded'
  and actor_id='a3000000-0000-4000-8000-000000000001' and target_id='a4000000-0000-4000-8000-000000000002'),
  'the consent event is included in the audit log');
set local role authenticated;
select set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000001',true);
select is(public.record_resident_photo_consent(
  'a4000000-0000-4000-8000-000000000002',
  'residents/a4000000-0000-4000-8000-000000000002/a6000000-0000-4000-8000-000000000002.jpg',
  'resident','in_person_verbal','resident-photo-consent-v1',true,true),
  current_setting('qralalay.test_photo_consent_id')::uuid,
  'retrying an identical consent record is idempotent');
select throws_ok($test$select public.record_resident_photo_consent(
  'a4000000-0000-4000-8000-000000000002',
  'residents/a4000000-0000-4000-8000-000000000002/a6000000-0000-4000-8000-000000000005.jpg',
  'unknown','in_person_verbal','resident-photo-consent-v1',true,true)$test$,
  '22023','Invalid photo consent','unknown consent sources are rejected');
select throws_ok($test$select public.record_resident_photo_consent(
  'a4000000-0000-4000-8000-000000000002',
  'residents/a4000000-0000-4000-8000-000000000002/a6000000-0000-4000-8000-000000000005.jpg',
  'resident','unknown','resident-photo-consent-v1',true,true)$test$,
  '22023','Invalid photo consent','unknown confirmation methods are rejected');
select throws_ok($test$select public.record_resident_photo_consent(
  'a4000000-0000-4000-8000-000000000002',
  'residents/a4000000-0000-4000-8000-000000000002/a6000000-0000-4000-8000-000000000005.jpg',
  'resident','in_person_verbal','unreviewed-version',true,true)$test$,
  '22023','Invalid photo consent','unrecognized notice versions are rejected');
select throws_ok($test$select public.record_resident_photo_consent(
  'a4000000-0000-4000-8000-000000000002',
  'residents/a4000000-0000-4000-8000-000000000002/a6000000-0000-4000-8000-000000000005.jpg',
  'resident','in_person_verbal','resident-photo-consent-v1',false,true)$test$,
  '22023','Invalid photo consent','consent cannot be recorded without explicit confirmation');
select throws_ok($test$select public.record_resident_photo_consent(
  'a4000000-0000-4000-8000-000000000002',
  'residents/a4000000-0000-4000-8000-000000000002/a6000000-0000-4000-8000-000000000005.jpg',
  'authorized_representative','in_person_verbal','resident-photo-consent-v1',true,false)$test$,
  '22023','Invalid photo consent','representative authority must be confirmed');
select throws_ok($test$select public.record_resident_photo_consent(
  'a4000000-0000-4000-8000-000000000009',
  'residents/a4000000-0000-4000-8000-000000000009/a6000000-0000-4000-8000-000000000009.jpg',
  'resident','in_person_verbal','resident-photo-consent-v1',true,true)$test$,
  '42501','Photo access denied','officials cannot record consent across barangays');
select throws_ok($test$select public.set_resident_photo_path('a4000000-0000-4000-8000-000000000001',
  'residents/a4000000-0000-4000-8000-000000000001/a6000000-0000-4000-8000-000000000008.jpg')$test$,
  '22023','Resident photo consent required','consent is required before checking whether an upload can be linked');
reset role;
select ok(not has_table_privilege('authenticated','qralalay.resident_photo_consents','SELECT'),
  'authenticated users cannot read consent rows directly');
select ok(not has_function_privilege('anon',
  'public.record_resident_photo_consent(uuid,text,text,text,text,boolean,boolean)','EXECUTE'),
  'anonymous users cannot record consent');
select ok(has_function_privilege('authenticated',
  'public.record_resident_photo_consent(uuid,text,text,text,text,boolean,boolean)','EXECUTE'),
  'authenticated callers can use the authorization-checked consent RPC');
set local role authenticated;
select set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000001',true);
select public.record_resident_photo_consent(
  'a4000000-0000-4000-8000-000000000001',
  'residents/a4000000-0000-4000-8000-000000000001/a6000000-0000-4000-8000-000000000008.jpg',
  'resident','in_person_verbal','resident-photo-consent-v1',true,true);
select throws_ok($test$select public.set_resident_photo_path('a4000000-0000-4000-8000-000000000001',
  'residents/a4000000-0000-4000-8000-000000000001/a6000000-0000-4000-8000-000000000008.jpg')$test$,
  '22023','Resident photo not stored','a photo path is refused until its upload exists');
select public.record_resident_photo_consent(
  'a4000000-0000-4000-8000-000000000001',
  'residents/a4000000-0000-4000-8000-000000000001/a6000000-0000-4000-8000-000000000004.jpg',
  'resident','in_person_verbal','resident-photo-consent-v1',true,true);
select throws_ok($test$select public.set_resident_photo_path('a4000000-0000-4000-8000-000000000001',
  'residents/a4000000-0000-4000-8000-000000000001/a6000000-0000-4000-8000-000000000004.jpg')$test$,
  '22023','Resident photo not stored','an empty upload is not accepted as a photo');
select public.record_resident_photo_consent(
  'a4000000-0000-4000-8000-000000000002',
  'residents/a4000000-0000-4000-8000-000000000002/a6000000-0000-4000-8000-000000000002.jpg',
  'resident','in_person_verbal','resident-photo-consent-v1',true,true);
select public.record_resident_photo_consent(
  'a4000000-0000-4000-8000-000000000001',
  'residents/a4000000-0000-4000-8000-000000000001/a6000000-0000-4000-8000-000000000003.jpg',
  'resident','in_person_verbal','resident-photo-consent-v1',true,true);
select is(public.set_resident_photo_path('a4000000-0000-4000-8000-000000000002',
  'residents/a4000000-0000-4000-8000-000000000002/a6000000-0000-4000-8000-000000000002.jpg'),
  'residents/a4000000-0000-4000-8000-000000000002/a6000000-0000-4000-8000-000000000001.jpg',
  'replacing a resident photo returns the previous private path for cleanup');
select is(public.set_resident_photo_path('a4000000-0000-4000-8000-000000000001',
  'residents/a4000000-0000-4000-8000-000000000001/a6000000-0000-4000-8000-000000000003.jpg'),null::text,
  'an official can add a stored photo to an existing resident');
select is((select address from public.update_resident_fields(
  'a4000000-0000-4000-8000-000000000001','{"address":"New address"}'::jsonb)),
  'New address','after a photo is stored the resident details can be updated');
select is(public.issue_qr_card_secure(
  'a5000000-0000-4000-8000-000000000003','a4000000-0000-4000-8000-000000000001',
  repeat('e',64),'v1.'||repeat('A',16)||'.'||repeat('B',79)),
  'a5000000-0000-4000-8000-000000000003'::uuid,'a QR card can be issued once the resident has a stored photo');
reset role;
select ok(not has_function_privilege('anon','public.set_resident_photo_path(uuid,text)','EXECUTE'),
  'anonymous callers still cannot change resident photos');
select ok(not has_function_privilege('authenticated','qralalay.resident_photo_stored(uuid)','EXECUTE'),
  'the stored-photo check is internal to the database');

select * from finish();
rollback;
