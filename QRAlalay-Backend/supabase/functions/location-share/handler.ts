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
import { reverseGeocodePhoton } from "../_shared/reverse_geocode.ts";

export async function handleLocationShare(request: Request) {
  if (request.method === "OPTIONS") return preflight(request);
  try {
    requireAllowedOrigin(request);
    if (request.method !== "POST") {
      throw new HttpError(405, "METHOD_NOT_ALLOWED", "Use POST.");
    }
    await enforceIpQuota(request, "location-share", 24, 60);
    const body = await readJson(request, 2_048);
    const action = requireString(
      body.action,
      "location action",
      /^(start|update|stop|renew|status|withdraw|policy|history_consent|history_withdraw|consent|address|resolve_initial_address)$/,
    );
    let sharing = false;
    let status: Record<string, unknown> | null = null;
    if (action === "policy") {
      const policy = await serviceRpc(
        "get_public_location_retention_policy",
        {},
      );
      return jsonResponse({ data: { policy } }, 200, corsHeaders(request));
    } else if (action === "consent") {
      const eventId = requireString(
        body.eventId,
        "consent event identifier",
        /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
      );
      const consentType = requireString(
        body.consentType,
        "consent type",
        /^(one_time_gps|live_location|temporary_last_known|historical_retention|external_address_lookup)$/,
      );
      if (typeof body.granted !== "boolean") {
        throw new HttpError(400, "INVALID_INPUT", "A consent decision is required.");
      }
      const policyVersion = requireString(
        body.policyVersion,
        "consent policy version",
        /^[A-Za-z0-9._-]{1,80}$/,
      );
      const qrToken = requireString(body.token, "QR token", /^[A-Za-z0-9_-]{32,64}$/);
      const requestSessionId = requireString(
        body.idempotencyKey,
        "request session",
        /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
      );
      const requestToken = requireString(body.requestToken, "request credential", /^[A-Za-z0-9_-]{40,64}$/);
      const locationToken = requireString(body.locationToken, "location credential", /^[A-Za-z0-9_-]{40,64}$/);
      const result = await serviceRpc("record_public_location_consent_decision", {
        p_qr_token_hash: await sha256Hex(qrToken),
        p_request_session_id: requestSessionId,
        p_request_token_hash: await sha256Hex(requestToken),
        p_location_token_hash: await sha256Hex(locationToken),
        p_event_id: eventId,
        p_consent_type: consentType,
        p_granted: body.granted,
        p_policy_version: policyVersion,
      });
      return jsonResponse({ data: result }, 200, corsHeaders(request));
    } else if (action === "address") {
      const token = requireString(body.locationToken, "location credential", /^[A-Za-z0-9_-]{40,64}$/);
      const address = optionalText(body.estimatedAddress, "estimated address", 500);
      if (!address) throw new HttpError(400, "INVALID_INPUT", "An estimated address is required.");
      const updateId = body.updateId === undefined || body.updateId === null
        ? null
        : requireString(
          body.updateId,
          "location update identifier",
          /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
        );
      const saved = await serviceRpc("record_public_location_address", {
        p_location_token_hash: await sha256Hex(token),
        p_update_id: updateId,
        p_estimated_address: address,
      }) === true;
      return jsonResponse({ data: { saved } }, 200, corsHeaders(request));
    } else if (action === "resolve_initial_address") {
      const token = requireString(body.locationToken, "location credential", /^[A-Za-z0-9_-]{40,64}$/);
      const tokenHash = await sha256Hex(token);
      const result = await serviceRpc("get_public_initial_address_lookup_point", {
        p_location_token_hash: tokenHash,
      });
      // Keep the public Photon demo off by default. Real-participant use
      // requires an explicit, reviewed production configuration. Validate
      // the capability and separate consent before returning this state.
      if (Deno.env.get("PHOTON_EXTERNAL_LOOKUP_ENABLED") !== "true") {
        return jsonResponse({ data: {
          resolved: false,
          saved: false,
          unavailableReason: "ADDRESS_LOOKUP_DISABLED",
        } }, 200, corsHeaders(request));
      }
      const point = Array.isArray(result) ? result[0] : result;
      const latitude = Number(point?.latitude);
      const longitude = Number(point?.longitude);
      if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
        return jsonResponse({ data: { resolved: false, saved: false } }, 200, corsHeaders(request));
      }
      const estimatedAddress = await reverseGeocodePhoton(latitude, longitude);
      if (!estimatedAddress) {
        return jsonResponse({ data: { resolved: false, saved: false } }, 200, corsHeaders(request));
      }
      const saved = await serviceRpc("record_public_location_address", {
        p_location_token_hash: tokenHash,
        p_update_id: null,
        p_estimated_address: estimatedAddress,
      }) === true;
      return jsonResponse({ data: { resolved: true, saved, estimatedAddress: saved ? estimatedAddress : null } }, 200, corsHeaders(request));
    } else if (action === "history_consent") {
      const token = requireString(
        body.locationToken,
        "location credential",
        /^[A-Za-z0-9_-]{40,64}$/,
      );
      const policyVersion = requireString(
        body.policyVersion,
        "retention policy version",
        /^[A-Za-z0-9._-]{1,80}$/,
      );
      const consented =
        await serviceRpc("record_public_location_history_consent", {
          p_location_token_hash: await sha256Hex(token),
          p_policy_version: policyVersion,
        }) === true;
      return jsonResponse(
        { data: { ok: true, consented } },
        200,
        corsHeaders(request),
      );
    } else if (action === "history_withdraw") {
      const token = requireString(
        body.locationToken,
        "location credential",
        /^[A-Za-z0-9_-]{40,64}$/,
      );
      await serviceRpc("withdraw_public_location_history_consent", {
        p_location_token_hash: await sha256Hex(token),
      });
      return jsonResponse(
        { data: { ok: true, withdrawn: true } },
        200,
        corsHeaders(request),
      );
    } else if (action === "renew") {
      if (body.explicitConsent !== true) {
        throw new HttpError(
          400,
          "EXPLICIT_CONSENT_REQUIRED",
          "Confirm location sharing before resuming.",
        );
      }
      const requestToken = requireString(
        body.requestToken,
        "request credential",
        /^[A-Za-z0-9_-]{40,64}$/,
      );
      const newLocationToken = requireString(
        body.locationToken,
        "new location credential",
        /^[A-Za-z0-9_-]{40,64}$/,
      );
      sharing = await serviceRpc("renew_public_location_share", {
        p_request_token_hash: await sha256Hex(requestToken),
        p_location_token_hash: await sha256Hex(newLocationToken),
      }) === true;
      if (sharing) {
        status = await readLocationShareStatus(await sha256Hex(newLocationToken));
        sharing = status.sharing === true;
      }
    } else if (action === "status") {
      const token = requireString(
        body.locationToken,
        "location credential",
        /^[A-Za-z0-9_-]{40,64}$/,
      );
      status = await readLocationShareStatus(await sha256Hex(token));
      sharing = status.sharing === true;
    } else {
      const token = requireString(
        body.locationToken,
        "location credential",
        /^[A-Za-z0-9_-]{40,64}$/,
      );
      const tokenHash = await sha256Hex(token);
      if (action === "start") {
        if (body.explicitConsent !== true) {
          throw new HttpError(
            400,
            "EXPLICIT_CONSENT_REQUIRED",
            "Confirm location sharing before starting.",
          );
        }
        if (body.retainLastKnown === true) {
          const consented =
            await serviceRpc("consent_public_location_retention", {
              p_location_token_hash: tokenHash,
            }) === true;
          if (!consented) {
            return jsonResponse(
              { data: { ok: true, sharing: false } },
              200,
              corsHeaders(request),
            );
          }
        }
        const decisionVersion = requireString(
          body.consentPolicyVersion,
          "location consent notice version",
          /^[A-Za-z0-9._-]{1,80}$/,
        );
        const liveDecision = await serviceRpc("record_public_location_share_consent", {
          p_location_token_hash: tokenHash,
          p_event_id: crypto.randomUUID(),
          p_consent_type: "live_location",
          p_granted: true,
          p_policy_version: decisionVersion,
        });
        if (liveDecision?.recorded !== true || liveDecision?.granted !== true) {
          return jsonResponse({ data: { ok: true, sharing: false } }, 200, corsHeaders(request));
        }
        const temporaryDecision = await serviceRpc("record_public_location_share_consent", {
          p_location_token_hash: tokenHash,
          p_event_id: crypto.randomUUID(),
          p_consent_type: "temporary_last_known",
          p_granted: body.retainLastKnown === true,
          p_policy_version: decisionVersion,
        });
        if (temporaryDecision?.recorded !== true) {
          return jsonResponse({ data: { ok: true, sharing: false } }, 200, corsHeaders(request));
        }
        let historyConsented = false;
        if (typeof body.historyConsent === "boolean") {
          const historyVersion = requireString(
            body.historyPolicyVersion,
            "history policy version",
            /^[A-Za-z0-9._-]{1,80}$/,
          );
          const historyDecision = await serviceRpc("record_public_location_share_consent", {
            p_location_token_hash: tokenHash,
            p_event_id: crypto.randomUUID(),
            p_consent_type: "historical_retention",
            p_granted: body.historyConsent,
            p_policy_version: historyVersion,
          });
          if (historyDecision?.recorded === true && historyDecision?.granted === true) {
            historyConsented = await serviceRpc("record_public_location_history_consent", {
              p_location_token_hash: tokenHash,
              p_policy_version: historyVersion,
            }) === true;
          }
        }
        sharing = await serviceRpc("start_public_location_share_with_consent", {
          p_location_token_hash: tokenHash,
        }) === true;
        status = await readLocationShareStatus(tokenHash);
        sharing = status.sharing === true;
        if (!sharing) historyConsented = false;
        return jsonResponse({ data: {
          ok: true, sharing, historyConsented,
          ...(status ? {
            expiresAt: status.expiresAt ?? null,
            terminatedAt: status.terminatedAt ?? null,
            terminationReason: status.terminationReason ?? null,
          } : {}),
        } }, 200, corsHeaders(request));
      } else if (action === "stop") {
        await serviceRpc("stop_public_location_share", {
          p_location_token_hash: tokenHash,
        });
        status = await readLocationShareStatus(tokenHash);
      } else if (action === "withdraw") {
        await serviceRpc("withdraw_public_location_retention", {
          p_location_token_hash: tokenHash,
        });
        status = await readLocationShareStatus(tokenHash);
      } else {
        const latitude = optionalFinite(body.latitude, "latitude", -90, 90);
        const longitude = optionalFinite(
          body.longitude,
          "longitude",
          -180,
          180,
        );
        const accuracyMeters = optionalFinite(
          body.accuracyMeters,
          "location accuracy",
          0,
          100_000,
        );
        if (latitude === null || longitude === null) {
          throw new HttpError(
            400,
            "INVALID_INPUT",
            "Location coordinates are required.",
          );
        }
        const updateId = body.updateId === undefined
          ? crypto.randomUUID()
          : requireString(
            body.updateId,
            "location update identifier",
            /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
          );
        const deviceCapturedAt = optionalTimestamp(
          body.deviceCapturedAt,
          "device capture timestamp",
        );
        const result = await serviceRpc("record_public_location_update", {
          p_location_token_hash: tokenHash,
          p_update_id: updateId,
          p_latitude: latitude,
          p_longitude: longitude,
          p_accuracy_meters: accuracyMeters,
          p_device_captured_at: deviceCapturedAt,
        });
        const accepted = result?.accepted === true;
        sharing = result?.sharing === true;
        let addressSaved = false;
        let estimatedAddress = optionalText(body.estimatedAddress, "estimated address", 500);
        if (accepted && !estimatedAddress && Deno.env.get("PHOTON_EXTERNAL_LOOKUP_ENABLED") === "true") {
          try {
            const lookupConsented = await serviceRpc("has_public_external_address_lookup_consent", {
              p_location_token_hash: tokenHash,
            }) === true;
            if (lookupConsented) {
              estimatedAddress = await reverseGeocodePhoton(latitude, longitude);
            }
          } catch {
            // Optional server lookup must never fail an accepted live location update.
          }
        }
        if (accepted && estimatedAddress) {
          try {
            addressSaved = await serviceRpc("record_public_location_address", {
              p_location_token_hash: tokenHash,
              p_update_id: result?.updateId ?? updateId,
              p_estimated_address: estimatedAddress,
            }) === true;
          } catch {
            // Coordinates were accepted. Address resolution is optional and
            // must not turn a successful location update into a failed request.
          }
        }
        if (!sharing) status = await readLocationShareStatus(tokenHash);
        return jsonResponse(
          {
            data: {
              ok: true,
              sharing,
              accepted,
              addressSaved,
              ...(addressSaved && estimatedAddress ? { estimatedAddress } : {}),
              duplicate: result?.duplicate === true,
              updateId: result?.updateId ?? updateId,
              sequence: result?.sequence ?? null,
              serverReceivedAt: result?.serverReceivedAt ?? null,
              retryAfterSeconds: result?.retryAfterSeconds ?? null,
              reason: typeof result?.reason === "string"
                ? result.reason
                : accepted ? "accepted" : result?.duplicate === true ? "duplicate" : "unknown",
              ...(status ? {
                expiresAt: status.expiresAt ?? null,
                terminatedAt: status.terminatedAt ?? null,
                terminationReason: status.terminationReason ?? null,
              } : {}),
            },
          },
          200,
          corsHeaders(request),
        );
      }
    }
    return jsonResponse(
      { data: {
        ok: true,
        sharing,
        ...(status ? {
          expiresAt: status.expiresAt ?? null,
          terminatedAt: status.terminatedAt ?? null,
          terminationReason: status.terminationReason ?? null,
        } : {}),
      } },
      200,
      corsHeaders(request),
    );
  } catch (error) {
    return safeError(error, request);
  }
}

async function readLocationShareStatus(tokenHash: string): Promise<Record<string, unknown>> {
  const result = await serviceRpc("get_public_location_share_status", {
    p_location_token_hash: tokenHash,
  });
  const row = Array.isArray(result) ? result[0] : result;
  if (!row || typeof row !== "object" || Array.isArray(row)) {
    throw new HttpError(503, "LOCATION_STATUS_UNAVAILABLE", "The sharing status could not be verified.");
  }
  return row as Record<string, unknown>;
}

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
