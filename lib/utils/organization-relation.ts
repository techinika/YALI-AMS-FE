export type NormalizedOrgRelation = "founded" | "employed";

const FOUNDED_SYNONYMS = new Set([
  "founded",
  "founder",
  "co-founder",
  "cofounder",
  "owner",
  "creator",
]);

/**
 * Normalizes legacy/case-variant relation values (`"Founder"`, `"Employee"`, etc.)
 * into the two canonical profile buckets (`"founded"` vs `"employed"`).
 */
export function normalizeOrganizationRelation(
  relation?: string | null
): NormalizedOrgRelation {
  const normalized = String(relation ?? "").trim().toLowerCase();
  if (!normalized || FOUNDED_SYNONYMS.has(normalized)) {
    return "founded";
  }
  return "employed";
}

export function splitOrganizationsByRelation<
  T extends { relation?: string | null; relation_type?: string | null; organization?: Record<string, any> | null }
>(rows: T[]) {
  const founded: any[] = [];
  const employed: any[] = [];

  for (const row of rows) {
    const rawRelation = row.relation ?? row.relation_type ?? "founded";
    const bucket = normalizeOrganizationRelation(rawRelation);
    const merged = {
      ...(row.organization || {}),
      ...row,
      relation: bucket,
    };
    if (bucket === "founded") {
      founded.push(merged);
    } else {
      employed.push(merged);
    }
  }

  return { founded, employed };
}
