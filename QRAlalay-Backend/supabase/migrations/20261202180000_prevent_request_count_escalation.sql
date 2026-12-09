-- Additional public requesters join the active case, but request count alone
-- is not evidence of increased severity and must not escalate the case.
BEGIN;

CREATE OR REPLACE FUNCTION public.create_public_assistance_request(
  p_token_hash text,
  p_idempotency_key uuid,
  p_request_token_hash text,
  p_location_token_hash text,
  p_payload_hash text,
  p_public_note text DEFAULT NULL,
  p_latitude double precision DEFAULT NULL,
  p_longitude double precision DEFAULT NULL,
  p_accuracy_meters double precision DEFAULT NULL,
  p_location_description text DEFAULT NULL
)
RETURNS TABLE(case_id uuid, case_status text, joined_existing boolean, cancellable_until timestamptz)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_existing qralalay.case_request_credentials%rowtype;
  v_card qralalay.qr_cards%rowtype;
  v_resident qralalay.residents%rowtype;
  v_case qralalay.assistance_cases%rowtype;
  v_joined boolean := false;
  v_cancel_until timestamptz;
  v_previous_status text;
BEGIN
  IF p_token_hash IS NULL OR p_request_token_hash IS NULL OR p_location_token_hash IS NULL OR p_payload_hash IS NULL
     OR p_token_hash !~ '^[0-9a-f]{64}$' OR p_request_token_hash !~ '^[0-9a-f]{64}$'
     OR p_location_token_hash !~ '^[0-9a-f]{64}$'
     OR p_payload_hash !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION USING errcode = '22023', message = 'Invalid request credential';
  END IF;
  IF p_idempotency_key IS NULL OR length(coalesce(p_public_note,'')) > 1000
     OR length(coalesce(p_location_description,'')) > 500
     OR ((p_latitude IS NULL) <> (p_longitude IS NULL))
     OR (p_latitude IS NOT NULL AND (p_latitude NOT BETWEEN -90 AND 90 OR p_longitude NOT BETWEEN -180 AND 180))
     OR (p_accuracy_meters IS NOT NULL AND (p_latitude IS NULL OR p_accuracy_meters < 0 OR p_accuracy_meters >= 'Infinity'::float8)) THEN
    RAISE EXCEPTION USING errcode = '22023', message = 'Invalid assistance request';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_idempotency_key::text, 0));
  SELECT * INTO v_existing FROM qralalay.case_request_credentials c
    WHERE c.idempotency_key = p_idempotency_key FOR UPDATE;
  IF FOUND THEN
    IF v_existing.request_token_hash <> p_request_token_hash
       OR v_existing.location_token_hash <> p_location_token_hash
       OR v_existing.payload_hash <> p_payload_hash THEN
      RAISE EXCEPTION USING errcode = '22023', message = 'Idempotency key was used for another request';
    END IF;
    RETURN QUERY SELECT c.id, c.status, v_existing.joined_existing_case, v_existing.cancellable_until
      FROM qralalay.assistance_cases c WHERE c.id = v_existing.case_id;
    RETURN;
  END IF;

  SELECT * INTO v_card FROM qralalay.qr_cards qc
    WHERE qc.token_hash = p_token_hash AND qc.status = 'active';
  IF NOT FOUND THEN RAISE EXCEPTION USING errcode = 'P0002', message = 'QR code is not active'; END IF;
  SELECT * INTO v_resident FROM qralalay.residents r
    WHERE r.id = v_card.resident_id AND r.barangay_id = v_card.barangay_id
      AND r.registration_status = 'active' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION USING errcode = 'P0002', message = 'QR code is not active'; END IF;

  SELECT * INTO v_case FROM qralalay.assistance_cases c
    WHERE c.resident_id = v_resident.id AND c.status IN ('new','in_progress','escalated')
    ORDER BY c.created_at DESC LIMIT 1 FOR UPDATE;
  IF FOUND THEN
    v_joined := true;
    v_previous_status := v_case.status;
    -- Keep the case status unchanged. The event informs official review that a
    -- distinct requester joined without treating that request as a severity score.
    v_cancel_until := v_case.cancellable_until;
    INSERT INTO qralalay.case_events
      (barangay_id, case_id, actor_id, event_type, previous_status, new_status, reason)
    VALUES (v_case.barangay_id, v_case.id, NULL, 'repeat_public_request', v_previous_status, v_case.status,
            'An additional bystander explicitly submitted a request. Case urgency is unchanged pending official review.');
  ELSE
    v_cancel_until := now() + interval '5 minutes';
    INSERT INTO qralalay.assistance_cases
      (barangay_id, resident_id, qr_card_id, status, public_note, latitude, longitude,
       accuracy_meters, location_description, location_captured_at, idempotency_key,
       request_token_hash, request_payload_hash, cancellable_until)
    VALUES (v_resident.barangay_id, v_resident.id, v_card.id, 'new', nullif(trim(p_public_note),''),
       p_latitude, p_longitude, p_accuracy_meters, nullif(trim(p_location_description),''),
       CASE WHEN p_latitude IS NOT NULL THEN now() ELSE NULL END, p_idempotency_key,
       p_request_token_hash, p_payload_hash, v_cancel_until)
    RETURNING * INTO v_case;
    INSERT INTO qralalay.case_events
      (barangay_id, case_id, actor_id, event_type, previous_status, new_status, reason)
    VALUES (v_case.barangay_id, v_case.id, NULL, 'public_assistance_requested', NULL, 'new', 'Public QR assistance request.');
  END IF;

  INSERT INTO qralalay.case_request_credentials
    (idempotency_key, case_id, request_token_hash, location_token_hash, payload_hash, cancellable_until, joined_existing_case)
  VALUES (p_idempotency_key, v_case.id, p_request_token_hash, p_location_token_hash, p_payload_hash, v_cancel_until, v_joined);
  INSERT INTO qralalay.case_location_shares(location_token_hash,idempotency_key,case_id,expires_at)
    VALUES(p_location_token_hash,p_idempotency_key,v_case.id,now()+interval '30 minutes');
  INSERT INTO qralalay.audit_logs
    (barangay_id, actor_id, action, target_type, target_id, result, correlation_id)
  VALUES (v_case.barangay_id, NULL, 'public_assistance.requested', 'assistance_case', v_case.id, 'success', p_idempotency_key);
  RETURN QUERY SELECT v_case.id, v_case.status, v_joined, v_cancel_until;
END;
$function$;

COMMIT;
