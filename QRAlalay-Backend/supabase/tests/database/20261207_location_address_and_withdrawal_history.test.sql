begin;
select plan(25);

-- 1-2. Security hardening and privilege boundaries on additive RPCs.
select ok(
  (select prosecdef and proconfig @> array['search_path=""']
    from pg_catalog.pg_proc
    where oid = 'public.has_public_external_address_lookup_consent(text)'::regprocedure)
  and has_function_privilege('service_role', 'public.has_public_external_address_lookup_consent(text)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.has_public_external_address_lookup_consent(text)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.has_public_external_address_lookup_consent(text)', 'EXECUTE'),
  'has_public_external_address_lookup_consent is hardened SECURITY DEFINER and service_role-only'
);
select ok(
  (select prosecdef and proconfig @> array['search_path=""']
    from pg_catalog.pg_proc
    where oid = 'public.get_case_live_location_with_address(uuid)'::regprocedure)
  and has_function_privilege('authenticated', 'public.get_case_live_location_with_address(uuid)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.get_case_live_location_with_address(uuid)', 'EXECUTE')
  and not has_function_privilege('service_role', 'public.get_case_live_location_with_address(uuid)', 'EXECUTE'),
  'get_case_live_location_with_address is hardened SECURITY DEFINER and authenticated-only'
);

insert into auth.users(id, email, email_confirmed_at) values
  ('c7100000-0000-4000-8000-000000000001', 'loc-fix-official@example.test', now()),
  ('c7100000-0000-4000-8000-000000000002', 'loc-fix-guardian@example.test', now()),
  ('c7100000-0000-4000-8000-000000000003', 'loc-fix-foreign@example.test', now()),
  ('c7100000-0000-4000-8000-000000000004', 'loc-fix-responder@example.test', now()),
  ('c7100000-0000-4000-8000-000000000005', 'loc-fix-unassigned@example.test', now());
insert into qralalay.barangays(id, name, is_active) values
  ('c7200000-0000-4000-8000-000000000001', 'Barangay 206 Test', true),
  ('c7200000-0000-4000-8000-000000000002', 'Foreign Barangay Test', true);
insert into qralalay.profiles(id, auth_user_id, barangay_id, full_name, role, is_active) values
  ('c7300000-0000-4000-8000-000000000001', 'c7100000-0000-4000-8000-000000000001', 'c7200000-0000-4000-8000-000000000001', 'Test Official', 'official', true),
  ('c7300000-0000-4000-8000-000000000002', 'c7100000-0000-4000-8000-000000000002', 'c7200000-0000-4000-8000-000000000001', 'Test Guardian', 'guardian', true),
  ('c7300000-0000-4000-8000-000000000003', 'c7100000-0000-4000-8000-000000000003', 'c7200000-0000-4000-8000-000000000002', 'Foreign Official', 'official', true),
  ('c7300000-0000-4000-8000-000000000004', 'c7100000-0000-4000-8000-000000000004', 'c7200000-0000-4000-8000-000000000001', 'Test Assigned Responder', 'responder', true),
  ('c7300000-0000-4000-8000-000000000005', 'c7100000-0000-4000-8000-000000000005', 'c7200000-0000-4000-8000-000000000001', 'Test Unassigned Responder', 'responder', true);
insert into qralalay.residents(id, barangay_id, full_name, created_by, registration_status) values
  ('c7400000-0000-4000-8000-000000000001', 'c7200000-0000-4000-8000-000000000001', 'Synthetic Recipient One', 'c7300000-0000-4000-8000-000000000001', 'active'),
  ('c7400000-0000-4000-8000-000000000002', 'c7200000-0000-4000-8000-000000000001', 'Synthetic Recipient Two', 'c7300000-0000-4000-8000-000000000001', 'active'),
  ('c7400000-0000-4000-8000-000000000003', 'c7200000-0000-4000-8000-000000000001', 'Synthetic Recipient Three', 'c7300000-0000-4000-8000-000000000001', 'active');
