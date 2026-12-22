import { createClient } from "npm:@supabase/supabase-js@2";
import { isScheduler } from "../_shared/cron.ts";
import { z } from "npm:zod@4";
import { clean, provisioner, updateMember } from "./member.ts";
import { notificationTemplateEmail, testEmail } from "../_shared/email-templates.ts";
import { dispatch } from "../_shared/email-queue.ts";
import { resendConfigured, sendEmail } from "../_shared/resend.ts";

const campaign = z.object({
  requestId: z.uuid(), title: z.string().trim().min(1).max(160), message: z.string().trim().min(1).max(20000),
  templateUsage: z.string().max(100).nullish(), link: z.string().max(2048).nullish(),
  sendInApp: z.boolean(), sendEmail: z.boolean(), scheduledFor: z.iso.datetime().nullish(),
  audience: z.object({ cohortId: z.number().int().positive().nullish(), trackId: z.string().nullish(),
    status: z.enum(["active", "inactive", "invited"]).nullish(), onlyIncomplete: z.boolean().optional() }),
}).refine(c => c.sendInApp || c.sendEmail);

function applicationOrigin() {
  const base = Deno.env.get("APP_URL") || Deno.env.get("SITE_URL") || Deno.env.get("NEXT_PUBLIC_SITE_URL");
  if (!base) return null;
  try {
    const url = new URL(base);
    if (url.protocol === "https:" || (url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname))) return url.origin;
  } catch { return null; }
  return null;
}

