import { createNotificationWorkerHandler } from "./handler.ts";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function request(secret: string, body = "{}", method = "POST") {
  return new Request("https://edge.test/notification-worker", {
    method,
    headers: { "x-worker-secret": secret, "content-type": "application/json" },
    body: method === "GET" ? undefined : body,
  });
}

Deno.test("the worker rejects unauthorized requests before touching the outbox", async () => {
  let rpcCount = 0;
  const handler = createNotificationWorkerHandler({ getEnv: () => "worker-secret-test-only", rpc: async () => { rpcCount += 1; return []; } });
  const response = await handler(request("wrong-secret"));
  const body = await response.json();
  assert(response.status === 401 && body.error.code === "WORKER_AUTH_REQUIRED", "wrong worker secret is rejected");
  assert(rpcCount === 0, "unauthorized requests never claim notifications");
});

Deno.test("the worker sends generic push content, records tickets, checks receipts, and leaves location cleanup separate", async () => {
  const calls: Array<{ name: string; args: Record<string, unknown> }> = [];
  const pushBodies: unknown[] = [];
  const handler = createNotificationWorkerHandler({
    getEnv: (name) => name === "NOTIFICATION_WORKER_SECRET" ? "worker-secret-test-only" : undefined,
    rpc: async (name, args) => {
      calls.push({ name, args });
      if (name === "claim_notification_batch") return [
        { outbox_id: "outbox-1", lease_token: "lease-1", expo_token: "ExpoPushToken[test-only-1]", event_id: "event-1", event_type: "guardian_relationship_approved" },
        { outbox_id: "outbox-2", lease_token: "lease-1", expo_token: "ExpoPushToken[test-only-2]", event_id: "event-2", event_type: "case_closed" },
      ];
      if (name === "claim_notification_receipts") return [
        { outbox_id: "outbox-1", lease_token: "lease-2", provider_ticket_id: "ticket-1" },
        { outbox_id: "outbox-2", lease_token: "lease-2", provider_ticket_id: "ticket-2" },
      ];
      if (name === "cleanup_public_request_buckets") return 3;
      return true;
    },
    fetcher: async (input, init) => {
      if (String(input) === "https://exp.host/--/api/v2/push/send") {
        pushBodies.push(JSON.parse(String(init?.body)));
        return new Response(JSON.stringify({ data: [
          { status: "ok", id: "ticket-1" },
          { status: "error", details: { error: "DeviceNotRegistered" } },
        ] }), { status: 200 });
      }
      return new Response(JSON.stringify({ data: {
        "ticket-1": { status: "ok" },
        "ticket-2": { status: "error", details: { error: "DeviceNotRegistered" } },
      } }), { status: 200 });
    },
  });
  const response = await handler(request("worker-secret-test-only"));
  const body = await response.json();
  assert(response.status === 200 && body.data.sent === 2 && body.data.receipts === 2, "outbox delivery and receipts complete");
  assert(pushBodies.length === 1 && Array.isArray(pushBodies[0]) && pushBodies[0].length === 2, "two pending notices use one bounded Expo batch request");
  const pushPayload = JSON.stringify(pushBodies[0]);
  assert(pushPayload.includes("event-1") && pushPayload.includes("event-2"), "the batch keeps each event reference in order");
  assert(!pushPayload.match(/resident|coordinate|medical|requestToken/i), "push payloads contain no private details");
  assert((pushBodies[0] as Array<Record<string, unknown>>).every((message) => message.channelId === "emergency-alerts"), "every push targets the configured high-importance Android channel");
  assert(calls.some((call) => call.name === "finish_notification_attempt" && call.args.p_provider_ticket_id === "ticket-1"), "provider ticket is persisted");
  assert(calls.some((call) => call.name === "finish_notification_attempt" && call.args.p_error_code === "DeviceNotRegistered" && call.args.p_permanent_failure === true), "invalid device tokens are marked permanently failed");
  assert(calls.some((call) => call.name === "finish_notification_receipt" && call.args.p_receipt_status === "ok"), "delivery receipt is persisted");
  assert(calls.some((call) => call.name === "cleanup_public_request_buckets"), "bounded public request quota cleanup still runs");
  assert(!calls.some((call) => call.name === "cleanup_expired_location_shares"), "the worker does not duplicate the independent location cleanup schedule");
  assert(JSON.stringify(pushBodies[0]).includes("There is an update to a case you can access. Sign in to view it."), "push previews stay generic");
});

Deno.test("invalid JSON is rejected before the worker claims jobs", async () => {
  let rpcCount = 0;
  const handler = createNotificationWorkerHandler({ getEnv: () => "worker-secret-test-only", rpc: async () => { rpcCount += 1; return []; } });
  const response = await handler(request("worker-secret-test-only", "not-json"));
  const body = await response.json();
  assert(response.status === 400 && body.error.code === "INVALID_JSON", "malformed payload is rejected");
  assert(rpcCount === 0, "invalid payload cannot claim jobs");
});
