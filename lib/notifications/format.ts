import DOMPurify from "dompurify";

const ALLOWED_TAGS = ["b", "strong", "i", "em", "u", "a", "p", "br", "ul", "ol", "li", "span"];
const ALLOWED_ATTR = ["href", "target", "rel"];

export type NotificationAction = {
  id: string;
  label: string;
  href?: string;
  external?: boolean;
  kind?: "link" | "dismiss";
};

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const ALLOWED_TAG_SET = new Set(ALLOWED_TAGS);
const VOID_TAGS = new Set(["br"]);

function sanitizeHtmlServer(input: string): string {
  // Remove dangerous block elements and their inner contents completely, plus comments.
  const withoutDangerousBlocks = input
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(script|style|iframe|object|embed|svg|math|noscript|template)\b[^>]*>[\s\S]*?<\/\1>/gi, "")
    .replace(/<(script|style|iframe|object|embed|svg|math|noscript|template)\b[^>]*\/?>/gi, "");

  return withoutDangerousBlocks.replace(/<\/?([a-z0-9-]+)([^>]*)>/gi, (full, rawTag: string, rawAttrs: string) => {
    const tag = rawTag.toLowerCase();
    if (!ALLOWED_TAG_SET.has(tag)) {
      return "";
    }
    const isClosing = full.startsWith("</");
    if (isClosing) {
      return VOID_TAGS.has(tag) ? "" : `</${tag}>`;
    }
    if (tag === "br") {
      return "<br />";
    }
    if (tag === "a") {
      const hrefMatch = rawAttrs.match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/i);
      const rawHref = (hrefMatch?.[1] ?? hrefMatch?.[2] ?? hrefMatch?.[3] ?? "").trim();
      if (!/^(https?:\/\/|\/(?!\/))/i.test(rawHref)) {
        return "<a>";
      }
      const safeHref = escapeHtml(rawHref);
      if (/^https?:\/\//i.test(rawHref)) {
        return `<a href="${safeHref}" target="_blank" rel="noopener noreferrer">`;
      }
      return `<a href="${safeHref}">`;
    }
    return `<${tag}>`;
  });
}

/**
 * Sanitizes notification HTML stored by RichTextEditor templates while
 * safely preserving line breaks for legacy plain-text messages.
 */
export function sanitizeNotificationHtml(raw: string | null | undefined): string {
  const input = (raw ?? "").trim();
  if (!input) return "";

  const looksLikeHtml = /<\/?[a-z][\s\S]*>/i.test(input);
  const normalized = looksLikeHtml
    ? input
    : escapeHtml(input).replace(/\r?\n/g, "<br />");

  if (typeof window === "undefined") {
    return sanitizeHtmlServer(normalized);
  }

  const clean = DOMPurify.sanitize(normalized, {
    ALLOWED_TAGS,
    ALLOWED_ATTR,
  });

  // Ensure external links open safely in a new tab and block protocol-relative URLs
  const template = document.createElement("template");
  template.innerHTML = clean;
  template.content.querySelectorAll("a[href]").forEach((anchor) => {
    const href = (anchor.getAttribute("href") ?? "").trim();
    if (!/^(https?:\/\/|\/(?!\/))/i.test(href)) {
      anchor.removeAttribute("href");
      return;
    }
    if (/^https?:\/\//i.test(href)) {
      anchor.setAttribute("target", "_blank");
      anchor.setAttribute("rel", "noopener noreferrer");
    }
  });
  return template.innerHTML;
}

/**
 * Converts HTML notification messages into clean plain text for compact previews.
 */
export function stripHtmlToText(raw: string | null | undefined): string {
  const input = (raw ?? "").trim();
  if (!input) return "";
  if (typeof window !== "undefined") {
    const clean = DOMPurify.sanitize(input, { ALLOWED_TAGS: [] });
    const el = document.createElement("div");
    el.innerHTML = clean;
    return (el.textContent ?? el.innerText ?? "").replace(/\s+/g, " ").trim();
  }
  return input
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
}

export type NotificationActionOption = {
  id: string;
  label: string;
  description: string;
  category: "Profile & Account" | "Community & Networking" | "Inbox";
  href?: string;
  kind: "link" | "dismiss";
};

export const NOTIFICATION_ACTION_OPTIONS: NotificationActionOption[] = [
  {
    id: "confirm",
    label: "Review & Update Profile",
    description: "Send member directly to edit bio, contact details, cohort, and track.",
    category: "Profile & Account",
    href: "/dashboard/profile/update",
    kind: "link",
  },
  {
    id: "login",
    label: "View My Profile",
    description: "Open the member's profile overview and downloadable CV summary.",
    category: "Profile & Account",
    href: "/dashboard/profile",
    kind: "link",
  },
  {
    id: "organizations",
    label: "Manage Organizations",
    description: "Direct member to add or update founded initiatives and employment.",
    category: "Community & Networking",
    href: "/dashboard/organizations",
    kind: "link",
  },
  {
    id: "members",
    label: "Explore Member Directory",
    description: "Browse fellow YALI alumni, filter by track or cohort, and connect.",
    category: "Community & Networking",
    href: "/dashboard/members",
    kind: "link",
  },
  {
    id: "chat",
    label: "Open Direct Messages",
    description: "Open the messaging inbox to follow up with alumni peers.",
    category: "Community & Networking",
    href: "/dashboard/chat",
    kind: "link",
  },
  {
    id: "groups",
    label: "Browse Group Chats",
    description: "Discover and join chapter or interest-based alumni groups.",
    category: "Community & Networking",
    href: "/dashboard/chat/groups",
    kind: "link",
  },
  {
    id: "dashboard",
    label: "Open Dashboard",
    description: "Return to the main AMS dashboard overview.",
    category: "Profile & Account",
    href: "/dashboard",
    kind: "link",
  },
  {
    id: "settings",
    label: "Privacy & Email Settings",
    description: "Review contact visibility (phone/WhatsApp) and account preferences.",
    category: "Profile & Account",
    href: "/dashboard/settings",
    kind: "link",
  },
  {
    id: "change_password",
    label: "Update Password",
    description: "Send member to update or rotate their account password.",
    category: "Profile & Account",
    href: "/dashboard/change-password",
    kind: "link",
  },
  {
    id: "notifications",
    label: "View Notification Inbox",
    description: "Open all notifications and account alerts in the AMS inbox.",
    category: "Inbox",
    href: "/dashboard/notifications",
    kind: "link",
  },
  {
    id: "decline",
    label: "Mark as Read",
    description: "Dismiss or acknowledge the reminder in-app (opens Inbox from email).",
    category: "Inbox",
    kind: "dismiss",
  },
];

