import { createNotificationWorkerHandler } from "./handler.ts";

Deno.serve(createNotificationWorkerHandler());