insert into qralalay.guardian_links(barangay_id, resident_id, guardian_id, relationship, status, verified_by, verified_at) values
  ('c7200000-0000-4000-8000-000000000001', 'c7400000-0000-4000-8000-000000000001', 'c7300000-0000-4000-8000-000000000002', 'Daughter', 'verified', 'c7300000-0000-4000-8000-000000000001', now()),
  ('c7200000-0000-4000-8000-000000000001', 'c7400000-0000-4000-8000-000000000003', 'c7300000-0000-4000-8000-000000000002', 'Daughter', 'verified', 'c7300000-0000-4000-8000-000000000001', now());
insert into qralalay.qr_cards(id, barangay_id, resident_id, token_hash, issued_by) values
  ('c7500000-0000-4000-8000-000000000001', 'c7200000-0000-4000-8000-000000000001', 'c7400000-0000-4000-8000-000000000001', repeat('a', 64), 'c7300000-0000-4000-8000-000000000001'),
  ('c7500000-0000-4000-8000-000000000002', 'c7200000-0000-4000-8000-000000000001', 'c7400000-0000-4000-8000-000000000002', repeat('b', 64), 'c7300000-0000-4000-8000-000000000001'),
  ('c7500000-0000-4000-8000-000000000003', 'c7200000-0000-4000-8000-000000000001', 'c7400000-0000-4000-8000-000000000003', repeat('c', 64), 'c7300000-0000-4000-8000-000000000001');

-- 3-8. Active request with initial GPS ONLY (live sharing NEVER started,
-- historical retention DISABLED/pending_review, Photon/address resolution OFF,
-- and p_device_captured_at NULL). Must be immediately visible via
-- list_case_request_locations to Official, Assigned Responder, and Verified
-- Guardian, and denied to Unassigned Responder.
set local role service_role;
select public.record_public_location_consent_decision(
  repeat('c', 64), 'c7600000-0000-4000-8000-000000000004'::uuid, repeat('d', 64), repeat('e', 64),
  'c7700000-0000-4000-8000-000000000009'::uuid, 'one_time_gps', true, 'location-consent-v1'
);
select public.create_public_assistance_request_with_consent(
  repeat('c', 64), 'c7600000-0000-4000-8000-000000000004'::uuid, repeat('d', 64), repeat('e', 64),
  repeat('f', 64), 'Active initial only', 14.6145, 120.9712, 14, 'Near sari-sari store', null, null
);
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub', 'c7100000-0000-4000-8000-000000000001', true);
select is(
  (select sharing_status || '|' || location_status || '|' || latitude::text || '|' || longitude::text
    from public.list_case_request_locations(
      (select case_id from qralalay.case_request_credentials where idempotency_key = 'c7600000-0000-4000-8000-000000000004')
    ) where requester_number = 1),
  'unavailable|initial|14.6145|120.9712',
  'official retrieves active initial GPS via list_case_request_locations without live sharing, history policy, or address'
);
select public.assign_responder(
  (select case_id from qralalay.case_request_credentials where idempotency_key = 'c7600000-0000-4000-8000-000000000004'),
  'c7300000-0000-4000-8000-000000000004', 1
);
select set_config('request.jwt.claim.sub', 'c7100000-0000-4000-8000-000000000004', true);
select is(
  (select sharing_status || '|' || location_status || '|' || latitude::text || '|' || longitude::text
    from public.list_case_request_locations(
      (select case_id from qralalay.case_request_credentials where idempotency_key = 'c7600000-0000-4000-8000-000000000004')
    ) where requester_number = 1),
  'unavailable|initial|14.6145|120.9712',
  'assigned responder retrieves active initial GPS via list_case_request_locations'
);
select set_config('request.jwt.claim.sub', 'c7100000-0000-4000-8000-000000000002', true);
select is(
  (select sharing_status || '|' || location_status || '|' || latitude::text || '|' || longitude::text
    from public.list_case_request_locations(
      (select case_id from qralalay.case_request_credentials where idempotency_key = 'c7600000-0000-4000-8000-000000000004')
    ) where requester_number = 1),
  'unavailable|initial|14.6145|120.9712',
  'verified guardian retrieves active initial GPS via list_case_request_locations'
);
select set_config('request.jwt.claim.sub', 'c7100000-0000-4000-8000-000000000005', true);
select throws_ok(
  $test$select * from public.list_case_request_locations(
    (select case_id from qralalay.case_request_credentials where idempotency_key = 'c7600000-0000-4000-8000-000000000004')
  )$test$,
  '42501', 'Not authorized for this case',
  'unassigned responder is denied access to active initial GPS'
);
reset role;

