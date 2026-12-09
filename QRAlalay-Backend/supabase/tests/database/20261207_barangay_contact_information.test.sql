begin;
select plan(36);

select is((select zone_number::text||'|'||district_number::text||'|'||locality
 from qralalay.barangays where name='Barangay 206' and is_active limit 1),
 '19|2|Tondo, Manila, Philippines','migration updates the existing Barangay 206 location configuration in place');
select ok(
  (select count(*)=3 from qralalay.barangay_contacts c
    join qralalay.barangays b on b.id=c.barangay_id
    where b.name='Barangay 206' and b.is_active
      and ((c.contact_type='phone' and c.contact_value='+639284166000')
        or (c.contact_type='email' and c.contact_value='oskee75@gmail.com')
        or (c.contact_type='facebook' and c.contact_value='https://www.facebook.com/profile.php?id=100063981734646'))
      and not c.is_active and c.verified_by is null and c.verified_at is null)
  and not exists(select 1 from public.list_public_study_area_contact_methods()
    where contact_value in ('+639284166000','oskee75@gmail.com','https://www.facebook.com/profile.php?id=100063981734646')),
  'supplied phone, email, and Facebook details are centrally seeded but remain private pending official verification');
update qralalay.barangays
set name='[TEST displaced study-area fixture] '||id::text
where name='Barangay 206' and is_active;

insert into auth.users(id,email,email_confirmed_at) values
 ('f6100000-0000-4000-8000-000000000001','method-official@example.test',now()),
 ('f6100000-0000-4000-8000-000000000002','method-guardian@example.test',now()),
 ('f6100000-0000-4000-8000-000000000003','method-outsider@example.test',now());
update qralalay.barangays set is_active=false where name='Barangay 206';
insert into qralalay.barangays(id,name,is_active,zone_number,district_number,locality) values
 ('f6200000-0000-4000-8000-000000000001','Barangay 206',true,19,2,'Tondo, Manila, Philippines'),
 ('f6200000-0000-4000-8000-000000000002','Other Contact Barangay',true,null,null,null);
insert into qralalay.profiles(id,auth_user_id,barangay_id,full_name,role,is_active) values
 ('f6300000-0000-4000-8000-000000000001','f6100000-0000-4000-8000-000000000001','f6200000-0000-4000-8000-000000000001','[SYNTHETIC] Contact Official','official',true),
 ('f6300000-0000-4000-8000-000000000002','f6100000-0000-4000-8000-000000000002','f6200000-0000-4000-8000-000000000001','[SYNTHETIC] Contact Guardian','guardian',true),
 ('f6300000-0000-4000-8000-000000000003','f6100000-0000-4000-8000-000000000003','f6200000-0000-4000-8000-000000000002','[SYNTHETIC] Other Official','official',true);
insert into qralalay.residents(id,barangay_id,full_name,created_by)
values('f6400000-0000-4000-8000-000000000001','f6200000-0000-4000-8000-000000000001','[SYNTHETIC] Contact Resident','f6300000-0000-4000-8000-000000000001');
insert into qralalay.qr_cards(id,barangay_id,resident_id,token_hash,issued_by)
values('f6500000-0000-4000-8000-000000000001','f6200000-0000-4000-8000-000000000001','f6400000-0000-4000-8000-000000000001',repeat('f',64),'f6300000-0000-4000-8000-000000000001');

select ok(has_function_privilege('authenticated','public.list_my_barangay_contact_methods()','execute')
 and has_function_privilege('authenticated','public.save_barangay_contact_method(uuid,text,text,text,text,boolean)','execute'),
 'authenticated users can reach scoped contact method RPCs');
select ok(not has_function_privilege('anon','public.list_my_barangay_contact_methods()','execute')
 and not has_function_privilege('anon','public.save_barangay_contact_method(uuid,text,text,text,text,boolean)','execute'),
 'anonymous users cannot access official contact management RPCs');
