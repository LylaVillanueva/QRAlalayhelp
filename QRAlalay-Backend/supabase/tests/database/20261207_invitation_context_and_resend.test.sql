begin;
select plan(24);

insert into auth.users(id,email,email_confirmed_at,invited_at,confirmation_sent_at,banned_until) values
  ('b1200000-0000-4000-8000-000000000001','invite-context-official@example.test',now(),null,null,null),
  ('b1200000-0000-4000-8000-000000000002','invite-context-guardian@example.test',null,now(),now(),null),
  ('b1200000-0000-4000-8000-000000000003','invite-context-responder@example.test',null,now(),now(),null),
  ('b1200000-0000-4000-8000-000000000004','invite-context-new-official@example.test',null,now(),now(),null),
  ('b1200000-0000-4000-8000-000000000005','invite-context-foreign@example.test',null,now(),now(),null),
  ('b1200000-0000-4000-8000-000000000006','invite-context-banned@example.test',null,now(),now(),now()+interval '1 day'),
  ('b1200000-0000-4000-8000-000000000007','invite-context-inactive-official@example.test',now(),null,null,null),
  ('b1200000-0000-4000-8000-000000000008','invite-context-active-responder@example.test',now(),null,null,null),
  ('b1200000-0000-4000-8000-000000000009','invite-context-foreign-official@example.test',now(),null,null,null);

insert into qralalay.barangays(id,name,is_active) values
  ('b2200000-0000-4000-8000-000000000001','Invitation Context Barangay',true),
  ('b2200000-0000-4000-8000-000000000002','Other Invitation Barangay',true);

insert into qralalay.profiles(id,auth_user_id,barangay_id,full_name,role,is_active) values
  ('b3200000-0000-4000-8000-000000000001','b1200000-0000-4000-8000-000000000001','b2200000-0000-4000-8000-000000000001','Context Official','official',true),
  ('b3200000-0000-4000-8000-000000000002','b1200000-0000-4000-8000-000000000002','b2200000-0000-4000-8000-000000000001','Pending Guardian','guardian',false),
  ('b3200000-0000-4000-8000-000000000003','b1200000-0000-4000-8000-000000000003','b2200000-0000-4000-8000-000000000001','Pending Responder','responder',false),
  ('b3200000-0000-4000-8000-000000000004','b1200000-0000-4000-8000-000000000004','b2200000-0000-4000-8000-000000000001','Pending Official','official',false),
  ('b3200000-0000-4000-8000-000000000005','b1200000-0000-4000-8000-000000000005','b2200000-0000-4000-8000-000000000002','Foreign Pending Responder','responder',false),
  ('b3200000-0000-4000-8000-000000000006','b1200000-0000-4000-8000-000000000006','b2200000-0000-4000-8000-000000000001','Banned Pending Responder','responder',false),
  ('b3200000-0000-4000-8000-000000000007','b1200000-0000-4000-8000-000000000007','b2200000-0000-4000-8000-000000000001','Inactive Official','official',false),
  ('b3200000-0000-4000-8000-000000000008','b1200000-0000-4000-8000-000000000008','b2200000-0000-4000-8000-000000000001','Active Responder','responder',true),
  ('b3200000-0000-4000-8000-000000000009','b1200000-0000-4000-8000-000000000009','b2200000-0000-4000-8000-000000000002','Foreign Official','official',true);

insert into qralalay.residents(id,barangay_id,full_name,created_by,registration_status)
values ('b4200000-0000-4000-8000-000000000001','b2200000-0000-4000-8000-000000000001','Invitation Context Resident','b3200000-0000-4000-8000-000000000001','active');
insert into qralalay.profile_invitation_emails(profile_id,email) values
  ('b3200000-0000-4000-8000-000000000002','invite-context-guardian@example.test'),
  ('b3200000-0000-4000-8000-000000000003','invite-context-responder@example.test'),
  ('b3200000-0000-4000-8000-000000000004','invite-context-new-official@example.test'),
  ('b3200000-0000-4000-8000-000000000005','invite-context-foreign@example.test'),
  ('b3200000-0000-4000-8000-000000000006','invite-context-banned@example.test'),
  ('b3200000-0000-4000-8000-000000000008','invite-context-active-responder@example.test');
insert into qralalay.guardian_links(barangay_id,resident_id,guardian_id,relationship,status,verified_by,verified_at)
values ('b2200000-0000-4000-8000-000000000001','b4200000-0000-4000-8000-000000000001',
  'b3200000-0000-4000-8000-000000000002','Parent','verified','b3200000-0000-4000-8000-000000000001',now());

select ok(has_function_privilege('authenticated','public.get_profile_invitation_email_context(uuid)','EXECUTE'),
  'authenticated officials can fetch narrowly scoped invitation context');
select ok(not has_function_privilege('anon','public.get_profile_invitation_email_context(uuid)','EXECUTE'),
  'anonymous users cannot fetch invitation profile context');
select ok(has_function_privilege('authenticated','public.prepare_profile_invitation_resend(uuid)','EXECUTE'),
  'authenticated officials can request a pending account resend');
select ok(not has_function_privilege('anon','public.prepare_profile_invitation_resend(uuid)','EXECUTE'),
  'anonymous users cannot request an account resend');
select ok(has_function_privilege('service_role','public.complete_profile_invitation_resend(uuid,uuid,uuid,text)','EXECUTE')
  and not has_function_privilege('authenticated','public.complete_profile_invitation_resend(uuid,uuid,uuid,text)','EXECUTE'),
  'only the server can record Auth resend outcomes');

