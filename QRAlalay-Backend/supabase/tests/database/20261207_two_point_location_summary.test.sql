begin;
select plan(18);

-- 1. Production policy remains disabled by default; schema enforces two-point partial unique indexes.
select ok(
  exists (
    select 1 from pg_catalog.pg_indexes
    where schemaname = 'qralalay'
      and tablename = 'case_location_history_points'
      and indexname = 'case_location_history_one_initial_per_requester_idx'
  )
  and exists (
    select 1 from pg_catalog.pg_indexes
    where schemaname = 'qralalay'
      and tablename = 'case_location_history_points'
      and indexname = 'case_location_history_one_final_per_requester_idx'
  ),
  'two-point Location Summary partial unique indexes exist on qralalay.case_location_history_points'
);

insert into auth.users(id, email, email_confirmed_at) values
  ('d7100000-0000-4000-8000-000000000001', 'summary-official@example.test', now()),
  ('d7100000-0000-4000-8000-000000000002', 'summary-guardian@example.test', now()),
  ('d7100000-0000-4000-8000-000000000003', 'summary-responder@example.test', now()),
  ('d7100000-0000-4000-8000-000000000004', 'summary-foreign@example.test', now());
insert into qralalay.barangays(id, name, is_active) values
  ('d7200000-0000-4000-8000-000000000001', 'Barangay 206 Summary Test', true),
  ('d7200000-0000-4000-8000-000000000002', 'Foreign Summary Test', true);
insert into qralalay.profiles(id, auth_user_id, barangay_id, full_name, role, is_active) values
  ('d7300000-0000-4000-8000-000000000001', 'd7100000-0000-4000-8000-000000000001', 'd7200000-0000-4000-8000-000000000001', 'Summary Official', 'official', true),
  ('d7300000-0000-4000-8000-000000000002', 'd7100000-0000-4000-8000-000000000002', 'd7200000-0000-4000-8000-000000000001', 'Summary Guardian', 'guardian', true),
  ('d7300000-0000-4000-8000-000000000003', 'd7100000-0000-4000-8000-000000000003', 'd7200000-0000-4000-8000-000000000001', 'Summary Responder', 'responder', true),
  ('d7300000-0000-4000-8000-000000000004', 'd7100000-0000-4000-8000-000000000004', 'd7200000-0000-4000-8000-000000000002', 'Foreign Official', 'official', true);
insert into qralalay.residents(id, barangay_id, full_name, created_by, registration_status) values
  ('d7400000-0000-4000-8000-000000000001', 'd7200000-0000-4000-8000-000000000001', 'Synthetic Summary Recipient 1', 'd7300000-0000-4000-8000-000000000001', 'active'),
  ('d7400000-0000-4000-8000-000000000002', 'd7200000-0000-4000-8000-000000000001', 'Synthetic Summary Recipient 2', 'd7300000-0000-4000-8000-000000000001', 'active');
insert into qralalay.guardian_links(barangay_id, resident_id, guardian_id, relationship, status, verified_by, verified_at) values
  ('d7200000-0000-4000-8000-000000000001', 'd7400000-0000-4000-8000-000000000001', 'd7300000-0000-4000-8000-000000000002', 'Child', 'verified', 'd7300000-0000-4000-8000-000000000001', now()),
  ('d7200000-0000-4000-8000-000000000001', 'd7400000-0000-4000-8000-000000000002', 'd7300000-0000-4000-8000-000000000002', 'Child', 'verified', 'd7300000-0000-4000-8000-000000000001', now());
insert into qralalay.qr_cards(id, barangay_id, resident_id, token_hash, issued_by) values
  ('d7500000-0000-4000-8000-000000000001', 'd7200000-0000-4000-8000-000000000001', 'd7400000-0000-4000-8000-000000000001', repeat('a', 64), 'd7300000-0000-4000-8000-000000000001'),
  ('d7500000-0000-4000-8000-000000000002', 'd7200000-0000-4000-8000-000000000001', 'd7400000-0000-4000-8000-000000000002', repeat('b', 64), 'd7300000-0000-4000-8000-000000000001');

