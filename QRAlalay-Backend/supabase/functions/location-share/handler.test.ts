import { handleLocationShare } from "./handler.ts";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

async function withRpcResponses(
  responses: unknown[],
  run: (
    calls: Array<{ name: string; args: Record<string, unknown> }>,
    providerCalls: Array<{ url: string; init?: RequestInit }>,
  ) => Promise<void>,
) {
  const envNames = [
    "SUPABASE_URL",
    "SUPABASE_SERVICE_ROLE_KEY",
    "RATE_LIMIT_PEPPER",
    "PUBLIC_WEB_ORIGINS",
    "PHOTON_EXTERNAL_LOOKUP_ENABLED",
  ];
  const prior = new Map(envNames.map((name) => [name, Deno.env.get(name)]));
  const oldFetch = globalThis.fetch;
  const calls: Array<{ name: string; args: Record<string, unknown> }> = [];
  const providerCalls: Array<{ url: string; init?: RequestInit }> = [];
  Deno.env.set("SUPABASE_URL", "https://supabase.test");
  Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "test-only-service-role");
  Deno.env.set("RATE_LIMIT_PEPPER", "test-only-pepper");
  Deno.env.set("PUBLIC_WEB_ORIGINS", "https://www.qralalay.app");
  Deno.env.delete("PHOTON_EXTERNAL_LOOKUP_ENABLED");
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.startsWith("https://photon.komoot.io/reverse")) {
      providerCalls.push({ url, init });
      return new Response(JSON.stringify({ features: [{ properties: {
        street: "[SYNTHETIC] Juan Luna Street", suburb: "[SYNTHETIC] Tondo", city: "[SYNTHETIC] Manila",
      } }] }), { status: 200, headers: { "content-type": "application/json" } });
    }
    const name = url.split("/rest/v1/rpc/")[1];
    const args = JSON.parse(String(init?.body)) as Record<string, unknown>;
    calls.push({ name, args });
    const result = responses[calls.length - 1];
    if (result === undefined) throw new Error("Unexpected RPC call");
    return new Response(JSON.stringify(result), { status: 200 });
  }) as typeof fetch;
  try {
    await run(calls, providerCalls);
  } finally {
    globalThis.fetch = oldFetch;
    for (const [name, value] of prior) {
      value === undefined ? Deno.env.delete(name) : Deno.env.set(name, value);
    }
  }
}

function request(
  action: string,
  body: Record<string, unknown>,
  origin = "https://www.qralalay.app",
) {
  return new Request("https://edge.test/location-share", {
    method: "POST",
    headers: { origin, "content-type": "application/json" },
    body: JSON.stringify({ action, ...body }),
  });
}

Deno.test("location retention consent is capability-scoped before sharing starts", async () => {
  await withRpcResponses([true, true, { recorded: true, granted: true }, { recorded: true, granted: true }, true, {
    sharing: true,
    expiresAt: "2026-12-05T01:30:00.000Z",
    terminatedAt: null,
    terminationReason: null,
  }], async (calls) => {
    const token = "L".repeat(43);
    const response = await handleLocationShare(
      request("start", {
        locationToken: token,
        retainLastKnown: true,
        explicitConsent: true,
        consentPolicyVersion: "location-consent-2026-12-v1",
      }),
    );
    const body = await response.json();
    assert(
      response.status === 200 && body.data.sharing === true,
      "consented location sharing starts",
    );
    assert(body.data.expiresAt === "2026-12-05T01:30:00.000Z", "the start response includes server expiry");
    assert(
      calls.map((call) => call.name).join(",") ===
        "consume_public_request_quota,consent_public_location_retention,record_public_location_share_consent,record_public_location_share_consent,start_public_location_share_with_consent,get_public_location_share_status",
      "temporary and live consent decisions are recorded before the session starts",
    );
    assert(
      calls[1].args.p_location_token_hash !== token &&
        String(calls[1].args.p_location_token_hash).length === 64 &&
        calls[2].args.p_consent_type === "live_location" && calls[2].args.p_granted === true &&
        calls[3].args.p_consent_type === "temporary_last_known" && calls[3].args.p_granted === true,
      "the consent RPCs receive a hashed capability and distinct explicit decisions",
    );
  });
});

