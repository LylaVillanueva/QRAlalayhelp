import { authenticatedRpc, corsHeaders, HttpError, jsonResponse, preflight, readJson, requireAllowedOrigin, requireString, safeError, serviceRpc } from "../_shared/http.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function handleDeleteAccount(request: Request) {
  if (request.method === "OPTIONS") return preflight(request);
  try {
    requireAllowedOrigin(request);
    if (request.method !== "POST") throw new HttpError(405, "METHOD_NOT_ALLOWED", "Use POST.");
    const body = await readJson(request, 1_024);
    const profileId = requireString(body.profileId, "profile id", UUID);
    const reason = requireString(body.reason, "reason").trim();
    if (reason.length < 3 || reason.length > 500) throw new HttpError(400, "INVALID_INPUT", "Enter a short account removal reason.");

    // The authenticated RPC checks official role, barangay scope, unused state,
    // dependency references, and records the request before service actions.
    const requestId = await authenticatedRpc(request, "prepare_profile_account_deletion", {
      p_profile_id: profileId, p_reason: reason,
    });
    if (typeof requestId !== "string" || !UUID.test(requestId)) throw new Error("invalid deletion request context");

    const contextRows = await serviceRpc("get_profile_account_deletion_context", { p_request_id: requestId });
    const context = Array.isArray(contextRows) ? contextRows[0] : null;
    if (!context || context.target_profile_id !== profileId
      || (context.auth_user_id !== null && (typeof context.auth_user_id !== "string" || !UUID.test(context.auth_user_id)))) {
      throw new Error("invalid deletion request context");
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")?.replace(/\/$/, "");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !serviceKey) throw new Error("missing account removal configuration");

    if (context.auth_user_id) {
      const deleteAuth = await fetch(`${supabaseUrl}/auth/v1/admin/users/${encodeURIComponent(context.auth_user_id)}`, {
        method: "DELETE",
        headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}` },
        signal: AbortSignal.timeout(12_000),
      });
      // A retry after a network interruption can encounter an already removed
      // Auth user. Only its known ID from the private deletion request is used.
      if (!deleteAuth.ok && deleteAuth.status !== 404) throw new Error("Auth account removal incomplete");
    }

    const photoPath = context.profile_photo_path;
    if (photoPath !== null && photoPath !== undefined) {
      if (typeof photoPath !== "string" || !photoPath.startsWith(`profiles/${profileId}/`)
        || !/^profiles\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|png|webp)$/i.test(photoPath)) {
        throw new Error("invalid profile photo deletion path");
      }
      const removePhoto = await fetch(`${supabaseUrl}/storage/v1/object/profile-photos`, {
        method: "DELETE",
        headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}`, "content-type": "application/json" },
        body: JSON.stringify({ prefixes: [photoPath] }),
        signal: AbortSignal.timeout(12_000),
      });
      if (!removePhoto.ok && removePhoto.status !== 404) throw new Error("profile photo removal incomplete");
    }

    const finalized = await serviceRpc("finalize_profile_account_deletion", { p_request_id: requestId });
    if (finalized !== true) throw new Error("account removal was not finalized");
    return jsonResponse({ data: { removed: true } }, 200, corsHeaders(request.headers.get("origin")));
  } catch (error) {
    return safeError(error, request);
  }
}
