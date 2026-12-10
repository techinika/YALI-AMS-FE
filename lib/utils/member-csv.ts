import type { AdminExportMemberRow, NewMemberInput, MemberOrganizationInput } from "../data/members-admin.ts";
import { normalizeOrganizationRelation } from "./organization-relation.ts";
import { normalizeExternalHref } from "./url.ts";

export const MEMBER_EXPORT_HEADERS = [
  "First Name",
  "Middle Name",
  "Last Name",
  "Email",
  "Phone",
  "WhatsApp",
  "Gender",
  "Country",
  "Province/State",
  "District",
  "Sector",
  "Cohort",
  "Track",
  "Nearest Landmark",
  "Bio",
  "LinkedIn",
  "X (Twitter)",
  "Instagram",
  "Facebook",
  "Profile Picture Link",
  "Organizations",
  "Organization Relations",
  "Organization Positions",
  "Role",
  "Status",
  "Created At",
  "Updated At",
] as const;

export const MEMBER_IMPORT_TEMPLATE_HEADERS = MEMBER_EXPORT_HEADERS.slice(0, 24);

const PLACEHOLDER_TEXT_VALUES = new Set(["---", "n/a", "na", "null", "undefined", "-"]);

export function cleanCsvFieldText(value: unknown): string {
  if (typeof value !== "string") return value == null ? "" : String(value).trim();
  const trimmed = value.trim();
  if (!trimmed || PLACEHOLDER_TEXT_VALUES.has(trimmed.toLowerCase())) {
    return "";
  }
  return trimmed;
}

/**
 * Neutralizes spreadsheet formula prefixes (`=`, `+`, `-`, `@`, `\t`, `\r`)
 * before quoting for RFC 4180 CSV output.
 */
export function csvCell(value: unknown): string {
  const text = value === null || value === undefined ? "" : String(value);
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function parseCSV(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      field = "";
      if (row.some((cell) => cell.length > 0)) rows.push(row);
      row = [];
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    if (row.some((cell) => cell.length > 0)) rows.push(row);
  }

  return rows;
}

const HEADER_ALIASES: Record<string, string[]> = {
  firstName: ["First Name", "firstName", "first_name"],
  middleName: ["Middle Name", "middleName", "middle_name"],
  lastName: ["Last Name", "lastName", "last_name"],
  email: ["Email", "Email Address", "email", "email_address"],
  phoneNumber: ["Phone", "Phone Number", "phoneNumber", "phone"],
  whatsAppNumber: ["WhatsApp", "WhatsApp Number", "whatsAppNumber", "whatsapp"],
  bio: ["Bio", "Biography", "bio"],
  genderName: ["Gender", "genderName", "gender_name", "gender"],
  countryName: ["Country", "Country of Residence", "Resident Country", "countryName", "country_name"],
  stateName: ["Province/State", "State/Province", "State/Province (If not in Rwanda)", "stateName", "state_name"],
  districtName: ["District", "District of Residence", "districtName", "district_name"],
  sectorName: ["Sector", "Sector of Residence", "sectorName", "sector_name"],
  cohortName: ["Cohort", "cohortName", "cohort_name"],
  trackName: ["Track", "trackName", "track_name"],
  nearestLandmark: ["Nearest Landmark", "nearestLandmark", "nearest_landmark", "nearlestLandmark"],
  linkedin: ["LinkedIn", "LinkedIn Profile", "LinkedIn Account (URL)", "linkedin"],
  twitter: ["X (Twitter)", "X (Twitter) Account", "X (Twitter) Account (URL)", "Twitter", "twitter"],
  instagram: ["Instagram", "Instagram Profile", "Instagram Account (URL)", "instagram"],
  facebook: ["Facebook", "Facebook Profile", "Facebook Account (URL)", "facebook"],
  avatarUrl: ["Profile Picture Link", "Avatar URL", "avatarUrl", "avatar_path"],
  organizationNames: ["Organizations", "organizationNames", "organization_names"],
  organizationRelations: ["Organization Relations", "Relation", "organizationRelations", "organization_relations"],
  organizationPositions: ["Organization Positions", "Position", "organizationPositions", "organization_positions"],
  role: ["Role", "role"],
};

function normalizeHeaderKey(header: string): string {
  return header.replace(/^\uFEFF/, "").trim().toLowerCase().replace(/\s+/g, " ");
}

/**
 * Strips the single leading apostrophe introduced by `csvCell()` when an exported
 * phone number or negative/formula-prefixed value is re-imported from CSV.
 */
function unescapeFormulaSafeCell(raw: string): string {
  if (/^'[=+\-@]/.test(raw)) {
    return raw.slice(1).trim();
  }
  return raw;
}

export function parseOrganizationColumns(
  namesRaw?: string,
  relationsRaw?: string,
  positionsRaw?: string
): MemberOrganizationInput[] {
  const names = (namesRaw ?? "")
    .split(";")
    .map((part) => cleanCsvFieldText(part));
  const relations = (relationsRaw ?? "")
    .split(";")
    .map((part) => cleanCsvFieldText(part));
  const positions = (positionsRaw ?? "")
    .split(";")
    .map((part) => cleanCsvFieldText(part));

  const seen = new Map<string, MemberOrganizationInput>();
  for (let i = 0; i < names.length; i++) {
    const name = names[i];
    if (!name) continue;
    const key = name.toLowerCase();
    const relation = normalizeOrganizationRelation(relations[i]);
    const position = positions[i] || undefined;
    if (!seen.has(key)) {
      seen.set(key, { name, relation, position });
    }
  }
  return Array.from(seen.values());
}