Deno.test("an address is stored only against its matching location capability and point ID", async () => {
  await withRpcResponses([true, true], async (calls) => {
    const locationToken = "A".repeat(43);
    const response = await handleLocationShare(request("address", {
      locationToken,
      updateId: "f7700000-0000-4000-8000-000000000081",
      estimatedAddress: "[SYNTHETIC] 12 Rizal Street, Tondo, Manila",
    }));
    const body = await response.json();
    assert(response.status === 200 && body.data.saved === true, "the matched estimate is accepted");
    assert(calls.length === 2 && calls[1].name === "record_public_location_address",
      "the address uses the capability-scoped persistence RPC");
    assert(calls[1].args.p_location_token_hash !== locationToken
      && String(calls[1].args.p_location_token_hash).length === 64,
    "only a capability hash reaches the address RPC");
    assert(calls[1].args.p_update_id === "f7700000-0000-4000-8000-000000000081"
      && calls[1].args.p_estimated_address === "[SYNTHETIC] 12 Rizal Street, Tondo, Manila",
    "the estimate is paired to the exact accepted update");
  });
});

Deno.test("initial address lookup requires separate consent and sends only rounded coordinates to Photon", async () => {
  await withRpcResponses([true, [{ latitude: 14.60123456, longitude: 120.97145678 }], true], async (calls, providerCalls) => {
    Deno.env.set("PHOTON_EXTERNAL_LOOKUP_ENABLED", "true");
    const locationToken = "P".repeat(43);
    const response = await handleLocationShare(request("resolve_initial_address", { locationToken }));
    const body = await response.json();
    assert(response.status === 200 && body.data.resolved === true && body.data.saved === true,
      "the geocoder result is returned only after the matching address was saved");
    assert(calls.some((call) => call.name === "get_public_initial_address_lookup_point")
      && calls.some((call) => call.name === "record_public_location_address"),
    "the server checks recorded consent and persists the estimate with the initial point");
    assert(providerCalls.length === 1, "one opt-in request makes one reverse-geocode request");
    const providerUrl = new URL(providerCalls[0].url);
    assert(providerUrl.searchParams.get("lat") === "14.6012"
      && providerUrl.searchParams.get("lon") === "120.9715",
    "Photon receives four-decimal rounded coordinates, not the exact GPS fix");
    assert(providerUrl.searchParams.get("lang") === "en"
      && !providerCalls[0].url.includes(locationToken)
      && !String(providerCalls[0].init?.headers).includes(locationToken),
    "no request capability or personal identifier is sent to Photon");
    assert(calls.at(-1)?.args.p_update_id === null
      && calls.at(-1)?.args.p_estimated_address === "[SYNTHETIC] Juan Luna Street, [SYNTHETIC] Tondo, [SYNTHETIC] Manila",
    "the estimate is saved against the initial point rather than the manually entered landmark");
  });
});

Deno.test("external address lookup is unavailable unless its reviewed feature flag is enabled", async () => {
  await withRpcResponses([true, [{ latitude: 14.6001, longitude: 120.9701 }]], async (calls, providerCalls) => {
    const response = await handleLocationShare(request("resolve_initial_address", { locationToken: "D".repeat(43) }));
    const body = await response.json();
    assert(response.status === 200 && body.data.resolved === false && body.data.saved === false
      && body.data.unavailableReason === "ADDRESS_LOOKUP_DISABLED",
    "the default state reports lookup unavailable");
    assert(calls.some((call) => call.name === "get_public_initial_address_lookup_point")
      && providerCalls.length === 0 && !calls.some((call) => call.name === "record_public_location_address"),
    "the disabled resolver validates consent and capability but makes no provider request or address write");
  });
});

Deno.test("address lookup does not call Photon when consent or an eligible initial point is absent", async () => {
  await withRpcResponses([true, []], async (rpcCalls, lookups) => {
    const response = await handleLocationShare(request("resolve_initial_address", { locationToken: "N".repeat(43) }));
    const body = await response.json();
    assert(response.status === 200 && body.data.resolved === false && body.data.saved === false,
      "the request remains usable when address resolution is unavailable");
    assert(lookups.length === 0 && !rpcCalls.some((call) => call.name === "record_public_location_address"),
      "the external service and address write are skipped without a consented eligible point");
  });
});

Deno.test("location sharing does not start when retention consent is rejected", async () => {
  await withRpcResponses([true, false], async (calls) => {
    const response = await handleLocationShare(
      request("start", {
        locationToken: "L".repeat(43),
        retainLastKnown: true,
        explicitConsent: true,
      }),
    );
    const body = await response.json();
    assert(
      response.status === 200 && body.data.sharing === false,
      "the requester is not told sharing started",
    );
    assert(
      calls.length === 2 &&
        calls[1].name === "consent_public_location_retention",
      "start is never called after rejected consent",
    );
  });
});