-- Enable synthetic 90-day policy inside this rolled-back test transaction.
update qralalay.location_retention_policy
set status = 'enabled',
    policy_version = 'test-summary-90d-v1',
    retention_days = 90,
    policy_reference = 'TEST-SUMMARY-90D-20261207',
    adviser_approved_at = now(),
    controller_approved_at = now(),
    updated_at = now()
where singleton = true;

-- Case 1: Requester 1 submits initial GPS + consents to 90-day Location Summary,
-- sends 3 successive live updates, stops live sharing, renews live sharing,
-- sends 2 more live updates, stops, and withdraws.
set local role service_role;
select public.record_public_location_consent_decision(
  repeat('a', 64), 'd7600000-0000-4000-8000-000000000001'::uuid, repeat('1', 64), repeat('2', 64),
  'd7700000-0000-4000-8000-000000000001'::uuid, 'one_time_gps', true, 'location-consent-v1'
);
select public.record_public_location_consent_decision(
  repeat('a', 64), 'd7600000-0000-4000-8000-000000000001'::uuid, repeat('1', 64), repeat('2', 64),
  'd7700000-0000-4000-8000-000000000002'::uuid, 'historical_retention', true, 'test-summary-90d-v1'
);
select public.create_public_assistance_request_with_consent(
  repeat('a', 64), 'd7600000-0000-4000-8000-000000000001'::uuid, repeat('1', 64), repeat('2', 64),
  repeat('9', 64), 'Multi-update test', 14.6101, 120.9681, 12, 'Initial gate', now() - interval '10 minutes',
  'Initial Street, Barangay 206, Tondo, Manila'
);
select public.record_public_location_share_consent(repeat('2', 64), 'd7700000-0000-4000-8000-000000000003'::uuid, 'live_location', true, 'location-consent-v1');
select public.start_public_location_share_with_consent(repeat('2', 64));

-- Live update 1 (intermediate)
select public.record_public_location_update(
  repeat('2', 64), 'd7800000-0000-4000-8000-000000000001'::uuid,
  14.6111, 120.9691, 10, now() - interval '8 minutes'
);
select public.record_public_location_address(
  repeat('2', 64), 'd7800000-0000-4000-8000-000000000001'::uuid,
  'Intermediate Street 1, Tondo, Manila'
);
reset role;

update qralalay.case_location_update_receipts set accepted_at = clock_timestamp() - interval '20 seconds'
where update_id = 'd7800000-0000-4000-8000-000000000001';

-- Live update 2 (intermediate)
set local role service_role;
select public.record_public_location_update(
  repeat('2', 64), 'd7800000-0000-4000-8000-000000000002'::uuid,
  14.6122, 120.9702, 9, now() - interval '6 minutes'
);
select public.record_public_location_address(
  repeat('2', 64), 'd7800000-0000-4000-8000-000000000002'::uuid,
  'Intermediate Street 2, Tondo, Manila'
);
reset role;

update qralalay.case_location_update_receipts set accepted_at = clock_timestamp() - interval '20 seconds'
where update_id = 'd7800000-0000-4000-8000-000000000002';

-- Live update 3 (session 1 final)
set local role service_role;
select public.record_public_location_update(
  repeat('2', 64), 'd7800000-0000-4000-8000-000000000003'::uuid,
  14.6133, 120.9713, 8, now() - interval '4 minutes'
);
-- 2. Delayed address write for overwritten intermediate update 1 must NOT overwrite update 3.
select is(
  public.record_public_location_address(
    repeat('2', 64), 'd7800000-0000-4000-8000-000000000001'::uuid,
    'Stale Delayed Address Must Fail'
  ),
  false,
  'delayed address write for an overwritten intermediate update is rejected'
);
select ok(
  public.record_public_location_address(
    repeat('2', 64), 'd7800000-0000-4000-8000-000000000003'::uuid,
    'Session 1 Final Street, Barangay 206, Tondo, Manila'
  ),
  'address write for current latest live update succeeds'
);
reset role;

