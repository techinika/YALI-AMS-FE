// Admin-only member administration for the AMS.
//
// The browser never holds the service role key: this function verifies the
// caller's Supabase JWT, checks that the caller is an AMS admin, and then uses
// the service role client to provision auth users and profiles.
//
// Actions:
//   invite  { firstName, email }
//   create  { member fields, avatar? }
//   update  { userId, fields }
//   set-role { userId, role }
//   delete  { userId }
//   reinvite { userId }
//   import  { rows: [member fields], sendEmails? }
//   send-test-email { email? }
//
// Invitations are sent directly through Resend (`RESEND_API_KEY`,
// `EMAIL_FROM`), not Supabase Auth's invite email. Set `APP_URL` so generated
// links point at the deployed app.
//
// `avatar` is { name, type, data } where data is base64 without a data URL
// prefix.

import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";

// ---------------------------------------------------------------------------
// Resend email client helpers (inlined for standalone Edge Function bundling)
// ---------------------------------------------------------------------------
const EMAIL_API = "https://api.resend.com/emails";
const EMAIL_BATCH_API = "https://api.resend.com/emails/batch";
const MAX_BATCH_SIZE = 100;

type EmailMessage = {
  to: string | string[];
  subject: string;
  html: string;
  text?: string;
  from?: string;
  replyTo?: string;
  tags?: { name: string; value: string }[];
};

type SendResult = { ok: boolean; id?: string; error?: string };

function resendConfigured(): boolean {
  return Boolean(Deno.env.get("RESEND_API_KEY")?.trim());
}

function emailFrom(): string {
  return Deno.env.get("EMAIL_FROM")?.trim() || "YALI AMS <no-reply@yalirwandachapter.org>";
}

function toArray(to: string | string[]): string[] {
  return Array.isArray(to) ? to : [to];
}

function buildResendPayload(message: EmailMessage) {
  return {
    from: message.from ?? emailFrom(),
    to: toArray(message.to),
    subject: message.subject,
    html: message.html,
    ...(message.text ? { text: message.text } : {}),
    ...(message.replyTo ? { reply_to: message.replyTo } : {}),
    ...(message.tags ? { tags: message.tags } : {}),
  };
}

async function parseResendError(response: Response): Promise<string> {
  const body = (await response.json().catch(() => null)) as
    | { message?: string; error?: string; name?: string }
    | null;
  return body?.message ?? body?.error ?? `Resend responded with HTTP ${response.status}`;
}

async function sendEmail(message: EmailMessage): Promise<SendResult> {
  const key = Deno.env.get("RESEND_API_KEY")?.trim();
  if (!key) return { ok: false, error: "RESEND_API_KEY is not configured." };

  const response = await fetch(EMAIL_API, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(buildResendPayload(message)),
  });

  if (!response.ok) {
    return { ok: false, error: await parseResendError(response) };
  }

  const body = (await response.json().catch(() => null)) as { id?: string } | null;
  return { ok: true, id: body?.id };
}

async function sendEmailBatch(
  messages: EmailMessage[]
): Promise<{ sent: number; failed: { to: string; error: string }[] }> {
  const key = Deno.env.get("RESEND_API_KEY")?.trim();
  if (!key) {
    return {
      sent: 0,
      failed: messages.map((message) => ({
        to: toArray(message.to).join(", "),
        error: "RESEND_API_KEY is not configured.",
      })),
    };
  }

  let sent = 0;
  const failed: { to: string; error: string }[] = [];

  for (let index = 0; index < messages.length; index += MAX_BATCH_SIZE) {
    const chunk = messages.slice(index, index + MAX_BATCH_SIZE);
    const response = await fetch(EMAIL_BATCH_API, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(chunk.map(buildResendPayload)),
    });

    if (!response.ok) {
      const error = await parseResendError(response);
      for (const message of chunk) {
        failed.push({ to: toArray(message.to).join(", "), error });
      }
      continue;
    }

    sent += chunk.length;
  }

  return { sent, failed };
}

// ---------------------------------------------------------------------------
// Transactional email templates
// ---------------------------------------------------------------------------
const APP_NAME = "YALI AMS";
const APP_DESCRIPTION = "YALI Rwanda Chapter Alumni Management System";
const FONT_STACK =
  "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => {
    switch (character) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case '"':
        return "&quot;";
      default:
        return "&#39;";
    }
  });
}

function emailShell({
  title,
  preheader,
  body,
}: {
  title: string;
  preheader: string;
  body: string;
}): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="color-scheme" content="light" />
    <meta name="supported-color-schemes" content="light" />
    <title>${escapeHtml(title)}</title>
  </head>
  <body style="margin:0;padding:0;background:#f4f6f5;font-family:${FONT_STACK};color:#1f2937;-webkit-font-smoothing:antialiased;">
    <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;mso-hide:all;">
      ${escapeHtml(preheader)}
    </div>
    <table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0" style="background:#f4f6f5;padding:28px 12px;">
      <tr>
        <td align="center">
          <table role="presentation" width="580" border="0" cellpadding="0" cellspacing="0" style="width:100%;max-width:580px;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e5e7eb;">
            <tr>
              <td style="background:#0f3d2e;padding:24px 32px;">
                <p style="margin:0;font-size:12px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:#a7f3d0;">${APP_NAME}</p>
                <h1 style="margin:8px 0 0;font-size:24px;line-height:1.3;color:#ffffff;font-weight:700;">${escapeHtml(title)}</h1>
              </td>
            </tr>
            <tr>
              <td style="padding:32px;font-family:${FONT_STACK};">
                ${body}
              </td>
            </tr>
            <tr>
              <td style="padding:20px 32px;background:#f9fafb;border-top:1px solid #e5e7eb;font-family:${FONT_STACK};">
                <p style="margin:0 0 4px;font-size:13px;font-weight:600;color:#374151;">${APP_DESCRIPTION}</p>
                <p style="margin:0;font-size:12px;line-height:1.6;color:#6b7280;">
                  This is an automated message. Please contact your chapter administrator if you need help.
                </p>
              </td>
            </tr>
          </table>
          <p style="margin:16px 0 0;font-size:12px;line-height:1.5;color:#6b7280;">
            Sent by ${APP_NAME}.
          </p>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