select ok(has_function_privilege('anon','public.list_public_study_area_contact_methods()','execute')
 and has_function_privilege('authenticated','public.list_public_study_area_contact_methods()','execute')
 and not has_function_privilege('service_role','public.list_public_study_area_contact_methods()','execute'),
 'public contact listing is available to website visitors but not worker credentials');
select ok(not has_function_privilege('anon','qralalay.normalized_barangay_contact_value(text,text)','execute')
 and not has_function_privilege('authenticated','qralalay.normalized_barangay_contact_value(text,text)','execute')
 and not has_function_privilege('service_role','qralalay.normalized_barangay_contact_value(text,text)','execute'),
 'contact-value canonicalization helper is not directly callable by API roles');
select ok(not has_table_privilege('anon','qralalay.barangay_contacts','select')
 and not has_table_privilege('authenticated','qralalay.barangay_contacts','insert'),
 'contact rows are not publicly readable or directly writable');

set local role authenticated;
select set_config('request.jwt.claim.sub','f6100000-0000-4000-8000-000000000001',true);
select set_config('qralalay.method_phone_id',public.save_barangay_contact_method(null,'Barangay 206','phone','0928 416 6000',null,true)::text,true);
select set_config('qralalay.method_email_id',public.save_barangay_contact_method(null,'Barangay 206','email','Office@Example.test',null,false)::text,true);
select set_config('qralalay.method_facebook_id',public.save_barangay_contact_method(null,'Barangay 206','facebook','https://www.facebook.com/example.page',null,false)::text,true);
select set_config('qralalay.method_messenger_id',public.save_barangay_contact_method(null,'Barangay 206','messenger','https://m.me/examplepage',null,false)::text,true);
reset role;
select is((select contact_value from qralalay.barangay_contacts where id=current_setting('qralalay.method_phone_id')::uuid),'+639284166000',
 'Philippine mobile input is stored in canonical international form');
set local role authenticated;
select set_config('request.jwt.claim.sub','f6100000-0000-4000-8000-000000000001',true);
select is((select count(*)::integer from public.list_my_barangay_contact_methods()),4,
 'official can manage phone, email, Facebook, and Messenger entries');
select is((select count(*)::integer from public.list_my_barangay_contacts()),1,
 'legacy phone-only RPC continues to return only phone records');
reset role;
select is((select count(*)::integer from qralalay.barangay_contacts where barangay_id='f6200000-0000-4000-8000-000000000001'
 and not is_active and verified_by is null and verified_at is null),4,
 'new contact methods remain unverified and private until explicit official confirmation');
set local role authenticated;
select set_config('request.jwt.claim.sub','f6100000-0000-4000-8000-000000000001',true);
select throws_ok($test$select public.save_barangay_contact_method(null,'Bad local emergency','phone','911',null,false)$test$,
 '22023','Enter a valid phone number; 911 cannot be a barangay contact','local contacts cannot replace or impersonate 911');
select throws_ok($test$select public.save_barangay_contact_method(null,'Unsafe Facebook','facebook','javascript:alert(1)',null,false)$test$,
 '22023','Enter a secure Facebook page URL','social URLs reject unsafe schemes');
select throws_ok($test$select public.save_barangay_contact_method(null,'Duplicate email','email','office@example.test',null,false)$test$,
 '23505','This contact method is already listed for the barangay','case-insensitive duplicate emails are rejected');
select throws_ok($test$select public.save_barangay_contact_method(null,'Duplicate Facebook','facebook','https://facebook.com/example.page/',null,false)$test$,
 '23505','This contact method is already listed for the barangay','Facebook host and trailing slash variants cannot create duplicate links');

select set_config('request.jwt.claim.sub','f6100000-0000-4000-8000-000000000002',true);
select is((select count(*)::integer from public.list_my_barangay_contact_methods()),0,
 'guardians cannot see unverified contact methods');
select throws_ok($test$select public.save_barangay_contact_method(null,'Unauthorized','email','bad@example.test',null,false)$test$,
 '42501','Active barangay official required','guardians cannot create public contacts');

select set_config('request.jwt.claim.sub','f6100000-0000-4000-8000-000000000003',true);
select is((select count(*)::integer from public.list_my_barangay_contact_methods()),0,
 'officials in another barangay cannot list these contact methods');
