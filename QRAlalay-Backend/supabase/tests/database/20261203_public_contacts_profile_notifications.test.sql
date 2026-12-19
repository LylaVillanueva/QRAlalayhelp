begin;
select plan(22);

-- The public contact RPC deliberately identifies the one study-area
-- configuration by name. Isolate this test from the migration harness's
-- synthetic baseline (and from any pre-existing rows) inside this rollback
-- transaction, then provide its own explicit fixture.
update qralalay.barangays
set name='[TEST displaced study-area fixture] '||id::text
where name='Barangay 206' and is_active;
insert into qralalay.barangays(id,name,is_active) values
 ('f3200000-0000-4000-8000-000000000001','Barangay 206',true);

insert into auth.users(id,email,email_confirmed_at) values
 ('f3100000-0000-4000-8000-000000000001','public-contact-official@example.test',now()),
 ('f3100000-0000-4000-8000-000000000002','public-contact-guardian@example.test',now()),
 ('f3100000-0000-4000-8000-000000000003','public-contact-outsider@example.test',now());
insert into qralalay.barangays(id,name,is_active) values
 ('f3200000-0000-4000-8000-000000000002','Other Contact Barangay',true);
insert into qralalay.profiles(id,auth_user_id,barangay_id,full_name,role,is_active) values
 ('f3300000-0000-4000-8000-000000000001','f3100000-0000-4000-8000-000000000001','f3200000-0000-4000-8000-000000000001','[SYNTHETIC] Contact Official','official',true),
 ('f3300000-0000-4000-8000-000000000002','f3100000-0000-4000-8000-000000000002','f3200000-0000-4000-8000-000000000001','[SYNTHETIC] Contact Guardian','guardian',true),
 ('f3300000-0000-4000-8000-000000000003','f3100000-0000-4000-8000-000000000003','f3200000-0000-4000-8000-000000000002','[SYNTHETIC] Other Official','official',true);
insert into qralalay.residents(id,barangay_id,full_name,created_by)
values ('f3400000-0000-4000-8000-000000000001','f3200000-0000-4000-8000-000000000001','[SYNTHETIC] Contact Resident','f3300000-0000-4000-8000-000000000001');
insert into qralalay.barangay_contacts(id,barangay_id,label,phone,availability,is_primary,is_active,verified_by,verified_at) values
 ('f3500000-0000-4000-8000-000000000001','f3200000-0000-4000-8000-000000000001','Confirmed test contact','+639000000001','Test office hours',true,true,'f3300000-0000-4000-8000-000000000001',now()),
 ('f3500000-0000-4000-8000-000000000002','f3200000-0000-4000-8000-000000000001','Unverified test contact','+639000000002',null,false,false,null,null),
 ('f3500000-0000-4000-8000-000000000003','f3200000-0000-4000-8000-000000000002','Other barangay contact','+639000000003',null,true,true,'f3300000-0000-4000-8000-000000000003',now());

select ok(has_function_privilege('anon','public.list_public_study_area_contacts()','execute'),
 'anonymous website visitors can request the intentionally public study-area contacts');
select ok(has_function_privilege('authenticated','public.list_public_study_area_contacts()','execute'),
 'signed-in users can request the same public contact list');
select ok(not has_function_privilege('service_role','public.list_public_study_area_contacts()','execute'),
 'the public contact function is not granted to the service role');
set local role anon;
select is((select count(*)::integer from public.list_public_study_area_contacts()),1,
 'only the single active and verified Barangay 206 contact is public');
select ok((select barangay_name='Barangay 206' and phone='+639000000001' and label='Confirmed test contact'
 from public.list_public_study_area_contacts()),'the website receives only the approved contact fields');
select ok(not exists(select 1 from public.list_public_study_area_contacts() where phone in ('+639000000002','+639000000003')),
 'unverified and other-barangay contacts are hidden');
reset role;

select ok(has_function_privilege('authenticated','public.list_my_notifications(integer)','execute')
 and has_function_privilege('authenticated','public.mark_my_notification_read(uuid)','execute'),
 'authenticated users can reach their scoped notification inbox');
select ok(not has_function_privilege('anon','public.list_my_notifications(integer)','execute')
 and not has_function_privilege('anon','public.mark_my_notification_read(uuid)','execute'),
 'anonymous users cannot read or mark account notifications');
select ok(not has_table_privilege('authenticated','qralalay.profile_events','select'),
 'profile event records are not directly readable by application roles');