-- Synthetic approved 90-day policy (test transaction rolls back cleanly).
update qralalay.location_retention_policy
set status = 'enabled',
    policy_version = 'test-90d-v1',
    retention_days = 90,
    policy_reference = 'TEST-SYNTHETIC-90D-20261207',
    adviser_approved_at = now(),
    controller_approved_at = now(),
    updated_at = now()
where singleton = true;

-- Requester 1 on Case 1: grants one_time_gps + external_address_lookup; grants historical consent LATER (after initial address saved),
-- starts live sharing, stops, renews live sharing, sends renewed update, then withdraws the request.
set local role service_role;
select public.record_public_location_consent_decision(
  repeat('a', 64), 'c7600000-0000-4000-8000-000000000001'::uuid, repeat('1', 64), repeat('2', 64),
  'c7700000-0000-4000-8000-000000000001'::uuid, 'one_time_gps', true, 'location-consent-v1'
);
select public.record_public_location_consent_decision(
  repeat('a', 64), 'c7600000-0000-4000-8000-000000000001'::uuid, repeat('1', 64), repeat('2', 64),
  'c7700000-0000-4000-8000-000000000002'::uuid, 'external_address_lookup', true, 'location-consent-v1'
);
select public.create_public_assistance_request_with_consent(
  repeat('a', 64), 'c7600000-0000-4000-8000-000000000001'::uuid, repeat('1', 64), repeat('2', 64),
  repeat('9', 64), 'Needs help', 14.6115, 120.9685, 12, 'Near Barangay Hall', now() - interval '2 minutes',
  'Juan Luna Street, Barangay 206, Tondo, Manila'
);

-- 3. External address lookup consent helper returns true for opted-in active session.
select is(
  public.has_public_external_address_lookup_consent(repeat('2', 64)),
  true,
  'external address lookup consent check returns true for opted-in active request'
);

-- Late historical consent copies initial_estimated_address into case_location_history_points.
select ok(
  public.record_public_location_history_consent(repeat('2', 64), 'test-90d-v1'),
  'late historical consent is accepted under enabled 90-day policy'
);
reset role;

-- 4. Verify initial_estimated_address was copied onto the historical initial point.
select is(
  (select estimated_address from qralalay.case_location_history_points
    where request_session_id = 'c7600000-0000-4000-8000-000000000001' and record_type = 'initial'),
  'Juan Luna Street, Barangay 206, Tondo, Manila',
  'late historical consent preserves the already-resolved initial estimated address'
);

-- 5. get_case_live_location_with_address returns initial estimated address and landmark immediately.
set local role authenticated;
select set_config('request.jwt.claim.sub', 'c7100000-0000-4000-8000-000000000001', true);
select is(
  (select estimated_address || '|' || coalesce(location_description, '')
    from public.get_case_live_location_with_address(
      (select case_id from qralalay.case_request_credentials where idempotency_key = 'c7600000-0000-4000-8000-000000000001')
    )),
  'Juan Luna Street, Barangay 206, Tondo, Manila|Near Barangay Hall',
  'get_case_live_location_with_address returns initial estimated address and landmark'
);
reset role;

-- Start live sharing, stop, renew, and send a renewed live update with address.
set local role service_role;
select public.record_public_location_share_consent(repeat('2', 64), 'c7700000-0000-4000-8000-000000000003'::uuid, 'live_location', true, 'location-consent-v1');
select public.start_public_location_share_with_consent(repeat('2', 64));
select public.stop_public_location_share(repeat('2', 64));
select ok(
  public.renew_public_location_share(repeat('1', 64), repeat('3', 64)),
  'live location sharing renewal succeeds after stop'
);
reset role;

-- 6. Renewal preserves historical consent & policy version AND external lookup consent remains valid on the new token.
select is(
  (select (history_consent_at is not null)::text || '|' || coalesce(history_policy_version, '')
    from qralalay.case_location_shares where idempotency_key = 'c7600000-0000-4000-8000-000000000001'),
  'true|test-90d-v1',
  'renew_public_location_share preserves historical retention consent and policy version'
);

