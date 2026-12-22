import { timingSafeEqual } from "node:crypto";

export function isScheduler(req: Request) {
  const encoder = new TextEncoder();
  const secret = encoder.encode(Deno.env.get("CRON_SECRET")?.trim() || "");
  const provided = encoder.encode(req.headers.get("x-cron-secret") || "");
  return secret.length > 0 && provided.length === secret.length && timingSafeEqual(provided, secret);
}
