import { handleSubmitAssistanceRequest } from "./index.ts";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

async function withRpcResponses(
  responses: unknown[],
  run: (
    calls: Array<{ name: string; args: Record<string, unknown> }>,
  ) => Promise<void>,
) {
  const envNames = [
    "SUPABASE_URL",
    "SUPABASE_SERVICE_ROLE_KEY",
    "RATE_LIMIT_PEPPER",
    "PUBLIC_WEB_ORIGINS",
  ];
  const prior = new Map(envNames.map((name) => [name, Deno.env.get(name)]));
  const oldFetch = globalThis.fetch;
  const calls: Array<{ name: string; args: Record<string, unknown> }> = [];
  Deno.env.set("SUPABASE_URL", "https://supabase.test");
  Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "test-only-service-role");
  Deno.env.set("RATE_LIMIT_PEPPER", "test-only-pepper");
  Deno.env.set("PUBLIC_WEB_ORIGINS", "https://www.qralalay.app");
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const name = String(input).split("/rest/v1/rpc/")[1];
    calls.push({
      name,
      args: JSON.parse(String(init?.body)) as Record<string, unknown>,
    });
    const result = responses[calls.length - 1];
    if (result === undefined) throw new Error("Unexpected RPC call");
    return new Response(JSON.stringify(result), { status: 200 });
  }) as typeof fetch;
  try {
    await run(calls);
  } finally {
    globalThis.fetch = oldFetch;
    for (const [name, value] of prior) {
      value === undefined ? Deno.env.delete(name) : Deno.env.set(name, value);
    }
  }
}

function request(body: Record<string, unknown>) {
  return new Request("https://edge.test/submit-assistance-request", {
    method: "POST",
    headers: {
      origin: "https://www.qralalay.app",
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
}

const validInput = () => ({
  token: "Q".repeat(43),
  idempotencyKey: "f6600000-0000-4000-8000-000000000001",
  requestToken: "R".repeat(43),
  locationToken: "L".repeat(43),
});

Deno.test("request submission confirms its stored initial point but never starts live tracking", async () => {
  await withRpcResponses([true, [{
    case_id: "f5500000-0000-4000-8000-000000000001",
    case_status: "new",
    joined_existing: false,
    cancellable_until: "2026-12-04T01:05:00.000Z",
    history_retention_consented: true,
  }], [{ initial_location_submitted: true, initial_location_retained: true }]], async (calls) => {
    const capturedAt = new Date().toISOString();
    const rawQrToken = "Q".repeat(43);
    const rawRequestToken = "R".repeat(43);
    const rawLocationToken = "L".repeat(43);
    const response = await handleSubmitAssistanceRequest(request({
      ...validInput(),
      token: rawQrToken,
      requestToken: rawRequestToken,
      locationToken: rawLocationToken,
      latitude: 14.61,
      longitude: 120.98,
      accuracyMeters: 12,
      deviceCapturedAt: capturedAt,
      locationDescription: "[SYNTHETIC] North gate",
      initialEstimatedAddress: "[SYNTHETIC] 12 Rizal Street, Tondo, Manila",
    }));
    const body = await response.json();
    assert(
      response.status === 200 && body.data.status === "new"
        && body.data.initialLocationSubmitted === true
        && body.data.initialLocationRetained === true,
      "the accepted request reports server-confirmed location status",
    );
    assert(
      calls.map((call) => call.name).join(",") ===
        "consume_public_request_quota,create_public_assistance_request_with_consent,get_public_assistance_status_v2",
      "submission uses the consent-gated transaction, confirms the point through status, and never starts a watcher",
    );
    const rpc = calls[1].args;
    assert(
      rpc.p_token_hash !== rawQrToken &&
        rpc.p_request_token_hash !== rawRequestToken &&
        rpc.p_location_token_hash !== rawLocationToken,
      "only hashes of all three capabilities reach the database",
    );
    assert(
      rpc.p_device_captured_at === capturedAt && rpc.p_latitude === 14.61 &&
        rpc.p_accuracy_meters === 12 && rpc.p_initial_estimated_address === "[SYNTHETIC] 12 Rizal Street, Tondo, Manila",
      "the accepted initial report carries its device time, accuracy, and estimate",
    );
    assert(
      calls[2].args.p_request_token_hash !== rawRequestToken,
      "the confirmation query uses the request capability hash",
    );
    assert(
      !JSON.stringify(calls).includes(rawQrToken) &&
        !JSON.stringify(calls).includes(rawRequestToken) &&
        !JSON.stringify(calls).includes(rawLocationToken),
      "no raw capability is included in an RPC call",
    );
  });
});

Deno.test("request submission without GPS remains supported", async () => {
  await withRpcResponses([true, [{
    case_id: "f5500000-0000-4000-8000-000000000002",
    case_status: "new",
    joined_existing: false,
    cancellable_until: null,
  }], [{ initial_location_submitted: false, initial_location_retained: false }]], async (calls) => {
    const response = await handleSubmitAssistanceRequest(request(validInput()));
    const body = await response.json();
    assert(
      response.status === 200 && body.data.status === "new"
        && body.data.initialLocationSubmitted === false
        && body.data.initialLocationRetained === false,
      "a no-GPS request succeeds",
    );
    assert(
      calls[1].args.p_latitude === null && calls[1].args.p_longitude === null &&
        calls[1].args.p_device_captured_at === null,
      "no fabricated location fields are sent",
    );
  });
});

Deno.test("malformed device capture timestamps are rejected before request creation", async () => {
  await withRpcResponses([true], async (calls) => {
    const response = await handleSubmitAssistanceRequest(
      request({
        ...validInput(),
        latitude: 14.61,
        longitude: 120.98,
        deviceCapturedAt: "not-a-timestamp",
      }),
    );
    const body = await response.json();
    assert(
      response.status === 400 && body.error.code === "INVALID_INPUT",
      "bad device time is rejected",
    );
    assert(
      calls.length === 1 && calls[0].name === "consume_public_request_quota",
      "request creation does not run",
    );
  });
});
