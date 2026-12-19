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
const defaultSleep = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

export async function verifyAuthConfirmation({ supabaseUrl, anonKey, tokenHash, type, fetchImpl = fetch, sleepImpl = defaultSleep }) {
  const base = String(supabaseUrl || '').replace(/\/$/, '');
  if (!/^https:\/\//.test(base) || !anonKey || !tokenHash || !CONFIRMATION_TYPES.has(type)) {
    return { ok: false, reason: 'invalid' };
  }
  let response = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      response = await fetchImpl(`${base}/auth/v1/verify`, {
        method: 'POST',
        headers: { apikey: anonKey, authorization: `Bearer ${anonKey}`, 'content-type': 'application/json' },
        body: JSON.stringify({ token_hash: tokenHash, type }),
        signal: AbortSignal.timeout(15000),
      });
    } catch {
      response = null;
    }
    if (response?.status === 429) return { ok: false, reason: 'rate_limited' };
    const transient = !response || response.status >= 500;
    if (!transient) break;
    if (attempt < 2) await sleepImpl(1000 * (attempt + 1));
  }
  if (!response || response.status === 429 || response.status >= 500) return { ok: false, reason: 'network' };
  if (!response.ok) return { ok: false, reason: 'invalid' };
  const payload = await response.json().catch(() => null);
  const user = payload?.user;
  const confirmed = user?.email_confirmed_at || user?.confirmed_at || user?.email_confirmed === true;
  if (!confirmed) return { ok: false, reason: 'invalid' };

  // The managed auth.users table cannot host project-owned confirmation
  // triggers. Use the short-lived session returned by Auth to call the
  // self-scoped RPC; neither token is persisted or returned from this module.
  const accessToken = payload?.access_token;
  if (typeof accessToken !== 'string' || !accessToken) return { ok: true, activation: 'check_failed' };
  try {
    const activationResponse = await fetchImpl(`${base}/rest/v1/rpc/activate_current_pre_authorized_profile`, {
      method: 'POST',
      headers: {
        apikey: anonKey,
        authorization: `Bearer ${accessToken}`,
        'content-type': 'application/json',
      },
      body: '{}',
      signal: AbortSignal.timeout(15000),
    });
    if (!activationResponse.ok) return { ok: true, activation: 'check_failed' };
    const activated = await activationResponse.json().catch(() => null);
    return { ok: true, activation: activated === true ? 'activated' : activated === false ? 'not_eligible' : 'check_failed' };
  } catch {
    return { ok: true, activation: 'check_failed' };
  }
}