-- 3-5. After 3 live updates, strictly 2 rows exist (initial untouched + update 3 only; updates 1 & 2 NOT retained).
select is(
  (select count(*)::integer from qralalay.case_location_history_points
    where request_session_id = 'd7600000-0000-4000-8000-000000000001'),
  2,
  'after 3 live updates only 2 summary rows are retained (no intermediate accumulation)'
);
select is(
  (select latitude::text || ',' || longitude::text || '|' || coalesce(estimated_address, '')
    from qralalay.case_location_history_points
    where request_session_id = 'd7600000-0000-4000-8000-000000000001' and record_type = 'initial'),
  '14.6101,120.9681|Initial Street, Barangay 206, Tondo, Manila',
  'initial reported location and address remain untouched after multiple live updates'
);
select is(
  (select update_id::text || '|' || latitude::text || ',' || longitude::text || '|' || coalesce(estimated_address, '')
    from qralalay.case_location_history_points
    where request_session_id = 'd7600000-0000-4000-8000-000000000001' and record_type <> 'initial'),
  'd7800000-0000-4000-8000-000000000003|14.6133,120.9713|Session 1 Final Street, Barangay 206, Tondo, Manila',
  'last shared slot holds only the latest live update and its paired address'
);

-- Stop live sharing, renew into session 2, send 2 more updates, and stop again.
set local role service_role;
select public.stop_public_location_share(repeat('2', 64));
select ok(
  public.renew_public_location_share(repeat('1', 64), repeat('3', 64)),
  'live sharing renewal succeeds after stop'
);
select public.record_public_location_share_consent(repeat('3', 64), 'd7700000-0000-4000-8000-000000000004'::uuid, 'live_location', true, 'location-consent-v1');
select public.start_public_location_share_with_consent(repeat('3', 64));
select public.record_public_location_update(
  repeat('3', 64), 'd7800000-0000-4000-8000-000000000004'::uuid,
  14.6144, 120.9724, 11, now() - interval '2 minutes'
);
reset role;

update qralalay.case_location_update_receipts set accepted_at = clock_timestamp() - interval '20 seconds'
where update_id = 'd7800000-0000-4000-8000-000000000004';

set local role service_role;
select public.record_public_location_update(
  repeat('3', 64), 'd7800000-0000-4000-8000-000000000005'::uuid,
  14.6155, 120.9735, 7, now() - interval '30 seconds'
);
select public.record_public_location_address(
  repeat('3', 64), 'd7800000-0000-4000-8000-000000000005'::uuid,
  'Session 2 Final Street, Barangay 206, Tondo, Manila'
);
select public.stop_public_location_share(repeat('3', 64));
reset role;

-- 6-8. Across two live-sharing sessions and 5 live updates, STILL strictly 2 rows (initial + session 2 final).
select is(
  (select count(*)::integer from qralalay.case_location_history_points
    where request_session_id = 'd7600000-0000-4000-8000-000000000001'),
  2,
  'stopping, renewing, and sending additional updates still retains at most 2 rows per requester'
);
select is(
  (select update_id::text || '|' || coalesce(estimated_address, '')
    from qralalay.case_location_history_points
    where request_session_id = 'd7600000-0000-4000-8000-000000000001' and record_type <> 'initial'),
  'd7800000-0000-4000-8000-000000000005|Session 2 Final Street, Barangay 206, Tondo, Manila',
  'renewed live sharing updates the single final-point candidate and clears prior session intermediate rows'
);
select is(
  (select count(*)::integer from qralalay.case_location_history_points
    where request_session_id = 'd7600000-0000-4000-8000-000000000001'
      and update_id in (
        'd7800000-0000-4000-8000-000000000001'::uuid,
        'd7800000-0000-4000-8000-000000000002'::uuid,
        'd7800000-0000-4000-8000-000000000003'::uuid,
        'd7800000-0000-4000-8000-000000000004'::uuid
      )),
  0,
  'zero intermediate GPS updates remain stored anywhere in case_location_history_points'
);

