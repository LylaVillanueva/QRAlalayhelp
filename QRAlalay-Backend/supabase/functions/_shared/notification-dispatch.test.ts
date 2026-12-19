import { dispatchNotificationWorkerBestEffort } from './notification-dispatch.ts';

Deno.test('notification worker wake-up is authenticated, bounded, and secret-free from body', async () => {
  let captured: { url?: string; init?: RequestInit } = {};
  let waited: Promise<unknown> | null = null;
  const scheduled = dispatchNotificationWorkerBestEffort({
    supabaseUrl: 'https://test-project.supabase.co',
    secret: 'synthetic-worker-secret',
    waitUntil: (promise) => { waited = promise; },
    fetcher: async (input, init) => {
      captured = { url: String(input), init };
      return new Response(null, { status: 202 });
    },
  });
  await waited;
  if (!scheduled) throw new Error('valid configuration should schedule dispatch');
  if (captured.url !== 'https://test-project.supabase.co/functions/v1/notification-worker') throw new Error('worker URL is scoped to Supabase');
  if ((captured.init?.headers as Record<string, string>)['x-worker-secret'] !== 'synthetic-worker-secret') throw new Error('worker call uses the existing secret header');
  if (captured.init?.body !== '{}') throw new Error('no resident or request payload is forwarded');
});

Deno.test('notification dispatch does nothing without its secret or for a non-Supabase URL', () => {
  let calls = 0;
  const fetcher = async () => { calls += 1; return new Response(null); };
  if (dispatchNotificationWorkerBestEffort({ supabaseUrl: 'https://test-project.supabase.co', fetcher }) !== false) throw new Error('missing secret is disabled');
  if (dispatchNotificationWorkerBestEffort({ supabaseUrl: 'https://attacker.example', secret: 'test', fetcher }) !== false) throw new Error('external target is rejected');
  if (calls !== 0) throw new Error('invalid configuration does not call a host');
});
