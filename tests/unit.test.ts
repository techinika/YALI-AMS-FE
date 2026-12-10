import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  getSuggestedActionsForTemplate,
  NOTIFICATION_ACTION_OPTIONS,
  parseNotificationActions,
  resolveNotificationEmailActions,
  sanitizeNotificationHtml,
  stripHtmlToText,
} from "../lib/notifications/format.ts";
import {
  checkAiRateLimit,
  checkInMemoryAiRateLimit,
  getRateLimitClientKey,
} from "../lib/ai/rate-limit.ts";
import { cosineSimilarity } from "../lib/ai/gemini.ts";
import {
  clearAllFormDrafts,
  DRAFT_KEY_PREFIX,
  readStoredDraft,
  removeStoredDraft,
} from "../lib/hooks/use-form-autosave.ts";
import { MAX_AVATAR_BYTES, validateAvatarFile } from "../lib/utils/avatar.ts";
import { loadChatLastReadMap, saveChatLastRead } from "../lib/utils/chat-read.ts";
import {
  filterProfileActivityEvents,
  formatProfileActivityEvent,
  type ProfileActivityEvent,
} from "../lib/utils/activity-timeline.ts";
import {
  normalizeOrganizationRelation,
  splitOrganizationsByRelation,
} from "../lib/utils/organization-relation.ts";
import {
  getConversationTitle,
  upsertDirectConversationCache,
} from "../lib/utils/chat-title.ts";
import {
  getActiveRouteSegment,
  normalizeRoutePath,
} from "../lib/utils/navigation.ts";
import { formatDisplayUrl, normalizeExternalHref } from "../lib/utils/url.ts";
import { buildProfileCvData, buildProfileCvFilename } from "../lib/utils/profile-cv.ts";
import {
  buildImportTemplateCsv,
  buildMembersCsv,
  mapImportRow,
  MEMBER_EXPORT_HEADERS,
  MEMBER_IMPORT_TEMPLATE_HEADERS,
  parseCSV,
} from "../lib/utils/member-csv.ts";
import {
  buildProfileNudgeText,
  evaluateMemberCompleteness,
  formatMissingFieldLabels,
} from "../lib/utils/data-health.ts";

