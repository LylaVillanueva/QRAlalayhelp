import { authenticatedRpc, corsHeaders, HttpError, jsonResponse, preflight, readJson, requireString, safeError, sha256Hex } from '../_shared/http.ts';

export async function handleResolveResidentQr(request: Request) {
  if (request.method === 'OPTIONS') return preflight(request);
  try {
    if (request.method !== 'POST') throw new HttpError(405, 'METHOD_NOT_ALLOWED', 'Use POST.');
    const body = await readJson(request, 1_024);
    const token = requireString(body.token, 'QR credential', /^[A-Za-z0-9_-]{32,64}$/);
    const residentId = await authenticatedRpc(request, 'resolve_resident_qr', { p_token_hash: await sha256Hex(token) });
    if (typeof residentId !== 'string' || !/^[0-9a-f-]{36}$/i.test(residentId)) throw new HttpError(404, 'QR_NOT_AVAILABLE', 'This QR code is not available to this account.');
    return jsonResponse({ data: { residentId } }, 200, corsHeaders(request.headers.get('origin')));
  } catch (error) {
    return safeError(error, request);
  }
}
