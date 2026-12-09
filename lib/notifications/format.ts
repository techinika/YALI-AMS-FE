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
    return normalized;
  }

  const clean = DOMPurify.sanitize(normalized, {
    ALLOWED_TAGS,
    ALLOWED_ATTR,
  });

  // Ensure external links open safely in a new tab
  const template = document.createElement("template");
  template.innerHTML = clean;
  template.content.querySelectorAll("a[href]").forEach((anchor) => {
    const href = anchor.getAttribute("href") ?? "";
    if (!/^(https?:\/\/|\/)/i.test(href)) {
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
  return input.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

const TEMPLATE_ACTION_MAP: Record<string, NotificationAction> = {
  confirm: {
    id: "confirm",
    label: "Review & Update Profile",
    href: "/dashboard/profile/update",
    kind: "link",
  },
  decline: {
    id: "decline",
    label: "Mark as Read",
    kind: "dismiss",
  },
  login: {
    id: "login",
    label: "View Profile",
    href: "/dashboard/profile",
    kind: "link",
  },
};

/**
 * Parses either a direct internal/external URL or `+`-delimited template
 * action IDs (e.g. `confirm+decline+login`) stored by NotificationSetup.
 */
export function parseNotificationActions(link: string | null | undefined): NotificationAction[] {
  const raw = (link ?? "").trim();
  if (!raw) return [];

  if (raw.startsWith("/")) {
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
    const mapped = TEMPLATE_ACTION_MAP[part];
    if (mapped && !seen.has(mapped.id)) {
      seen.add(mapped.id);
      actions.push(mapped);
    }
  }
  return actions;
}
