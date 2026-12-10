export type CompletenessMissingField = "bio" | "organization" | "location" | "track";

export type MemberCompletenessInput = {
  bio?: string | null;
  hasOrganization: boolean;
  countryId?: string | null;
  stateId?: string | null;
  districtId?: string | null;
  sectorId?: string | null;
  trackId?: string | null;
  trackName?: string | null;
};

export type MemberCompletenessEvaluation = {
  hasBio: boolean;
  hasOrganization: boolean;
  hasLocation: boolean;
  hasTrack: boolean;
  missingFields: CompletenessMissingField[];
  missingLabels: string[];
  completenessPct: number;
  isComplete: boolean;
};

const FIELD_LABELS: Record<CompletenessMissingField, string> = {
  bio: "Biography",
  organization: "Linked organization",
  location: "Location details",
  track: "Leadership track",
};

export function evaluateMemberCompleteness(
  input: MemberCompletenessInput
): MemberCompletenessEvaluation {
  const hasBio = Boolean(input.bio && input.bio.trim().length > 0);
  const hasOrganization = Boolean(input.hasOrganization);
  const country = (input.countryId ?? "").trim();
  const hasLocation = Boolean(
    country &&
      ((country === "RW" && input.districtId && input.sectorId) ||
        (country !== "RW" && input.stateId))
  );
  const normalizedTrackName = (input.trackName ?? "").trim().toLowerCase();
  const hasTrack = Boolean(
    input.trackId && input.trackId.trim().length > 0 && normalizedTrackName !== "not specified"
  );

  const missingFields: CompletenessMissingField[] = [];
  if (!hasBio) missingFields.push("bio");
  if (!hasOrganization) missingFields.push("organization");
  if (!hasLocation) missingFields.push("location");
  if (!hasTrack) missingFields.push("track");

  const completedCount = 4 - missingFields.length;
  return {
    hasBio,
    hasOrganization,
    hasLocation,
    hasTrack,
    missingFields,
    missingLabels: missingFields.map((field) => FIELD_LABELS[field]),
    completenessPct: completedCount * 25,
    isComplete: missingFields.length === 0,
  };
}

export function formatMissingFieldLabels(flags: {
  has_bio: boolean;
  has_organization: boolean;
  has_location: boolean;
  has_track: boolean;
}): string[] {
  const labels: string[] = [];
  if (!flags.has_bio) labels.push(FIELD_LABELS.bio);
  if (!flags.has_organization) labels.push(FIELD_LABELS.organization);
  if (!flags.has_location) labels.push(FIELD_LABELS.location);
  if (!flags.has_track) labels.push(FIELD_LABELS.track);
  return labels;
}

export function buildProfileNudgeText(firstName: string | null | undefined, missingLabels: string[]): string {
  const name = (firstName ?? "").trim() || "there";
  const fieldsText = missingLabels.length > 0 ? missingLabels.join(", ") : "profile details";
  return `Hi ${name}, please complete your YALI AMS profile by adding your missing details: ${fieldsText}. Up-to-date profiles help fellow alumni discover and collaborate with you.`;
}
