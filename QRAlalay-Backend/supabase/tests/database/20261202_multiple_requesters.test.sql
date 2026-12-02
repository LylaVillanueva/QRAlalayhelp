BEGIN;
SELECT plan(39);

-- Fictional fixtures only. The entire test rolls back.
INSERT INTO auth.users(id,email,email_confirmed_at)
VALUES ('e1100000-0000-4000-8000-000000000001','multi-request@example.test',now());
INSERT INTO qralalay.barangays(id,name,is_active)
VALUES ('e2200000-0000-4000-8000-000000000001','Synthetic Multiple Request Barangay',true);
INSERT INTO qralalay.profiles(id,auth_user_id,barangay_id,full_name,role,is_active)
VALUES ('e3300000-0000-4000-8000-000000000001','e1100000-0000-4000-8000-000000000001',
  'e2200000-0000-4000-8000-000000000001','Synthetic Test Official','official',true);
INSERT INTO qralalay.residents(id,barangay_id,full_name,created_by,registration_status)
VALUES ('e4400000-0000-4000-8000-000000000001','e2200000-0000-4000-8000-000000000001',
  '[SYNTHETIC] Shared Request Resident','e3300000-0000-4000-8000-000000000001','active');
INSERT INTO qralalay.qr_cards(id,barangay_id,resident_id,token_hash,issued_by)
VALUES ('e5500000-0000-4000-8000-000000000001','e2200000-0000-4000-8000-000000000001',
  'e4400000-0000-4000-8000-000000000001',repeat('a',64),'e3300000-0000-4000-8000-000000000001');

SET LOCAL ROLE service_role;
SELECT is((public.get_public_qr_view(repeat('a',64))->>'active'),'true',
  'scanning an active QR card returns its public view');
SELECT is((SELECT count(*)::integer FROM qralalay.assistance_cases
  WHERE resident_id='e4400000-0000-4000-8000-000000000001'),0,
  'scanning alone creates no assistance request');
SELECT ok(NOT (public.get_public_qr_view(repeat('a',64)) ? 'latitude')
  AND NOT (public.get_public_qr_view(repeat('a',64)) ? 'longitude'),
  'scanning alone returns or collects no location coordinates');

SELECT is((SELECT case_status FROM public.create_public_assistance_request(
  repeat('a',64),'e6600000-0000-4000-8000-000000000001',repeat('b',64),repeat('e',64),repeat('1',64),
  '[SYNTHETIC] Bystander 1',14.6001,120.9701,11,'SIMULATED LOCATION 1')),
  'new','the first explicit request creates one new case');
SELECT is((SELECT joined_existing FROM public.create_public_assistance_request(
  repeat('a',64),'e6600000-0000-4000-8000-000000000001',repeat('b',64),repeat('e',64),repeat('1',64),
  '[SYNTHETIC] Bystander 1',14.6001,120.9701,11,'SIMULATED LOCATION 1')),
  false,'retrying the same request session returns its original result');
RESET ROLE;
SELECT is((SELECT count(*)::integer FROM qralalay.case_request_credentials
  WHERE case_id=(SELECT id FROM qralalay.assistance_cases WHERE resident_id='e4400000-0000-4000-8000-000000000001')),
  1,'the idempotent retry does not create a duplicate requester');

SET LOCAL ROLE service_role;
SELECT is((SELECT joined_existing FROM public.create_public_assistance_request(
  repeat('a',64),'e6600000-0000-4000-8000-000000000002',repeat('c',64),repeat('f',64),repeat('2',64),
  '[SYNTHETIC] Bystander 2',NULL,NULL,NULL,NULL)),
  true,'the second explicit request joins the existing active case');
SELECT is((SELECT case_status FROM public.create_public_assistance_request(
  repeat('a',64),'e6600000-0000-4000-8000-000000000002',repeat('c',64),repeat('f',64),repeat('2',64),
  '[SYNTHETIC] Bystander 2',NULL,NULL,NULL,NULL)),
  'new','the second request does not escalate the case');
RESET ROLE;
SELECT is((SELECT count(*)::integer FROM qralalay.assistance_cases
  WHERE resident_id='e4400000-0000-4000-8000-000000000001'),1,
  'request joining deduplicates to one incident');
SELECT is((SELECT count(*)::integer FROM qralalay.case_request_credentials
  WHERE case_id=(SELECT id FROM qralalay.assistance_cases WHERE resident_id='e4400000-0000-4000-8000-000000000001')),
  2,'the second requester retains a separate ownership credential');

