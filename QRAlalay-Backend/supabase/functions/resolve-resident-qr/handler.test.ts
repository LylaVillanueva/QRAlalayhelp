import { handleResolveResidentQr } from './handler.ts';

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

Deno.test('QR profile resolution authenticates the caller and sends only the token hash to the scoped RPC', async () => {
  const names = ['SUPABASE_URL', 'SUPABASE_ANON_KEY'];
  const prior = new Map(names.map((name) => [name, Deno.env.get(name)]));
  const oldFetch = globalThis.fetch;
  const residentId = '98400000-0000-4000-8000-000000000001';
  const rpcBody: { value: Record<string, unknown> | null } = { value: null };
  Deno.env.set('SUPABASE_URL', 'https://supabase.test');
  Deno.env.set('SUPABASE_ANON_KEY', 'test-anon-key');
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith('/auth/v1/user')) return new Response(JSON.stringify({ id: 'test-auth-user' }), { status: 200 });
    if (url.endsWith('/rest/v1/rpc/resolve_resident_qr')) {
      rpcBody.value = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return new Response(JSON.stringify(residentId), { status: 200 });
    }
    throw new Error('Unexpected request');
  }) as typeof fetch;
  try {
    const response = await handleResolveResidentQr(new Request('https://edge.test/resolve-resident-qr', {
      method: 'POST', headers: { authorization: 'Bearer test-user-token', 'content-type': 'application/json' },
      body: JSON.stringify({ token: 'q'.repeat(40) }),
    }));
    const body = await response.json();
    assert(response.status === 200 && body.data.residentId === residentId, 'authorized resolver returns only the internal resident ID');
    const capturedRpcBody = rpcBody.value;
    assert(typeof capturedRpcBody?.p_token_hash === 'string' && capturedRpcBody.p_token_hash.length === 64, 'RPC receives the SHA-256 hash, never the QR token');
  } finally {
    globalThis.fetch = oldFetch;
    for (const [name, value] of prior) value === undefined ? Deno.env.delete(name) : Deno.env.set(name, value);
  }
});

Deno.test('QR profile resolution rejects unauthenticated calls before touching the database', async () => {
  const oldFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (async () => { calls++; throw new Error('database must not be reached'); }) as typeof fetch;
  try {
    const response = await handleResolveResidentQr(new Request('https://edge.test/resolve-resident-qr', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: 'q'.repeat(40) }),
    }));
    assert(response.status === 401 && calls === 0, 'missing JWT is rejected before RPC access');
  } finally { globalThis.fetch = oldFetch; }
});
