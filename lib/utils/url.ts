/**
 * Normalizes and validates an external website or social profile URL.
 * Rejects empty placeholders (`---`), `javascript:`, `data:`, and protocol-relative URLs.
 */
export function normalizeExternalHref(raw?: string | null): string | null {
  const value = (raw ?? "").trim();
  if (!value || value === "---" || value === "N/A" || value === "—") return null;
  if (value.startsWith("//")) return null;

  let candidate = value;
  if (!/^https?:\/\//i.test(candidate)) {
    if (/^[a-z][a-z0-9+.-]*:/i.test(candidate)) {
      return null;
    }
    if (!/^[a-z0-9.-]+\.[a-z]{2,}(\/.*)?$/i.test(candidate)) {
      return null;
    }
    candidate = `https://${candidate}`;
  }

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    if (!parsed.hostname || !parsed.hostname.includes(".")) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function formatDisplayUrl(href: string): string {
  return href.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/+$/, "");
}
