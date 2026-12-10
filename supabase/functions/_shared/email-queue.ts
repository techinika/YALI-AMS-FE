import { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { notificationTemplateEmail } from "./email-templates.ts";
import { resendConfigured, sendEmailBatch } from "./resend.ts";

export type ClaimedQueueRow = {
  id: string;
  recipient_id: string | null;
  recipient_email: string;
  recipient_name: string | null;
  category: string;
  template_usage: string | null;
  subject: string;
  body: string;
  link: string | null;
  attempts: number;
};

export type DispatchQueueSummary = {
  claimed: number;
  sent: number;
  failed: number;
  skipped: number;
  emailConfigured: boolean;
  errors: Array<{ id: string; email: string; error: string }>;
};

export function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export async function dispatchEmailQueue(
  admin: SupabaseClient,
  appUrl: string,
  options?: { limit?: number }
): Promise<DispatchQueueSummary> {
  const limit = Math.max(1, Math.min(100, options?.limit ?? 50));

  if (!resendConfigured()) {
    return {
      claimed: 0,
      sent: 0,
      failed: 0,
      skipped: 0,
      emailConfigured: false,
      errors: [],
    };
  }

  const { data: claimedRows, error: claimError } = await admin.rpc(
    "claim_email_queue_batch",
    { p_limit: limit }
  );
  if (claimError) throw new Error(claimError.message);

  const rows = (claimedRows ?? []) as ClaimedQueueRow[];
  if (rows.length === 0) {
    return {
      claimed: 0,
      sent: 0,
      failed: 0,
      skipped: 0,
      emailConfigured: true,
      errors: [],
    };
  }

  const recipientIds = Array.from(
    new Set(rows.map((r) => r.recipient_id).filter((id): id is string => Boolean(id)))
  );
  const profileMap = new Map<
    string,
    {
      status: string;
      first_name: string | null;
      email_reminders_enabled: boolean;
      email_announcements_enabled: boolean;
    }
  >();

  if (recipientIds.length > 0) {
    const { data: profiles } = await admin
      .from("profiles")
      .select("id, status, first_name, email_reminders_enabled, email_announcements_enabled")
      .in("id", recipientIds);

    for (const p of (profiles ?? []) as Array<{
      id: string;
      status: string;
      first_name: string | null;
      email_reminders_enabled: boolean;
      email_announcements_enabled: boolean;
    }>) {
      profileMap.set(p.id, p);
    }
  }

  const toSend: Array<{
    row: ClaimedQueueRow;
    payload: { subject: string; html: string; text: string };
  }> = [];
  let skipped = 0;

  for (const row of rows) {
    const email = (row.recipient_email ?? "").trim();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      await admin
        .from("email_queue")
        .update({ status: "skipped", last_error: "Invalid or missing recipient email." } as never)
        .eq("id", row.id);
      skipped++;
      continue;
    }

    const profile = row.recipient_id ? profileMap.get(row.recipient_id) : undefined;
    if (profile) {
      if (profile.status === "deleted") {
        await admin
          .from("email_queue")
          .update({ status: "skipped", last_error: "Recipient account is deleted." } as never)
          .eq("id", row.id);
        skipped++;
        continue;
      }

      const isAnnouncement = row.category === "announcement";
      const optedIn = isAnnouncement
        ? profile.email_announcements_enabled
        : profile.email_reminders_enabled;

      if (!optedIn) {
        await admin
          .from("email_queue")
          .update({
            status: "skipped",
            last_error: isAnnouncement
              ? "Recipient opted out of announcement emails."
              : "Recipient opted out of reminder emails.",
          } as never)
          .eq("id", row.id);
        skipped++;
        continue;
      }
    }

    const firstName =
      (row.recipient_name ?? profile?.first_name ?? "there").trim() || "there";
    const payload = notificationTemplateEmail({
      firstName,
      title: row.subject,
      rawMessage: row.body,
      link: row.link,
      appUrl,
    });
    toSend.push({ row, payload });
  }

  let sent = 0;
  let failed = 0;
  const errors: Array<{ id: string; email: string; error: string }> = [];

  if (toSend.length > 0) {
    const batchResult = await sendEmailBatch(
      toSend.map((item) => ({
        to: item.row.recipient_email,
        subject: item.payload.subject,
        html: item.payload.html,
        text: item.payload.text,
      }))
    );

    if (batchResult.failed.length === 0) {
      const sentIds = toSend.map((item) => item.row.id);
      await admin
        .from("email_queue")
        .update({
          status: "sent",
          sent_at: new Date().toISOString(),
          last_error: null,
        } as never)
        .in("id", sentIds);
      sent = sentIds.length;
    } else {
      const failedByEmail = new Map<string, string>();
      for (const f of batchResult.failed) {
        failedByEmail.set(f.to.toLowerCase(), f.error);
      }
      for (const item of toSend) {
        const err = failedByEmail.get(item.row.recipient_email.toLowerCase());
        if (err) {
          failed++;
          errors.push({ id: item.row.id, email: item.row.recipient_email, error: err });
          await admin
            .from("email_queue")
            .update({ status: "failed", last_error: err.slice(0, 500) } as never)
            .eq("id", item.row.id);
        } else {
          sent++;
          await admin
            .from("email_queue")
            .update({
              status: "sent",
              sent_at: new Date().toISOString(),
              last_error: null,
            } as never)
            .eq("id", item.row.id);
        }
      }
    }
  }

  return {
    claimed: rows.length,
    sent,
    failed,
    skipped,
    emailConfigured: true,
    errors,
  };
}