export function mapImportRow(row: Record<string, string>): NewMemberInput {
  const normalizedEntries = new Map<string, string>();
  for (const [key, val] of Object.entries(row)) {
    if (typeof val !== "string") continue;
    const cleaned = cleanCsvFieldText(unescapeFormulaSafeCell(val.trim()));
    if (cleaned) {
      normalizedEntries.set(normalizeHeaderKey(key), cleaned);
    }
  }

  const pick = (aliases: string[]): string | undefined => {
    for (const alias of aliases) {
      const value = normalizedEntries.get(normalizeHeaderKey(alias));
      if (value) return value;
    }
    return undefined;
  };

  const firstName = pick(HEADER_ALIASES.firstName) ?? "";
  const middleName = pick(HEADER_ALIASES.middleName);
  const lastName = pick(HEADER_ALIASES.lastName);
  const email = pick(HEADER_ALIASES.email) ?? "";
  const phoneNumber = pick(HEADER_ALIASES.phoneNumber);
  const whatsAppNumber = pick(HEADER_ALIASES.whatsAppNumber);
  const bio = pick(HEADER_ALIASES.bio);
  const genderName = pick(HEADER_ALIASES.genderName);
  const countryName = pick(HEADER_ALIASES.countryName);
  const stateName = pick(HEADER_ALIASES.stateName);
  const districtName = pick(HEADER_ALIASES.districtName);
  const sectorName = pick(HEADER_ALIASES.sectorName);
  const cohortName = pick(HEADER_ALIASES.cohortName);
  const trackName = pick(HEADER_ALIASES.trackName);
  const nearestLandmark = pick(HEADER_ALIASES.nearestLandmark);
  const linkedin = normalizeExternalHref(pick(HEADER_ALIASES.linkedin)) ?? undefined;
  const twitter = normalizeExternalHref(pick(HEADER_ALIASES.twitter)) ?? undefined;
  const instagram = normalizeExternalHref(pick(HEADER_ALIASES.instagram)) ?? undefined;
  const facebook = normalizeExternalHref(pick(HEADER_ALIASES.facebook)) ?? undefined;
  const avatarUrl = normalizeExternalHref(pick(HEADER_ALIASES.avatarUrl)) ?? undefined;
  const rawRole = pick(HEADER_ALIASES.role)?.toLowerCase();
  const role = rawRole === "admin" || rawRole === "user" ? rawRole : undefined;

  const organizations = parseOrganizationColumns(
    pick(HEADER_ALIASES.organizationNames),
    pick(HEADER_ALIASES.organizationRelations),
    pick(HEADER_ALIASES.organizationPositions)
  );

  return {
    firstName,
    middleName,
    lastName,
    email,
    phoneNumber,
    whatsAppNumber,
    bio,
    genderName,
    countryName,
    stateName,
    districtName,
    sectorName,
    cohortName,
    trackName,
    nearestLandmark,
    nearlestLandmark: nearestLandmark,
    linkedin,
    twitter,
    instagram,
    facebook,
    avatarUrl,
    role,
    organizations: organizations.length > 0 ? organizations : undefined,
  };
}

export function buildMembersCsv(rows: AdminExportMemberRow[]): string {
  const lines = rows.map((row) => [
    cleanCsvFieldText(row.first_name),
    cleanCsvFieldText(row.middle_name),
    cleanCsvFieldText(row.last_name),
    cleanCsvFieldText(row.email),
    cleanCsvFieldText(row.phone),
    cleanCsvFieldText(row.whatsapp),
    cleanCsvFieldText(row.gender_name),
    cleanCsvFieldText(row.country_name),
    cleanCsvFieldText(row.state_name),
    cleanCsvFieldText(row.district_name),
    cleanCsvFieldText(row.sector_name),
    cleanCsvFieldText(row.cohort_name),
    cleanCsvFieldText(row.track_name),
    cleanCsvFieldText(row.nearest_landmark),
    cleanCsvFieldText(row.bio),
    cleanCsvFieldText(row.linkedin),
    cleanCsvFieldText(row.twitter),
    cleanCsvFieldText(row.instagram),
    cleanCsvFieldText(row.facebook),
    cleanCsvFieldText(row.avatar_path),
    cleanCsvFieldText(row.organization_names),
    cleanCsvFieldText(row.organization_relations),
    cleanCsvFieldText(row.organization_positions),
    cleanCsvFieldText(row.role),
    cleanCsvFieldText(row.status),
    row.created_at ? new Date(row.created_at).toISOString() : "",
    row.updated_at ? new Date(row.updated_at).toISOString() : "",
  ]);

  return [Array.from(MEMBER_EXPORT_HEADERS), ...lines]
    .map((line) => line.map(csvCell).join(","))
    .join("\n");
}

export function buildImportTemplateCsv(): string {
  return Array.from(MEMBER_IMPORT_TEMPLATE_HEADERS).map(csvCell).join(",") + "\n";
}