select ok(not has_function_privilege('authenticated','qralalay.enqueue_profile_event_notification(uuid,uuid,uuid,uuid,text)','execute'),
 'clients cannot manufacture profile notifications');

insert into qralalay.device_tokens(barangay_id,user_id,expo_token,is_active)
values('f3200000-0000-4000-8000-000000000001','f3300000-0000-4000-8000-000000000002','ExpoPushToken[syntheticActiveGuardianToken]',true);
insert into qralalay.guardian_links(barangay_id,resident_id,guardian_id,relationship,status)
values('f3200000-0000-4000-8000-000000000001','f3400000-0000-4000-8000-000000000001',
 'f3300000-0000-4000-8000-000000000002','guardian','pending');
set local role authenticated;
select set_config('request.jwt.claim.sub','f3100000-0000-4000-8000-000000000001',true);
select set_config('qralalay.test_invited_profile_id',public.create_guardian_invitation_with_approved_links(
 'new-guardian@example.test','[SYNTHETIC] New Guardian',null,
 array['f3400000-0000-4000-8000-000000000001'::uuid],'guardian',null,null)::text,true);
select lives_ok($test$select public.approve_guardian_relationship(
 'f3400000-0000-4000-8000-000000000001','f3300000-0000-4000-8000-000000000002','guardian','linking')$test$,
 'an authorized official approval records an existing guardian relationship');
reset role;

select is((select count(*)::integer from qralalay.guardian_links where resident_id='f3400000-0000-4000-8000-000000000001'
 and guardian_id='f3300000-0000-4000-8000-000000000002' and status='verified' and verified_by='f3300000-0000-4000-8000-000000000001'),1,
 'approval updates the existing relationship without creating a duplicate');
select is((select count(*)::integer from qralalay.profile_events where recipient_id='f3300000-0000-4000-8000-000000000002'
 and event_type='guardian_relationship_approved'),1,'existing guardians receive an approval event');
select is((select count(*)::integer from qralalay.profile_events where recipient_id=current_setting('qralalay.test_invited_profile_id')::uuid),2,
 'new guardian registration records invitation-requested and relationship-approved events');

set local role authenticated;
select set_config('request.jwt.claim.sub','f3100000-0000-4000-8000-000000000002',true);
select is((select count(*)::integer from public.list_my_notifications(100)),1,
 'a guardian sees only the account notification addressed to their profile');
select ok((select event_id is not null and case_id is null and event_type='guardian_relationship_approved'
 from public.list_my_notifications(100)),'profile updates have no fake case and expose only the approved event type');
select ok(public.mark_my_notification_read((select notification_id from public.list_my_notifications(100))),
 'the guardian can mark their own notification read');
reset role;
select is((select count(*)::integer from qralalay.notifications n where n.recipient_id='f3300000-0000-4000-8000-000000000002' and n.read_at is not null),1,
 'the read timestamp is saved on the recipient notification');

insert into qralalay.device_tokens(barangay_id,user_id,expo_token,is_active)
values('f3200000-0000-4000-8000-000000000001',current_setting('qralalay.test_invited_profile_id')::uuid,
 'ExpoPushToken[syntheticInactiveGuardianToken]',true);
insert into qralalay.notification_outbox(notification_id,device_token_id)
select n.id,dt.id from qralalay.notifications n join qralalay.device_tokens dt on dt.user_id=n.recipient_id
where n.recipient_id=current_setting('qralalay.test_invited_profile_id')::uuid limit 1;
select ok(has_function_privilege('service_role','public.claim_notification_batch(integer)','execute')
 and not has_function_privilege('authenticated','public.claim_notification_batch(integer)','execute'),
 'only the protected worker can claim push jobs');
set local role service_role;
select is((select count(*)::integer from public.claim_notification_batch(100)),1,
 'the worker claims only the active guardian device notification');
reset role;
select is((select count(*)::integer from qralalay.notification_outbox o join qralalay.device_tokens dt on dt.id=o.device_token_id
 join qralalay.profiles p on p.id=dt.user_id where p.id=current_setting('qralalay.test_invited_profile_id')::uuid and o.status='cancelled'),1,
 'queued notifications are suppressed when the recipient account is inactive');

insert into qralalay.barangays(id,name,is_active)
values('f3200000-0000-4000-8000-000000000003','Barangay 206',true);
set local role anon;
select is((select count(*)::integer from public.list_public_study_area_contacts()),0,
 'the public contact function fails closed if the configured study-area name is ambiguous');
reset role;

select * from finish();
rollback;
