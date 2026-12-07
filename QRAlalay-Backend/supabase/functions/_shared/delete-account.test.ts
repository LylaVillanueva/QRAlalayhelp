import { handleDeleteAccount } from "../delete-account/handler.ts";

const profileId = "c3200000-0000-4000-8000-000000000001";
const requestId = "c5200000-0000-4000-8000-000000000001";
const authUserId = "c1200000-0000-4000-8000-000000000001";
const photoPath = `profiles/${profileId}/c6200000-0000-4000-8000-000000000001.jpg`;

function request(token: string | null = "fictional-official-token") {
  const headers = new Headers({ "content-type": "application/json" });
  if (token) headers.set("authorization", `Bearer ${token}`);
  return new Request("https://edge.test/delete-account", {
    method: "POST", headers, body: JSON.stringify({ profileId, reason: "Unused fictional test account" }),
  });
}

function mockFetch() {
  const originalFetch = globalThis.fetch;
  const calls: Array<{ url: string; method: string; body: Record<string, unknown> | null }> = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : null;
    calls.push({ url, method, body });
    if (url.endsWith("/auth/v1/user")) return new Response(JSON.stringify({ id: "fictional-official" }), { status: 200 });
    if (url.endsWith("/rest/v1/rpc/prepare_profile_account_deletion")) return new Response(JSON.stringify(requestId), { status: 200 });
    if (url.endsWith("/rest/v1/rpc/get_profile_account_deletion_context")) return new Response(JSON.stringify([
      { target_profile_id: profileId, auth_user_id: authUserId, profile_photo_path: photoPath },
    ]), { status: 200 });
    if (url.endsWith(`/auth/v1/admin/users/${authUserId}`) && method === "DELETE") return new Response(null, { status: 204 });
    if (url.endsWith("/storage/v1/object/profile-photos") && method === "DELETE") return new Response("{}", { status: 200 });
    if (url.endsWith("/rest/v1/rpc/finalize_profile_account_deletion")) return new Response("true", { status: 200 });
    throw new Error("unexpected request");
  }) as typeof fetch;
  return { calls, restore: () => { globalThis.fetch = originalFetch; } };
}

Deno.test("account removal is authorized, scoped, and deletes Auth and photo before finalizing", async () => {
  const names = ["SUPABASE_URL", "SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY", "PUBLIC_WEB_ORIGINS"];
  const previous = new Map(names.map((name) => [name, Deno.env.get(name)]));
  Deno.env.set("SUPABASE_URL", "https://supabase.test");
  Deno.env.set("SUPABASE_ANON_KEY", "fictional-anon-key");
  Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "fictional-service-key");
  Deno.env.set("PUBLIC_WEB_ORIGINS", "https://www.qralalay.app");
  const mock = mockFetch();
  try {
    const response = await handleDeleteAccount(request());
    const payload = await response.json();
    if (response.status !== 200 || payload.data.removed !== true) throw new Error("deletion was not reported");
    const authIndex = mock.calls.findIndex((call) => call.url.endsWith(`/auth/v1/admin/users/${authUserId}`));
    const photoIndex = mock.calls.findIndex((call) => call.url.endsWith("/storage/v1/object/profile-photos"));
    const finalizeIndex = mock.calls.findIndex((call) => call.url.endsWith("/rpc/finalize_profile_account_deletion"));
    if (!(authIndex >= 0 && photoIndex > authIndex && finalizeIndex > photoIndex)) throw new Error("deletion order was not protected");
    if (mock.calls[photoIndex].body?.prefixes instanceof Array === false
      || (mock.calls[photoIndex].body?.prefixes as string[])[0] !== photoPath) throw new Error("only the selected profile photo is removed");
    if (JSON.stringify(payload).includes(authUserId) || JSON.stringify(payload).includes(photoPath)) throw new Error("private deletion context leaked");
  } finally {
    mock.restore();
    for (const [name, value] of previous) value === undefined ? Deno.env.delete(name) : Deno.env.set(name, value);
  }
});

Deno.test("account removal rejects requests without a verified bearer session", async () => {
  const response = await handleDeleteAccount(request(null));
  const payload = await response.json();
  if (response.status !== 401 || payload.error.code !== "AUTH_REQUIRED") throw new Error("unauthorized deletion request accepted");
});