Deno.serve(async req => {
  const appUrl = applicationOrigin();
  const origin = req.headers.get("origin") || "";
  const origins = [appUrl, ...(Deno.env.get("ALLOWED_ORIGINS") || "").split(",").map(s => s.trim())];
  const headers = { "Access-Control-Allow-Origin": origins.includes(origin) ? origin : appUrl || "null", Vary: "Origin",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
  const json = (value: unknown, status = 200) => Response.json(value, { status, headers });
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  if (req.method !== "POST") return json({ error: "POST required" }, 405);
  if (!appUrl) return json({ error: "Configure a trusted APP_URL." }, 503);
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false, autoRefreshToken: false } });
  try {
    const body = await req.json();
    const action = body?.action;
    const cron = isScheduler(req);
    let me = "", callerEmail = "", firstName = "", admin = false;
    if (cron) {
      if (action !== "dispatch-email-queue") return json({ error: "Invalid cron operation" }, 403);
    } else {
      const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
      if (!token) return json({ error: "Sign in required" }, 401);
      const { data: { user }, error } = await db.auth.getUser(token);
      if (error || !user) return json({ error: "Sign in required" }, 401);
      me = user.id;
      callerEmail = user.email || "";
      const { data } = await db.from("profiles").select("role,status,first_name").eq("id", me).maybeSingle().throwOnError();
      admin = data?.role === "admin";
      if (data?.status !== "active" || (!admin && !(action === "update" && body.userId === me))) return json({ error: "Active membership and appropriate role required" }, 403);
      firstName = data.first_name;
    }

    if (action === "dispatch-email-queue") {
      if (!cron && !resendConfigured()) await db.rpc("publish_campaigns").throwOnError();
      const remindersQueued = !cron && body.runProfileReminderCron ? (await db.rpc("generate_profile_update_notifications").throwOnError()).data : 0;
      const result = await dispatch(db, appUrl, { limit: Number(body.limit) });
      return json({ remindersQueued, ...result }, cron && !result.emailConfigured ? 503 : 200);
    }
    if (action === "retry-email-queue-item") {
      const id = z.uuid().parse(body.id);
      const { data } = await db.from("email_queue").update({ status: "pending", scheduled_for: new Date().toISOString(), last_error: null })
        .eq("id", id).eq("status", "failed").select("id").maybeSingle().throwOnError();
      if (!data) return json({ error: "Failed email not found" }, 404);
      return json({ retried: true, dispatch: await dispatch(db, appUrl, { id }) });
    }
    if (action === "send-broadcast") {
      const payload = campaign.parse(body);
      const { data } = await db.rpc("schedule_campaign", { p_admin: me, p_id: payload.requestId, p_body: payload }).throwOnError();
      return json({ ...data, dispatch: null });
    }
    if (action === "send-profile-nudges") {
      const filter = z.object({ userIds: z.array(z.uuid()).min(1).optional(), force: z.boolean().optional(), search: z.string().max(200).nullish(),
        cohortId: z.number().int().nullish(), missingField: z.enum(["bio", "location", "track", "organization"]).nullish() }).parse(body);
      const { data } = await db.rpc("queue_reminders", { p_filter: filter }).throwOnError();
      return json({ ...data, dispatch: null });
    }
    if (action === "send-template-email" || action === "send-test-email") {
      const to = z.email().parse(clean(body.email) || callerEmail);
      const message = action === "send-test-email" ? testEmail() : notificationTemplateEmail({ firstName, title: `YALI AMS (${clean(body.usage) || "notification"} preview)`,
        rawMessage: z.string().trim().min(1).max(20000).parse(body.message), link: clean(body.link), appUrl });
      return json({ to, sent: true, id: await sendEmail({ to, ...message }) });
    }
    if (action === "update") return json(await updateMember(db, body, admin));
    if (action === "delete" || action === "set-role") {
      const id = z.uuid().parse(body.userId);
      if (id === me) return json({ error: "You cannot remove yourself or change your own role." }, 400);
      const patch = action === "delete" ? { status: "deleted", welcome_requested: false } : { role: z.enum(["admin", "user"]).parse(body.role) };
      const { data } = await db.from("profiles").update(patch).eq("id", id).select("id,role").single().throwOnError();
      if (action === "set-role") await db.from("activity_logs").insert({ model: "profile", action: `role:${data.role}`, record_id: id, user_id: me }).throwOnError();
      return json({ user: data });
    }
    const create = provisioner(db);
    if (action === "import") {
      const rows = z.array(z.record(z.string(), z.unknown())).min(1).max(500).parse(body.rows);
      const send = z.boolean().parse(body.sendEmails ?? true);
      const results = [], failed = [];
      for (const [i, row] of rows.entries()) {
        try { results.push({ row: i + 1, ...await create(row, send) }); }
        catch (e) { failed.push({ row: i + 1, error: e instanceof Error && !(e instanceof z.ZodError) ? e.message : "Check member details and references." }); }
      }
      return json({ created: results.length, results, failed, emailsRequested: send, emailsQueued: send ? results.length : 0, emailConfigured: resendConfigured(), emailFailures: [] });
    }
    if (action === "invite" || action === "create" || action === "reinvite") {
      const member = action === "reinvite" ? { userId: z.uuid().parse(body.userId), email: undefined } : await create(body, true);
      const { data: id } = action === "reinvite"
        ? await db.rpc("queue_invitation", { p_user: member.userId }).throwOnError()
        : await db.from("email_queue").select("id").eq("recipient_id", member.userId).eq("category", "invitation")
          .eq("status", "pending").maybeSingle().then(({ data }) => ({ data: data?.id }));
      // Provisioning is already committed. A dispatcher failure must not prompt a duplicate create.
      const result = id ? await dispatch(db, appUrl, { id }).catch(() => null) : null;
      const emailError = !resendConfigured() ? "Delivery paused until Resend is configured." : result?.failed || result?.skipped ? "Check the email queue for details." : null;
      return json({ user: { id: member.userId, email: member.email }, emailSent: Boolean(result?.sent), emailError });
    }
    return json({ error: "Unknown action" }, 400);
  } catch (error) {
    if (error instanceof z.ZodError) return json({ error: `Invalid ${error.issues[0]?.path.join(".") || "input"}.` }, 400);
    const message = error instanceof Error ? error.message : "";
    if (["Use the invitation workflow for this status change.", "No matching alumni", "Choose a future schedule", "A member with this email already exists."].includes(message)) return json({ error: message }, 400);
    console.error("Member operation failed", error instanceof Error ? error.name : "database");
    return json({ error: "Operation failed. Check member details, configuration and queue status." }, 500);
  }
});
