import { authenticatedRpc, corsHeaders, HttpError, jsonResponse, preflight, readJson, requireAllowedOrigin, requireString, safeError, serviceRpc } from "../_shared/http.ts";
import { buildInvitationAuthMetadata } from "../_shared/invitation-email.ts";
import { authConfirmationRedirect } from "../_shared/auth-confirmation.ts";

export async function handleResendGuardianInvitation(request: Request) {
  if (request.method === "OPTIONS") return preflight(request);
  try {
    requireAllowedOrigin(request);
    if (request.method !== "POST") throw new HttpError(405, "METHOD_NOT_ALLOWED", "Use POST.");
    const body = await readJson(request, 1_024);
    const profileId = requireString(body.profileId, "profile id", /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
    const prepared = await authenticatedRpc(request, "prepare_profile_invitation_resend", { p_profile_id: profileId }).catch((error) => {
      if (error instanceof HttpError && error.code === "22023") {
        throw new HttpError(429, "RESEND_RATE_LIMITED", error.message);
      }
      throw error;
    });
    const requestRecord = Array.isArray(prepared) ? prepared[0] : null;
    const requestId = requestRecord?.request_id;
    const email = requestRecord?.email;
    const authUserId = requestRecord?.auth_user_id;
    const fullName = requestRecord?.full_name;
    const role = requestRecord?.role;
    const barangayName = requestRecord?.barangay_name;
    if (typeof requestId !== "string" || typeof email !== "string" || typeof authUserId !== "string"
      || typeof fullName !== "string" || typeof role !== "string" || typeof barangayName !== "string") {
      throw new Error("invalid guardian invitation resend request");
    }

    const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const supabaseUrl = Deno.env.get("SUPABASE_URL")?.replace(/\/$/, "");
    if (!key || !anonKey || !supabaseUrl) throw new Error("missing auth resend configuration");
    let redirectTo: string;
    try { redirectTo = authConfirmationRedirect(Deno.env.get("AUTH_INVITE_REDIRECT_URL")); }
    catch { throw new HttpError(503, "AUTH_CONFIRMATION_NOT_CONFIGURED", "The QRAlalay confirmation page is not configured. No invitation was sent."); }
    const authUserMetadata = buildInvitationAuthMetadata({
      profile_id: profileId,
      full_name: fullName,
      role,
      barangay_name: barangayName,
    });

    try {
      const adminHeaders = { apikey: key, authorization: `Bearer ${key}`, "content-type": "application/json" };
      const adminUrl = `${supabaseUrl}/auth/v1/admin/users/${encodeURIComponent(authUserId)}`;
      const currentResponse = await fetch(adminUrl, {
        headers: adminHeaders,
        signal: AbortSignal.timeout(12_000),
      });
      const currentPayload = await currentResponse.json().catch(() => null);
      const currentUser = currentPayload?.user ?? currentPayload;
      if (!currentResponse.ok || currentUser?.id !== authUserId
        || typeof currentUser?.email !== "string" || currentUser.email.toLowerCase() !== email.toLowerCase()
        || !currentUser.invited_at || currentUser.email_confirmed_at
        || (currentUser.banned_until && new Date(currentUser.banned_until).getTime() > Date.now())) {
        throw new Error("the linked Auth account is no longer eligible for invitation resend");
      }

      const oldMetadata = currentUser.user_metadata && typeof currentUser.user_metadata === "object"
        && !Array.isArray(currentUser.user_metadata) ? currentUser.user_metadata : {};
      const updateResponse = await fetch(adminUrl, {
        method: "PUT",
        headers: adminHeaders,
        body: JSON.stringify({ user_metadata: { ...oldMetadata, ...authUserMetadata } }),
        signal: AbortSignal.timeout(12_000),
      });
      const updatedPayload = await updateResponse.json().catch(() => null);
      const updatedUser = updatedPayload?.user ?? updatedPayload;
      if (!updateResponse.ok || updatedUser?.id !== authUserId
        || typeof updatedUser?.email !== "string" || updatedUser.email.toLowerCase() !== email.toLowerCase()) {
        throw new Error("the linked Auth account email context could not be updated");
      }

      // Supabase Auth has no invite-type resend endpoint. Its supported signup
      // confirmation resend generates a fresh single-use confirmation token
      // for this existing unconfirmed user while the profile stays inactive.
      const resendUrl = new URL(`${supabaseUrl}/auth/v1/resend`);
      if (redirectTo) resendUrl.searchParams.set("redirect_to", redirectTo);
      const response = await fetch(resendUrl, {
        method: "POST",
        headers: { apikey: anonKey, authorization: `Bearer ${anonKey}`, "content-type": "application/json" },
        body: JSON.stringify({ type: "signup", email }),
        signal: AbortSignal.timeout(12_000),
      });
      if (!response.ok) throw new Error("Auth rejected the confirmation resend");
    } catch {
      await serviceRpc("complete_profile_invitation_resend", {
        p_request_id: requestId, p_profile_id: profileId, p_auth_user_id: authUserId, p_result: "auth_rejected",
      }).catch(() => {});
      throw new HttpError(502, "INVITATION_RESEND_FAILED", "The existing guardian invitation could not be resent. The account was not replaced.");
    }

    await serviceRpc("complete_profile_invitation_resend", {
      p_request_id: requestId, p_profile_id: profileId, p_auth_user_id: authUserId, p_result: "auth_accepted",
    });
    return jsonResponse({ data: { resent: true, authAccepted: true, deliveryConfirmed: false } }, 200, corsHeaders(request.headers.get("origin")));
  } catch (error) {
    return safeError(error, request);
  }
}
