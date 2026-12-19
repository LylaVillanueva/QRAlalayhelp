import { handlePublicAssistanceStatus } from "./index.ts";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

async function withRpcResponses(responses: unknown[], run: (
  calls: Array<{ name: string; args: Record<string, unknown> }>,
) => Promise<void>) {
  const envNames = ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "RATE_LIMIT_PEPPER", "PUBLIC_WEB_ORIGINS"];
  const prior = new Map(envNames.map((name) => [name, Deno.env.get(name)]));
  const oldFetch = globalThis.fetch;
  const calls: Array<{ name: string; args: Record<string, unknown> }> = [];
  Deno.env.set("SUPABASE_URL", "https://supabase.test");
  Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "test-only-service-role");
  Deno.env.set("RATE_LIMIT_PEPPER", "test-only-pepper");
  Deno.env.set("PUBLIC_WEB_ORIGINS", "https://www.qralalay.app");
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const name = String(input).split("/rest/v1/rpc/")[1];
    calls.push({ name, args: JSON.parse(String(init?.body)) as Record<string, unknown> });
    const result = responses[calls.length - 1];
    if (result === undefined) throw new Error("Unexpected RPC call");
    return new Response(JSON.stringify(result), { status: 200 });
  }) as typeof fetch;
  try { await run(calls); } finally {
    globalThis.fetch = oldFetch;
    for (const [name, value] of prior) value === undefined ? Deno.env.delete(name) : Deno.env.set(name, value);
  }
}

function request(token: string, origin = "https://www.qralalay.app") {
  return new Request("https://edge.test/public-assistance-status", {
    method: "POST",
    headers: { origin, "content-type": "application/json" },
    body: JSON.stringify({ requestToken: token }),
  });
}

Deno.test("request status exposes only initial-location submission and retention booleans", async () => {
  await withRpcResponses([true, [{
    case_status: "new",
    case_created_at: "2026-12-05T01:00:00Z",
    cancellable_until: "2026-12-05T01:10:00Z",
    cancelled: false,
    initial_location_submitted: true,
    initial_location_retained: false,
  }]], async (calls) => {
    const token = "P".repeat(43);
    const response = await handlePublicAssistanceStatus(request(token));
    const body = await response.json();
    assert(response.status === 200, "valid request capability returns status");
    assert(body.data.initialLocationSubmitted === true && body.data.initialLocationRetained === false,
      "previous submission is distinguishable from currently retained location");
    assert(calls[1].name === "get_public_assistance_status_v2", "the versioned status RPC is used");
    assert(String(calls[1].args.p_request_token_hash).length === 64 && calls[1].args.p_request_token_hash !== token,
      "the database receives only a request-token hash");
    assert(!JSON.stringify(body).includes(token) && !JSON.stringify(body).includes("latitude"),
      "the public status response contains no capability or coordinate fields");
  });
});

Deno.test("unapproved origins cannot read public request status", async () => {
  await withRpcResponses([], async (calls) => {
    const response = await handlePublicAssistanceStatus(request("Q".repeat(43), "https://attacker.example"));
    const body = await response.json();
    assert(response.status === 403 && body.error.code === "ORIGIN_NOT_ALLOWED", "the origin gate is retained");
    assert(calls.length === 0, "rejected origins do not reach the database");
  });
});