Deno.test("starting a location session requires an explicit post-submission confirmation", async () => {
  await withRpcResponses([true], async (calls) => {
    const response = await handleLocationShare(
      request("start", { locationToken: "S".repeat(43) }),
    );
    const body = await response.json();
    assert(
      response.status === 400 &&
        body.error.code === "EXPLICIT_CONSENT_REQUIRED",
      "an implicit start is rejected",
    );
    assert(
      calls.length === 1 && calls[0].name === "consume_public_request_quota",
      "no share or coordinate RPC runs without confirmation",
    );
  });
});

Deno.test("resuming a location session requires renewed explicit confirmation", async () => {
  await withRpcResponses([true], async (calls) => {
    const response = await handleLocationShare(request("renew", {
      requestToken: "R".repeat(43),
      locationToken: "N".repeat(43),
    }));
    const body = await response.json();
    assert(
      response.status === 400 &&
        body.error.code === "EXPLICIT_CONSENT_REQUIRED",
      "an implicit resume is rejected",
    );
    assert(
      calls.length === 1 && calls[0].name === "consume_public_request_quota",
      "no capability rotation runs without confirmation",
    );
  });
});

Deno.test("renewal returns the new server expiry without echoing either capability", async () => {
  await withRpcResponses([true, true, {
    sharing: true,
    expiresAt: "2026-12-05T02:15:00.000Z",
    terminatedAt: null,
    terminationReason: null,
  }], async (calls) => {
    const requestToken = "R".repeat(43);
    const locationToken = "N".repeat(43);
    const response = await handleLocationShare(request("renew", {
      requestToken, locationToken, explicitConsent: true,
    }));
    const body = await response.json();
    assert(response.status === 200 && body.data.sharing === true, "a fresh session is confirmed");
    assert(body.data.expiresAt === "2026-12-05T02:15:00.000Z", "renewal returns authoritative expiry");
    assert(calls[1].name === "renew_public_location_share" && calls[2].name === "get_public_location_share_status",
      "renewal succeeds before the new capability status is read");
    assert(!JSON.stringify(body).includes(requestToken) && !JSON.stringify(body).includes(locationToken),
      "capability values are never echoed");
  });
});

Deno.test("location updates use a stable update ID, device time, and a hashed capability", async () => {
  await withRpcResponses([true, {
    accepted: true,
    sharing: true,
    duplicate: false,
    reason: "accepted",
    updateId: "f7700000-0000-4000-8000-000000000001",
    sequence: 2,
    serverReceivedAt: "2026-12-04T01:00:00.000Z",
  }], async (calls) => {
    const token = "U".repeat(43);
    const response = await handleLocationShare(request("update", {
      locationToken: token,
      updateId: "f7700000-0000-4000-8000-000000000001",
      latitude: 14.61,
      longitude: 120.98,
      accuracyMeters: 12,
      deviceCapturedAt: "2026-12-04T01:00:00.000Z",
    }));
    const body = await response.json();
    assert(
      response.status === 200 && body.data.accepted === true &&
        body.data.sequence === 2 && body.data.reason === "accepted",
      "the accepted response includes only safe update metadata",
    );
    assert(
      calls[1].name === "record_public_location_update",
      "the new throttled RPC records the update",
    );
    assert(
      calls[1].args.p_location_token_hash !== token &&
        String(calls[1].args.p_location_token_hash).length === 64,
      "the database receives only the hashed capability",
    );
    assert(
      calls[1].args.p_update_id === "f7700000-0000-4000-8000-000000000001" &&
        calls[1].args.p_device_captured_at === "2026-12-04T01:00:00.000Z",
      "the stable update identifier and device-reported timestamp reach the RPC",
    );
    assert(
      !JSON.stringify(body).includes(token),
      "the response never echoes the capability",
    );
  });
});

Deno.test("server throttling does not incorrectly mark an active share stopped", async () => {
  await withRpcResponses([true, {
    accepted: false,
    sharing: true,
    reason: "too_soon",
    retryAfterSeconds: 9,
  }], async () => {
    const response = await handleLocationShare(request("update", {
      locationToken: "T".repeat(43),
      latitude: 14.61,
      longitude: 120.98,
    }));
    const body = await response.json();
    assert(
      response.status === 200 && body.data.accepted === false &&
        body.data.sharing === true,
      "a throttled point is rejected while the session remains active",
    );
    assert(
      body.data.retryAfterSeconds === 9,
      "the server supplies a bounded retry hint",
    );
    assert(body.data.reason === "too_soon", "the Edge Function preserves the database's machine-readable reason");
  });
});

