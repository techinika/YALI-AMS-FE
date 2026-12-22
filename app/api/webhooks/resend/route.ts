import { Webhook } from "svix";
import { z } from "zod";
import { service } from "@/lib/ai/server";

const event = z.object({ type: z.string(), created_at: z.string().pipe(z.coerce.date()), data: z.object({ email_id: z.uuid() }) });
const states = new Set(["delivered", "delivery_delayed", "bounced", "complained", "failed", "suppressed"]);

export async function POST(req: Request) {
  const key = process.env.RESEND_WEBHOOK_SECRET;
  if (!key) return new Response(null, { status: 503 });
  let verified: unknown;
  try { verified = new Webhook(key).verify(await req.text(), Object.fromEntries(req.headers)); }
  catch { return new Response(null, { status: 401 }); }
  const parsed = event.safeParse(verified);
  if (!parsed.success) return new Response(null, { status: 204 });
  const state = parsed.data.type.replace(/^email\./, "");
  if (!states.has(state)) return new Response(null, { status: 204 });
  const { error } = await service().rpc("record_delivery", { p_provider_id: parsed.data.data.email_id, p_state: state, p_at: parsed.data.created_at.toISOString() });
  return new Response(null, { status: error ? 503 : 204 });
}