function invitationEmail({ firstName, actionUrl }: { firstName: string; actionUrl: string }) {
  const name = firstName.trim() || "there";
  const url = escapeHtml(actionUrl);
  const safeName = escapeHtml(name);

  return {
    subject: "You're invited to YALI AMS — set your password",
    html: emailShell({
      title: "Set your YALI AMS password",
      preheader: "Your YALI AMS account is ready. Choose a password to sign in.",
      body: `
        <p style="margin:0 0 16px;font-size:16px;line-height:1.6;">Hi ${safeName},</p>
        <p style="margin:0 0 16px;font-size:15px;line-height:1.65;">
          An account has been created for you in the <strong>${APP_DESCRIPTION}</strong>.
          Choose a password to sign in and complete your profile.
        </p>

        <table role="presentation" border="0" cellpadding="0" cellspacing="0" style="margin:0 0 24px;">
          <tr>
            <td align="center" bgcolor="#0f3d2e" style="border-radius:10px;background:#0f3d2e;">
              <a href="${url}" style="display:inline-block;padding:14px 28px;font-family:${FONT_STACK};font-size:15px;font-weight:700;line-height:1.2;color:#ffffff;text-decoration:none;border-radius:10px;">
                Set your password
              </a>
            </td>
          </tr>
        </table>

        <p style="margin:0 0 8px;font-size:12px;font-weight:600;letter-spacing:.04em;text-transform:uppercase;color:#6b7280;">
          Or use this link instead
        </p>
        <p style="margin:0 0 24px;padding:12px 14px;background:#f9fafb;border:1px solid #e5e7eb;border-radius:8px;font-size:12px;line-height:1.6;word-break:break-all;color:#0f3d2e;">
          <a href="${url}" style="color:#0f3d2e;text-decoration:underline;word-break:break-all;">${url}</a>
        </p>

        <table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0" style="margin:0 0 20px;background:#f0fdf4;border-left:4px solid #0f3d2e;border-radius:6px;">
          <tr>
            <td style="padding:12px 14px;font-size:13px;line-height:1.6;color:#14532d;">
              This link can only be used once. If it has expired, ask a YALI AMS
              administrator to resend your invitation.
            </td>
          </tr>
        </table>

        <p style="margin:0;font-size:13px;line-height:1.6;color:#4b5563;">
          If you were not expecting this invitation, you can ignore this email.
          Your account will stay inactive until you set a password.
        </p>`,
    }),
    text: `Hi ${name},

An account has been created for you in the ${APP_DESCRIPTION}.

Set your password:
${actionUrl}

This link can only be used once. If it has expired, ask a YALI AMS administrator to resend your invitation.

If you were not expecting this invitation, you can ignore this email. Your account will stay inactive until you set a password.`,
  };
}

function testEmail() {
  const sentAt = new Date().toISOString();
  return {
    subject: "YALI AMS email test",
    html: emailShell({
      title: "Email delivery works",
      preheader: "This is a test email from the YALI AMS Edge Function.",
      body: `
        <p style="margin:0 0 16px;font-size:15px;line-height:1.65;">
          This is a test email from the <strong>${APP_NAME}</strong> Edge Function.
          If you received it, Resend is configured correctly.
        </p>
        <p style="margin:0;font-size:13px;line-height:1.6;color:#4b5563;">
          Sent at ${escapeHtml(sentAt)}.
        </p>`,
    }),
    text: `This is a test email from the ${APP_NAME} Edge Function. If you received it, Resend is configured correctly. Sent at ${sentAt}.`,
  };
}

const EMAIL_ACTION_DESTINATIONS: Record<string, { label: string; path: string; primary?: boolean }> = {
  confirm: { label: "Review & Update Profile", path: "/dashboard/profile/update", primary: true },
  login: { label: "View My Profile", path: "/dashboard/profile", primary: true },
  organizations: { label: "Manage Organizations", path: "/dashboard/organizations" },
  members: { label: "Explore Member Directory", path: "/dashboard/members" },
  chat: { label: "Open Direct Messages", path: "/dashboard/chat" },
  groups: { label: "Browse Group Chats", path: "/dashboard/chat/groups" },
  dashboard: { label: "Open Dashboard", path: "/dashboard", primary: true },
  settings: { label: "Privacy & Email Settings", path: "/dashboard/settings" },
  change_password: { label: "Update Password", path: "/dashboard/change-password" },
  notifications: { label: "View Notification Inbox", path: "/dashboard/notifications" },
  decline: { label: "Acknowledge in Inbox", path: "/dashboard/notifications" },
  signup: { label: "Review & Update Profile", path: "/dashboard/profile/update", primary: true },
  update: { label: "Review & Update Profile", path: "/dashboard/profile/update", primary: true },
  updated: { label: "View My Profile", path: "/dashboard/profile", primary: true },
};

function resolveEmailActions(link: string | null | undefined, appUrl: string) {
  const base = appUrl.trim().replace(/\/+$/, "");
  if (!/^https?:\/\//i.test(base)) return [];
  const raw = (link ?? "").trim();
  if (!raw) return [];

  if (raw.startsWith("/") && !raw.startsWith("//")) {
    return [{ id: "open", label: "Open in YALI AMS", url: `${base}${raw}`, primary: true }];
  }
  if (/^https?:\/\//i.test(raw)) {
    return [{ id: "open", label: "Open Link", url: raw, primary: true }];
  }

  const parts = raw
    .split("+")
    .map((p) => p.trim().toLowerCase())
    .filter(Boolean);
  const resolved: { id: string; label: string; url: string; primary: boolean }[] = [];
  const seen = new Set<string>();
  for (const part of parts) {
    const def = EMAIL_ACTION_DESTINATIONS[part];
    if (!def || seen.has(part)) continue;
    seen.add(part);
    resolved.push({
      id: part,
      label: def.label,
      url: `${base}${def.path}`,
      primary: resolved.length === 0 || Boolean(def.primary),
    });
  }
  return resolved;
}

function sanitizeEmailBodyHtml(raw: string, appUrl: string): string {
  const base = appUrl.trim().replace(/\/+$/, "");
  const allowed = new Set(["b", "strong", "i", "em", "u", "a", "p", "br", "ul", "ol", "li", "span"]);
  const stripped = raw
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(script|style|iframe|object|embed|svg|math|noscript|template)\b[^>]*>[\s\S]*?<\/\1>/gi, "")
    .replace(/<(script|style|iframe|object|embed|svg|math|noscript|template)\b[^>]*\/?>/gi, "");

  return stripped.replace(/<\/?([a-z0-9-]+)([^>]*)>/gi, (full, rawTag: string, rawAttrs: string) => {
    const tag = rawTag.toLowerCase();
    if (!allowed.has(tag)) return "";
    if (full.startsWith("</")) return tag === "br" ? "" : `</${tag}>`;
    if (tag === "br") return "<br />";
    if (tag === "p") return '<p style="margin:0 0 14px;font-size:15px;line-height:1.65;color:#1f2937;">';
    if (tag === "a") {
      const hrefMatch = rawAttrs.match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/i);
      const href = (hrefMatch?.[1] ?? hrefMatch?.[2] ?? hrefMatch?.[3] ?? "").trim();
      if (!/^(https?:\/\/|\/(?!\/))/i.test(href)) return "<span>";
      const absolute = href.startsWith("/") ? `${base}${href}` : href;
      return `<a href="${escapeHtml(absolute)}" style="color:#0f3d2e;font-weight:600;text-decoration:underline;">`;
    }
    return `<${tag}>`;
  });
}