Deno.test("terminal update responses include the authoritative end reason and time", async () => {
  await withRpcResponses([true, {
    accepted: false, sharing: false, duplicate: false, reason: "session_expired",
  }, {
    sharing: false,
    expiresAt: "2026-12-05T02:00:00.000Z",
    terminatedAt: "2026-12-05T02:00:00.000Z",
    terminationReason: "session_expired",
  }], async (calls) => {
    const response = await handleLocationShare(request("update", {
      locationToken: "E".repeat(43), latitude: 14.61, longitude: 120.98,
    }));
    const body = await response.json();
    assert(response.status === 200 && body.data.sharing === false, "the ended session is not shown as active");
    assert(body.data.reason === "session_expired" && body.data.terminationReason === "session_expired",
      "both machine result and authoritative termination reason are preserved");
    assert(body.data.expiresAt === body.data.terminatedAt, "expiry is the session's terminal timestamp");
    assert(calls[2].name === "get_public_location_share_status", "terminal update retrieves protected status metadata");
  });
});

Deno.test("retention policy endpoint reports the disabled default without a capability", async () => {
  await withRpcResponses([true, {
    enabled: false,
    policyVersion: null,
    retentionDays: null,
  }], async (calls) => {
    const response = await handleLocationShare(request("policy", {}));
    const body = await response.json();
    assert(
      response.status === 200 && body.data.policy.enabled === false,
      "longer retention stays disabled until both approvals exist",
    );
    assert(
      calls.length === 2 &&
        calls[1].name === "get_public_location_retention_policy",
      "only the policy value is read",
    );
  });
});

Deno.test("history retention consent sends a hashed location capability and reviewed policy version", async () => {
  await withRpcResponses([true, true, {
    sharing: false,
    expiresAt: "2026-12-05T01:30:00.000Z",
    terminatedAt: "2026-12-05T01:12:00.000Z",
    terminationReason: "retention_withdrawal",
  }], async (calls) => {
    const token = "H".repeat(43);
    const response = await handleLocationShare(
      request("history_consent", {
        locationToken: token,
        policyVersion: "fictional-v1",
      }),
    );
    const body = await response.json();
    assert(
      response.status === 200 && body.data.consented === true,
      "consent is confirmed only by the database policy gate",
    );
    assert(
      calls[1].name === "record_public_location_history_consent",
      "explicit consent uses the gated database RPC",
    );
    assert(
      calls[1].args.p_location_token_hash !== token &&
        String(calls[1].args.p_location_token_hash).length === 64,
      "the raw capability is never sent to the database",
    );
    assert(
      calls[1].args.p_policy_version === "fictional-v1",
      "the consent is bound to the reviewed policy version",
    );
  });
});

Deno.test("retention withdrawal uses the private capability and returns no location data", async () => {
  await withRpcResponses([true, true, {
    sharing: false,
    expiresAt: "2026-12-05T01:30:00.000Z",
    terminatedAt: "2026-12-05T01:12:00.000Z",
    terminationReason: "retention_withdrawal",
  }], async (calls) => {
    const response = await handleLocationShare(
      request("withdraw", { locationToken: "W".repeat(43) }),
    );
    const body = await response.json();
    assert(
      response.status === 200 && body.data.ok === true &&
        body.data.sharing === false && body.data.terminationReason === "retention_withdrawal",
      "withdrawal is acknowledged without returning coordinates",
    );
    assert(
      calls[1].name === "withdraw_public_location_retention",
      "withdrawal reaches the erasure RPC",
    );
    assert(
      String(calls[1].args.p_location_token_hash).length === 64,
      "withdrawal sends only the hashed capability",
    );
    assert(calls[2].name === "get_public_location_share_status", "withdrawal returns verified termination status");
  });
});

Deno.test("historical consent withdrawal is separate and leaves live sharing unchanged", async () => {
  await withRpcResponses([true, true], async (calls) => {
    const token = "H".repeat(43);
    const response = await handleLocationShare(
      request("history_withdraw", { locationToken: token }),
    );
    const body = await response.json();
    assert(response.status === 200 && body.data.withdrawn === true,
      "historical evidence withdrawal is acknowledged");
    assert(calls[1].name === "withdraw_public_location_history_consent",
      "history withdrawal reaches its own capability-scoped RPC");
    assert(String(calls[1].args.p_location_token_hash).length === 64
      && calls[1].args.p_location_token_hash !== token,
      "the database receives only the hashed location capability");
    assert(!JSON.stringify(body).includes(token)
      && !JSON.stringify(body).match(/latitude|longitude|coordinates/i),
      "the response includes neither capability nor precise location");
  });
});