select throws_ok($test$select public.save_barangay_contact_method(current_setting('qralalay.method_email_id')::uuid,
 'Other barangay','email','other@example.test',null,false)$test$,
 '22023','Contact is not available to this official','cross-barangay contact edits are rejected');

select set_config('request.jwt.claim.sub','f6100000-0000-4000-8000-000000000001',true);
select ok(public.verify_barangay_contact(current_setting('qralalay.method_email_id')::uuid,true),
 'official can explicitly verify an email method');
select ok(public.verify_barangay_contact(current_setting('qralalay.method_phone_id')::uuid,true),
 'official can explicitly verify the phone method');
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub','f6100000-0000-4000-8000-000000000001',true);
select lives_ok($test$select public.save_barangay_contact_method(current_setting('qralalay.method_phone_id')::uuid,
 'Barangay 206','phone','0928 416 6000',null,true)$test$,
 'equivalent local phone formatting does not reset a verified contact');
select lives_ok($test$select public.save_barangay_contact(current_setting('qralalay.method_phone_id')::uuid,
 'Barangay 206','+639284166000',null,true)$test$,
 'the legacy phone-only save RPC remains compatible');
reset role;
select is((select is_active and verified_at is not null from qralalay.barangay_contacts
 where id=current_setting('qralalay.method_phone_id')::uuid),true,
 'normalizing a verified phone preserves its approval');

select is((select count(*)::integer from qralalay.audit_logs where target_type='barangay_contact'
 and target_id=current_setting('qralalay.method_email_id')::uuid
 and action='barangay_contact.verification_changed' and result='verified_active'),1,
 'contact verification is written to the existing audit log');

set local role anon;
select is((select count(*)::integer from public.list_public_study_area_contact_methods()),2,
 'public visitors see only active verified methods for the configured study barangay');
select is((select zone_number::text||'|'||district_number::text||'|'||locality
 from public.list_public_study_area_contact_methods() limit 1),'19|2|Tondo, Manila, Philippines',
 'public contacts expose the centrally configured zone, district, and locality');
select is((select contact_type||'|'||contact_value||'|'||coalesce(phone,'')
 from public.list_public_study_area_contact_methods() where contact_type='email'),
 'email|office@example.test|','public contact response exposes the verified email value without phone substitution');
select ok(not exists(select 1 from public.list_public_study_area_contact_methods() where contact_type in ('facebook','messenger')),
 'unverified social methods are not exposed publicly');
reset role;

set local role service_role;
select is(public.get_public_qr_view(repeat('f',64))->'contacts'->0->>'contactType','phone',
 'public QR response includes backward-compatible typed contact data');
select ok((public.get_public_qr_view(repeat('f',64))->'contacts' @> '[{"contactType":"email","value":"office@example.test"}]'::jsonb),
 'QR lookup reveals only the confirmed contact email and approved phone');
select is(public.get_public_qr_view(repeat('f',64))->>'barangayZoneNumber','19',
 'public QR view includes the configured barangay zone from the same database row');
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub','f6100000-0000-4000-8000-000000000001',true);
select lives_ok($test$select public.save_barangay_contact_method(current_setting('qralalay.method_email_id')::uuid,
 'Barangay 206','email','help@example.test',null,false)$test$,
 'official can update a contact value through the audited RPC');
reset role;
select is((select count(*)::integer from qralalay.barangay_contacts where id=current_setting('qralalay.method_email_id')::uuid
 and not is_active and verified_by is null and verified_at is null),1,
 'changing a contact value clears verification and removes it from public use');
select is((select count(*)::integer from public.list_public_study_area_contact_methods() where contact_type='email'),0,
 'updated email stays hidden until reconfirmed');
select is((select count(*)::integer from qralalay.audit_logs where target_type='barangay_contact'
 and target_id=current_setting('qralalay.method_email_id')::uuid and action='barangay_contact.updated'
 and result='verification_required'),1,'contact changes are audited as requiring reverification');
select * from finish();
rollback;