SET LOCAL ROLE service_role;
SELECT is((SELECT joined_existing FROM public.create_public_assistance_request(
  repeat('a',64),'e6600000-0000-4000-8000-000000000003',repeat('d',64),repeat('0',64),repeat('3',64),
  '[SYNTHETIC] Bystander 3',NULL,NULL,NULL,NULL)),
  true,'the third explicit request joins the same active case');
SELECT is((SELECT case_status FROM public.create_public_assistance_request(
  repeat('a',64),'e6600000-0000-4000-8000-000000000003',repeat('d',64),repeat('0',64),repeat('3',64),
  '[SYNTHETIC] Bystander 3',NULL,NULL,NULL,NULL)),
  'new','three independent requests do not increase incident urgency automatically');
RESET ROLE;
SELECT is((SELECT count(*)::integer FROM qralalay.assistance_cases
  WHERE resident_id='e4400000-0000-4000-8000-000000000001'),1,
  'all three requests remain associated with one incident');
SELECT is((SELECT count(*)::integer FROM qralalay.case_request_credentials
  WHERE case_id=(SELECT id FROM qralalay.assistance_cases WHERE resident_id='e4400000-0000-4000-8000-000000000001')),
  3,'all three bystanders retain separate ownership credentials');
SET LOCAL ROLE service_role;
SELECT throws_ok($test$SELECT * FROM public.create_public_assistance_request(
  repeat('a',64),'e6600000-0000-4000-8000-000000000001',repeat('b',64),repeat('e',64),repeat('9',64),
  '[SYNTHETIC] altered retry',14.6001,120.9701,11,'SIMULATED LOCATION 1')$test$,
  '22023','Idempotency key was used for another request',
  'a retry cannot reuse one request session with changed payload');
RESET ROLE;
SELECT ok((SELECT latitude=14.6001 AND longitude=120.9701 FROM qralalay.assistance_cases
  WHERE resident_id='e4400000-0000-4000-8000-000000000001'),
  'later request submission does not overwrite the first scan location');
SELECT is((SELECT count(*)::integer FROM qralalay.case_events
  WHERE case_id=(SELECT id FROM qralalay.assistance_cases WHERE resident_id='e4400000-0000-4000-8000-000000000001')
    AND event_type='repeat_public_request' AND previous_status='new' AND new_status='new'
    AND reason LIKE '%urgency is unchanged%'),
  2,'additional requests remain recorded for official review without changing status');
SELECT is((SELECT count(*)::integer FROM qralalay.case_location_shares
  WHERE case_id=(SELECT id FROM qralalay.assistance_cases WHERE resident_id='e4400000-0000-4000-8000-000000000001')
    AND idempotency_key IN ('e6600000-0000-4000-8000-000000000001','e6600000-0000-4000-8000-000000000002','e6600000-0000-4000-8000-000000000003')
    AND location_token_hash IN (repeat('e',64),repeat('f',64),repeat('0',64))),
  3,'each bystander has an independent location-sharing session');
RESET ROLE;

SET LOCAL ROLE service_role;
SELECT ok(public.start_public_location_share(repeat('e',64)),'first bystander can start sharing');
SELECT ok(public.update_public_location_share(repeat('e',64),14.6001,120.9701,11),'first bystander location is saved');
SELECT ok(public.start_public_location_share(repeat('f',64)),'second bystander can start sharing');
SELECT ok(public.update_public_location_share(repeat('f',64),14.6101,120.9801,15),'second bystander location is saved');
SELECT ok(public.start_public_location_share(repeat('0',64)),'third bystander can start sharing');
SELECT ok(public.update_public_location_share(repeat('0',64),14.6201,120.9901,20),'third bystander location is saved');
RESET ROLE;

SELECT ok(
  EXISTS(SELECT 1 FROM qralalay.case_location_shares WHERE idempotency_key='e6600000-0000-4000-8000-000000000001' AND latitude=14.6001 AND longitude=120.9701 AND accuracy_meters=11 AND stopped_at IS NULL)
  AND EXISTS(SELECT 1 FROM qralalay.case_location_shares WHERE idempotency_key='e6600000-0000-4000-8000-000000000002' AND latitude=14.6101 AND longitude=120.9801 AND accuracy_meters=15 AND stopped_at IS NULL)
  AND EXISTS(SELECT 1 FROM qralalay.case_location_shares WHERE idempotency_key='e6600000-0000-4000-8000-000000000003' AND latitude=14.6201 AND longitude=120.9901 AND accuracy_meters=20 AND stopped_at IS NULL),
  'the three simulated locations and accuracies remain independent');

