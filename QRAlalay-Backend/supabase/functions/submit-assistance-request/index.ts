import {
  enforceIpQuota,
  HttpError,
  jsonResponse,
  optionalFinite,
  optionalText,
  preflight,
  readJson,
  requireAllowedOrigin,
  requireString,
  safeError,
  serviceRpc,
  sha256Hex,
} from "../_shared/http.ts";
import { dispatchNotificationWorkerBestEffort } from "../_shared/notification-dispatch.ts";

export async function handleSubmitAssistanceRequest(request: Request) {
  if (request.method === "OPTIONS") return preflight(request);
  try {
    requireAllowedOrigin(request);
    if (request.method !== "POST") {
      throw new HttpError(405, "METHOD_NOT_ALLOWED", "Use POST.");
    }
    await enforceIpQuota(request, "submit-assistance-request", 10, 60);
    const body = await readJson(request, 8_192);
    const token = requireString(
      body.token,
      "QR token",
      /^[A-Za-z0-9_-]{32,64}$/,
    );
    const idempotencyKey = requireString(
      body.idempotencyKey,
      "idempotency key",
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );
    // The browser creates and persists this high-entropy capability before
    // sending, so a network retry uses the same ownership credential.
    const requestToken = requireString(
      body.requestToken,
      "request credential",
      /^[A-Za-z0-9_-]{40,64}$/,
    );
    const locationToken = requireString(
      body.locationToken,
      "location credential",
      /^[A-Za-z0-9_-]{40,64}$/,
    );
    const publicNote = optionalText(body.publicNote, "note", 1000);
    const locationDescription = optionalText(
      body.locationDescription,
      "location description",
      500,
    );
    const initialEstimatedAddress = optionalText(
      body.initialEstimatedAddress,
      "estimated address",
      500,
    );
    const latitude = optionalFinite(body.latitude, "latitude", -90, 90);
    const longitude = optionalFinite(body.longitude, "longitude", -180, 180);
    const accuracyMeters = optionalFinite(
      body.accuracyMeters,
      "location accuracy",
      0,
      100_000,
    );
    const deviceCapturedAt = optionalTimestamp(
      body.deviceCapturedAt,
      "device capture timestamp",
    );
    if (
      (latitude === null) !== (longitude === null) ||
      (accuracyMeters !== null && latitude === null)
    ) {
      throw new HttpError(
        400,
        "INVALID_INPUT",
        "Location coordinates are incomplete.",
      );
    }
    const tokenHash = await sha256Hex(token);
    const requestTokenHash = await sha256Hex(requestToken);
    const locationTokenHash = await sha256Hex(locationToken);
    const payload = {
      tokenHash,
      publicNote,
      locationDescription,
      latitude,
      longitude,
      accuracyMeters,
      locationTokenHash,
      initialEstimatedAddress,
    };
    const payloadHash = await sha256Hex(JSON.stringify(payload));
    const rows = await serviceRpc(
      "create_public_assistance_request_with_consent",
      {
        p_token_hash: tokenHash,
        p_idempotency_key: idempotencyKey,
        p_request_token_hash: requestTokenHash,
        p_location_token_hash: locationTokenHash,
        p_payload_hash: payloadHash,
        p_public_note: publicNote,
        p_latitude: latitude,
        p_longitude: longitude,
        p_accuracy_meters: accuracyMeters,
        p_location_description: locationDescription,
        p_device_captured_at: deviceCapturedAt,
        p_initial_estimated_address: initialEstimatedAddress,
      },
    );
    const result = Array.isArray(rows) ? rows[0] : rows;
    if (!result?.case_id) throw new Error("missing case result");
    const edgeRuntime = (globalThis as typeof globalThis & {
      EdgeRuntime?: { waitUntil?: (promise: Promise<unknown>) => void };
    }).EdgeRuntime;
    dispatchNotificationWorkerBestEffort({
      supabaseUrl: Deno.env.get("SUPABASE_URL"),
      secret: Deno.env.get("NOTIFICATION_WORKER_SECRET"),
      waitUntil: edgeRuntime?.waitUntil?.bind(edgeRuntime),
    });
    // Confirm what the database actually retained before the client labels
    // the captured GPS point as submitted. Older clients ignore these additive
    // fields; if status lookup is unavailable, they can retry the status call.
    let initialLocationStatus: Record<string, unknown> | null = null;
    try {
      const statusRows = await serviceRpc(
        "get_public_assistance_status_v2",
        { p_request_token_hash: requestTokenHash },
      );
      const statusRow = Array.isArray(statusRows) ? statusRows[0] : statusRows;
      if (statusRow && typeof statusRow === "object") {
        initialLocationStatus = statusRow as Record<string, unknown>;
      }
    } catch {
      // The request write succeeded. Do not turn it into an apparent failed
      // submission; clients can confirm the booleans through status polling.
    }
    return jsonResponse(
      {
        data: {
          status: result.case_status,
          joinedExisting: result.joined_existing,
          cancellableUntil: result.cancellable_until,
          requestToken,
          locationToken,
          historyRetentionConsented: result.history_retention_consented === true,
          ...(initialLocationStatus ? {
            initialLocationSubmitted: initialLocationStatus.initial_location_submitted === true,
            initialLocationRetained: initialLocationStatus.initial_location_retained === true,
          } : {}),
        },
      },
      200,
      corsHeaders(request),
    );
  } catch (error) {
    return safeError(error, request);
  }
}

if (import.meta.main) Deno.serve(handleSubmitAssistanceRequest);

function optionalTimestamp(value: unknown, name: string): string | null {
  if (value === undefined || value === null) return null;
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/
      .test(value)
  ) {
    throw new HttpError(400, "INVALID_INPUT", `Invalid ${name}.`);
  }
  const date = new Date(value);
  if (
    !Number.isFinite(date.getTime()) ||
    date.getTime() > Date.now() + 10 * 60_000
  ) {
    throw new HttpError(400, "INVALID_INPUT", `Invalid ${name}.`);
  }
  return date.toISOString();
}

function corsHeaders(request: Request): Record<string, string> {
  const origin = request.headers.get("origin");
  const allowed = (Deno.env.get("PUBLIC_WEB_ORIGINS") ?? "").split(",").map((
    item,
  ) => item.trim());
  return origin && allowed.includes(origin)
    ? { "access-control-allow-origin": origin, vary: "Origin" }
    : {};
}