set local role service_role;
select is(
  public.has_public_external_address_lookup_consent(repeat('3', 64)),
  true,
  'external address lookup consent remains valid after live-session token renewal'
);
select public.record_public_location_share_consent(repeat('3', 64), 'c7700000-0000-4000-8000-000000000004'::uuid, 'live_location', true, 'location-consent-v1');
select public.start_public_location_share_with_consent(repeat('3', 64));
select public.record_public_location_update(
  repeat('3', 64), 'c7800000-0000-4000-8000-000000000001'::uuid,
  14.6122, 120.9691, 10, now() - interval '5 seconds'
);
select public.record_public_location_address(
  repeat('3', 64), 'c7800000-0000-4000-8000-000000000001'::uuid,
  'Dagupan Street, Barangay 206, Tondo, Manila'
);

-- Add a second independent requester on Case 1 who declines historical consent.
select public.record_public_location_consent_decision(
  repeat('a', 64), 'c7600000-0000-4000-8000-000000000002'::uuid, repeat('4', 64), repeat('5', 64),
  'c7700000-0000-4000-8000-000000000005'::uuid, 'one_time_gps', true, 'location-consent-v1'
);
select public.record_public_location_consent_decision(
  repeat('a', 64), 'c7600000-0000-4000-8000-000000000002'::uuid, repeat('4', 64), repeat('5', 64),
  'c7700000-0000-4000-8000-000000000006'::uuid, 'historical_retention', false, 'test-90d-v1'
);
select public.create_public_assistance_request_with_consent(
  repeat('a', 64), 'c7600000-0000-4000-8000-000000000002'::uuid, repeat('4', 64), repeat('5', 64),
  repeat('8', 64), 'Second report', 14.6130, 120.9700, 15, 'Corner store', now() - interval '1 minute', null
);

-- Check live-sharing renewal does NOT duplicate the initial row in list_case_location_history_with_addresses,
-- and verify assigned responder + guardian + official can all retrieve the withdrawn case's 90-day history.
set local role authenticated;
select set_config('request.jwt.claim.sub', 'c7100000-0000-4000-8000-000000000001', true);
select is(
  (select count(*)::integer from public.list_case_location_history_with_addresses(
      (select case_id from qralalay.case_request_credentials where idempotency_key = 'c7600000-0000-4000-8000-000000000001')
    ) where requester_number = 1 and record_type = 'initial'),
  1,
  'renewing live sharing does not duplicate the initial point in list_case_location_history_with_addresses'
);
select public.assign_responder(
  (select case_id from qralalay.case_request_credentials where idempotency_key = 'c7600000-0000-4000-8000-000000000001'),
  'c7300000-0000-4000-8000-000000000004', 1
);
reset role;

-- Withdraw Requester 1; Case 1 remains active for Requester 2, while Requester 1's consented 90-day history & addresses survive!
set local role service_role;
select ok(
  public.cancel_public_assistance_request(repeat('1', 64)),
  'requester 1 withdrawal succeeds'
);
reset role;