SET LOCAL ROLE service_role;
SELECT ok(public.stop_public_location_share(repeat('e',64)),'first bystander can stop only their sharing session');
RESET ROLE;
SELECT ok((SELECT stopped_at IS NOT NULL AND latitude IS NULL AND longitude IS NULL AND accuracy_meters IS NULL
  FROM qralalay.case_location_shares WHERE idempotency_key='e6600000-0000-4000-8000-000000000001'),
  'stopping the first session clears only its precise coordinates');
SELECT is((SELECT count(*)::integer FROM qralalay.case_location_shares
  WHERE case_id=(SELECT id FROM qralalay.assistance_cases WHERE resident_id='e4400000-0000-4000-8000-000000000001')
    AND idempotency_key IN ('e6600000-0000-4000-8000-000000000002','e6600000-0000-4000-8000-000000000003')
    AND stopped_at IS NULL AND latitude IS NOT NULL AND longitude IS NOT NULL),
  2,'stopping one session preserves the other two live locations');
SELECT is((SELECT count(*)::integer FROM qralalay.case_request_credentials
  WHERE case_id=(SELECT id FROM qralalay.assistance_cases WHERE resident_id='e4400000-0000-4000-8000-000000000001')
    AND cancelled_at IS NULL),3,'stopping location sharing does not cancel the assistance request');

SET LOCAL ROLE service_role;
SELECT ok(public.cancel_public_assistance_request(repeat('c',64)),'second bystander can cancel their own request');
RESET ROLE;
SELECT is((SELECT status||'|'||(SELECT count(*)::integer FROM qralalay.case_request_credentials r WHERE r.case_id=c.id AND r.cancelled_at IS NULL)
  FROM qralalay.assistance_cases c WHERE c.resident_id='e4400000-0000-4000-8000-000000000001'),
  'new|2','partial cancellation keeps the case active while another request remains');
SELECT ok((SELECT stopped_at IS NOT NULL AND latitude IS NULL AND longitude IS NULL
  FROM qralalay.case_location_shares WHERE idempotency_key='e6600000-0000-4000-8000-000000000002')
  AND (SELECT stopped_at IS NULL AND latitude IS NOT NULL AND longitude IS NOT NULL
  FROM qralalay.case_location_shares WHERE idempotency_key='e6600000-0000-4000-8000-000000000003'),
  'partial cancellation stops only the cancelled requester location');

SET LOCAL ROLE service_role;
SELECT ok(public.cancel_public_assistance_request(repeat('b',64)),'first bystander can cancel independently');
RESET ROLE;
SELECT is((SELECT status||'|'||(SELECT count(*)::integer FROM qralalay.case_request_credentials r WHERE r.case_id=c.id AND r.cancelled_at IS NULL)
  FROM qralalay.assistance_cases c WHERE c.resident_id='e4400000-0000-4000-8000-000000000001'),
  'new|1','the incident stays open while the third request remains active');

SET LOCAL ROLE service_role;
SELECT ok(public.cancel_public_assistance_request(repeat('d',64)),'the final bystander can cancel their request');
RESET ROLE;
SELECT is((SELECT status||'|'||outcome FROM qralalay.assistance_cases
  WHERE resident_id='e4400000-0000-4000-8000-000000000001'),
  'closed|cancelled','the final eligible cancellation uses the existing safe closure outcome');
SELECT is((SELECT count(*)::integer FROM qralalay.case_location_shares
  WHERE case_id=(SELECT id FROM qralalay.assistance_cases WHERE resident_id='e4400000-0000-4000-8000-000000000001')
    AND (stopped_at IS NULL OR latitude IS NOT NULL OR longitude IS NOT NULL OR accuracy_meters IS NOT NULL)),
  0,'final cancellation stops and clears every remaining precise location');
SELECT is((SELECT count(*)::integer FROM qralalay.case_events
  WHERE case_id=(SELECT id FROM qralalay.assistance_cases WHERE resident_id='e4400000-0000-4000-8000-000000000001')
    AND event_type IN ('public_requester_withdrew','public_requesters_cancelled')),
  3,'all three independent withdrawals remain in case history');
SELECT is((SELECT count(*)::integer FROM qralalay.audit_logs
  WHERE target_id=(SELECT id FROM qralalay.assistance_cases WHERE resident_id='e4400000-0000-4000-8000-000000000001')
    AND action='public_assistance.requester_withdrew'),
  3,'each withdrawal is audited once');

SELECT * FROM finish();
ROLLBACK;
