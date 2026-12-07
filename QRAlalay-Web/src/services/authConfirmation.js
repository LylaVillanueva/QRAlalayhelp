const CONFIRMATION_TYPES = new Set(['invite', 'signup', 'email']);

export function parseAuthConfirmationSearch(search) {
  const params = new URLSearchParams(search || '');
  const tokenHash = params.get('token_hash');
  const type = params.get('type');
  if (!tokenHash || !/^[A-Za-z0-9_-]{20,256}$/.test(tokenHash) || !CONFIRMATION_TYPES.has(type)) {
    return { valid: false, tokenHash: null, type: null };
  }
  return { valid: true, tokenHash, type };
}

// Call only after an explicit user action. The raw Auth response (including
// any returned session tokens) remains in memory and is never persisted/logged.
export async function verifyAuthConfirmation({ supabaseUrl, anonKey, tokenHash, type, fetchImpl = fetch }) {
  const base = String(supabaseUrl || '').replace(/\/$/, '');
  if (!/^https:\/\//.test(base) || !anonKey || !tokenHash || !CONFIRMATION_TYPES.has(type)) {
    return { ok: false, reason: 'invalid' };
  }
  let response;
  try {
    response = await fetchImpl(`${base}/auth/v1/verify`, {
      method: 'POST',
      headers: { apikey: anonKey, authorization: `Bearer ${anonKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({ token_hash: tokenHash, type }),
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    return { ok: false, reason: 'network' };
  }
  if (!response.ok) return { ok: false, reason: 'invalid' };
  const payload = await response.json().catch(() => null);
  const user = payload?.user;
  const confirmed = user?.email_confirmed_at || user?.confirmed_at || user?.email_confirmed === true;
  return confirmed ? { ok: true } : { ok: false, reason: 'invalid' };
}
