export const QRALALAY_ANDROID_APK_DOWNLOAD_URL =
  "https://expo.dev/accounts/lylaa04/projects/QRAlalay/builds/ec6cd538-07c2-487d-97cd-1519a9d5fc26";

const ROLE_LABELS: Record<string, { en: string; fil: string }> = {
  official: { en: "Barangay Official", fil: "Opisyal ng Barangay" },
  responder: { en: "Barangay Responder", fil: "Tagatugon ng Barangay" },
  guardian: { en: "Guardian", fil: "Guardian" },
  resident: { en: "Resident", fil: "Residente" },
};

export type InvitationEmailContext = {
  profile_id: string;
  full_name: string;
  role: string;
  barangay_name: string;
};

/**
 * Auth user metadata is used only to personalize the transactional email.
 * Profile role, barangay scope, activation, and access remain database-owned.
 */
export function buildInvitationAuthMetadata(context: InvitationEmailContext) {
  const labels = ROLE_LABELS[context.role];
  if (!labels || !context.profile_id || !context.full_name?.trim() || !context.barangay_name?.trim()) {
    throw new Error("Invalid invitation email context");
  }
  return {
    qralalay_profile_id: context.profile_id,
    qralalay_full_name: context.full_name.trim(),
    qralalay_role: context.role,
    qralalay_role_label: labels.en,
    qralalay_role_label_fil: labels.fil,
    qralalay_barangay_name: context.barangay_name.trim(),
    qralalay_apk_download_url: QRALALAY_ANDROID_APK_DOWNLOAD_URL,
  };
}
