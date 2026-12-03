begin;
select plan(13);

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

set local role authenticated;
select set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000001',true);

select is((select status from qralalay.qr_cards where id='a5000000-0000-4000-8000-000000000001'),
  'active','an existing resident without a photo keeps their active QR card');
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
select throws_ok($test$select public.set_resident_photo_path('a4000000-0000-4000-8000-000000000001',
  'residents/a4000000-0000-4000-8000-000000000001/a6000000-0000-4000-8000-000000000008.jpg')$test$,
  '22023','Resident photo not stored','a photo path is refused until its upload exists');
select throws_ok($test$select public.set_resident_photo_path('a4000000-0000-4000-8000-000000000001',
  'residents/a4000000-0000-4000-8000-000000000001/a6000000-0000-4000-8000-000000000004.jpg')$test$,
  '22023','Resident photo not stored','an empty upload is not accepted as a photo');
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
