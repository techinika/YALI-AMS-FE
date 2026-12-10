export type ProfileActivityFilter = "all" | "profile" | "organization";

export interface ProfileActivityDetails {
  changed_fields?: string[];
  organization_name?: string;
  relation?: string;
  position?: string;
  actor_id?: string;
}

export interface ProfileActivityEvent {
  id: string;
  model: "profile" | "organization" | string;
  action: string;
  record_id: string | null;
  occurred_at: string;
  details: ProfileActivityDetails | null;
  actor_name: string | null;
}

export interface FormattedActivityItem {
  id: string;
  category: "profile" | "organization";
  title: string;
  description: string;
  metaParts: string[];
  occurredAt: string;
}

function formatHumanList(items: string[]): string {
  const cleaned = items.map((item) => item.trim()).filter(Boolean);
  if (cleaned.length === 0) return "";
  if (cleaned.length === 1) return cleaned[0];
  if (cleaned.length === 2) return `${cleaned[0]} and ${cleaned[1]}`;
  return `${cleaned.slice(0, -1).join(", ")}, and ${cleaned[cleaned.length - 1]}`;
}

function formatRelationLabel(relation?: string | null): string {
  if (!relation) return "organizations";
  const normalized = relation.trim().toLowerCase();
  if (normalized === "founded") return "Initiatives (founded)";
  if (normalized === "employed") return "Employment";
  return relation.trim();
}

export function formatProfileActivityEvent(
  event: ProfileActivityEvent,
  isSelf = true
): FormattedActivityItem {
  const details = event.details ?? {};
  const changedFields = Array.isArray(details.changed_fields) ? details.changed_fields : [];
  const orgName = details.organization_name?.trim() || "Organization";
  const position = details.position?.trim();
  const relationLabel = formatRelationLabel(details.relation);
  const category: "profile" | "organization" =
    event.model === "organization" ? "organization" : "profile";

  const metaParts: string[] = [
    category === "organization" ? "Organization change" : "Profile update",
  ];
  if (event.actor_name?.trim()) {
    metaParts.push(`Updated by ${event.actor_name.trim()}`);
  } else if (isSelf) {
    metaParts.push("Updated by you");
  }

  switch (event.action) {
    case "profile_created":
      return {
        id: event.id,
        category: "profile",
        title: "Profile created",
        description: isSelf
          ? "Your alumni profile was created in the directory."
          : "Member profile was created in the directory.",
        metaParts,
        occurredAt: event.occurred_at,
      };

    case "profile_updated": {
      const list = formatHumanList(changedFields);
      return {
        id: event.id,
        category: "profile",
        title: "Profile details updated",
        description: list
          ? `Updated ${list}.`
          : "Saved updates to personal profile information.",
        metaParts,
        occurredAt: event.occurred_at,
      };
    }

    case "role:admin":
    case "role:user": {
      const nextRole = event.action.split(":")[1] === "admin" ? "administrator" : "regular member";
      return {
        id: event.id,
        category: "profile",
        title: "Member role changed",
        description: `Access level updated to ${nextRole}.`,
        metaParts,
        occurredAt: event.occurred_at,
      };
    }

    case "organization_linked":
      return {
        id: event.id,
        category: "organization",
        title: `Linked ${orgName}`,
        description: position
          ? `Added to ${relationLabel} as ${position}.`
          : `Added to ${relationLabel}.`,
        metaParts,
        occurredAt: event.occurred_at,
      };

    case "organization_updated": {
      const list = formatHumanList(changedFields);
      return {
        id: event.id,
        category: "organization",
        title: `Updated role at ${orgName}`,
        description: list
          ? `Updated ${list.toLowerCase()}${position ? ` (${position})` : ""}.`
          : `Updated affiliation in ${relationLabel}.`,
        metaParts,
        occurredAt: event.occurred_at,
      };
    }

    case "organization_edited": {
      const list = formatHumanList(changedFields);
      return {
        id: event.id,
        category: "organization",
        title: `Updated ${orgName}`,
        description: list
          ? `Updated organization ${list.toLowerCase()}.`
          : "Saved changes to organization details.",
        metaParts,
        occurredAt: event.occurred_at,
      };
    }

    case "organization_removed":
      return {
        id: event.id,
        category: "organization",
        title: `Removed ${orgName}`,
        description: `Unlinked from ${relationLabel}.`,
        metaParts,
        occurredAt: event.occurred_at,
      };

    default: {
      const fallbackTitle = event.action
        .replace(/[_:]+/g, " ")
        .trim()
        .replace(/^\w/, (c) => c.toUpperCase());
      const list = formatHumanList(changedFields);
      return {
        id: event.id,
        category,
        title: fallbackTitle || "Account activity",
        description: list ? `Updated ${list}.` : "Recorded an account update.",
        metaParts,
        occurredAt: event.occurred_at,
      };
    }
  }
}

export function filterProfileActivityEvents(
  events: ProfileActivityEvent[],
  filter: ProfileActivityFilter
): ProfileActivityEvent[] {
  if (filter === "all") return events;
  if (filter === "organization") {
    return events.filter((event) => event.model === "organization");
  }
  return events.filter((event) => event.model !== "organization");
}
