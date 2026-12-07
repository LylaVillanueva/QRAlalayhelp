begin;
select plan(50);

insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data)
values ('d1200000-0000-4000-8000-000000000001','account-test-official@example.test',now(),'{}');
insert into qralalay.barangays(id,name,is_active)
values ('d2200000-0000-4000-8000-000000000001','Account Test Barangay',true);
insert into qralalay.profiles(id,auth_user_id,barangay_id,full_name,role,is_active)
values ('d3200000-0000-4000-8000-000000000001','d1200000-0000-4000-8000-000000000001',
  'd2200000-0000-4000-8000-000000000001','Account Test Official','official',true);
insert into qralalay.residents(id,barangay_id,full_name,created_by,registration_status)
values ('d4200000-0000-4000-8000-000000000001','d2200000-0000-4000-8000-000000000001',
  'Synthetic Account Test Resident','d3200000-0000-4000-8000-000000000001','active');

select is(public.normalize_qralalay_email('  User@Example.Test  '),'user@example.test','email normalization trims and lowercases');
select is(public.normalize_qralalay_phone('0917 123 4567'),'+639171234567','Philippine local mobile numbers normalize to E.164');
select is(public.normalize_qralalay_phone('+639171234567'),'+639171234567','already normalized Philippine numbers remain stable');
select is(public.normalize_qralalay_phone('+1 (415) 555-0123'),'+14155550123','valid international mobile values normalize');
select is(public.normalize_qralalay_phone('not-a-number'),null::text,'invalid phone values do not produce identity keys');
select ok(has_function_privilege('authenticated','public.list_barangay_account_management_status()','EXECUTE'),
  'authenticated officials can read scoped account management status');
select ok(not has_function_privilege('anon','public.list_barangay_account_management_status()','EXECUTE'),
  'anonymous users cannot read account management status');
select ok(has_function_privilege('authenticated','public.activate_current_pre_authorized_profile()','EXECUTE')
  and not has_function_privilege('anon','public.activate_current_pre_authorized_profile()','EXECUTE')
  and not has_function_privilege('authenticated','public.try_activate_pre_authorized_profile(uuid)','EXECUTE'),
  'only authenticated users can request activation of their own eligible account');
select ok(has_function_privilege('authenticated','public.prepare_profile_account_deletion(uuid,text)','EXECUTE'),
  'an authenticated official may request a controlled eligible account removal');
select ok(not has_function_privilege('anon','public.prepare_profile_account_deletion(uuid,text)','EXECUTE'),
  'anonymous users cannot request account removal');
select ok(has_function_privilege('service_role','public.finalize_profile_account_deletion(uuid)','EXECUTE')
  and not has_function_privilege('authenticated','public.finalize_profile_account_deletion(uuid)','EXECUTE'),
  'only the server can finalize Auth and Storage account removal');
select ok(has_function_privilege('service_role','public.get_profile_account_deletion_context(uuid)','EXECUTE')
  and not has_function_privilege('authenticated','public.get_profile_account_deletion_context(uuid)','EXECUTE'),
  'private Auth and photo deletion context is server-only');

set local role authenticated;
select set_config('request.jwt.claim.sub','d1200000-0000-4000-8000-000000000001',true);
select set_config('qralalay.account_test_guardian_id',public.create_profile_invitation(
  'Guardian.Account@Example.Test','Synthetic Guardian','0917 123 4567','guardian',
  array['d4200000-0000-4000-8000-000000000001'::uuid],'Parent')::text,true);
reset role;
select ok((select activation_authorized_at is not null and activation_authorized_by='d3200000-0000-4000-8000-000000000001'
    from qralalay.profiles where id=current_setting('qralalay.account_test_guardian_id')::uuid),
  'a new official invitation records who pre-authorized activation');
select is((select phone from qralalay.profiles where id=current_setting('qralalay.account_test_guardian_id')::uuid),
  '+639171234567','new profile mobile is stored in canonical format');
select throws_ok($test$select public.create_profile_invitation('other@example.test','Duplicate Phone','+63 917-123-4567','responder','{}'::uuid[],null)$test$,
  '23505','This mobile number is already used by another QRAlalay account','duplicate mobile formats are rejected across profiles');
select throws_ok($test$select public.create_profile_invitation('badphone@example.test','Invalid Phone','123','responder','{}'::uuid[],null)$test$,
  '22023','Enter a valid mobile number in international or Philippine format','invalid account mobile values are rejected');
select throws_ok($test$select public.create_profile_invitation('invalid-email','Invalid Email',null,'responder','{}'::uuid[],null)$test$,
  '22023','Invalid account invitation','official invitation creation validates email format');
