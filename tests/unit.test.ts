import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  parseNotificationActions,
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