const TEMPLATE_ACTION_MAP: Record<string, NotificationAction> = Object.fromEntries(
  NOTIFICATION_ACTION_OPTIONS.map((opt) => [
    opt.id,
    {
      id: opt.id,
      label: opt.label,
      href: opt.href,
      kind: opt.kind,
    },
  ])
);

const LEGACY_ACTION_ALIASES: Record<string, string> = {
  update_profile: "confirm",
  view_profile: "login",
  mark_read: "decline",
  signup: "confirm",
  update: "confirm",
  updated: "login",
};

export type SuggestedTemplateActionPlan = {
  summary: string;
  actionIds: string[];
};

const SUGGESTED_TEMPLATE_ACTIONS: Record<string, SuggestedTemplateActionPlan> = {
  signup: {
    summary: "Guide newly invited alumni to complete their profile, link their organizations, and discover fellow members.",
    actionIds: ["confirm", "organizations", "members"],
  },
  login: {
    summary: "Help returning members jump directly into their dashboard overview, messages, or directory.",
    actionIds: ["dashboard", "chat", "members"],
  },
  update: {
    summary: "Prompt members with stale profiles to review their info, update organizations, or dismiss if nothing changed.",
    actionIds: ["confirm", "organizations", "decline"],
  },
  confirm: {
    summary: "Let members verify recent updates on their profile, adjust contact privacy, or mark as read.",
    actionIds: ["login", "settings", "decline"],
  },
  decline: {
    summary: "Provide clear follow-up steps to edit profile details, check privacy settings, or acknowledge.",
    actionIds: ["confirm", "settings", "decline"],
  },
  updated: {
    summary: "Celebrate a fresh profile update and encourage connecting with peers and interest groups.",
    actionIds: ["login", "members", "groups"],
  },
};

export function getSuggestedActionsForTemplate(usage: string | null | undefined): SuggestedTemplateActionPlan {
  const key = (usage ?? "").trim().toLowerCase();
  if (key && SUGGESTED_TEMPLATE_ACTIONS[key]) {
    return SUGGESTED_TEMPLATE_ACTIONS[key];
  }
  return {
    summary: "Direct the member to review their profile or return to the AMS dashboard.",
    actionIds: ["confirm", "dashboard", "decline"],
  };
}

/**
 * Parses either a direct internal/external URL or `+`-delimited template
 * action IDs (e.g. `confirm+organizations+decline`) stored by NotificationSetup.
 */
export function parseNotificationActions(link: string | null | undefined): NotificationAction[] {
  const raw = (link ?? "").trim();
  if (!raw) return [];

  if (raw.startsWith("/") && !raw.startsWith("//")) {
    return [{ id: "open", label: "Open", href: raw, kind: "link" }];
  }
  if (/^https?:\/\//i.test(raw)) {
    return [{ id: "open", label: "Open", href: raw, external: true, kind: "link" }];
  }

  const parts = raw
    .split("+")
    .map((part) => part.trim().toLowerCase())
    .filter(Boolean);

  const actions: NotificationAction[] = [];
  const seen = new Set<string>();
  for (const part of parts) {
    const canonical = LEGACY_ACTION_ALIASES[part] ?? part;
    const mapped = TEMPLATE_ACTION_MAP[canonical];
    if (mapped && !seen.has(mapped.id)) {
      seen.add(mapped.id);
      actions.push(mapped);
    }
  }
  return actions;
}

export type NotificationEmailAction = {
  id: string;
  label: string;
  url: string;
  kind: "link" | "dismiss";
};

/**
 * Resolves notification template action IDs (or URLs) into absolute HTTPS/HTTP
 * action buttons suitable for transactional notification emails.
 */
export function resolveNotificationEmailActions(
  link: string | null | undefined,
  appUrl: string
): NotificationEmailAction[] {
  const base = appUrl.trim().replace(/\/+$/, "");
  if (!/^https?:\/\//i.test(base)) return [];

  const parsed = parseNotificationActions(link);
  const resolved: NotificationEmailAction[] = [];

  for (const act of parsed) {
    if (act.kind === "dismiss") {
      resolved.push({
        id: act.id,
        label: "Acknowledge in Inbox",
        url: `${base}/dashboard/notifications`,
        kind: "dismiss",
      });
      continue;
    }
    if (!act.href) continue;
    const url = act.external ? act.href : `${base}${act.href.startsWith("/") ? act.href : `/${act.href}`}`;
    if (!/^https?:\/\//i.test(url)) continue;
    resolved.push({
      id: act.id,
      label: act.label,
      url,
      kind: "link",
    });
  }

  return resolved;
}
