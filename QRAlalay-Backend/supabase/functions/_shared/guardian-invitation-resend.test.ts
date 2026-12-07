import { handleResendGuardianInvitation } from "../resend-guardian-invitation/handler.ts";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

const profileId = "a3200000-0000-4000-8000-000000000003";
const authUserId = "a1200000-0000-4000-8000-000000000003";
const requestId = "a5200000-0000-4000-8000-000000000001";
const email = "guardian@example.test";

function request(token = "unit-test-official-token") {
  const headers = new Headers({ "content-type": "application/json" });
  if (token) headers.set("authorization", `Bearer ${token}`);
  return new Request("https://edge.test/resend-guardian-invitation", {
    method: "POST", headers, body: JSON.stringify({ profileId }),
  });
}

function withMockFetch(resendResponse: Response, currentUserOverrides: Record<string, unknown> = {}) {
  const oldFetch = globalThis.fetch;
  const calls: Array<{ url: string; method: string; body: Record<string, unknown> | null }> = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const body = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : null;
    const method = init?.method ?? "GET";
    calls.push({ url, method, body });
    if (url.endsWith("/auth/v1/user")) return new Response(JSON.stringify({ id: "official-test-user" }), { status: 200 });
    if (url.endsWith("/rest/v1/rpc/prepare_profile_invitation_resend")) {
      return new Response(JSON.stringify([{ request_id: requestId, email, auth_user_id: authUserId,
        full_name: "Guardian Example", role: "guardian", barangay_name: "Barangay 206" }]), { status: 200 });
    }
    if (url.endsWith(`/auth/v1/admin/users/${authUserId}`) && method === "GET") {
      return new Response(JSON.stringify({ id: authUserId, email, invited_at: "2026-11-26T00:00:00Z",
        email_confirmed_at: null, banned_until: null,
        user_metadata: { qralalay_profile_id: profileId, existing_display_preference: "kept" },
        ...currentUserOverrides }), { status: 200 });
    }
    if (url.endsWith(`/auth/v1/admin/users/${authUserId}`) && method === "PUT") {
      return new Response(JSON.stringify({ id: authUserId, email, user_metadata: body?.user_metadata }), { status: 200 });
    }
    if (url.includes("/auth/v1/resend")) return resendResponse;
    if (url.endsWith("/rest/v1/rpc/complete_profile_invitation_resend")) return new Response("true", { status: 200 });
    throw new Error(`Unexpected request: ${url}`);
  }) as typeof fetch;
  return { calls, restore: () => { globalThis.fetch = oldFetch; } };
}

Deno.test("invitation resend updates the existing account context and uses Auth's supported confirmation resend", async () => {
  const envNames = ["SUPABASE_URL", "SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY", "PUBLIC_WEB_ORIGINS", "AUTH_INVITE_REDIRECT_URL"];
  const oldEnv = new Map(envNames.map((name) => [name, Deno.env.get(name)]));
  Deno.env.set("SUPABASE_URL", "https://supabase.test");
  Deno.env.set("SUPABASE_ANON_KEY", "unit-test-anon-key");
  Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "unit-test-service-key");
  Deno.env.set("PUBLIC_WEB_ORIGINS", "https://www.qralalay.app");
  Deno.env.set("AUTH_INVITE_REDIRECT_URL", "https://www.qralalay.app/auth/confirm");
  const mock = withMockFetch(new Response(JSON.stringify({ message_id: "synthetic-message-id" }), { status: 200 }));
  try {
    const response = await handleResendGuardianInvitation(request());
    const body = await response.json();
    assert(response.status === 200 && body.data.resent === true && body.data.authAccepted === true
      && body.data.deliveryConfirmed === false, "the endpoint distinguishes Auth acceptance from delivery");
    const update = mock.calls.find((call) => call.url.endsWith(`/auth/v1/admin/users/${authUserId}`) && call.method === "PUT");
    const metadata = update?.body?.user_metadata as Record<string, unknown>;
    assert(metadata?.existing_display_preference === "kept", "existing Auth metadata is preserved");
    assert(metadata?.qralalay_profile_id === profileId, "the resend retains the same QRAlalay profile mapping");
    assert(metadata?.qralalay_full_name === "Guardian Example" && metadata?.qralalay_barangay_name === "Barangay 206", "the email uses the trusted profile and barangay context");
    assert(metadata?.qralalay_apk_download_url === "https://expo.dev/accounts/lylaa04/projects/QRAlalay/builds/ec6cd538-07c2-487d-97cd-1519a9d5fc26", "the email uses the centralized verified APK URL");
    const resend = mock.calls.find((call) => call.url.includes("/auth/v1/resend"));
    assert(resend?.url.includes("redirect_to=https%3A%2F%2Fwww.qralalay.app%2Fauth%2Fconfirm")
      && resend.body?.type === "signup" && resend.body?.email === email, "the existing unconfirmed account uses the supported signup-confirmation resend with the configured redirect");
    assert(mock.calls.every((call) => !call.url.endsWith("/auth/v1/invite")), "resending never creates a duplicate Auth account");
    const completion = mock.calls.find((call) => call.url.endsWith("/rest/v1/rpc/complete_profile_invitation_resend"));
    assert(completion?.body?.p_auth_user_id === authUserId && completion.body.p_result === "auth_accepted", "the existing auth id and accepted outcome are audited");
  } finally {
    mock.restore();
    for (const [name, value] of oldEnv) value === undefined ? Deno.env.delete(name) : Deno.env.set(name, value);
  }
});