function htmlToPlainText(raw: string): string {
  return raw
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<\/p>/gi, "\n\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function notificationTemplateEmail({
  firstName,
  title,
  rawMessage,
  link,
  appUrl,
}: {
  firstName: string;
  title: string;
  rawMessage: string;
  link?: string | null;
  appUrl: string;
}) {
  const name = firstName.trim() || "there";
  const personalized = rawMessage.replace(/\[name\]/gi, escapeHtml(name));
  const looksLikeHtml = /<\/?[a-z][\s\S]*>/i.test(personalized);
  const bodyHtml = looksLikeHtml
    ? sanitizeEmailBodyHtml(personalized, appUrl)
    : `<p style="margin:0 0 16px;font-size:15px;line-height:1.65;color:#1f2937;">${escapeHtml(rawMessage.replace(/\[name\]/gi, name)).replace(/\r?\n/g, "<br />")}</p>`;

  const actions = resolveEmailActions(link, appUrl);
  const buttonsHtml =
    actions.length > 0
      ? `<table role="presentation" border="0" cellpadding="0" cellspacing="0" style="margin:20px 0 8px;">
          <tr>
            ${actions
              .map((act, idx) => {
                const isPrimary = idx === 0;
                const cellStyle = isPrimary
                  ? "border-radius:10px;background:#0f3d2e;"
                  : "border-radius:10px;background:#ffffff;border:1px solid #d1d5db;";
                const linkStyle = isPrimary
                  ? `display:inline-block;padding:12px 20px;font-family:${FONT_STACK};font-size:14px;font-weight:700;line-height:1.2;color:#ffffff;text-decoration:none;border-radius:10px;`
                  : `display:inline-block;padding:11px 18px;font-family:${FONT_STACK};font-size:14px;font-weight:600;line-height:1.2;color:#0f3d2e;text-decoration:none;border-radius:10px;`;
                return `<td align="center" style="${cellStyle}"><a href="${escapeHtml(act.url)}" style="${linkStyle}">${escapeHtml(act.label)}</a></td>${idx < actions.length - 1 ? '<td width="10">&nbsp;</td>' : ""}`;
              })
              .join("")}
          </tr>
        </table>`
      : "";

  const plainBody = htmlToPlainText(rawMessage.replace(/\[name\]/gi, name));
  const plainActions = actions.map((act) => `${act.label}: ${act.url}`).join("\n");

  return {
    subject: title,
    html: emailShell({
      title,
      preheader: plainBody.slice(0, 140),
      body: `${bodyHtml}${buttonsHtml}`,
    }),
    text: `${plainBody}${plainActions ? `\n\nActions:\n${plainActions}` : ""}`,
  };
}

// ---------------------------------------------------------------------------
// Scheduled email queue dispatch helpers
// ---------------------------------------------------------------------------
type ClaimedQueueRow = {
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

type DispatchQueueSummary = {
  claimed: number;
  sent: number;
  failed: number;
  skipped: number;
  emailConfigured: boolean;
  errors: Array<{ id: string; email: string; error: string }>;
};

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function dispatchEmailQueue(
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
    const emailPayload = notificationTemplateEmail({
      firstName,
      title: row.subject,
      rawMessage: row.body,
      link: row.link,
      appUrl,
    });
    toSend.push({ row, payload: emailPayload });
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

function parseAllowedOrigins(): string[] {
  const candidates = [
    Deno.env.get("APP_URL"),
    Deno.env.get("SITE_URL"),
    Deno.env.get("NEXT_PUBLIC_SITE_URL"),
    ...(Deno.env.get("ALLOWED_ORIGINS")?.split(",") ?? []),
  ];
  return candidates
    .map((value) => (value ?? "").trim().replace(/\/+$/, ""))
    .filter((value) => /^https?:\/\//i.test(value));
}

function isAllowedOrigin(origin: string | null): origin is string {
  if (!origin) return false;
  const normalized = origin.trim().replace(/\/+$/, "");
  const configured = parseAllowedOrigins();
  if (configured.includes(normalized)) return true;
  try {
    const url = new URL(normalized);
    if (url.protocol === "http:" && (url.hostname === "localhost" || url.hostname === "127.0.0.1")) {
      return true;
    }
    if (configured.length === 0 && url.protocol === "https:" && url.hostname.endsWith(".run.app")) {
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

function buildCorsHeaders(req?: Request): Record<string, string> {
  const reqOrigin = req?.headers.get("origin")?.trim() ?? null;
  const fallbackOrigin = parseAllowedOrigins()[0] ?? "http://localhost:3000";
  const allowOrigin = isAllowedOrigin(reqOrigin) ? reqOrigin : fallbackOrigin;
  return {
    "Access-Control-Allow-Origin": allowOrigin,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

function jsonResponse(body: unknown, status = 200, req?: Request) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...buildCorsHeaders(req), "Content-Type": "application/json" },
  });
}

function randomPassword() {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

const PLACEHOLDER_VALUES = new Set(["---", "n/a", "na", "null", "undefined", "-"]);

function clean(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed.length || PLACEHOLDER_VALUES.has(trimmed.toLowerCase())) {
    return null;
  }
  return trimmed;
}

function normalizeOrgRelation(raw: unknown): "founded" | "employed" {
  const val = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (val === "founded" || val === "founder" || val === "co-founder" || val === "owner") {
    return "founded";
  }
  return "employed";
}

function toInt(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? Math.trunc(n) : null;
}

function isEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function resolveAppUrl(req: Request): string {
  const configured =
    Deno.env.get("APP_URL")?.trim() ||
    Deno.env.get("SITE_URL")?.trim() ||
    Deno.env.get("NEXT_PUBLIC_SITE_URL")?.trim();
  if (configured) return configured.replace(/\/+$/, "");
  const reqOrigin = req.headers.get("origin");
  if (isAllowedOrigin(reqOrigin)) return reqOrigin.replace(/\/+$/, "");
  return "http://localhost:3000";
}

function decodeAvatar(avatar: unknown): { bytes: Uint8Array; type: string; ext: string } | null {
  if (!avatar || typeof avatar !== "object") return null;
  const { data, type, name } = avatar as { data?: string; type?: string; name?: string };
  if (!data || typeof data !== "string") return null;
  const contentType = type && type.startsWith("image/") ? type : "image/jpeg";
  const ext = contentType === "image/png" ? "png" : contentType === "image/webp" ? "webp" : contentType === "image/gif" ? "gif" : "jpg";
  const base64 = data.includes(",") ? data.slice(data.indexOf(",") + 1) : data;
  let binary = "";
  try {
    binary = atob(base64);
  } catch {
    throw new Error("Invalid profile picture data.");
  }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  if (bytes.byteLength === 0) return null;
  if (bytes.byteLength > 3 * 1024 * 1024) {
    throw new Error("Profile picture must be 3 MB or smaller.");
  }
  return { bytes, type: contentType, ext: name?.includes(".") ? name.split(".").pop()! : ext };
}

Deno.serve(async (req) => {
  const json = (body: unknown, status = 200) => jsonResponse(body, status, req);
  if (req.method === "OPTIONS") return new Response("ok", { headers: buildCorsHeaders(req) });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceKey) return json({ error: "Server is not configured" }, 500);

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  try {
    const authHeader = req.headers.get("Authorization") ?? "";
    const token = authHeader.replace(/^Bearer\s+/i, "").trim();
    if (!token) return json({ error: "Unauthorized" }, 401);

    const cronSecret = Deno.env.get("CRON_SECRET")?.trim() ?? "";
    const isCronCaller = Boolean(cronSecret && constantTimeEqual(token, cronSecret));

    const body = await req.json().catch(() => ({}));
    const action = body?.action;

    let isAdmin = false;
    let me: string | null = null;
    let callerEmail: string | null = null;

    if (isCronCaller) {
      if (action !== "dispatch-email-queue") {
        return json({ error: "Forbidden for cron token" }, 403);
      }
    } else {
      const { data: userData, error: userError } = await admin.auth.getUser(token);
      if (userError || !userData.user) return json({ error: "Unauthorized" }, 401);

      const { data: caller, error: callerError } = await admin
        .from("profiles")
        .select("role")
        .eq("id", userData.user.id)
        .maybeSingle();
      if (callerError) return json({ error: "Could not verify your role" }, 500);
      isAdmin = caller?.role === "admin";
      me = userData.user.id;
      callerEmail = userData.user.email ?? null;

      if (!isAdmin && action !== "update") {
        return json({ error: "Admin access required" }, 403);
      }
      if (action === "update" && !isAdmin && clean(body.userId) !== me) {
        return json({ error: "You can only update your own profile" }, 403);
      }
    }

    const appUrl = resolveAppUrl(req);

    const findProfileByEmail = async (email: string) => {
      const { data } = await admin
        .from("profiles")
        .select("id, status, email_reminders_enabled")
        .ilike("email", email)
        .maybeSingle();
      return data as { id: string; status: string; email_reminders_enabled: boolean } | null;
    };

    const notificationFor = async (firstName: string) => {
      const { data: template } = await admin
        .from("notification_templates")
        .select("message, link")
        .eq("usage", "signup")
        .maybeSingle();
      const message = (template?.message as string | undefined)?.replace(/\[name\]/g, firstName) ??
        `Hi ${firstName}, your YALI AMS account has been created!`;
      return {
        title: "ACCOUNT: Your new account has been created!",
        message,
        link: (template?.link as string | null | undefined) ?? null,
        opened: false,
      };
    };

    type LookupCache = Record<string, { byName: Map<string, string | number>; byId: Map<string, string | number> }>;

    const preloadLookups = async (): Promise<LookupCache> => {
      const tables = ["genders", "cohorts", "tracks", "countries", "districts", "sectors", "states"];
      const entries = await Promise.all(
        tables.map(async (table) => {
          const { data } = await admin.from(table).select("id, name");
          const byName = new Map<string, string | number>();
          const byId = new Map<string, string | number>();
          for (const row of (data ?? []) as Array<{ id: string | number; name?: string | null }>) {
            byId.set(String(row.id).trim().toLowerCase(), row.id);
            const key = (row.name ?? "").trim().toLowerCase();
            if (key && !byName.has(key)) byName.set(key, row.id);
          }
          return [table, { byName, byId }] as const;
        })
      );
      return Object.fromEntries(entries);
    };

    const createMember = async (
      input: Record<string, unknown>,
      options?: { inviteLink?: boolean; sendEmail?: boolean; lookups?: LookupCache }
    ) => {
      const email = clean(input.email)?.toLowerCase();
      const firstName = clean(input.firstName);
      const lastName = clean(input.lastName) ?? "";

      if (!email || !isEmail(email)) throw new Error("A valid email is required.");
      if (!firstName) throw new Error("First name is required.");

      const existing = await findProfileByEmail(email);
      if (existing && existing.status !== "deleted") {
        throw new Error("A member with this email already exists.");
      }

      const lookupId = async (table: string, value: unknown): Promise<string | number | null> => {
        const term = clean(value);
        if (!term) return null;
        const normalized = term.toLowerCase();
        const cached = options?.lookups?.[table];
        if (cached) {
          return cached.byName.get(normalized) ?? cached.byId.get(normalized) ?? null;
        }
        const { data: byName } = await admin.from(table).select("id").ilike("name", term).limit(1).maybeSingle();
        if (byName?.id !== undefined && byName?.id !== null) return byName.id as string | number;
        const { data: byId } = await admin.from(table).select("id").eq("id", term).limit(1).maybeSingle();
        return (byId?.id as string | number | undefined) ?? null;
      };

      const genderId = toInt(input.genderId) ?? (await lookupId("genders", input.genderName));
      const cohortId = toInt(input.cohortId) ?? (await lookupId("cohorts", input.cohortName));
      const trackId = clean(input.trackId) ?? (await lookupId("tracks", input.trackName));
      const countryId = clean(input.countryId) ?? (await lookupId("countries", input.countryName));
      const districtId = clean(input.districtId) ?? (await lookupId("districts", input.districtName));
      const sectorId = clean(input.sectorId) ?? (await lookupId("sectors", input.sectorName));
      const stateId = clean(input.stateId) ?? (await lookupId("states", input.stateName));
      const requestedRole = clean(input.role)?.toLowerCase();
      const memberRole = requestedRole === "admin" ? "admin" : "user";

      const avatar = decodeAvatar(input.avatar);
      const avatarUrl = clean(input.avatarUrl);
      let userId = existing?.id ?? null;

      if (existing?.status === "deleted") {
        // Re-invite: restore the existing profile.
        const { error: updateError } = await admin
          .from("profiles")
          .update({
            first_name: firstName,
            last_name: lastName,
            middle_name: clean(input.middleName),
            status: "invited",
          } as never)
          .eq("id", existing.id);
        if (updateError) throw new Error(updateError.message);
      } else {
        // Confirm the email so Supabase does not send its own confirmation or
        // invite message; the branded Resend invitation is sent below.
        const { data: created, error: createError } = await admin.auth.admin.createUser({
          email,
          password: randomPassword(),
          email_confirm: true,
          user_metadata: { first_name: firstName, last_name: lastName, role: "user" },
        });
        if (createError || !created.user) {
          throw new Error(createError?.message ?? "Could not create the member account.");
        }
        userId = created.user.id;

        // `handle_new_user` already created the profile row from the auth
        // metadata, so this fills in the rest instead of inserting a duplicate.
        const { error: profileError } = await admin.from("profiles").update({
          first_name: firstName,
          middle_name: clean(input.middleName),
          last_name: lastName,
          email,
          phone: clean(input.phoneNumber),
          whatsapp: clean(input.whatsAppNumber),
          bio: clean(input.bio),
          linkedin: clean(input.linkedin),
          instagram: clean(input.instagram),
          facebook: clean(input.facebook),
          twitter: clean(input.twitter),
          gender_id: genderId as number | null,
          country_id: countryId as string | null,
          state_id: stateId as string | null,
          district_id: districtId as string | null,
          sector_id: sectorId as string | null,
          nearest_landmark: clean(input.nearestLandmark ?? input.nearlestLandmark),
          cohort_id: cohortId as number | null,
          track_id: trackId as string | null,
          role: memberRole,
          status: "invited",
        } as never).eq("id", userId);
        if (profileError) {
          await admin.auth.admin.deleteUser(userId);
          throw new Error(profileError.message);
        }
      }

      if (avatarUrl && /^https?:\/\//i.test(avatarUrl) && userId) {
        await admin.from("profiles").update({ avatar_path: avatarUrl } as never).eq("id", userId);
      }

      if (avatar && userId) {
        const path = `${userId}/avatar-${Date.now()}.${avatar.ext}`;
        const { error: uploadError } = await admin.storage
          .from("avatars")
          .upload(path, avatar.bytes, { contentType: avatar.type, upsert: true });
        if (uploadError) throw new Error(uploadError.message);
        const { data: publicUrl } = admin.storage.from("avatars").getPublicUrl(path);
        await admin.from("profiles").update({ avatar_path: publicUrl.publicUrl } as never).eq("id", userId);
      }

      // Link optional organizations (e.g. from round-trip CSV re-import).
      const orgInputs = Array.isArray(input.organizations) ? input.organizations : [];
      if (userId && orgInputs.length > 0) {
        for (const rawOrg of orgInputs) {
          if (!rawOrg || typeof rawOrg !== "object") continue;
          const orgName = clean((rawOrg as { name?: unknown }).name);
          if (!orgName) continue;
          const relation = normalizeOrgRelation((rawOrg as { relation?: unknown }).relation);
          const position = clean((rawOrg as { position?: unknown }).position);

          const { data: foundOrg } = await admin
            .from("organizations")
            .select("id")
            .ilike("name", orgName)
            .limit(1)
            .maybeSingle();

          let orgId = (foundOrg as { id?: string } | null)?.id ?? null;
          if (!orgId) {
            const { data: createdOrg } = await admin
              .from("organizations")
              .insert({ name: orgName, added_by: userId } as never)
              .select("id")
              .single();
            orgId = (createdOrg as { id?: string } | null)?.id ?? null;
          }

          if (orgId) {
            await admin
              .from("user_organizations")
              .upsert(
                {
                  user_id: userId,
                  organization_id: orgId,
                  relation,
                  position,
                } as never,
                { onConflict: "user_id,organization_id" }
              );
          }
        }
      }

      let inviteLink: string | null = null;
      let linkError: string | null = null;
      if (options?.inviteLink !== false) {
        const { data: invite, error } = await admin.auth.admin.generateLink({
          type: "recovery",
          email,
        });
        if (error) linkError = error.message;
        const properties = (invite as {
          properties?: { action_link?: string; hashed_token?: string };
        } | null)?.properties;
        // The default action_link is an implicit-flow URL, which the PKCE
        // browser client rejects. Send the one-time token hash to our own page
        // and verify it there instead.
        inviteLink = properties?.hashed_token
          ? `${appUrl}/reset-password/recover?token_hash=${encodeURIComponent(properties.hashed_token)}&type=recovery`
          : properties?.action_link ?? null;
      }

      const signupNotification = await notificationFor(firstName);
      const { data: insertedNotif } = await admin
        .from("notifications")
        .insert({
          receiver_id: userId,
          ...signupNotification,
        } as never)
        .select("id")
        .maybeSingle();

      let emailSent = false;
      let emailError: string | null = linkError;
      if (options?.sendEmail !== false && inviteLink) {
        const result = await sendEmail({
          to: email,
          ...invitationEmail({ firstName, actionUrl: inviteLink }),
        });
        emailSent = result.ok;
        emailError = result.ok ? null : result.error ?? "Could not send the invitation email.";
      }

      // Wire signup notification into the scheduled email queue (scheduled +24h when
      // an immediate invitation was sent so the member gets a welcome onboarding nudge).
      if (userId) {
        const remindersOptedIn = existing ? existing.email_reminders_enabled !== false : true;
        const welcomeScheduledFor = emailSent
          ? new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()
          : new Date().toISOString();
        await admin.from("email_queue").insert({
          recipient_id: userId,
          recipient_email: email,
          recipient_name: firstName,
          category: "signup_welcome",
          template_usage: "signup",
          subject: "Welcome to YALI AMS — Complete your alumni profile",
          body: signupNotification.message,
          link: signupNotification.link,
          notification_id: (insertedNotif as { id?: string } | null)?.id ?? null,
          status: remindersOptedIn ? "pending" : "skipped",
          last_error: remindersOptedIn ? null : "Recipient opted out of reminder emails.",
          scheduled_for: welcomeScheduledFor,
        } as never);
      }

      return { userId, email, firstName, inviteLink, emailSent, emailError };
    };

    if (action === "invite" || action === "create") {
      const result = await createMember(body);
      return json({
        user: { id: result.userId, email: result.email },
        inviteLink: result.inviteLink,
        emailSent: result.emailSent,
        emailError: result.emailError,
      });
    }

    if (action === "update") {
      const userId = clean(body.userId);
      if (!userId) return json({ error: "userId is required" }, 400);
      const fields = (body.fields ?? {}) as Record<string, unknown>;
      const patch: Record<string, unknown> = {};
      const textColumns = [
        "first_name", "middle_name", "last_name", "phone", "whatsapp", "bio",
        "linkedin", "instagram", "facebook", "twitter", "country_id", "state_id",
        "district_id", "sector_id", "track_id",
      ];
      for (const column of textColumns) {
        if (column in fields) patch[column] = clean((fields as Record<string, unknown>)[column]);
      }
      for (const column of ["gender_id", "cohort_id"]) {
        if (column in fields) patch[column] = toInt(fields[column]);
      }
      if ("nearest_landmark" in fields) {
        patch.nearest_landmark = clean(fields.nearest_landmark);
      }
      if ("nearlestLandmark" in fields) {
        patch.nearest_landmark = clean(fields.nearlestLandmark);
      }
      if (isAdmin && "status" in fields && ["invited", "active", "inactive", "deleted"].includes(String(fields.status))) {
        patch.status = fields.status;
      }
      if ("avatar_path" in fields && fields.avatar_path === null) {
        patch.avatar_path = null;
      }
      const avatar = decodeAvatar(body.avatar);
      if (avatar) {
        const path = `${userId}/avatar-${Date.now()}.${avatar.ext}`;
        const { error: uploadError } = await admin.storage
          .from("avatars")
          .upload(path, avatar.bytes, { contentType: avatar.type, upsert: true });
        if (uploadError) return json({ error: uploadError.message }, 400);
        const { data: publicUrl } = admin.storage.from("avatars").getPublicUrl(path);
        patch.avatar_path = publicUrl.publicUrl;
      }
      const { data, error } = await admin.from("profiles").update(patch as never).eq("id", userId).select("id").maybeSingle();
      if (error) return json({ error: error.message }, 400);
      if (!data) return json({ error: "Member not found" }, 404);

      const { data: updatedProfile } = await admin
        .from("profiles")
        .select("first_name, email, email_reminders_enabled")
        .eq("id", userId)
        .maybeSingle();
      const { data: updatedTemplate } = await admin
        .from("notification_templates")
        .select("message, link")
        .eq("usage", "updated")
        .maybeSingle();
      if (updatedTemplate?.message) {
        const updatedRecord = updatedProfile as {
          first_name?: string | null;
          email?: string | null;
          email_reminders_enabled?: boolean | null;
        } | null;
        const personalizedMessage = String(updatedTemplate.message).replace(
          /\[name\]/g,
          updatedRecord?.first_name ?? "there"
        );
        const { data: updatedNotif } = await admin
          .from("notifications")
          .insert({
            receiver_id: userId,
            title: "PROFILE: Your profile was updated",
            message: personalizedMessage,
            link: updatedTemplate.link ?? null,
          } as never)
          .select("id")
          .maybeSingle();

        const targetEmail = clean(updatedRecord?.email);
        const remindersEnabled = updatedRecord?.email_reminders_enabled !== false;
        if (targetEmail && isEmail(targetEmail)) {
          await admin.from("email_queue").insert({
            recipient_id: userId,
            recipient_email: targetEmail,
            recipient_name: updatedRecord?.first_name ?? "there",
            category: "profile_updated",
            template_usage: "updated",
            subject: "Your YALI AMS profile was updated",
            body: personalizedMessage,
            link: updatedTemplate.link ?? null,
            notification_id: (updatedNotif as { id?: string } | null)?.id ?? null,
            status: remindersEnabled ? "pending" : "skipped",
            last_error: remindersEnabled ? null : "Recipient opted out of reminder emails.",
            scheduled_for: new Date().toISOString(),
          } as never);
        }
      }

      return json({ user: { id: userId } });
    }

    if (action === "set-role") {
      const userId = clean(body.userId);
      const role = clean(body.role);
      if (!userId || !role || !["admin", "user"].includes(role)) {
        return json({ error: "userId and role (admin or user) are required." }, 400);
      }
      if (userId === me) {
        return json({ error: "You cannot change your own role." }, 400);
      }
      const { data, error } = await admin
        .from("profiles")
        .update({ role } as never)
        .eq("id", userId)
        .select("id, role")
        .maybeSingle();
      if (error) return json({ error: error.message }, 400);
      if (!data) return json({ error: "Member not found" }, 404);

      await admin.from("activity_logs").insert({
        model: "profile",
        action: `role:${role}`,
        record_id: userId,
        user_id: me,
      } as never);

      return json({ user: data });
    }

    if (action === "delete") {
      const userId = clean(body.userId);
      if (!userId) return json({ error: "userId is required" }, 400);
      const { error } = await admin.from("profiles").update({ status: "deleted" } as never).eq("id", userId);
      if (error) return json({ error: error.message }, 400);
      return json({ user: { id: userId } });
    }

    if (action === "reinvite") {
      const userId = clean(body.userId);
      if (!userId) return json({ error: "userId is required" }, 400);
      const { data: target, error: targetError } = await admin
        .from("profiles")
        .select("id, email, status, first_name")
        .eq("id", userId)
        .maybeSingle();
      if (targetError) return json({ error: targetError.message }, 400);
      if (!target?.email) return json({ error: "Member not found" }, 404);
      if (target.status !== "invited") {
        return json({ error: "Only invited members can be re-invited." }, 400);
      }
      const { data: invite, error: linkError } = await admin.auth.admin.generateLink({
        type: "recovery",
        email: target.email,
      });
      if (linkError) return json({ error: linkError.message }, 400);
      const properties = (invite as {
        properties?: { action_link?: string; hashed_token?: string };
      } | null)?.properties;
      const inviteLink = properties?.hashed_token
        ? `${appUrl}/reset-password/recover?token_hash=${encodeURIComponent(properties.hashed_token)}&type=recovery`
        : properties?.action_link ?? null;

      let emailSent = false;
      let emailError: string | null = null;
      if (inviteLink) {
        const result = await sendEmail({
          to: target.email,
          ...invitationEmail({ firstName: target.first_name ?? "there", actionUrl: inviteLink }),
        });
        emailSent = result.ok;
        emailError = result.ok ? null : result.error ?? "Could not send the invitation email.";
      }

      return json({ inviteLink, emailSent, emailError });
    }

    if (action === "import") {
      const rows = Array.isArray(body.rows) ? body.rows : [];
      if (rows.length === 0) return json({ error: "No rows to import" }, 400);
      if (rows.length > 500) return json({ error: "Import is limited to 500 members per batch." }, 400);
      const sendEmails = body?.sendEmails !== false;
      const created: { row: number; userId: string; email: string }[] = [];
      const failed: { row: number; error: string }[] = [];
      const pendingEmails: { to: string; subject: string; html: string; text: string }[] = [];
      const emailFailures: { email: string; error: string }[] = [];

      const lookups = await preloadLookups();
      for (let index = 0; index < rows.length; index++) {
        try {
          const row = rows[index] as Record<string, unknown>;
          const result = await createMember(row, { inviteLink: sendEmails, sendEmail: false, lookups });
          created.push({ row: index + 1, userId: result.userId as string, email: result.email });
          if (sendEmails) {
            if (result.inviteLink) {
              pendingEmails.push({
                to: result.email,
                ...invitationEmail({ firstName: result.firstName, actionUrl: result.inviteLink }),
              });
            } else if (result.emailError) {
              emailFailures.push({ email: result.email, error: result.emailError });
            }
          }
        } catch (error) {
          failed.push({ row: index + 1, error: error instanceof Error ? error.message : String(error) });
        }
      }

      let emailsSent = 0;
      if (sendEmails && pendingEmails.length > 0) {
        if (resendConfigured()) {
          const batch = await sendEmailBatch(pendingEmails);
          emailsSent = batch.sent;
          emailFailures.push(...batch.failed.map((failure) => ({ email: failure.to, error: failure.error })));
        } else {
          for (const message of pendingEmails) {
            emailFailures.push({ email: message.to, error: "RESEND_API_KEY is not configured." });
          }
        }
      }

      return json({
        created: created.length,
        failed,
        results: created,
        emailsRequested: sendEmails,
        emailsSent,
        emailFailures,
        emailConfigured: resendConfigured(),
      });
    }

    if (action === "send-test-email") {
      const to = clean(body.email) ?? callerEmail;
      if (!to) return json({ error: "email is required" }, 400);
      if (!resendConfigured()) {
        return json({ error: "RESEND_API_KEY is not configured for this project." }, 500);
      }
      const result = await sendEmail({ to, ...testEmail() });
      if (!result.ok) return json({ error: result.error ?? "Could not send the test email." }, 502);
      return json({ sent: true, id: result.id ?? null });
    }

    if (action === "send-template-email") {
      const to = clean(body.email) ?? callerEmail;
      if (!to || !isEmail(to)) return json({ error: "A valid recipient email is required." }, 400);
      if (!resendConfigured()) {
        return json({ error: "RESEND_API_KEY is not configured for this project." }, 500);
      }
      const usage = clean(body.usage) ?? "notification";
      const rawMessage = typeof body.message === "string" ? body.message : "";
      const link = typeof body.link === "string" ? body.link : null;
      if (!rawMessage.trim()) return json({ error: "Template message is required." }, 400);

      const { data: callerProfile } = me
        ? await admin.from("profiles").select("first_name").eq("id", me).maybeSingle()
        : { data: null };

      const emailPayload = notificationTemplateEmail({
        firstName: (callerProfile as { first_name?: string } | null)?.first_name ?? "Aline",
        title: `YALI AMS (${usage.toUpperCase()} preview)`,
        rawMessage,
        link,
        appUrl,
      });
      const result = await sendEmail({ to, ...emailPayload });
      if (!result.ok) return json({ error: result.error ?? "Could not send template test email." }, 502);
      return json({ sent: true, to, id: result.id ?? null });
    }

    if (action === "dispatch-email-queue") {
      let remindersQueued = 0;
      if (body.runProfileReminderCron === true) {
        const { data: cronCount, error: cronErr } = await admin.rpc(
          "generate_profile_update_notifications"
        );
        if (cronErr) return json({ error: cronErr.message }, 500);
        remindersQueued = Number(cronCount ?? 0);
      }

      const dispatch = await dispatchEmailQueue(admin, appUrl, {
        limit: toInt(body.limit) ?? 50,
      });
      return json({ remindersQueued, ...dispatch });
    }

    if (action === "retry-email-queue-item") {
      const queueId = clean(body.id);
      if (!queueId) return json({ error: "Queue item id is required." }, 400);
      const { data: updatedItem, error: resetError } = await admin
        .from("email_queue")
        .update({
          status: "pending",
          scheduled_for: new Date().toISOString(),
          last_error: null,
        } as never)
        .eq("id", queueId)
        .eq("status", "failed")
        .select("id")
        .maybeSingle();

      if (resetError) return json({ error: resetError.message }, 400);
      if (!updatedItem) return json({ error: "Failed queue item not found." }, 404);

      const dispatch =
        body.dispatchNow !== false && resendConfigured()
          ? await dispatchEmailQueue(admin, appUrl, { limit: 10 })
          : null;

      return json({ retried: true, dispatch });
    }

    if (action === "send-broadcast") {
      const title = clean(body.title);
      const rawMessage = typeof body.message === "string" ? body.message.trim() : "";
      const link = clean(body.link);
      const templateUsage = clean(body.templateUsage);
      const sendInApp = body.sendInApp !== false;
      const sendEmailFlag = body.sendEmail !== false;

      if (!title || title.length > 160) {
        return json({ error: "Announcement title is required (max 160 characters)." }, 400);
      }
      if (!rawMessage) {
        return json({ error: "Announcement message is required." }, 400);
      }
      if (!sendInApp && !sendEmailFlag) {
        return json({ error: "Select at least one delivery channel (In-App or Email)." }, 400);
      }

      const parsedSchedule = clean(body.scheduledFor)
        ? new Date(String(body.scheduledFor))
        : new Date();
      if (Number.isNaN(parsedSchedule.getTime())) {
        return json({ error: "Invalid schedule timestamp." }, 400);
      }
      const scheduledIso = parsedSchedule.toISOString();

      const audience = (body.audience ?? {}) as {
        cohortId?: unknown;
        trackId?: unknown;
        status?: unknown;
        onlyIncomplete?: unknown;
      };
      const filterCohortId = toInt(audience.cohortId);
      const filterTrackId = clean(audience.trackId);
      const filterStatus = clean(audience.status);
      const onlyIncomplete = Boolean(audience.onlyIncomplete);

      let profileQuery = admin
        .from("profiles")
        .select(
          "id, first_name, email, status, bio, country_id, state_id, district_id, sector_id, cohort_id, track_id, email_announcements_enabled"
        )
        .neq("status", "deleted");

      if (filterCohortId !== null) profileQuery = profileQuery.eq("cohort_id", filterCohortId);
      if (filterTrackId) profileQuery = profileQuery.eq("track_id", filterTrackId);
      if (filterStatus && ["active", "inactive", "invited"].includes(filterStatus)) {
        profileQuery = profileQuery.eq("status", filterStatus);
      }

      const { data: matchedProfiles, error: queryError } = await profileQuery;
      if (queryError) return json({ error: queryError.message }, 500);

      let recipients = (matchedProfiles ?? []) as Array<{
        id: string;
        first_name: string | null;
        email: string | null;
        status: string;
        bio: string | null;
        country_id: string | null;
        state_id: string | null;
        district_id: string | null;
        sector_id: string | null;
        cohort_id: number | null;
        track_id: string | null;
        email_announcements_enabled: boolean;
      }>;

      if (onlyIncomplete && recipients.length > 0) {
        const [{ data: orgLinks }, { data: tracks }] = await Promise.all([
          admin.from("user_organizations").select("user_id"),
          admin.from("tracks").select("id, name"),
        ]);
        const usersWithOrg = new Set(
          ((orgLinks ?? []) as Array<{ user_id: string }>).map((r) => r.user_id)
        );
        const unspecifiedTrackIds = new Set(
          ((tracks ?? []) as Array<{ id: string; name: string }>)
            .filter((t) => t.name.trim().toLowerCase() === "not specified")
            .map((t) => t.id)
        );

        recipients = recipients.filter((p) => {
          const hasBio = Boolean(p.bio && p.bio.trim().length > 0);
          const hasOrg = usersWithOrg.has(p.id);
          const hasLocation = Boolean(
            p.country_id &&
              ((p.country_id === "RW" && p.district_id && p.sector_id) ||
                (p.country_id !== "RW" && p.state_id))
          );
          const hasTrack = Boolean(p.track_id && !unspecifiedTrackIds.has(p.track_id));
          return !(hasBio && hasOrg && hasLocation && hasTrack);
        });
      }

      if (recipients.length === 0) {
        return json({ error: "No alumni match the selected audience filter." }, 400);
      }

      const optedInEmailRecipients = sendEmailFlag
        ? recipients.filter(
            (r) => r.email_announcements_enabled && r.email && isEmail(r.email.trim())
          )
        : [];

      const { data: campaign, error: campaignError } = await admin
        .from("broadcast_campaigns")
        .insert({
          title,
          template_usage: templateUsage,
          message: rawMessage,
          link,
          audience_filter: {
            cohortId: filterCohortId,
            trackId: filterTrackId,
            status: filterStatus ?? "all",
            onlyIncomplete,
          },
          send_in_app: sendInApp,
          send_email: sendEmailFlag,
          recipient_count: recipients.length,
          queued_email_count: optedInEmailRecipients.length,
          scheduled_for: scheduledIso,
          created_by: me,
        } as never)
        .select("*")
        .single();

      if (campaignError || !campaign) {
        return json({ error: campaignError?.message ?? "Could not record campaign." }, 500);
      }

      const campaignId = (campaign as { id: string }).id;
      let inAppSent = 0;
      let emailsQueued = 0;
      let emailsSkipped = 0;

      if (sendInApp) {
        const notifRows = recipients.map((r) => ({
          receiver_id: r.id,
          title,
          message: rawMessage.replace(/\[name\]/gi, (r.first_name ?? "there").trim() || "there"),
          link,
        }));
        for (let i = 0; i < notifRows.length; i += 200) {
          const chunk = notifRows.slice(i, i + 200);
          const { error: insErr } = await admin.from("notifications").insert(chunk as never);
          if (insErr) return json({ error: insErr.message }, 500);
          inAppSent += chunk.length;
        }
      }

      if (sendEmailFlag) {
        const queueRows = recipients.map((r) => {
          const emailAddr = (r.email ?? "").trim();
          const validEmail = Boolean(emailAddr && isEmail(emailAddr));
          const optedIn = r.email_announcements_enabled !== false;
          const shouldSend = validEmail && optedIn;
          if (shouldSend) emailsQueued++;
          else emailsSkipped++;

          const firstName = (r.first_name ?? "there").trim() || "there";
          return {
            recipient_id: r.id,
            recipient_email: emailAddr || "unknown@invalid.local",
            recipient_name: firstName,
            category: "announcement",
            template_usage: templateUsage,
            subject: title,
            body: rawMessage.replace(/\[name\]/gi, firstName),
            link,
            campaign_id: campaignId,
            status: shouldSend ? "pending" : "skipped",
            last_error: !validEmail
              ? "No valid email address on profile."
              : !optedIn
                ? "Recipient opted out of announcement emails."
                : null,
            scheduled_for: scheduledIso,
          };
        });

        for (let i = 0; i < queueRows.length; i += 200) {
          const chunk = queueRows.slice(i, i + 200);
          const { error: qErr } = await admin.from("email_queue").insert(chunk as never);
          if (qErr) return json({ error: qErr.message }, 500);
        }
      }

      const isDueNow = parsedSchedule.getTime() <= Date.now() + 5000;
      const dispatch =
        sendEmailFlag && isDueNow && body.dispatchNow !== false && resendConfigured()
          ? await dispatchEmailQueue(admin, appUrl, {
              limit: Math.min(100, Math.max(20, emailsQueued)),
            })
          : null;

      return json({
        campaign,
        recipients: recipients.length,
        inAppSent,
        emailsQueued,
        emailsSkipped,
        dispatch,
      });
    }

    if (action === "send-profile-nudges") {
      const requestedIds = Array.isArray(body.userIds)
        ? body.userIds.filter((id: unknown): id is string => typeof id === "string" && id.trim().length > 0)
        : [];
      const missingField = clean(body.missingField)?.toLowerCase() ?? null;
      const filterCohortId = toInt(body.cohortId);
      const search = clean(body.search)?.toLowerCase() ?? null;
      const force = Boolean(body.force);

      let profileQuery = admin
        .from("profiles")
        .select(
          "id, first_name, last_name, email, status, bio, country_id, state_id, district_id, sector_id, cohort_id, track_id, email_reminders_enabled"
        )
        .neq("status", "deleted");

      if (requestedIds.length > 0) {
        profileQuery = profileQuery.in("id", requestedIds.slice(0, 250));
      } else if (filterCohortId !== null) {
        profileQuery = profileQuery.eq("cohort_id", filterCohortId);
      }

      const [{ data: profilesData, error: pErr }, { data: orgLinks }, { data: tracks }] =
        await Promise.all([
          profileQuery,
          admin.from("user_organizations").select("user_id"),
          admin.from("tracks").select("id, name"),
        ]);

      if (pErr) return json({ error: pErr.message }, 500);

      const usersWithOrg = new Set(
        ((orgLinks ?? []) as Array<{ user_id: string }>).map((r) => r.user_id)
      );
      const unspecifiedTrackIds = new Set(
        ((tracks ?? []) as Array<{ id: string; name: string }>)
          .filter((t) => t.name.trim().toLowerCase() === "not specified")
          .map((t) => t.id)
      );

      type IncompleteTarget = {
        id: string;
        firstName: string;
        email: string;
        emailRemindersEnabled: boolean;
        missing: string[];
      };

      const targets: IncompleteTarget[] = [];
      for (const p of (profilesData ?? []) as Array<{
        id: string;
        first_name: string | null;
        last_name: string | null;
        email: string | null;
        bio: string | null;
        country_id: string | null;
        state_id: string | null;
        district_id: string | null;
        sector_id: string | null;
        track_id: string | null;
        email_reminders_enabled: boolean;
      }>) {
        if (search) {
          const hay = `${p.first_name ?? ""} ${p.last_name ?? ""} ${p.email ?? ""}`.toLowerCase();
          if (!hay.includes(search)) continue;
        }
        const hasBio = Boolean(p.bio && p.bio.trim().length > 0);
        const hasOrg = usersWithOrg.has(p.id);
        const hasLocation = Boolean(
          p.country_id &&
            ((p.country_id === "RW" && p.district_id && p.sector_id) ||
              (p.country_id !== "RW" && p.state_id))
        );
        const hasTrack = Boolean(p.track_id && !unspecifiedTrackIds.has(p.track_id));

        const missing: string[] = [];
        if (!hasBio) missing.push("Biography");
        if (!hasOrg) missing.push("Linked organization");
        if (!hasLocation) missing.push("Location details");
        if (!hasTrack) missing.push("Leadership track");
        if (missing.length === 0) continue;

        if (missingField === "bio" && hasBio) continue;
        if (missingField === "organization" && hasOrg) continue;
        if (missingField === "location" && hasLocation) continue;
        if (missingField === "track" && hasTrack) continue;

        targets.push({
          id: p.id,
          firstName: (p.first_name ?? "there").trim() || "there",
          email: (p.email ?? "").trim(),
          emailRemindersEnabled: p.email_reminders_enabled !== false,
          missing,
        });
      }

      if (targets.length === 0) {
        return json({ error: "No incomplete alumni match the selected filter." }, 400);
      }

      const recentlyNudgedIds = new Set<string>();
      if (!force) {
        const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
        const { data: recentNotifs } = await admin
          .from("notifications")
          .select("receiver_id")
          .in(
            "receiver_id",
            targets.map((t) => t.id)
          )
          .like("title", "NUDGE:%")
          .gte("created_at", cutoff);
        for (const row of (recentNotifs ?? []) as Array<{ receiver_id: string }>) {
          recentlyNudgedIds.add(row.receiver_id);
        }
      }

      const actionable = targets.filter((t) => !recentlyNudgedIds.has(t.id));
      const skippedRecentlyNudged = targets.length - actionable.length;

      if (actionable.length === 0) {
        return json({
          nudged: 0,
          skippedRecentlyNudged,
          emailsQueued: 0,
          emailsSkippedOptOut: 0,
          dispatch: null,
        });
      }

      let emailsQueued = 0;
      let emailsSkippedOptOut = 0;
      const nowIso = new Date().toISOString();

      for (const t of actionable) {
        const missingList = t.missing.join(", ");
        const bodyText = `Hi ${t.firstName}, please complete your YALI AMS profile by adding your missing details: ${missingList}. Up-to-date profiles help fellow alumni discover and collaborate with you.`;

        const { data: notifRow } = await admin
          .from("notifications")
          .insert({
            receiver_id: t.id,
            title: "NUDGE: Complete your YALI AMS profile",
            message: bodyText,
            link: "confirm+organizations+login",
          } as never)
          .select("id")
          .maybeSingle();

        const validEmail = Boolean(t.email && isEmail(t.email));
        const shouldQueue = validEmail && t.emailRemindersEnabled;
        if (shouldQueue) emailsQueued++;
        else emailsSkippedOptOut++;

        await admin.from("email_queue").insert({
          recipient_id: t.id,
          recipient_email: t.email || "unknown@invalid.local",
          recipient_name: t.firstName,
          category: "profile_nudge",
          template_usage: "update",
          subject: "Action needed: Complete your YALI AMS profile",
          body: bodyText,
          link: "confirm+organizations+login",
          notification_id: (notifRow as { id?: string } | null)?.id ?? null,
          status: shouldQueue ? "pending" : "skipped",
          last_error: !validEmail
            ? "No valid email address on profile."
            : !t.emailRemindersEnabled
              ? "Recipient opted out of reminder emails."
              : null,
          scheduled_for: nowIso,
        } as never);
      }

      const dispatch =
        body.dispatchNow !== false && emailsQueued > 0 && resendConfigured()
          ? await dispatchEmailQueue(admin, appUrl, { limit: Math.min(100, emailsQueued) })
          : null;

      return json({
        nudged: actionable.length,
        skippedRecentlyNudged,
        emailsQueued,
        emailsSkippedOptOut,
        dispatch,
      });
    }

    return json({ error: `Unknown action: ${String(action)}` }, 400);
  } catch (error) {
    console.error("admin-members error", error);
    return json({ error: error instanceof Error ? error.message : "Unexpected error" }, 500);
  }
});