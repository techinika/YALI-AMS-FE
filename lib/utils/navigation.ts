export function normalizeRoutePath(pathname?: string | null): string {
  const raw = (pathname ?? "").trim();
  if (!raw) return "/";
  const clean = raw.split("?")[0]?.split("#")[0] ?? "/";
  const stripped = clean.replace(/\/+$/, "");
  return stripped || "/";
}

/**
 * Picks the single most specific matching route segment for the current pathname
 * so overlapping route prefixes (e.g. `/dashboard/profile` and
 * `/dashboard/profile/update`) never highlight multiple sidebar items at once.
 */
export function getActiveRouteSegment(
  pathname: string | null | undefined,
  segments: string[]
): string | null {
  const normalizedPath = normalizeRoutePath(pathname);
  let best: string | null = null;

  for (const rawSeg of segments) {
    const seg = normalizeRoutePath(rawSeg);
    if (normalizedPath === seg) {
      return rawSeg;
    }
    const matchesPrefix =
      seg !== "/dashboard" &&
      seg !== "/" &&
      normalizedPath.startsWith(seg + "/");
    if (matchesPrefix && (!best || seg.length > normalizeRoutePath(best).length)) {
      best = rawSeg;
    }
  }

  return best;
}
