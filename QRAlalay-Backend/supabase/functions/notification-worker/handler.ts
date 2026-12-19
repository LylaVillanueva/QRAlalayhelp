import { HttpError, jsonResponse, safeError, serviceRpc } from "../_shared/http.ts";

const EXPO_URL = "https://exp.host/--/api/v2/push/send";
const EXPO_RECEIPTS_URL = "https://exp.host/--/api/v2/push/getReceipts";

type Dependencies = {
  getEnv?: (name: string) => string | undefined;
  rpc?: (name: string, args: Record<string, unknown>) => Promise<unknown>;
  fetcher?: typeof fetch;
};

type ExpoTicket = {
  status?: unknown;
  id?: unknown;
  details?: { error?: unknown } | null;
};

export function createNotificationWorkerHandler(dependencies: Dependencies = {}) {
  const getEnv = dependencies.getEnv ?? ((name) => Deno.env.get(name));
  const rpc = dependencies.rpc ?? serviceRpc;
  const fetcher = dependencies.fetcher ?? fetch;

  return async (request: Request) => {
    try {
      if (request.method !== "POST") throw new HttpError(405, "METHOD_NOT_ALLOWED", "Use POST.");
      const configuredSecret = getEnv("NOTIFICATION_WORKER_SECRET") ?? "";
      const suppliedSecret = request.headers.get("x-worker-secret") ?? "";
      if (!configuredSecret || !constantTimeEqual(suppliedSecret, configuredSecret)) {
        throw new HttpError(401, "WORKER_AUTH_REQUIRED", "Worker authentication required.");
      }
      const body = await request.text();
      if (new TextEncoder().encode(body).byteLength > 128) throw new HttpError(413, "PAYLOAD_TOO_LARGE", "Request is too large.");
      if (body.trim()) {
        try {
          const parsed = JSON.parse(body);
          if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("invalid object");
        } catch {
          throw new HttpError(400, "INVALID_JSON", "Send a valid JSON object.");
        }
      }
      const sent = await sendPending({ getEnv, rpc, fetcher });
      const receipts = await checkReceipts({ getEnv, rpc, fetcher });
      // Precise-location expiry is handled by its own existing pg_cron job.
      // This worker only cleans public request quota buckets as a bounded task.
      const expiredRateBuckets = await rpc("cleanup_public_request_buckets", { p_limit: 1_000 });
      return jsonResponse({ data: { sent, receipts, expiredRateBuckets } });
    } catch (error) {
      return safeError(error, request);
    }
  };
}

async function sendPending({ getEnv, rpc, fetcher }: Required<Dependencies>) {
  const claimed = await rpc("claim_notification_batch", { p_limit: 50 });
  const rows = Array.isArray(claimed) ? claimed : [];
  if (rows.length === 0) return 0;
  const accessToken = getEnv("EXPO_ACCESS_TOKEN");
  const headers: Record<string, string> = {
    "content-type": "application/json",
    accept: "application/json",
    ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}),
  };
  let response: Response;
  let payload: any;
  try {
    response = await fetcher(EXPO_URL, {
      method: "POST",
      headers,
      body: JSON.stringify(rows.map((row) => ({
        to: row.expo_token,
        title: "QRAlalay assistance update",
        body: "There is an update to a case you can access. Sign in to view it.",
        data: { eventId: row.event_id },
        channelId: "emergency-alerts",
        sound: "default",
        priority: "high",
      }))),
      signal: AbortSignal.timeout(12_000),
    });
    payload = await response.json().catch(() => null);
  } catch {
    for (const row of rows as Array<Record<string, unknown>>) {
      await rpc("finish_notification_attempt", {
        p_outbox_id: row.outbox_id,
        p_lease_token: row.lease_token,
        p_provider_ticket_id: null,
        p_error_code: "provider_unavailable",
        p_permanent_failure: false,
      }).catch(() => undefined);
    }
    return rows.length;
  }

  const tickets = Array.isArray(payload?.data)
    ? payload.data
    : rows.length === 1 && payload?.data && typeof payload.data === "object" ? [payload.data] : [];
  const globalCode = typeof payload?.errors?.[0]?.code === "string" ? safeCode(payload.errors[0].code) : "provider_error";
  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index] as Record<string, unknown>;
    const ticket: ExpoTicket | null = tickets[index] && typeof tickets[index] === "object" ? tickets[index] as ExpoTicket : null;
    if (response.ok && ticket?.status === "ok" && typeof ticket.id === "string") {
      await rpc("finish_notification_attempt", {
        p_outbox_id: row.outbox_id,
        p_lease_token: row.lease_token,
        p_provider_ticket_id: ticket.id,
        p_error_code: null,
        p_permanent_failure: false,
      }).catch(() => undefined);
      continue;
    }
    const rawCode = typeof ticket?.details?.error === "string" ? ticket.details.error : globalCode;
    await rpc("finish_notification_attempt", {
      p_outbox_id: row.outbox_id,
      p_lease_token: row.lease_token,
      p_provider_ticket_id: null,
      p_error_code: safeCode(rawCode),
      p_permanent_failure: rawCode === "DeviceNotRegistered" || (!response.ok && response.status >= 400 && response.status < 500 && response.status !== 429),
    }).catch(() => undefined);
  }
  return rows.length;
}

async function checkReceipts({ getEnv, rpc, fetcher }: Required<Dependencies>) {
  const claimed = await rpc("claim_notification_receipts", { p_limit: 100 });
  const rows = Array.isArray(claimed) ? claimed : [];
  if (rows.length === 0) return 0;
  const accessToken = getEnv("EXPO_ACCESS_TOKEN");
  const headers: Record<string, string> = { "content-type": "application/json", accept: "application/json" };
  if (accessToken) headers.authorization = `Bearer ${accessToken}`;
  let receipts: Record<string, { status?: string; details?: { error?: string } }> = {};
  try {
    const response = await fetcher(EXPO_RECEIPTS_URL, {
      method: "POST",
      headers,
      body: JSON.stringify({ ids: rows.map((row) => row.provider_ticket_id) }),
      signal: AbortSignal.timeout(12_000),
    });
    if (!response.ok) throw new Error("receipt provider unavailable");
    const payload = await response.json().catch(() => null);
    receipts = payload?.data ?? {};
  } catch {
    for (const row of rows) {
      await rpc("finish_notification_receipt", {
        p_outbox_id: row.outbox_id, p_lease_token: row.lease_token,
        p_receipt_status: "pending", p_error_code: null,
      }).catch(() => undefined);
    }
    return rows.length;
  }
  for (const row of rows) {
    const receipt = receipts[row.provider_ticket_id];
    const status = receipt?.status === "ok" ? "ok" : receipt?.status === "error" ? "error" : "pending";
    const errorCode = typeof receipt?.details?.error === "string" ? safeCode(receipt.details.error) : null;
    await rpc("finish_notification_receipt", {
      p_outbox_id: row.outbox_id,
      p_lease_token: row.lease_token,
      p_receipt_status: status,
      p_error_code: errorCode,
    }).catch(() => undefined);
  }
  return rows.length;
}

function safeCode(value: string) {
  return /^[A-Za-z0-9_-]{1,80}$/.test(value) ? value : "provider_error";
}

function constantTimeEqual(left: string, right: string) {
  const a = new TextEncoder().encode(left);
  const b = new TextEncoder().encode(right);
  let difference = a.length ^ b.length;
  const length = Math.max(a.length, b.length);
  for (let index = 0; index < length; index += 1) difference |= (a[index] ?? 0) ^ (b[index] ?? 0);
  return difference === 0;
}
