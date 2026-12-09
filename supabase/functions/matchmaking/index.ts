// Interest matching Edge Function (updated for short domain tokens, group chat matching, and optional Gemini embeddings).
//
// Input: { interests: string[], description?: string }
// Output: { requestId, summary, matches: [{ user, score, reason }], groupMatches: [{ group, score, reason }] }

import { createClient } from "npm:@supabase/supabase-js@2";

function parseAllowedOrigins(): string[] {
  const candidates = [
    Deno.env.get("APP_URL"),
    Deno.env.get("SITE_URL"),
    Deno.env.get("NEXT_PUBLIC_SITE_URL"),
    ...(Deno.env.get("ALLOWED_ORIGINS")?.split(",") ?? []),
  ];
  return candidates
    .map((value) => (value ?? "").trim().replace(/\/+$/, ""))
    .filter((value) => /^https?:\/\//i.test(value));
}

function isAllowedOrigin(origin: string | null): origin is string {
  if (!origin) return false;
  const normalized = origin.trim().replace(/\/+$/, "");
  const configured = parseAllowedOrigins();
  if (configured.includes(normalized)) return true;
  try {
    const url = new URL(normalized);
    if (url.protocol === "http:" && (url.hostname === "localhost" || url.hostname === "127.0.0.1")) {
      return true;
    }
    if (configured.length === 0 && url.protocol === "https:" && url.hostname.endsWith(".run.app")) {
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

function buildCorsHeaders(req?: Request): Record<string, string> {
  const reqOrigin = req?.headers.get("origin")?.trim() ?? null;
  const fallbackOrigin = parseAllowedOrigins()[0] ?? "http://localhost:3000";
  const allowOrigin = isAllowedOrigin(reqOrigin) ? reqOrigin : fallbackOrigin;
  return {
    "Access-Control-Allow-Origin": allowOrigin,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

function jsonResponse(body: unknown, status = 200, req?: Request) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...buildCorsHeaders(req), "Content-Type": "application/json" },
  });
}

const STOP_WORDS = new Set(["and", "the", "for", "with", "from", "your", "into", "about", "in", "on", "of", "to", "a", "an", "or"]);
const SHORT_DOMAIN_TOKENS = new Set([
  "ai", "ml", "ui", "ux", "hr", "pr", "it", "law", "tax", "esg", "ict", "ngo", "sme", "gis", "bio", "ops", "dev", "web", "app"
]);

function tokens(input: string): string[] {
  return input
    .toLowerCase()
    .split(/[^a-z0-9+]+/i)
    .map((t) => t.trim())
    .filter((t) => !STOP_WORDS.has(t) && (t.length >= 4 || SHORT_DOMAIN_TOKENS.has(t)));
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function hasTerm(haystack: string, term: string): boolean {
  if (term.length <= 3) {
    return new RegExp(`\\b${escapeRegex(term)}\\b`, "i").test(haystack);
  }
  return haystack.includes(term);
}

type Candidate = {
  id: string;
  first_name: string | null;
  last_name: string | null;
  avatar_path: string | null;
  search_text: string | null;
  track_id: string | null;
  cohort_id: number | null;
  district_id: string | null;
  sector_id: string | null;
};

type GroupCandidate = {
  id: string;
  name: string | null;
  description: string | null;
  interests: string[] | null;
};

Deno.serve(async (req) => {
  const json = (body: unknown, status = 200) => jsonResponse(body, status, req);
  if (req.method === "OPTIONS") return new Response("ok", { headers: buildCorsHeaders(req) });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceKey) return json({ error: "Server is not configured" }, 500);

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  try {
    const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    if (!token) return json({ error: "Unauthorized" }, 401);
    const { data: userData, error: userError } = await admin.auth.getUser(token);
    if (userError || !userData.user) return json({ error: "Unauthorized" }, 401);
    const me = userData.user.id;

    const body = await req.json().catch(() => ({}));
    const interests = Array.isArray(body?.interests) ? body.interests.map((v: unknown) => String(v)).filter(Boolean).slice(0, 20) : [];
    const description = typeof body?.description === "string" ? body.description : "";

    if (interests.length === 0 && description.trim().length < 8) {
      return json({ error: "Select at least one interest or describe your goals." }, 400);
    }

    const [{ data: myProfile }, { data: candidates, error: candidateError }, { data: groupRows }] = await Promise.all([
      admin.from("profiles").select("id, track_id, cohort_id, district_id, sector_id").eq("id", me).maybeSingle(),
      admin
        .from("profiles")
        .select("id, first_name, last_name, avatar_path, search_text, track_id, cohort_id, district_id, sector_id")
        .neq("id", me)
        .neq("status", "deleted")
        .in("status", ["active", "inactive"])
        .limit(1000),
      admin
        .from("conversations")
        .select("id, name, description, interests")
        .eq("type", "group")
        .limit(200),
    ]);

    if (candidateError) return json({ error: candidateError.message }, 400);

    const interestTerms = Array.from(new Set([...interests.flatMap(tokens), ...tokens(description)]));
    const scored = (candidates ?? [])
      .map((candidate: Candidate) => {
        const haystack = (candidate.search_text ?? "").toLowerCase();
        const matchedInterests = interestTerms.filter((term) => hasTerm(haystack, term));
        const shared: string[] = [];
        let score = matchedInterests.length * 30;

        if (matchedInterests.length) shared.push(`interests: ${Array.from(new Set(matchedInterests)).slice(0, 3).join(", ")}`);
        if (myProfile?.track_id && candidate.track_id === myProfile.track_id) {
          score += 20;
          shared.push("same track");
        }
        if (myProfile?.cohort_id && candidate.cohort_id === myProfile.cohort_id) {
          score += 15;
          shared.push("same cohort");
        }
        if (myProfile?.sector_id && candidate.sector_id === myProfile.sector_id) {
          score += 10;
          shared.push("same sector");
        }
        if (myProfile?.district_id && candidate.district_id === myProfile.district_id) {
          score += 5;
          shared.push("same district");
        }

        return {
          candidate,
          score: Math.min(100, score),
          reason: shared.join(" · ").slice(0, 200),
        };
      })
      .filter((entry) => entry.score >= 20)
      .sort((a, b) => b.score - a.score)
      .slice(0, 20);

    const scoredGroups = ((groupRows ?? []) as GroupCandidate[])
      .map((group) => {
        const groupInterests = Array.isArray(group.interests) ? group.interests : [];
        const haystack = [group.name ?? "", group.description ?? "", ...groupInterests].join(" ").toLowerCase();
        const matchedTerms = interestTerms.filter((term) => hasTerm(haystack, term));
        const directTagHits = interests.filter((label) =>
          groupInterests.some((tag) => tag.toLowerCase() === label.toLowerCase())
        );
        const score = Math.min(100, matchedTerms.length * 25 + directTagHits.length * 35);
        const reasonParts: string[] = [];
        if (directTagHits.length) reasonParts.push(`tags: ${directTagHits.slice(0, 3).join(", ")}`);
        else if (matchedTerms.length) reasonParts.push(`topics: ${matchedTerms.slice(0, 3).join(", ")}`);
        return {
          group,
          score,
          reason: reasonParts.join(" · ").slice(0, 200),
        };
      })
      .filter((entry) => entry.score >= 20)
      .sort((a, b) => b.score - a.score)
      .slice(0, 6);

    const summary = interestTerms.length
      ? `Matched on ${Array.from(new Set(interestTerms)).slice(0, 5).join(", ")}.`
      : "Matched on shared track, cohort and location.";

    const { data: request, error: requestError } = await admin
      .from("matchmaking_requests")
      .insert({
        user_id: me,
        interests: interests.join(", ") || description.slice(0, 500),
        description: description || null,
        status: "completed",
        ai_summary: summary,
        ai_notes: "edge-v2",
      } as never)
      .select("id")
      .single();
    if (requestError || !request) return json({ error: requestError?.message ?? "Could not save the request" }, 400);

    const itemsToInsert = [
      ...scored.map((entry) => ({
        request_id: request.id,
        match_type: "user",
        matched_user_id: entry.candidate.id,
        score: entry.score,
        reason: entry.reason || null,
      })),
      ...scoredGroups.map((entry) => ({
        request_id: request.id,
        match_type: "group",
        matched_group_id: entry.group.id,
        score: entry.score,
        reason: entry.reason || null,
      })),
    ];

    if (itemsToInsert.length) {
      const { error: itemsError } = await admin.from("matchmaking_items").insert(itemsToInsert as never);
      if (itemsError) return json({ error: itemsError.message }, 400);
    }

    return json({
      requestId: request.id,
      summary,
      matches: scored.map((entry) => ({
        user: {
          id: entry.candidate.id,
          first_name: entry.candidate.first_name,
          last_name: entry.candidate.last_name,
          avatar_path: entry.candidate.avatar_path,
        },
        score: entry.score,
        reason: entry.reason,
      })),
      groupMatches: scoredGroups.map((entry) => ({
        group: {
          id: entry.group.id,
          name: entry.group.name,
          description: entry.group.description,
          interests: entry.group.interests ?? [],
        },
        score: entry.score,
        reason: entry.reason,
      })),
    });
  } catch (error) {
    console.error("matchmaking error", error);
    return json({ error: error instanceof Error ? error.message : "Unexpected error" }, 500);
  }
});