select throws_ok($test$insert into auth.users(id,email,raw_user_meta_data)
  values('d1200000-0000-4000-8000-000000000008','not-an-email','{}')$test$,
  '22023','Enter a valid email address','Auth account insertion validates non-empty email format');

select set_config('qralalay.account_test_phone_id',public.create_profile_phone_invitation_with_work_info(
  '0918 765 4321','Synthetic Phone Responder','responder','{}'::uuid[],null,null,null)::text,true);
select is((select p.phone||'|'||i.phone from qralalay.profiles p
  join qralalay.profile_invitation_phones i on i.profile_id=p.id
  where p.id=current_setting('qralalay.account_test_phone_id')::uuid),
  '+639187654321|+639187654321','phone-only invitation stores one canonical mobile identity');
reset role;
select throws_ok($test$insert into qralalay.profiles(id,barangay_id,full_name,role,phone,is_active)
  values('d3200000-0000-4000-8000-000000000010','d2200000-0000-4000-8000-000000000001','Duplicate Phone','responder','+63 917 123 4567',false)$test$,
  '23505','This mobile number is already used by another QRAlalay account','direct profile edits cannot bypass mobile uniqueness');

insert into auth.users(id,phone,raw_user_meta_data)
values ('d1200000-0000-4000-8000-000000000009','0918 765 4321','{}');
update auth.users set phone_confirmed_at=now() where id='d1200000-0000-4000-8000-000000000009';
set local role authenticated;
select set_config('request.jwt.claim.sub','d1200000-0000-4000-8000-000000000009',true);
select is(public.claim_phone_invitation(),true,
  'phone OTP account without profile metadata can claim its matching official invitation');
reset role;
select ok((select p.auth_user_id='d1200000-0000-4000-8000-000000000009' and not p.is_active
  from qralalay.profiles p where p.id=current_setting('qralalay.account_test_phone_id')::uuid),
  'verified phone links the account without skipping official account activation');
set local role authenticated;
select set_config('request.jwt.claim.sub','d1200000-0000-4000-8000-000000000001',true);
select is(public.set_profile_active(current_setting('qralalay.account_test_phone_id')::uuid,true,'phone OTP verified'),
  'd1200000-0000-4000-8000-000000000009'::uuid,
  'an official can activate the matching phone-verified phone-only invitation');
select ok((select s.phone_confirmed and s.activation_verification_satisfied and p.is_active and p.auto_activated_at is null
  from public.list_barangay_account_management_status() s
  join qralalay.profiles p on p.id=s.profile_id
  where p.id=current_setting('qralalay.account_test_phone_id')::uuid),
  'account status exposes verified phone eligibility and records manual rather than email auto-activation');
reset role;

-- Insert and link the Auth invite only when the invitation metadata identifies
-- the pending official-created profile. No session or credentials are stored.
reset role;
insert into auth.users(id,email,email_confirmed_at,invited_at,raw_user_meta_data)
values ('d1200000-0000-4000-8000-000000000002','guardian.account@example.test',null,now(),
  jsonb_build_object('qralalay_profile_id',current_setting('qralalay.account_test_guardian_id')));
set local role service_role;
select is(public.link_invited_auth_user(current_setting('qralalay.account_test_guardian_id')::uuid,
  'd1200000-0000-4000-8000-000000000002','guardian.account@example.test'),true,
  'the Auth invite links to its existing official-created profile');
reset role;
select is((select is_active from qralalay.profiles where id=current_setting('qralalay.account_test_guardian_id')::uuid),
  false,'an unconfirmed invited account remains inactive');
select is((select status from qralalay.guardian_links where guardian_id=current_setting('qralalay.account_test_guardian_id')::uuid),
  'pending','email linking does not approve a guardian relationship');
update auth.users set email_confirmed_at=now() where id='d1200000-0000-4000-8000-000000000002';
set local role authenticated;
select set_config('request.jwt.claim.sub','d1200000-0000-4000-8000-000000000002',true);
select is(public.activate_current_pre_authorized_profile(),true,
  'confirmation page activates an eligible account only after Auth confirms its email');
reset role;
select ok((select is_active and auto_activated_at is not null from qralalay.profiles
  where id=current_setting('qralalay.account_test_guardian_id')::uuid),
  'email verification automatically activates a newly pre-authorized account');
select is((select status from qralalay.guardian_links where guardian_id=current_setting('qralalay.account_test_guardian_id')::uuid),
  'pending','automatic account activation never changes relationship approval');
select ok(exists(select 1 from qralalay.audit_logs where action='profile.automatically_activated'
  and target_id=current_setting('qralalay.account_test_guardian_id')::uuid),
  'automatic activation is recorded in audit history');