function installMockWindowStorage() {
  const store = new Map<string, string>();
  const mockStorage = {
    get length() {
      return store.size;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
    removeItem(key: string) {
      store.delete(key);
    },
    clear() {
      store.clear();
    },
  };

  (globalThis as unknown as { window?: unknown }).window = {
    localStorage: mockStorage,
  };

  return { store, mockStorage };
}

describe("Notification formatting & XSS sanitization", () => {
  it("strips dangerous script/svg tags and event handlers while keeping safe formatting", () => {
    const dirty =
      '<p>Hello <strong>Alice</strong></p><script>alert(1)</script><svg onload="alert(2)"></svg><a href="https://yali.rw/events" onclick="steal()">Event</a>';
    const clean = sanitizeNotificationHtml(dirty);

    assert.ok(!clean.includes("<script"), "script tag must be removed");
    assert.ok(!clean.includes("<svg"), "svg tag must be removed");
    assert.ok(!clean.includes("onclick"), "inline event handlers must be removed");
    assert.ok(clean.includes("<strong>Alice</strong>"), "safe formatting should remain");
    assert.ok(
      clean.includes('<a href="https://yali.rw/events" target="_blank" rel="noopener noreferrer">Event</a>'),
      "external link should get safe rel attributes"
    );
  });

  it("blocks javascript: and protocol-relative // links", () => {
    const jsLink = sanitizeNotificationHtml('<a href="javascript:alert(1)">Click</a>');
    const protoRelLink = sanitizeNotificationHtml('<a href="//evil.example/phish">Phish</a>');
    const internalLink = sanitizeNotificationHtml('<a href="/dashboard/profile">Profile</a>');

    assert.equal(jsLink, "<a>Click</a>");
    assert.equal(protoRelLink, "<a>Phish</a>");
    assert.equal(internalLink, '<a href="/dashboard/profile">Profile</a>');
  });

  it("formats plain-text newlines and strips unknown non-allowlisted tags", () => {
    const plain = sanitizeNotificationHtml("Hi all,\nWelcome to YALI");
    assert.equal(plain, "Hi all,<br />Welcome to YALI");

    const unknownTag = sanitizeNotificationHtml("Hi <team>,\nLine 2");
    assert.ok(!unknownTag.includes("<team>"), "non-allowlisted tags should be stripped");
  });

  it("strips HTML and decodes entities to clean text previews", () => {
    const preview = stripHtmlToText("<p>Hello &amp; welcome <script>bad()</script>to <b>YALI</b></p>");
    assert.equal(preview, "Hello & welcome to YALI");
  });

  it("parses template actions, valid links, and rejects protocol-relative redirects", () => {
    assert.deepEqual(parseNotificationActions("//evil.com/steal"), []);
    assert.deepEqual(parseNotificationActions("/dashboard/members"), [
      { id: "open", label: "Open", href: "/dashboard/members", kind: "link" },
    ]);
    assert.deepEqual(parseNotificationActions("https://yali.rw"), [
      { id: "open", label: "Open", href: "https://yali.rw", external: true, kind: "link" },
    ]);
    const templateActions = parseNotificationActions("confirm+decline+confirm");
    assert.equal(templateActions.length, 2);
    assert.equal(templateActions[0].id, "confirm");
    assert.equal(templateActions[1].id, "decline");
  });
});

describe("AI rate limiter & Gemini math", () => {
  it("resolves authenticated user ID ahead of forwarded IP headers", () => {
    const req = new Request("https://example.com/api/ai/bio", {
      headers: { "x-forwarded-for": "203.0.113.5, 10.0.0.1" },
    });
    assert.equal(getRateLimitClientKey(req, "user-123"), "user:user-123");
    assert.equal(getRateLimitClientKey(req, null), "ip:203.0.113.5");
  });

  it("enforces sliding-window request limits per scope and client key", async () => {
    const scope = `unit-test-${Date.now()}`;
    const r1 = checkInMemoryAiRateLimit(scope, "user:a", { limit: 2, windowMs: 60_000 });
    const r2 = checkInMemoryAiRateLimit(scope, "user:a", { limit: 2, windowMs: 60_000 });
    const r3 = checkInMemoryAiRateLimit(scope, "user:a", { limit: 2, windowMs: 60_000 });
    const otherUser = checkInMemoryAiRateLimit(scope, "user:b", { limit: 2, windowMs: 60_000 });

    assert.equal(r1.allowed, true);
    assert.equal(r2.allowed, true);
    assert.equal(r3.allowed, false);
    assert.ok(r3.retryAfterSec >= 1);
    assert.equal(otherUser.allowed, true);

    const asyncCheck = await checkAiRateLimit(`${scope}-async`, "user:c", {
      limit: 1,
      windowMs: 60_000,
    });
    assert.equal(asyncCheck.allowed, true);
  });

  it("computes cosine similarity accurately across edge cases", () => {
    assert.ok(Math.abs(cosineSimilarity([1, 0, 1], [1, 0, 1]) - 1) < 1e-9);
    assert.equal(cosineSimilarity([1, 0], [0, 1]), 0);
    assert.ok(Math.abs(cosineSimilarity([1, -1], [-1, 1]) + 1) < 1e-9);
    assert.equal(cosineSimilarity([], [1, 2]), 0);
    assert.equal(cosineSimilarity([0, 0], [1, 2]), 0);
  });
});

describe("LocalStorage drafts & chat read helpers", () => {
  beforeEach(() => {
    installMockWindowStorage();
  });

  afterEach(() => {
    delete (globalThis as unknown as { window?: unknown }).window;
  });

  it("reads valid drafts, ignores corrupt JSON, and clears only yali.draft.* keys", () => {
    const { store } = installMockWindowStorage();
    const draftKey = `${DRAFT_KEY_PREFIX}profile.user1`;
    store.set(draftKey, JSON.stringify({ data: { firstName: "Grace" }, savedAt: 1700000000000 }));
    store.set(`${DRAFT_KEY_PREFIX}corrupt`, "{bad json");
    store.set("yali.unrelated.setting", "keep-me");

    const loaded = readStoredDraft<{ firstName: string }>(draftKey);
    assert.deepEqual(loaded, { data: { firstName: "Grace" }, savedAt: 1700000000000 });
    assert.equal(readStoredDraft(`${DRAFT_KEY_PREFIX}corrupt`), null);

    removeStoredDraft(draftKey);
    assert.equal(readStoredDraft(draftKey), null);

    store.set(`${DRAFT_KEY_PREFIX}another`, JSON.stringify({ data: { x: 1 }, savedAt: 1 }));
    clearAllFormDrafts();
    assert.equal(store.has(`${DRAFT_KEY_PREFIX}another`), false);
    assert.equal(store.has(`${DRAFT_KEY_PREFIX}corrupt`), false);
    assert.equal(store.get("yali.unrelated.setting"), "keep-me");
  });

  it("persists and recovers chat last-read timestamps safely", () => {
    const next = saveChatLastRead("u-1", "conv-99", "2026-12-09T10:00:00.000Z");
    assert.equal(next["conv-99"], "2026-12-09T10:00:00.000Z");
    assert.deepEqual(loadChatLastReadMap("u-1"), { "conv-99": "2026-12-09T10:00:00.000Z" });
  });

  it("validates avatar MIME types and maximum size", () => {
    const validFile = { type: "image/png", size: 1024 } as unknown as File;
    const hugeFile = { type: "image/jpeg", size: MAX_AVATAR_BYTES + 1 } as unknown as File;
    const svgFile = { type: "image/svg+xml", size: 512 } as unknown as File;

    assert.equal(validateAvatarFile(validFile), null);
    assert.ok(validateAvatarFile(hugeFile)?.includes("maximum size is 3 MB"));
    assert.ok(validateAvatarFile(svgFile)?.includes("JPEG, PNG, WebP, or GIF"));
  });
});

describe("Profile activity timeline formatting & filtering", () => {
  const sampleEvents: ProfileActivityEvent[] = [
    {
      id: "evt-1",
      model: "profile",
      action: "profile_updated",
      record_id: "user-1",
      occurred_at: "2026-12-10T09:30:00.000Z",
      details: { changed_fields: ["Biography", "Location", "Social links"] },
      actor_name: null,
    },
    {
      id: "evt-2",
      model: "organization",
      action: "organization_linked",
      record_id: "org-1",
      occurred_at: "2026-12-09T14:00:00.000Z",
      details: {
        organization_name: "Kigali Green Ventures",
        relation: "founded",
        position: "Co-founder",
      },
      actor_name: "Admin User",
    },
    {
      id: "evt-3",
      model: "organization",
      action: "organization_removed",
      record_id: "org-2",
      occurred_at: "2026-12-08T11:00:00.000Z",
      details: { organization_name: "Legacy Org", relation: "employed" },
      actor_name: null,
    },
  ];

  it("formats profile update and organization events cleanly", () => {
    const profileItem = formatProfileActivityEvent(sampleEvents[0], true);
    assert.equal(profileItem.category, "profile");
    assert.equal(profileItem.title, "Profile details updated");
    assert.equal(profileItem.description, "Updated Biography, Location, and Social links.");
    assert.deepEqual(profileItem.metaParts, ["Profile update", "Updated by you"]);

    const orgLinked = formatProfileActivityEvent(sampleEvents[1], true);
    assert.equal(orgLinked.category, "organization");
    assert.equal(orgLinked.title, "Linked Kigali Green Ventures");
    assert.equal(orgLinked.description, "Added to Initiatives (founded) as Co-founder.");
    assert.deepEqual(orgLinked.metaParts, ["Organization change", "Updated by Admin User"]);

    const orgRemoved = formatProfileActivityEvent(sampleEvents[2], false);
    assert.equal(orgRemoved.title, "Removed Legacy Org");
    assert.equal(orgRemoved.description, "Unlinked from Employment.");
    assert.deepEqual(orgRemoved.metaParts, ["Organization change"]);
  });

  it("filters events by all, profile, or organization categories", () => {
    assert.equal(filterProfileActivityEvents(sampleEvents, "all").length, 3);
    assert.deepEqual(
      filterProfileActivityEvents(sampleEvents, "profile").map((e) => e.id),
      ["evt-1"]
    );
    assert.deepEqual(
      filterProfileActivityEvents(sampleEvents, "organization").map((e) => e.id),
      ["evt-2", "evt-3"]
    );
  });
});

describe("Organization relations, direct chat titles, and sidebar route matching", () => {
  it("normalizes legacy relation strings and splits organizations into founded vs employed", () => {
    assert.equal(normalizeOrganizationRelation("Founder"), "founded");
    assert.equal(normalizeOrganizationRelation("FOUNDED"), "founded");
    assert.equal(normalizeOrganizationRelation("Employee"), "employed");
    assert.equal(normalizeOrganizationRelation("member"), "employed");

    const split = splitOrganizationsByRelation([
      { id: "1", relation: "Founder", organization: { id: "1", name: "Org A" } },
      { id: "2", relation: "Employee", organization: { id: "2", name: "Org B" } },
      { id: "3", relation_type: "employed", organization: { id: "3", name: "Org C" } },
    ]);
    assert.deepEqual(
      split.founded.map((o) => o.name),
      ["Org A"]
    );
    assert.deepEqual(
      split.employed.map((o) => o.name),
      ["Org B", "Org C"]
    );
  });

  it("seeds direct chat cache and resolves peer name instead of falling back to Conversation", () => {
    const peer = {
      id: "user-2",
      first_name: "Aline",
      last_name: "Mukamana",
      avatar_path: null,
    };
    const nextCache = upsertDirectConversationCache([], {
      conversationId: "conv-123",
      peer,
    });
    assert.equal(nextCache.length, 1);
    assert.equal(getConversationTitle(nextCache[0]), "Aline Mukamana");
    assert.equal(getConversationTitle(null, peer), "Aline Mukamana");
  });

  it("highlights only the most specific matching route segment for overlapping URLs", () => {
    const segments = [
      "/dashboard",
      "/dashboard/profile",
      "/dashboard/profile/update",
      "/dashboard/chat",
      "/dashboard/chat/groups",
      "/dashboard/members",
      "/dashboard/members/new",
    ];
    assert.equal(normalizeRoutePath("/dashboard/profile/update/"), "/dashboard/profile/update");
    assert.equal(
      getActiveRouteSegment("/dashboard/profile/update", segments),
      "/dashboard/profile/update"
    );
    assert.equal(
      getActiveRouteSegment("/dashboard/profile/update/", segments),
      "/dashboard/profile/update"
    );
    assert.equal(
      getActiveRouteSegment("/dashboard/profile", segments),
      "/dashboard/profile"
    );
    assert.equal(
      getActiveRouteSegment("/dashboard/chat/groups", segments),
      "/dashboard/chat/groups"
    );
    assert.equal(getActiveRouteSegment("/dashboard", segments), "/dashboard");
  });
});

describe("URL safety and profile CV builder", () => {
  it("normalizes safe external URLs and rejects dangerous or placeholder values", () => {
    assert.equal(normalizeExternalHref("---"), null);
    assert.equal(normalizeExternalHref("N/A"), null);
    assert.equal(normalizeExternalHref("javascript:alert(1)"), null);
    assert.equal(normalizeExternalHref("//evil.example/phish"), null);
    assert.equal(normalizeExternalHref("linkedin.com/in/alice"), "https://linkedin.com/in/alice");
    assert.equal(normalizeExternalHref("https://www.yali.rw/"), "https://www.yali.rw/");
    assert.equal(formatDisplayUrl("https://www.yali.rw/"), "yali.rw");
  });

  it("builds CV data while strictly skipping missing or placeholder fields", () => {
    const cv = buildProfileCvData({
      user: {
        firstName: "Alice",
        middleName: "---",
        lastName: "Mukamana",
        email: "alice@example.org",
        phoneNumber: "+250788000001",
        whatsappNumber: "+250788000001",
        bio: "   ",
        genderName: "N/A",
        nearestLandmark: "---",
        residentCountry: { id: "RW", name: "Rwanda" },
        residentDistrict: { id: "d1", name: "Gasabo" },
        residentSector: { id: "s1", name: "" },
        cohort: { id: 1, name: "Cohort 12" },
        track: null,
        linkedin: "linkedin.com/in/alice",
        twitter: "javascript:alert(1)",
        instagram: "",
        facebook: null,
        role: { id: "user", name: "USER" },
        createdAt: "2026-01-10T10:00:00.000Z",
        updatedAt: "2026-12-09T10:00:00.000Z",
      },
      foundedOrganizations: [
        {
          name: "Green Sparks",
          position: "Founder",
          website: "greensparks.rw",
          country: { id: "RW", name: "Rwanda" },
          district: { id: "d1", name: "Kicukiro" },
          workingSectors: [{ id: "w1", name: "Agriculture" }, { id: "w2", name: "---" }],
        },
        {
          name: "---",
          position: "Ignored",
        },
      ],
      employedOrganizations: [],
      activityEvents: [
        {
          id: "evt-10",
          model: "organization",
          action: "organization_linked",
          record_id: "org-1",
          occurred_at: "2026-12-09T10:00:00.000Z",
          details: { organization_name: "Green Sparks", relation: "founded", position: "Founder" },
          actor_name: null,
        },
      ],
      isSelf: true,
      generatedAt: new Date("2026-12-10T08:00:00.000Z"),
    });

    assert.equal(cv.fullName, "Alice Mukamana");
    assert.equal(cv.subtitle, "YALI Rwanda Alumni Member  ·  Cohort 12");
    assert.equal(cv.summary, null);
    assert.deepEqual(
      cv.contactItems.map((c) => c.label),
      ["Email", "Phone", "Location"]
    );
    assert.equal(
      cv.contactItems.find((c) => c.label === "Location")?.value,
      "Gasabo, Rwanda"
    );
    assert.deepEqual(
      cv.personalDetails.map((d) => d.label),
      ["Cohort", "Residence", "Member Since", "Last Updated"]
    );
    assert.deepEqual(cv.socialLinks, [
      {
        platform: "LinkedIn",
        label: "linkedin.com/in/alice",
        url: "https://linkedin.com/in/alice",
      },
    ]);
    assert.equal(cv.foundedOrganizations.length, 1);
    assert.equal(cv.foundedOrganizations[0].sectors, "Agriculture");
    assert.equal(cv.foundedOrganizations[0].websiteUrl, "https://greensparks.rw/");
    assert.equal(cv.employedOrganizations.length, 0);
    assert.equal(cv.activityTimeline.length, 1);
    assert.equal(cv.activityTimeline[0].title, "Linked Green Sparks");

    assert.equal(
      buildProfileCvFilename("Alice Mukamana!", new Date("2026-12-10T08:00:00.000Z")),
      "alice-mukamana-cv-2026-12-10.pdf"
    );
  });
});

describe("Uniform member CSV export & round-trip import", () => {
  it("exports all member fields and re-imports exported CSV cleanly without data loss", () => {
    const csv = buildMembersCsv([
      {
        id: "user-1",
        first_name: "Alice",
        middle_name: "---",
        last_name: "Mukamana",
        email: "alice@example.org",
        phone: "+250788000001",
        whatsapp: "+250788000002",
        bio: "Climate entrepreneur leading clean energy projects.",
        linkedin: "https://linkedin.com/in/alice",
        instagram: "https://instagram.com/alice",
        facebook: "https://facebook.com/alice",
        twitter: "https://x.com/alice",
        avatar_path: "https://cdn.example.org/alice.png",
        gender_name: "Female",
        country_name: "Rwanda",
        state_name: null,
        district_name: "Gasabo",
        sector_name: "Kimironko",
        cohort_name: "Cohort 12",
        track_name: "Business & Entrepreneurship",
        nearest_landmark: "Kimironko Market",
        organization_names: "Green Sparks; Kigali Tech",
        organization_relations: "founded; employed",
        organization_positions: "Founder; Advisor",
        role: "admin",
        status: "active",
        created_at: "2026-01-10T10:00:00.000Z",
        updated_at: "2026-12-09T10:00:00.000Z",
      },
    ]);

    const parsed = parseCSV(csv);
    assert.deepEqual(parsed[0], Array.from(MEMBER_EXPORT_HEADERS));
    assert.equal(parsed.length, 2);

    const record: Record<string, string> = {};
    parsed[0].forEach((header, idx) => {
      record[header] = parsed[1][idx] ?? "";
    });

    const mapped = mapImportRow(record);
    assert.equal(mapped.firstName, "Alice");
    assert.equal(mapped.middleName, undefined);
    assert.equal(mapped.lastName, "Mukamana");
    assert.equal(mapped.email, "alice@example.org");
    assert.equal(mapped.phoneNumber, "+250788000001");
    assert.equal(mapped.whatsAppNumber, "+250788000002");
    assert.equal(mapped.bio, "Climate entrepreneur leading clean energy projects.");
    assert.equal(mapped.linkedin, "https://linkedin.com/in/alice");
    assert.equal(mapped.instagram, "https://instagram.com/alice");
    assert.equal(mapped.facebook, "https://facebook.com/alice");
    assert.equal(mapped.twitter, "https://x.com/alice");
    assert.equal(mapped.avatarUrl, "https://cdn.example.org/alice.png");
    assert.equal(mapped.genderName, "Female");
    assert.equal(mapped.countryName, "Rwanda");
    assert.equal(mapped.districtName, "Gasabo");
    assert.equal(mapped.sectorName, "Kimironko");
    assert.equal(mapped.cohortName, "Cohort 12");
    assert.equal(mapped.trackName, "Business & Entrepreneurship");
    assert.equal(mapped.nearestLandmark, "Kimironko Market");
    assert.equal(mapped.role, "admin");
    assert.deepEqual(mapped.organizations, [
      { name: "Green Sparks", relation: "founded", position: "Founder" },
      { name: "Kigali Tech", relation: "employed", position: "Advisor" },
    ]);

    const templateRows = parseCSV(buildImportTemplateCsv());
    assert.deepEqual(templateRows[0], Array.from(MEMBER_IMPORT_TEMPLATE_HEADERS));
  });
});

describe("Expanded notification actions, suggestions, and email CTAs", () => {
  it("parses all registered action IDs and resolves absolute URLs for email delivery", () => {
    const allIds = NOTIFICATION_ACTION_OPTIONS.map((o) => o.id);
    const parsed = parseNotificationActions(allIds.join("+"));
    assert.equal(parsed.length, allIds.length);

    const emailActions = resolveNotificationEmailActions(
      "confirm+organizations+members+decline",
      "https://ams.yalirwandachapter.org/"
    );
    assert.deepEqual(emailActions, [
      {
        id: "confirm",
        label: "Review & Update Profile",
        url: "https://ams.yalirwandachapter.org/dashboard/profile/update",
        kind: "link",
      },
      {
        id: "organizations",
        label: "Manage Organizations",
        url: "https://ams.yalirwandachapter.org/dashboard/organizations",
        kind: "link",
      },
      {
        id: "members",
        label: "Explore Member Directory",
        url: "https://ams.yalirwandachapter.org/dashboard/members",
        kind: "link",
      },
      {
        id: "decline",
        label: "Acknowledge in Inbox",
        url: "https://ams.yalirwandachapter.org/dashboard/notifications",
        kind: "dismiss",
      },
    ]);

    assert.deepEqual(resolveNotificationEmailActions("confirm", "javascript:alert(1)"), []);
  });

  it("provides tailored suggested actions per template usage", () => {
    const signup = getSuggestedActionsForTemplate("signup");
    assert.deepEqual(signup.actionIds, ["confirm", "organizations", "members"]);

    const update = getSuggestedActionsForTemplate("update");
    assert.deepEqual(update.actionIds, ["confirm", "organizations", "decline"]);

    const updated = getSuggestedActionsForTemplate("updated");
    assert.deepEqual(updated.actionIds, ["login", "members", "groups"]);
  });
});

describe("Profile completeness evaluation & targeted nudges", () => {
  it("evaluates Rwanda and diaspora locations, tracks, organizations, and bios accurately", () => {
    const empty = evaluateMemberCompleteness({
      bio: "   ",
      hasOrganization: false,
      countryId: "RW",
      districtId: "Kigali-1",
      sectorId: null,
      trackId: "unspecified",
      trackName: "Not Specified",
    });
    assert.equal(empty.completenessPct, 0);
    assert.equal(empty.isComplete, false);
    assert.deepEqual(empty.missingFields, ["bio", "organization", "location", "track"]);
    assert.deepEqual(empty.missingLabels, [
      "Biography",
      "Linked organization",
      "Location details",
      "Leadership track",
    ]);

    const rwandaComplete = evaluateMemberCompleteness({
      bio: "Community leader focused on clean water.",
      hasOrganization: true,
      countryId: "RW",
      districtId: "Kigali-1",
      sectorId: "Kigali-1-10",
      trackId: "cl",
      trackName: "Community Leadership",
    });
    assert.equal(rwandaComplete.completenessPct, 100);
    assert.equal(rwandaComplete.isComplete, true);
    assert.deepEqual(rwandaComplete.missingFields, []);

    const diasporaPartial = evaluateMemberCompleteness({
      bio: "Entrepreneur",
      hasOrganization: false,
      countryId: "KE",
      stateId: "KE-nairobi",
      trackId: "be",
      trackName: "Business & Entrepreneurship",
    });
    assert.equal(diasporaPartial.hasLocation, true);
    assert.equal(diasporaPartial.completenessPct, 75);
    assert.deepEqual(diasporaPartial.missingFields, ["organization"]);
  });

  it("formats missing field labels and personalizes profile nudge text", () => {
    const labels = formatMissingFieldLabels({
      has_bio: false,
      has_organization: true,
      has_location: false,
      has_track: true,
    });
    assert.deepEqual(labels, ["Biography", "Location details"]);
    const msg = buildProfileNudgeText("  Aline ", labels);
    assert.ok(msg.startsWith("Hi Aline, please complete your YALI AMS profile"));
    assert.ok(msg.includes("Biography, Location details"));

    const fallbackMsg = buildProfileNudgeText(null, []);
    assert.ok(fallbackMsg.startsWith("Hi there,"));
    assert.ok(fallbackMsg.includes("profile details"));
  });
});