Deno.test("a rejected confirmation resend does not create or replace the existing account", async () => {
  const envNames = ["SUPABASE_URL", "SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY", "PUBLIC_WEB_ORIGINS"];
  const oldEnv = new Map(envNames.map((name) => [name, Deno.env.get(name)]));
  Deno.env.set("SUPABASE_URL", "https://supabase.test");
  Deno.env.set("SUPABASE_ANON_KEY", "unit-test-anon-key");
  Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "unit-test-service-key");
  Deno.env.set("PUBLIC_WEB_ORIGINS", "https://www.qralalay.app");
  const mock = withMockFetch(new Response(JSON.stringify({ message: "provider rejected" }), { status: 502 }));
  try {
    const response = await handleResendGuardianInvitation(request());
    const body = await response.json();
    assert(response.status === 502 && body.error.code === "INVITATION_RESEND_FAILED", "the failure remains generic and does not expose provider details");
    const completion = mock.calls.find((call) => call.url.endsWith("/rest/v1/rpc/complete_profile_invitation_resend"));
    assert(completion?.body?.p_result === "auth_rejected", "the failed attempt is audited");
    assert(mock.calls.filter((call) => call.url.includes("/auth/v1/resend")).length === 1
      && mock.calls.every((call) => !call.url.endsWith("/auth/v1/invite")), "the flow targets the existing account once and never creates another Auth user");
  } finally {
    mock.restore();
    for (const [name, value] of oldEnv) value === undefined ? Deno.env.delete(name) : Deno.env.set(name, value);
  }
});

Deno.test("confirmed or mismatched Auth accounts are never sent a pending invitation resend", async () => {
  const envNames = ["SUPABASE_URL", "SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY", "PUBLIC_WEB_ORIGINS"];
  const oldEnv = new Map(envNames.map((name) => [name, Deno.env.get(name)]));
  Deno.env.set("SUPABASE_URL", "https://supabase.test");
  Deno.env.set("SUPABASE_ANON_KEY", "unit-test-anon-key");
  Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "unit-test-service-key");
  Deno.env.set("PUBLIC_WEB_ORIGINS", "https://www.qralalay.app");
  const mock = withMockFetch(new Response("{}", { status: 200 }), { email_confirmed_at: "2026-11-27T00:00:00Z" });
  try {
    const response = await handleResendGuardianInvitation(request());
    const body = await response.json();
    assert(response.status === 502 && body.error.code === "INVITATION_RESEND_FAILED", "a confirmed user is not treated as a pending invitation");
    assert(mock.calls.every((call) => !call.url.includes("/auth/v1/resend")), "Auth resend is not called after the account eligibility check fails");
  } finally {
    mock.restore();
    for (const [name, value] of oldEnv) value === undefined ? Deno.env.delete(name) : Deno.env.set(name, value);
  }
});

Deno.test("guardian resend requires an authenticated official session before calling Auth", async () => {
  const envNames = ["SUPABASE_URL", "SUPABASE_ANON_KEY", "PUBLIC_WEB_ORIGINS"];
  const oldEnv = new Map(envNames.map((name) => [name, Deno.env.get(name)]));
  Deno.env.set("SUPABASE_URL", "https://supabase.test");
  Deno.env.set("SUPABASE_ANON_KEY", "unit-test-anon-key");
  Deno.env.set("PUBLIC_WEB_ORIGINS", "https://www.qralalay.app");
  const oldFetch = globalThis.fetch;
  const calls: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    calls.push(String(input));
    return new Response("{}", { status: 401 });
  }) as typeof fetch;
  try {
    const response = await handleResendGuardianInvitation(request(""));
    assert(response.status === 401, "unauthenticated callers are rejected");
    assert(calls.every((url) => !url.endsWith("/auth/v1/invite")), "Auth invitation endpoint is never called without an authenticated session");
  } finally {
    globalThis.fetch = oldFetch;
    for (const [name, value] of oldEnv) value === undefined ? Deno.env.delete(name) : Deno.env.set(name, value);
  }
});
