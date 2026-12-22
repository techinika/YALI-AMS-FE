import { strict as assert } from "node:assert";
import { createClient } from "npm:@supabase/supabase-js@2";
import { dispatch } from "./email-queue.ts";
import { notificationTemplateEmail } from "./email-templates.ts";

Deno.test("notification plaintext preserves links and preferences", () => {
  const result = notificationTemplateEmail({ firstName: "A & B", appUrl: "https://app.example", title: "News",
    rawMessage: '<p>Welcome [name]</p><a href="/event">Register</a>' });
  assert.match(result.text, /Welcome A & B/);
  assert.match(result.text, /https:\/\/app.example\/event/);
  assert.match(result.text, /settings\?tab=notifications/);
});

Deno.test("transient failures retry with the same provider key and recipient opt-out stops delivery", async () => {
  const original = globalThis.fetch;
  const oldKey = Deno.env.get("RESEND_API_KEY"), oldFrom = Deno.env.get("EMAIL_FROM");
  const item = { id: crypto.randomUUID(), lease: crypto.randomUUID(), attempts: 1, first_attempt_at: new Date().toISOString(),
    category: "announcement", recipient_name: "Aline", body: "Hi [name]", subject: "News" };
  let optOut = false;
  const keys: string[] = [];
  const states: string[] = [];
  try {
    Deno.env.set("RESEND_API_KEY", "fake");
    Deno.env.set("EMAIL_FROM", "chapter@example.org");
    globalThis.fetch = async (input, init) => {
      const req = new Request(input, init);
      const url = new URL(req.url);
      if (url.host === "api.resend.com") {
        keys.push(req.headers.get("Idempotency-Key") || "");
        return keys.length === 1 ? new Response(null, { status: 429 }) : Response.json({ id: crypto.randomUUID() });
      }
      if (url.pathname.endsWith("/claim_email_queue_batch")) return Response.json([item]);
      if (url.pathname.endsWith("/delivery_recipient")) return Response.json({ email: "member@example.org", reason: optOut ? "Opted out" : null });
      if (req.method === "PATCH" && url.searchParams.get("lease") === `eq.${item.lease}`) {
        states.push((await req.json()).status);
        return Response.json({ id: item.id });
      }
      throw Error("Unexpected request");
    };
    const db = createClient("https://db.example", "fake", { auth: { persistSession: false, autoRefreshToken: false } });
    const run = () => dispatch(db, "https://app.example");
    assert.equal((await run()).deferred, 1);
    item.attempts++;
    assert.equal((await run()).sent, 1);
    optOut = true;
    assert.equal((await run()).skipped, 1);
    assert.deepEqual(keys, [`ams/${item.id}`, `ams/${item.id}`]);
    assert.deepEqual(states, ["pending", "sent", "skipped"]);
  } finally {
    globalThis.fetch = original;
    for (const [key,value] of Object.entries({ RESEND_API_KEY: oldKey, EMAIL_FROM: oldFrom })) {
      if (value === undefined) Deno.env.delete(key); else Deno.env.set(key, value);
    }
  }
});
