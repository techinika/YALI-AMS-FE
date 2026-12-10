import dayjs from "dayjs";
import {
  formatProfileActivityEvent,
  type ProfileActivityEvent,
} from "./activity-timeline.ts";
import { formatDisplayUrl, normalizeExternalHref } from "./url.ts";

export interface CvContactItem {
  label: string;
  value: string;
}

export interface CvDetailItem {
  label: string;
  value: string;
}

export interface CvSocialLink {
  platform: string;
  label: string;
  url: string;
}

export interface CvOrganizationItem {
  name: string;
  position: string | null;
  sectors: string | null;
  location: string | null;
  websiteUrl: string | null;
  websiteLabel: string | null;
}

export interface CvActivityItem {
  id: string;
  date: string;
  category: "profile" | "organization";
  title: string;
  description: string | null;
  meta: string | null;
}

export interface ProfileCvData {
  fullName: string;
  subtitle: string | null;
  avatarUrl: string | null;
  generatedDate: string;
  contactItems: CvContactItem[];
  summary: string | null;
  personalDetails: CvDetailItem[];
  socialLinks: CvSocialLink[];
  foundedOrganizations: CvOrganizationItem[];
  employedOrganizations: CvOrganizationItem[];
  activityTimeline: CvActivityItem[];
}

export interface ProfileCvInput {
  user: any;
  foundedOrganizations?: any[];
  employedOrganizations?: any[];
  activityEvents?: ProfileActivityEvent[];
  isSelf?: boolean;
  generatedAt?: Date;
}

const EMPTY_PLACEHOLDERS = new Set(["---", "—", "-", "n/a", "na", "null", "undefined", "none"]);

export function cleanCvText(raw?: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  const normalized = String(raw).replace(/\s+/g, " ").trim();
  if (!normalized) return null;
  if (EMPTY_PLACEHOLDERS.has(normalized.toLowerCase())) return null;
  return normalized;
}

function joinClean(parts: Array<unknown>, separator = ", "): string | null {
  const cleaned = parts.map(cleanCvText).filter((v): v is string => Boolean(v));
  return cleaned.length > 0 ? cleaned.join(separator) : null;
}

function formatSafeDate(raw?: string | null, format = "DD MMM YYYY"): string | null {
  const cleaned = cleanCvText(raw);
  if (!cleaned) return null;
  const parsed = dayjs(cleaned);
  return parsed.isValid() ? parsed.format(format) : null;
}

function formatMemberLocation(user: any): string | null {
  const countryId = cleanCvText(user?.residentCountry?.id ?? user?.residentCountryId ?? user?.country_id);
  const countryName = cleanCvText(user?.residentCountry?.name ?? user?.resident_country?.name);
  if (countryId === "RW") {
    return joinClean([
      user?.residentSector?.name ?? user?.resident_sector?.name,
      user?.residentDistrict?.name ?? user?.resident_district?.name,
      countryName ?? "Rwanda",
    ]);
  }
  return joinClean([user?.state?.name ?? user?.resident_state?.name, countryName]);
}

function mapOrganizationForCv(org: any): CvOrganizationItem | null {
  const name = cleanCvText(org?.name);
  if (!name) return null;

  const sectorNames = Array.isArray(org?.workingSectors)
    ? joinClean(org.workingSectors.map((s: any) => s?.name))
    : null;

  const countryId = cleanCvText(org?.country?.id ?? org?.countryId ?? org?.country_id);
  const countryName = cleanCvText(org?.country?.name);
  const location =
    countryId === "RW"
      ? joinClean([org?.sector?.name, org?.district?.name, countryName ?? "Rwanda"])
      : joinClean([org?.state?.name, countryName]);

  const websiteUrl = normalizeExternalHref(org?.website);
  const websiteLabel = websiteUrl ? formatDisplayUrl(websiteUrl) : null;

  return {
    name,
    position: cleanCvText(org?.position),
    sectors: sectorNames,
    location,
    websiteUrl,
    websiteLabel,
  };
}

