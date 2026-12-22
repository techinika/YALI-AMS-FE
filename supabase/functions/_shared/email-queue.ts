import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { invitationEmail, notificationTemplateEmail } from "./email-templates.ts";
import { DeliveryError, resendConfigured, sendEmail } from "./resend.ts";

type Item = {
  id: string; lease: string; attempts: number; category: string; first_attempt_at: string;
  recipient_name: string | null; recipient_id: string; subject: string; body: string; link: string | null;
};

async function invitation(db: SupabaseClient, item: Item, email: string, appUrl: string) {
  const { data: existing } = await db.from("invitation_tokens").select("token_hash").eq("queue_id", item.id).maybeSingle().throwOnError();
  let hash = existing?.token_hash;
  if (!hash) {
    const { data, error } = await db.auth.admin.generateLink({ type: "recovery", email });
    if (error || data.user.id !== item.recipient_id || !data.properties.hashed_token) throw new DeliveryError("Could not issue invitation");
    hash = data.properties.hashed_token;
    await db.from("invitation_tokens").insert({ queue_id: item.id, token_hash: hash }).throwOnError();
  }
  const actionUrl = `${appUrl}/reset-password/recover#token_hash=${encodeURIComponent(hash)}&type=recovery`;
  return invitationEmail({ firstName: item.recipient_name || "there", actionUrl });
}

export async function dispatch(db: SupabaseClient, appUrl: string, options: { limit?: number; id?: string; campaign?: string } = {}) {
  const summary = { claimed: 0, sent: 0, skipped: 0, failed: 0, deferred: 0, emailConfigured: resendConfigured() };
  if (!summary.emailConfigured) return summary;
  const { data } = await db.rpc("claim_email_queue_batch", { p_limit: Math.min(20, options.limit || 20), p_id: options.id ?? null, p_campaign: options.campaign ?? null }).throwOnError();
  const started = Date.now();
  for (const item of data as Item[]) {
    const update = (patch: Record<string, unknown>) => db.from("email_queue").update({ ...patch, lease: null })
      .eq("id", item.id).eq("lease", item.lease).select("id").single().throwOnError();
    if (Date.now() - started > 45000) {
      await update({ status: "pending", attempts: item.attempts - 1 });
      summary.deferred++;
      continue;
    }
    if (summary.claimed++) await new Promise(resolve => setTimeout(resolve, 510));
    try {
      const { data: recipient } = await db.rpc("delivery_recipient", { p_id: item.id, p_lease: item.lease }).throwOnError();
      if (recipient.reason) {
        await update({ status: "skipped", last_error: recipient.reason });
        summary.skipped++;
        continue;
      }
      const isInvite = item.category === "invitation";
      const elapsed = Date.now() - Date.parse(item.first_attempt_at);
      if (elapsed > (isInvite ? 45 * 60000 : 23 * 3600000)) throw new DeliveryError("Retry window expired; review before reissuing", true);
      const message = isInvite ? await invitation(db, item, recipient.email, appUrl)
        : notificationTemplateEmail({ firstName: item.recipient_name || "there", title: item.subject, rawMessage: item.body, link: item.link, appUrl });
      const providerId = await sendEmail({ ...message, to: recipient.email }, item.id);
      await update({ status: "sent", provider_id: providerId, delivery_state: "accepted", sent_at: new Date().toISOString(), last_error: null });
      summary.sent++;
    } catch (error) {
      const permanent = item.attempts >= 5 || (error instanceof DeliveryError && error.permanent);
      await update({ status: permanent ? "failed" : "pending", last_error: error instanceof DeliveryError ? error.message : "Temporary delivery failure",
        scheduled_for: new Date(Date.now() + 60000 * 2 ** (item.attempts - 1)).toISOString() });
      if (permanent) summary.failed++; else summary.deferred++;
    }
  }
  return summary;
}