-- Explicit suspension blocks automatic activation after a later confirmation.
set local role authenticated;
select set_config('qralalay.account_test_suspended_id',public.create_profile_invitation(
  'suspended.account@example.test','Synthetic Suspended Responder',null,'responder','{}'::uuid[],null)::text,true);
reset role;
insert into auth.users(id,email,email_confirmed_at,invited_at,raw_user_meta_data)
values ('d1200000-0000-4000-8000-000000000003','suspended.account@example.test',null,now(),
  jsonb_build_object('qralalay_profile_id',current_setting('qralalay.account_test_suspended_id')));
set local role service_role;
select public.link_invited_auth_user(current_setting('qralalay.account_test_suspended_id')::uuid,
  'd1200000-0000-4000-8000-000000000003','suspended.account@example.test');
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','d1200000-0000-4000-8000-000000000001',true);
select public.set_profile_active(current_setting('qralalay.account_test_suspended_id')::uuid,false,'explicit suspension');
reset role;
update auth.users set email_confirmed_at=now() where id='d1200000-0000-4000-8000-000000000003';
set local role authenticated;
select set_config('request.jwt.claim.sub','d1200000-0000-4000-8000-000000000003',true);
select is(public.activate_current_pre_authorized_profile(),false,
  'confirmation flow refuses to reactivate an account explicitly suspended by an official');
reset role;
select ok((select not is_active and activation_blocked from qralalay.profiles
  where id=current_setting('qralalay.account_test_suspended_id')::uuid),
  'email verification cannot automatically reactivate a suspended account');

-- Old pending profiles are not silently pre-authorized by this migration.
insert into qralalay.profiles(id,barangay_id,full_name,role,is_active)
values ('d3200000-0000-4000-8000-000000000004','d2200000-0000-4000-8000-000000000001','Legacy Pending Responder','responder',false);
insert into qralalay.profile_invitation_emails(profile_id,email)
values ('d3200000-0000-4000-8000-000000000004','legacy.pending@example.test');
insert into auth.users(id,email,email_confirmed_at,invited_at,raw_user_meta_data)
values ('d1200000-0000-4000-8000-000000000004','legacy.pending@example.test',null,now(),
  jsonb_build_object('qralalay_profile_id','d3200000-0000-4000-8000-000000000004'));
set local role service_role;
select public.link_invited_auth_user('d3200000-0000-4000-8000-000000000004','d1200000-0000-4000-8000-000000000004','legacy.pending@example.test');
reset role;
update auth.users set email_confirmed_at=now() where id='d1200000-0000-4000-8000-000000000004';
set local role authenticated;
select set_config('request.jwt.claim.sub','d1200000-0000-4000-8000-000000000004',true);
select is(public.activate_current_pre_authorized_profile(),false,
  'email confirmation does not automatically activate a historical non-pre-authorized account');
reset role;
select ok((select not is_active and activation_authorized_at is null from qralalay.profiles
  where id='d3200000-0000-4000-8000-000000000004'),
  'historical pending accounts stay manual-activation only');

-- Once controlled removal starts, the account cannot be linked or receive a
-- new confirmation email through the resend path.
set local role authenticated;
select set_config('request.jwt.claim.sub','d1200000-0000-4000-8000-000000000001',true);
select set_config('qralalay.account_test_deleting_resend_id',public.create_profile_invitation(
  'deleting.resend@example.test','Synthetic Removal Candidate',null,'responder','{}'::uuid[],null)::text,true);
reset role;
insert into auth.users(id,email,email_confirmed_at,invited_at,raw_user_meta_data)
values ('d1200000-0000-4000-8000-000000000010','deleting.resend@example.test',null,now(),
  jsonb_build_object('qralalay_profile_id',current_setting('qralalay.account_test_deleting_resend_id')));
set local role service_role;
select public.link_invited_auth_user(current_setting('qralalay.account_test_deleting_resend_id')::uuid,
  'd1200000-0000-4000-8000-000000000010','deleting.resend@example.test');
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','d1200000-0000-4000-8000-000000000001',true);
select public.prepare_profile_account_deletion(current_setting('qralalay.account_test_deleting_resend_id')::uuid,
  'remove unused synthetic invite');
select throws_ok($test$select * from public.prepare_profile_invitation_resend(current_setting('qralalay.account_test_deleting_resend_id')::uuid)$test$,
  'P0002','Eligible pending account invitation not found','a profile being removed cannot receive another invitation');
