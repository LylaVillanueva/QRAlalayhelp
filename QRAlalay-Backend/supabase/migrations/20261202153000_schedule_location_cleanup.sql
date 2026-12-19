-- Schedule only temporary location cleanup; do not run the notification worker.
-- pg_cron is available on Project B and does not require pg_net or an external secret.
BEGIN;

CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog;

GRANT USAGE ON SCHEMA cron TO postgres;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA cron TO postgres;
GRANT EXECUTE ON FUNCTION cron.schedule(text, text, text) TO postgres;

-- Keep the existing bounded cleanup query indexed as the tables grow.
CREATE INDEX IF NOT EXISTS case_location_shares_expiry_cleanup_idx
  ON qralalay.case_location_shares (expires_at)
  WHERE latitude IS NOT NULL OR stopped_at IS NULL;

CREATE INDEX IF NOT EXISTS assistance_cases_location_expiry_cleanup_idx
  ON qralalay.assistance_cases (location_captured_at)
  WHERE location_captured_at IS NOT NULL
    AND (latitude IS NOT NULL OR longitude IS NOT NULL OR accuracy_meters IS NOT NULL);

DO $schedule$
DECLARE
  v_job record;
  v_job_count integer;
  v_command constant text := $command$DO $body$
DECLARE
  v_job_id bigint;
BEGIN
  PERFORM public.cleanup_expired_location_shares(500);
  SELECT j.jobid INTO v_job_id
  FROM cron.job AS j
  WHERE j.jobname = 'qralalay-location-cleanup'
    AND j.username = session_user;
  DELETE FROM cron.job_run_details AS r
  WHERE r.jobid = v_job_id
    AND r.end_time < clock_timestamp() - interval '7 days';
END
$body$;$command$;
BEGIN
  IF EXISTS (
    SELECT 1
    FROM cron.job AS j
    WHERE j.active
      AND (j.command ILIKE '%cleanup_expired_location_shares%'
           OR j.command ILIKE '%qralalay-location-cleanup%')
      AND NOT (
        j.jobname = 'qralalay-location-cleanup'
        AND j.username = current_user
        AND j.schedule = '*/5 * * * *'
        AND j.command = v_command
      )
  ) THEN
    RAISE EXCEPTION 'An active location cleanup schedule already exists under another configuration';
  END IF;

  SELECT count(*) INTO v_job_count
  FROM cron.job AS j
  WHERE j.jobname = 'qralalay-location-cleanup'
    AND j.username = current_user;

  IF v_job_count > 1 THEN
    RAISE EXCEPTION 'Duplicate qralalay-location-cleanup jobs exist';
  ELSIF v_job_count = 1 THEN
    SELECT j.* INTO v_job
    FROM cron.job AS j
    WHERE j.jobname = 'qralalay-location-cleanup'
      AND j.username = current_user;
    IF v_job.schedule <> '*/5 * * * *' OR v_job.command <> v_command THEN
      RAISE EXCEPTION 'Existing qralalay-location-cleanup job has an unexpected schedule or command';
    END IF;
    IF NOT v_job.active THEN
      PERFORM cron.schedule('qralalay-location-cleanup', '*/5 * * * *', v_command);
    END IF;
  ELSE
    PERFORM cron.schedule('qralalay-location-cleanup', '*/5 * * * *', v_command);
  END IF;
END
$schedule$;

COMMIT;