-- Withdraw Requester 1; verify authorized official & guardian retrieve exactly 2 points, foreign official denied.
select set_config(
  'qralalay.summary_case_1',
  (select case_id::text from qralalay.case_request_credentials where idempotency_key = 'd7600000-0000-4000-8000-000000000001'),
  true
);
set local role service_role;
select ok(public.cancel_public_assistance_request(repeat('1', 64)), 'requester 1 withdrawal succeeds');
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub', 'd7100000-0000-4000-8000-000000000001', true);
select is(
  (select count(*)::integer from public.list_case_location_history_with_addresses(current_setting('qralalay.summary_case_1')::uuid)),
  2,
  'authorized official retrieves exactly 2 summary points after withdrawal'
);
select set_config('request.jwt.claim.sub', 'd7100000-0000-4000-8000-000000000002', true);
select is(
  (select string_agg(record_type || ':' || coalesce(estimated_address, ''), ' || ' order by server_received_at, sequence)
    from public.list_case_location_history_with_addresses(current_setting('qralalay.summary_case_1')::uuid)),
  'initial:Initial Street, Barangay 206, Tondo, Manila || live_update:Session 2 Final Street, Barangay 206, Tondo, Manila',
  'verified guardian retrieves exact initial and final addresses after withdrawal'
);
select set_config('request.jwt.claim.sub', 'd7100000-0000-4000-8000-000000000004', true);
select throws_ok(
  $test$select * from public.list_case_location_history_with_addresses(current_setting('qralalay.summary_case_1')::uuid)$test$,
  '42501', 'Not authorized for this case',
  'foreign official is denied access to Location Summary'
);
reset role;

-- Case 2: No live sharing -> strictly 1 point retained (initial only), survives official case closure, receipts cleared on close.
set local role service_role;
select public.record_public_location_consent_decision(
  repeat('b', 64), 'd7600000-0000-4000-8000-000000000002'::uuid, repeat('4', 64), repeat('5', 64),
  'd7700000-0000-4000-8000-000000000005'::uuid, 'one_time_gps', true, 'location-consent-v1'
);
select public.record_public_location_consent_decision(
  repeat('b', 64), 'd7600000-0000-4000-8000-000000000002'::uuid, repeat('4', 64), repeat('5', 64),
  'd7700000-0000-4000-8000-000000000006'::uuid, 'historical_retention', true, 'test-summary-90d-v1'
);
select public.create_public_assistance_request_with_consent(
  repeat('b', 64), 'd7600000-0000-4000-8000-000000000002'::uuid, repeat('4', 64), repeat('5', 64),
  repeat('8', 64), 'Initial only case', 14.6166, 120.9746, 10, 'Near chapel', now() - interval '1 minute',
  'Chapel Road, Barangay 206, Tondo, Manila'
);
reset role;

select set_config(
  'qralalay.summary_case_2',
  (select case_id::text from qralalay.case_request_credentials where idempotency_key = 'd7600000-0000-4000-8000-000000000002'),
  true
);

-- Simulate official closure of Case 2 (closing clears temporary coordinates/receipts and preserves the single initial summary row).
update qralalay.assistance_cases
set status = 'closed',
    outcome = 'assisted_independently',
    closed_by = 'd7300000-0000-4000-8000-000000000001',
    closed_at = now(),
    closure_reason = '[SYNTHETIC] two-point summary closure test'
where id = current_setting('qralalay.summary_case_2')::uuid;

select is(
  (select count(*)::integer from qralalay.case_location_history_points
    where request_session_id = 'd7600000-0000-4000-8000-000000000002'),
  1,
  'no live sharing retains strictly 1 point (initial only, no fabricated last shared location) after case closure'
);
select is(
  (select count(*)::integer from qralalay.case_location_update_receipts
    where case_id = current_setting('qralalay.summary_case_2')::uuid),
  0,
  'case closure clears short-lived update receipts'
);

-- Separate history consent withdrawal erases Case 1 summary immediately; 90-day expiry erases Case 2 summary.
set local role service_role;
select public.withdraw_public_location_history_consent(repeat('3', 64));
reset role;
select is(
  (select count(*)::integer from qralalay.case_location_history_points
    where request_session_id = 'd7600000-0000-4000-8000-000000000001'),
  0,
  'separate summary consent withdrawal erases retained points'
);

update qralalay.case_location_history_points
set retention_expires_at = now() - interval '1 second'
where request_session_id = 'd7600000-0000-4000-8000-000000000002';
set local role service_role;
select public.cleanup_expired_location_shares(500);
reset role;
select is(
  (select count(*)::integer from qralalay.case_location_history_points
    where request_session_id = 'd7600000-0000-4000-8000-000000000002'),
  0,
  'simulated 90-day expiry removes retained Location Summary points'
);

select * from finish();
rollback;