export function buildProfileCvFilename(fullName?: string | null, date = new Date()): string {
  const slug = (fullName ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  const stamp = dayjs(date).format("YYYY-MM-DD");
  return `${slug || "yali-member"}-cv-${stamp}.pdf`;
}

export function buildProfileCvData({
  user,
  foundedOrganizations = [],
  employedOrganizations = [],
  activityEvents = [],
  isSelf = false,
  generatedAt = new Date(),
}: ProfileCvInput): ProfileCvData {
  const fullName =
    joinClean([user?.firstName ?? user?.first_name, user?.middleName ?? user?.middle_name, user?.lastName ?? user?.last_name], " ") ??
    cleanCvText(user?.email) ??
    "YALI Member";

  const cohortName = cleanCvText(user?.cohort?.name);
  const trackName = cleanCvText(user?.track?.name);
  const roleRaw = cleanCvText(user?.role?.name ?? user?.role);
  const roleLabel = roleRaw && roleRaw.toUpperCase() === "ADMIN" ? "Chapter Administrator" : "YALI Rwanda Alumni Member";

  const subtitle = joinClean([roleLabel, cohortName, trackName], "  ·  ");

  const location = formatMemberLocation(user);

  const contactItems: CvContactItem[] = [];
  const email = cleanCvText(user?.email);
  const phone = cleanCvText(user?.phoneNumber ?? user?.phone);
  const whatsapp = cleanCvText(user?.whatsappNumber ?? user?.whatsapp);
  if (email) contactItems.push({ label: "Email", value: email });
  if (phone) contactItems.push({ label: "Phone", value: phone });
  if (whatsapp && whatsapp !== phone) contactItems.push({ label: "WhatsApp", value: whatsapp });
  if (location) contactItems.push({ label: "Location", value: location });

  const summary = cleanCvText(user?.bio);

  const personalDetails: CvDetailItem[] = [];
  const gender = cleanCvText(user?.genderName ?? user?.gender?.name);
  const landmark = cleanCvText(user?.nearestLandmark ?? user?.nearest_landmark);
  const joinedDate = formatSafeDate(user?.createdAt ?? user?.created_at);
  const updatedDate = formatSafeDate(user?.updatedAt ?? user?.updated_at);

  if (cohortName) personalDetails.push({ label: "Cohort", value: cohortName });
  if (trackName) personalDetails.push({ label: "Leadership Track", value: trackName });
  if (gender) personalDetails.push({ label: "Gender", value: gender });
  if (location) personalDetails.push({ label: "Residence", value: location });
  if (landmark) personalDetails.push({ label: "Nearest Landmark", value: landmark });
  if (joinedDate) personalDetails.push({ label: "Member Since", value: joinedDate });
  if (updatedDate && updatedDate !== joinedDate) {
    personalDetails.push({ label: "Last Updated", value: updatedDate });
  }

  const socialCandidates: Array<{ platform: string; raw?: string | null }> = [
    { platform: "LinkedIn", raw: user?.linkedin },
    { platform: "X (Twitter)", raw: user?.twitter },
    { platform: "Instagram", raw: user?.instagram },
    { platform: "Facebook", raw: user?.facebook },
  ];
  const socialLinks: CvSocialLink[] = [];
  for (const item of socialCandidates) {
    const url = normalizeExternalHref(item.raw);
    if (url) {
      socialLinks.push({
        platform: item.platform,
        label: formatDisplayUrl(url),
        url,
      });
    }
  }

  const mappedFounded = foundedOrganizations
    .map(mapOrganizationForCv)
    .filter((item): item is CvOrganizationItem => Boolean(item));

  const mappedEmployed = employedOrganizations
    .map(mapOrganizationForCv)
    .filter((item): item is CvOrganizationItem => Boolean(item));

  const activityTimeline: CvActivityItem[] = (activityEvents ?? [])
    .map((event) => {
      const formatted = formatProfileActivityEvent(event, isSelf);
      const date = formatSafeDate(formatted.occurredAt, "DD MMM YYYY");
      const title = cleanCvText(formatted.title);
      if (!date || !title) return null;
      const metaParts = formatted.metaParts
        .map(cleanCvText)
        .filter((part): part is string => Boolean(part));
      return {
        id: formatted.id,
        date,
        category: formatted.category,
        title,
        description: cleanCvText(formatted.description),
        meta: metaParts.length > 0 ? metaParts.join(" · ") : null,
      };
    })
    .filter((item): item is CvActivityItem => Boolean(item));

  return {
    fullName,
    subtitle,
    avatarUrl: normalizeExternalHref(user?.profileImage?.link ?? user?.avatar_path),
    generatedDate: dayjs(generatedAt).format("DD MMM YYYY"),
    contactItems,
    summary,
    personalDetails,
    socialLinks,
    foundedOrganizations: mappedFounded,
    employedOrganizations: mappedEmployed,
    activityTimeline,
  };
}
