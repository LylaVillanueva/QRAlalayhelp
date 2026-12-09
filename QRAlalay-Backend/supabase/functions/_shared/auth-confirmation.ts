export const PUBLIC_AUTH_CONFIRMATION_URL = "https://www.qralalay.app/auth/confirm";

// Fail closed when a stale secret points to localhost, a preview host, or an
// arbitrary redirect. Missing configuration safely uses the official URL.
export function authConfirmationRedirect(configured: string | undefined) {
  if (!configured?.trim()) return PUBLIC_AUTH_CONFIRMATION_URL;
  let parsed: URL;
  try { parsed = new URL(configured.trim()); }
  catch { throw new Error("invalid auth confirmation redirect"); }
  if (parsed.protocol !== "https:" || parsed.origin !== "https://www.qralalay.app"
    || parsed.pathname !== "/auth/confirm" || parsed.search || parsed.hash
    || parsed.username || parsed.password) {
    throw new Error("invalid auth confirmation redirect");
  }
  return PUBLIC_AUTH_CONFIRMATION_URL;
}