reset role;
select ok((select deletion_requested_at is not null from qralalay.profiles
  where id=current_setting('qralalay.account_test_deleting_resend_id')::uuid),
  'the existing invitation profile remains safely marked for removal');

-- Account creation and edits reject normalized email and phone duplicates
-- before requesting Auth invitations or mutating profiles.
set local role authenticated;
select set_config('request.jwt.claim.sub','d1200000-0000-4000-8000-000000000001',true);
select throws_ok($test$select public.create_profile_invitation(' GUARDIAN.ACCOUNT@EXAMPLE.TEST ','Duplicate email','+639199999999','responder','{}'::uuid[],null)$test$,
  '23505','This email already belongs to an active or linked profile','account invitation rejects an existing normalized email');
select throws_ok($test$select public.create_guardian_invitation_with_approved_links(
  'guardian.account@example.test','Duplicate guardian','+639199999999',array['d4200000-0000-4000-8000-000000000001'::uuid],'Parent',null,null)$test$,
  '23505','This email already belongs to an active or linked profile','guardian enrollment rejects an existing normalized email');
select throws_ok($test$select public.create_profile_phone_invitation_with_work_info('0918 765 4321','Duplicate phone','responder','{}'::uuid[],null,null,null)$test$,
  '23505','This mobile number is already used by another QRAlalay account','account invitation rejects an Auth-owned phone number');
select throws_ok($test$select public.update_profile_details_with_work_info(
  current_setting('qralalay.account_test_suspended_id')::uuid,'Synthetic Suspended Responder','+63 917-123-4567',null,null)$test$,
  '23505','This mobile number is already used by another QRAlalay account','official account edits reject a duplicate normalized mobile number');
reset role;

insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data)
values ('d1200000-0000-4000-8000-000000000005','identity-change@example.test',now(),'{}');
select throws_ok($test$update qralalay.profile_invitation_emails set email=' GUARDIAN.Account@Example.Test '
  where profile_id=current_setting('qralalay.account_test_suspended_id')::uuid$test$,
  '23505','This email address is already used by another QRAlalay account','official email edits cannot duplicate a normalized account email');

-- The deletion UI exposes only unused, inactive accounts without dependencies.
set local role authenticated;
select set_config('request.jwt.claim.sub','d1200000-0000-4000-8000-000000000001',true);
select set_config('qralalay.account_test_delete_id',public.create_profile_invitation(
  'delete.pending@example.test','Unused Pending Account',null,'responder','{}'::uuid[],null)::text,true);
select ok((select can_delete from public.list_barangay_account_management_status()
  where profile_id=current_setting('qralalay.account_test_delete_id')::uuid),
  'an unused unreferenced pending account is eligible for controlled deletion');
select set_config('qralalay.account_test_deletion_request',public.prepare_profile_account_deletion(
  current_setting('qralalay.account_test_delete_id')::uuid,'remove unused synthetic account')::text,true);
reset role;
select ok((select deletion_requested_at is not null and activation_blocked from qralalay.profiles
  where id=current_setting('qralalay.account_test_delete_id')::uuid),
  'a deletion request immediately blocks future automatic activation');
select throws_ok($test$select public.prepare_profile_account_deletion('d3200000-0000-4000-8000-000000000001','delete self')$test$,
  'P0002','Eligible account not found','an official cannot delete their own account');
select throws_ok($test$select public.prepare_profile_account_deletion(current_setting('qralalay.account_test_guardian_id')::uuid,'delete active')$test$,
  '23514','Deactivate this account before removal','active accounts cannot be deleted');
reset role;
set local role service_role;
select is(public.finalize_profile_account_deletion(current_setting('qralalay.account_test_deletion_request')::uuid),true,
  'server finalization removes only the eligible profile');
reset role;
select ok(not exists(select 1 from qralalay.profiles where id=current_setting('qralalay.account_test_delete_id')::uuid),
  'eligible profile and invitation identity are removed');
select ok(exists(select 1 from qralalay.audit_logs where action='profile.account_deleted'
  and target_id=current_setting('qralalay.account_test_delete_id')::uuid),
  'account deletion audit history is preserved');
select is((select status from qralalay.profile_deletion_requests
  where id=current_setting('qralalay.account_test_deletion_request')::uuid),'completed',
  'the private removal request records completion without retaining Auth identifiers');

set local role authenticated;
select set_config('request.jwt.claim.sub','d1200000-0000-4000-8000-000000000001',true);
select throws_ok($test$select public.finalize_profile_account_deletion(gen_random_uuid())$test$,
  '42501','permission denied for function finalize_profile_account_deletion','authenticated callers cannot finalize deletion');
reset role;
select * from finish();
rollback;