-- Authorized guardian, assigned responder, and official retrieve BOTH initial and renewed live addresses for withdrawn requester 1,
-- requester 2 has zero historical rows because they declined, and foreign official is denied.
set local role authenticated;
select set_config('request.jwt.claim.sub', 'c7100000-0000-4000-8000-000000000002', true);
select is(
  (select string_agg(record_type || ':' || coalesce(estimated_address, ''), ' || ' order by server_received_at, sequence)
    from public.list_case_location_history_with_addresses(
      (select case_id from qralalay.case_request_credentials where idempotency_key = 'c7600000-0000-4000-8000-000000000001')
    ) where requester_number = 1),
  'initial:Juan Luna Street, Barangay 206, Tondo, Manila || live_update:Dagupan Street, Barangay 206, Tondo, Manila',
  'verified guardian retrieves both initial and renewed live readable addresses for withdrawn requester under 90-day policy'
);
select set_config('request.jwt.claim.sub', 'c7100000-0000-4000-8000-000000000004', true);
select is(
  (select string_agg(record_type || ':' || coalesce(estimated_address, ''), ' || ' order by server_received_at, sequence)
    from public.list_case_location_history_with_addresses(
      (select case_id from qralalay.case_request_credentials where idempotency_key = 'c7600000-0000-4000-8000-000000000001')
    ) where requester_number = 1),
  'initial:Juan Luna Street, Barangay 206, Tondo, Manila || live_update:Dagupan Street, Barangay 206, Tondo, Manila',
  'assigned responder retrieves both initial and renewed live readable addresses for withdrawn requester under 90-day policy'
);
select is(
  (select count(*)::integer from public.list_resident_case_history('c7400000-0000-4000-8000-000000000001')),
  1,
  'assigned responder sees the case in recipient assistance history'
);
select set_config('request.jwt.claim.sub', 'c7100000-0000-4000-8000-000000000001', true);
select is(
  (select count(*)::integer from public.list_resident_case_history('c7400000-0000-4000-8000-000000000001')),
  1,
  'official sees the case in recipient assistance history'
);
select set_config('request.jwt.claim.sub', 'c7100000-0000-4000-8000-000000000002', true);
select is(
  (select history_status from public.list_case_location_history_status(
      (select case_id from qralalay.case_request_credentials where idempotency_key = 'c7600000-0000-4000-8000-000000000001')
    ) where requester_number = 1),
  'history_available',
  'withdrawn requester reports history_available status'
);
select set_config('request.jwt.claim.sub', 'c7100000-0000-4000-8000-000000000003', true);
select throws_ok(
  $test$select * from public.list_case_location_history_with_addresses(
    (select case_id from qralalay.case_request_credentials where idempotency_key = 'c7600000-0000-4000-8000-000000000001')
  )$test$,
  '42501', 'Not authorized for this case',
  'foreign barangay official is denied access to withdrawn case location history'
);
reset role;

-- 10. Declined requester 2 has zero rows in case_location_history_points while their temporary initial point was unaffected by requester 1 withdrawal.
select is(
  (select count(*)::integer from qralalay.case_location_history_points where request_session_id = 'c7600000-0000-4000-8000-000000000002'),
  0,
  'declining historical consent records zero historical points'
);

-- 11. Simulating 90-day expiry removes expired historical rows on cleanup.
update qralalay.case_location_history_points
  set retention_expires_at = now() - interval '1 minute'
  where request_session_id = 'c7600000-0000-4000-8000-000000000001';
set local role service_role;
select public.cleanup_expired_location_shares(500);
reset role;
select is(
  (select count(*)::integer from qralalay.case_location_history_points where request_session_id = 'c7600000-0000-4000-8000-000000000001'),
  0,
  '90-day expiry cleanup removes expired historical location points'
);

-- 12. Case 2: initial location ONLY (no live sharing) with historical consent survives withdrawal and separate history-consent withdrawal erases it.
set local role service_role;
select public.record_public_location_consent_decision(
  repeat('b', 64), 'c7600000-0000-4000-8000-000000000003'::uuid, repeat('6', 64), repeat('7', 64),
  'c7700000-0000-4000-8000-000000000007'::uuid, 'one_time_gps', true, 'location-consent-v1'
);
select public.record_public_location_consent_decision(
  repeat('b', 64), 'c7600000-0000-4000-8000-000000000003'::uuid, repeat('6', 64), repeat('7', 64),
  'c7700000-0000-4000-8000-000000000008'::uuid, 'historical_retention', true, 'test-90d-v1'
);
select public.create_public_assistance_request_with_consent(
  repeat('b', 64), 'c7600000-0000-4000-8000-000000000003'::uuid, repeat('6', 64), repeat('7', 64),
  repeat('7', 64), 'Initial only', 14.6118, 120.9688, 9, 'Beside pharmacy', now() - interval '1 minute',
  'Barangay 206, Tondo, Manila'
);
select public.cancel_public_assistance_request(repeat('6', 64));
reset role;
select is(
  (select count(*)::integer from qralalay.case_location_history_points
    where request_session_id = 'c7600000-0000-4000-8000-000000000003'
      and record_type = 'initial'
      and estimated_address = 'Barangay 206, Tondo, Manila'),
  1,
  'initial location with historical consent survives withdrawal even when live sharing was never started'
);

set local role service_role;
select public.withdraw_public_location_history_consent(repeat('7', 64));
reset role;
select is(
  (select count(*)::integer from qralalay.case_location_history_points
    where request_session_id = 'c7600000-0000-4000-8000-000000000003'),
  0,
  'separate historical consent withdrawal erases retained points after request withdrawal'
);

select * from finish();
rollback;
