import { buildInvitationAuthMetadata, QRALALAY_ANDROID_APK_DOWNLOAD_URL } from "./invitation-email.ts";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

Deno.test("invitation metadata uses the verified APK URL and database profile context", () => {
  const metadata = buildInvitationAuthMetadata({
    profile_id: "00000000-0000-4000-8000-000000000001",
    full_name: "  Jaja Example  ",
    role: "responder",
    barangay_name: "  Barangay 206  ",
  });
  assert(QRALALAY_ANDROID_APK_DOWNLOAD_URL === "https://expo.dev/artifacts/eas/1IVT0kVjPLB6kZnHBFYld3zq7YqAcZIVdXvecXqNBbs.apk", "the central APK link points to the new public release artifact");
  assert(metadata.qralalay_full_name === "Jaja Example", "the name is trimmed before email rendering");
  assert(metadata.qralalay_role_label === "Barangay Responder", "the role label is user-friendly");
  assert(metadata.qralalay_barangay_name === "Barangay 206", "the barangay comes from the authorized database context");
  assert(metadata.qralalay_apk_download_url === QRALALAY_ANDROID_APK_DOWNLOAD_URL, "every invite uses the centralized APK URL");
  assert(!("token" in metadata) && !("confirmation_url" in metadata), "activation secrets are never copied into metadata");
});

Deno.test("invitation metadata provides Filipino role labels and rejects unknown roles", () => {
  const guardian = buildInvitationAuthMetadata({
    profile_id: "00000000-0000-4000-8000-000000000002",
    full_name: "Guardian Example",
    role: "guardian",
    barangay_name: "Barangay 206",
  });
  assert(guardian.qralalay_role_label_fil === "Guardian", "the bilingual template receives the guardian label");
  let rejected = false;
  try {
    buildInvitationAuthMetadata({
      profile_id: "00000000-0000-4000-8000-000000000003",
      full_name: "Example",
      role: "superuser",
      barangay_name: "Barangay 206",
    });
  } catch { rejected = true; }
  assert(rejected, "unsupported roles cannot be injected into invitation metadata");
});

Deno.test("invitation template uses the deliberate confirmation route and gives bilingual setup steps", async () => {
  const template = await Deno.readTextFile(new URL("../../templates/invite.html", import.meta.url));
  const confirmationTemplate = await Deno.readTextFile(new URL("../../templates/confirmation.html", import.meta.url));
  const config = await Deno.readTextFile(new URL("../../config.toml", import.meta.url));
  assert(template.includes("/auth/confirm") && template.includes("{{ .TokenHash }}") && template.includes("type=invite"), "invite email uses the public confirmation route and hashed one-use token");
  assert(!template.includes("{{ .ConfirmationURL }}"), "an email scanner cannot consume a direct Auth link");
  assert(confirmationTemplate.includes("/auth/confirm") && confirmationTemplate.includes("type=signup"), "resend confirmations use the public page too");
  assert(confirmationTemplate.includes("{{ .Data.qralalay_apk_download_url }}"), "resend confirmation emails include the current APK from the same trusted metadata");
  assert(template.includes("{{ .Data.qralalay_apk_download_url }}"), "the app download button uses centralized metadata");
  assert(template.includes("{{ .Data.qralalay_full_name }}") && template.includes("{{ .Data.qralalay_role_label }}"), "the invitation identifies the recipient and assigned role");
  assert(template.includes("one-time code") && template.includes("do not need to create a password"), "sign-in instructions match the OTP flow");
  assert(template.includes("lang=\"fil\"") && template.includes("Kumpirmahin muna ang email"), "Filipino onboarding instructions are present");
  assert(template.includes("activate automatically") && template.includes("official has approved the guardian relationship"), "the invite explains eligible automatic activation while keeping guardian approval separate");
  assert(template.includes("sign in with a one-time email code") && template.includes("resend the invitation from Manage Users"), "expired-link recovery offers OTP sign-in or an official resend without inventing an expiry period");
  assert(config.includes('[auth.email.template.confirmation]\nsubject = "Confirm your QRAlalay invitation email"\ncontent_path = "./supabase/templates/confirmation.html"'), "existing-account confirmation resends use the dedicated branded confirmation template");
  assert(config.includes('[auth.email.template.invite]\nsubject = "Your QRAlalay account invitation"\ncontent_path = "./supabase/templates/invite.html"'), "new invitations use the same branded template");
});