Deno.test("status returns capability-scoped expiry and the authoritative termination reason", async () => {
  await withRpcResponses([true, {
    sharing: false,
    expiresAt: "2026-12-05T01:30:00.000Z",
    terminatedAt: "2026-12-05T01:12:00.000Z",
    terminationReason: "manual_stop",
  }], async (calls) => {
    const token = "S".repeat(43);
    const response = await handleLocationShare(request("status", { locationToken: token }));
    const body = await response.json();
    assert(response.status === 200 && body.data.sharing === false, "status reports the stopped state");
    assert(body.data.expiresAt && body.data.terminatedAt && body.data.terminationReason === "manual_stop",
      "status returns its server expiry and termination details");
    assert(calls[1].name === "get_public_location_share_status", "status uses the scoped status RPC");
    assert(String(calls[1].args.p_location_token_hash).length === 64 && calls[1].args.p_location_token_hash !== token,
      "the database receives only the hashed location capability");
    assert(!JSON.stringify(body).includes(token) && !JSON.stringify(body).includes("latitude"),
      "status never returns the capability or coordinates");
  });
});

Deno.test("unapproved website origins are rejected before database access", async () => {
  await withRpcResponses([], async (calls) => {
    const response = await handleLocationShare(
      request(
        "withdraw",
        { locationToken: "W".repeat(43) },
        "https://attacker.example",
      ),
    );
    const body = await response.json();
    assert(
      response.status === 403 && body.error.code === "ORIGIN_NOT_ALLOWED",
      "unapproved origin is rejected",
    );
    assert(
      calls.length === 0,
      "no database RPC is called for the rejected origin",
    );
  });
});

Deno.test("live update resolves and saves Photon address only when enabled and separately consented", async () => {
  await withRpcResponses([
    true,
    {
      accepted: true,
      sharing: true,
      duplicate: false,
      reason: "accepted",
      updateId: "f7700000-0000-4000-8000-000000000099",
      sequence: 3,
      serverReceivedAt: "2026-12-07T01:00:00.000Z",
    },
    true,
    true,
  ], async (calls, providerCalls) => {
    Deno.env.set("PHOTON_EXTERNAL_LOOKUP_ENABLED", "true");
    const response = await handleLocationShare(request("update", {
      locationToken: "L".repeat(43),
      updateId: "f7700000-0000-4000-8000-000000000099",
      latitude: 14.6115,
      longitude: 120.9685,
      accuracyMeters: 10,
      deviceCapturedAt: "2026-12-07T01:00:00.000Z",
    }));
    const body = await response.json();
    assert(response.status === 200 && body.data.accepted === true && body.data.addressSaved === true,
      "live update saves the resolved Photon address when enabled and consented");
    assert(typeof body.data.estimatedAddress === "string" && body.data.estimatedAddress.includes("Juan Luna Street"),
      "live update response returns the saved estimated address");
    assert(providerCalls.length === 1
      && calls[2].name === "has_public_external_address_lookup_consent"
      && calls[3].name === "record_public_location_address",
    "consent check, Photon lookup, and paired address persistence execute in order");
  });
});

Deno.test("live update skips Photon lookup when feature flag is disabled", async () => {
  await withRpcResponses([
    true,
    {
      accepted: true,
      sharing: true,
      duplicate: false,
      reason: "accepted",
      updateId: "f7700000-0000-4000-8000-000000000098",
      sequence: 4,
      serverReceivedAt: "2026-12-07T01:01:00.000Z",
    },
  ], async (calls, providerCalls) => {
    const response = await handleLocationShare(request("update", {
      locationToken: "L".repeat(43),
      updateId: "f7700000-0000-4000-8000-000000000098",
      latitude: 14.6115,
      longitude: 120.9685,
      accuracyMeters: 10,
      deviceCapturedAt: "2026-12-07T01:01:00.000Z",
    }));
    const body = await response.json();
    assert(response.status === 200 && body.data.accepted === true && body.data.addressSaved === false,
      "disabled Photon flag leaves coordinate update accepted without saving an address");
    assert(providerCalls.length === 0 && !calls.some((call) => call.name === "has_public_external_address_lookup_consent"),
      "disabled Photon flag makes no provider request");
  });
});
