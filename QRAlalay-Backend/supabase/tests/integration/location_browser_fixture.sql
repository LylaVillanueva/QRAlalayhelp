-- Fictional local-stack-only resident used by the browser-to-Edge-Function test.
-- The QR credential is generated for each CI run and only its hash is stored.
insert into auth.users(id,email,email_confirmed_at)
values ('fd100000-0000-4000-8000-000000000001','browser-integration@example.test',now());
insert into qralalay.barangays(id,name,is_active)
values ('fd200000-0000-4000-8000-000000000001','Synthetic Browser Barangay',true);
insert into qralalay.profiles(id,auth_user_id,barangay_id,full_name,role,is_active)
values ('fd300000-0000-4000-8000-000000000001','fd100000-0000-4000-8000-000000000001',
  'fd200000-0000-4000-8000-000000000001','Synthetic Browser Official','official',true);
insert into qralalay.residents(id,barangay_id,full_name,created_by,registration_status)
values ('fd400000-0000-4000-8000-000000000001','fd200000-0000-4000-8000-000000000001',
  'Fictional Browser Test Resident','fd300000-0000-4000-8000-000000000001','active');
insert into qralalay.qr_cards(id,barangay_id,resident_id,token_hash,issued_by)
values ('fd500000-0000-4000-8000-000000000001','fd200000-0000-4000-8000-000000000001',
  'fd400000-0000-4000-8000-000000000001',:'qr_token_hash','fd300000-0000-4000-8000-000000000001');
