type DispatchOptions = {
  supabaseUrl?: string | null;
  secret?: string | null;
  fetcher?: typeof fetch;
  waitUntil?: (promise: Promise<unknown>) => void;
};

// Best-effort wake-up for the existing durable outbox. The GitHub schedule
// remains the retry/receipt safety net. This function never logs secrets or
// push content and does not delay the public request response.
export function dispatchNotificationWorkerBestEffort(options: DispatchOptions): boolean {
  const base = String(options.supabaseUrl || '').replace(/\/$/, '');
  const secret = options.secret || '';
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(base) || !secret) return false;

  const fetcher = options.fetcher ?? fetch;
  const delivery = fetcher(`${base}/functions/v1/notification-worker`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-worker-secret': secret },
    body: '{}',
    signal: AbortSignal.timeout(2_500),
  }).then(() => undefined).catch(() => undefined);
  if (options.waitUntil) options.waitUntil(delivery);
  else void delivery;
  return true;
}