set local role authenticated;
select set_config('request.jwt.claim.sub','b1200000-0000-4000-8000-000000000001',true);
select is((select full_name||'|'||role||'|'||barangay_name||'|'||has_auth_user::text||'|'||email_confirmed::text||'|'||auth_invited::text
  from public.get_profile_invitation_email_context('b3200000-0000-4000-8000-000000000002')),
  'Pending Guardian|guardian|Invitation Context Barangay|true|false|true',
  'official receives only the pending account context needed for the email');
select is((select full_name||'|'||role from public.get_profile_invitation_email_context('b3200000-0000-4000-8000-000000000003')),
  'Pending Responder|responder','official context covers responder invitations');
select is((select full_name||'|'||role from public.get_profile_invitation_email_context('b3200000-0000-4000-8000-000000000004')),
  'Pending Official|official','official context covers official invitations');
select throws_ok($test$select * from public.get_profile_invitation_email_context('b3200000-0000-4000-8000-000000000005')$test$,
  'P0002','Pending account invitation not found','profile email context cannot cross barangay boundaries');
select throws_ok($test$select * from public.get_profile_invitation_email_context('b3200000-0000-4000-8000-000000000008')$test$,
  'P0002','Pending account invitation not found','active accounts are not presented as pending invitations');
select throws_ok($test$select * from public.prepare_profile_invitation_resend('b3200000-0000-4000-8000-000000000006')$test$,
  'P0002','Eligible pending account invitation not found','currently banned pending accounts cannot be resent');
select throws_ok($test$select * from public.prepare_profile_invitation_resend('b3200000-0000-4000-8000-000000000008')$test$,
  'P0002','Eligible pending account invitation not found','confirmed active accounts cannot be resent');
select set_config('request.jwt.claim.sub','b1200000-0000-4000-8000-000000000007',true);
select throws_ok($test$select * from public.prepare_profile_invitation_resend('b3200000-0000-4000-8000-000000000003')$test$,
  '42501','Active official profile required','inactive officials cannot resend invitations');
select set_config('request.jwt.claim.sub','b1200000-0000-4000-8000-000000000003',true);
select throws_ok($test$select * from public.prepare_profile_invitation_resend('b3200000-0000-4000-8000-000000000002')$test$,
  '42501','Active official profile required','responders cannot resend invitations');
select set_config('request.jwt.claim.sub','b1200000-0000-4000-8000-000000000009',true);
select throws_ok($test$select * from public.prepare_profile_invitation_resend('b3200000-0000-4000-8000-000000000003')$test$,
  'P0002','Eligible pending account invitation not found','foreign-barangay officials cannot resend another barangay account');

select set_config('request.jwt.claim.sub','b1200000-0000-4000-8000-000000000001',true);
select set_config('qralalay.test_guardian_resend_id',(
  select request_id::text from public.prepare_profile_invitation_resend('b3200000-0000-4000-8000-000000000002')
),true);
reset role;
select ok(exists(select 1 from qralalay.audit_logs where id=current_setting('qralalay.test_guardian_resend_id')::uuid
  and action='profile_invitation.resend_requested' and actor_id='b3200000-0000-4000-8000-000000000001'),
  'guardian resend is attributed to the requesting official');
set local role authenticated;
select set_config('request.jwt.claim.sub','b1200000-0000-4000-8000-000000000001',true);
select set_config('qralalay.test_responder_resend_id',(
  select request_id::text from public.prepare_profile_invitation_resend('b3200000-0000-4000-8000-000000000003')
),true);
select is((select role||'|'||full_name||'|'||barangay_name from public.prepare_profile_invitation_resend('b3200000-0000-4000-8000-000000000004')),
  'official|Pending Official|Invitation Context Barangay','official invitations can be resent with trusted profile context');
select ok(current_setting('qralalay.test_responder_resend_id') is not null,
  'responder invitations can be resent through the same scoped procedure');
reset role;

set local role service_role;
select is(public.complete_profile_invitation_resend(current_setting('qralalay.test_guardian_resend_id')::uuid,
  'b3200000-0000-4000-8000-000000000002','b1200000-0000-4000-8000-000000000002','auth_accepted'),
  true,'Auth acceptance can be recorded by the server');
reset role;
select ok(exists(select 1 from qralalay.audit_logs where action='profile_invitation.resend_accepted'
  and correlation_id=current_setting('qralalay.test_guardian_resend_id')::uuid),
  'successful resend is auditable without recording delivery claims');
set local role service_role;
select throws_ok($test$select public.complete_profile_invitation_resend(current_setting('qralalay.test_guardian_resend_id')::uuid,
  'b3200000-0000-4000-8000-000000000002','b1200000-0000-4000-8000-000000000002','sent')$test$,
  '22023','Invalid invitation resend result','the completion result is constrained to Auth acceptance or rejection');
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub','b1200000-0000-4000-8000-000000000001',true);
select throws_ok($test$select * from public.prepare_profile_invitation_resend('b3200000-0000-4000-8000-000000000002')$test$,
  '22023','Please wait before requesting another invitation','resends are rate limited');
select throws_ok($test$select * from public.prepare_profile_invitation_resend('b3200000-0000-4000-8000-000000000005')$test$,
  'P0002','Eligible pending account invitation not found','foreign-barangay account details remain inaccessible');
select throws_ok($test$select * from public.prepare_profile_invitation_resend('b3200000-0000-4000-8000-000000000007')$test$,
  'P0002','Eligible pending account invitation not found','confirmed account profiles cannot be resent');
reset role;

select * from finish();
rollback;
