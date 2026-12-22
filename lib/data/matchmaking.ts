import { getSupabaseBrowserClient } from "./client";

export type MatchUser = {
  id: string;
  first_name: string | null;
  last_name: string | null;
  avatar_path: string | null;
};

export type MatchGroup = {
  id: string;
  name: string | null;
  description: string | null;
  interests: string[];
};

export type MatchResult = { user: MatchUser; score: number; reason: string };
export type GroupMatchResult = { group: MatchGroup; score: number; reason: string };

export type MatchmakingItem = {
  id: string;
  match_type: "user" | "group";
  score: number | null;
  reason: string | null;
  profile: MatchUser | null;
  group: MatchGroup | null;
};

export type MatchmakingRequest = {
  id: string;
  interests: string;
  description: string | null;
  status: string;
  ai_summary: string | null;
  created_at: string;
  items: MatchmakingItem[];
};

async function postAiJson<T>(url: string, body: Record<string, unknown>): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  const payload = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok) {
    throw new Error(payload?.error || `Request failed (${res.status}).`);
  }
  if (!payload) {
    throw new Error("The AI service returned an empty response.");
  }
  if (payload.error) {
    throw new Error(payload.error);
  }
  return payload;
}

export async function runMatchmaking(interests: string[], description: string) {
  return postAiJson<{
    requestId: string;
    summary: string;
    matches: MatchResult[];
    groupMatches: GroupMatchResult[];
  }>("/api/ai/matchmaking", {
    interests,
    description,
  });
}

export async function generateProfileBio(input: {
  firstName?: string;
  lastName?: string;
  track?: string;
  cohort?: string;
  country?: string;
  district?: string;
  organizations?: Array<{ name?: string; position?: string; relation?: string }>;
  currentBio?: string;
  mode?: "draft" | "polish" | "shorten";
}) {
  return postAiJson<{ bio: string }>("/api/ai/bio", {
    track: input.track, cohort: input.cohort, currentBio: input.currentBio, mode: input.mode,
    organizations: input.organizations?.slice(0, 12).map(({ position }) => ({ position })),
  });
}

export async function parseDirectorySearch(input: {
  query: string;
  countries: string[];
  cohorts: string[];
  tracks: string[];
  isAdmin: boolean;
}) {
  return postAiJson<{
    search: string;
    country: string;
    cohort: string;
    track: string;
    status: string;
    explanation: string;
  }>("/api/ai/directory-search", { query: input.query });
}

export async function listMatchmakingHistory(limit = 8) {
  const supabase = getSupabaseBrowserClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Sign in required");
  const { data, error } = await supabase
    .from("matchmaking_requests")
    .select(
      `id, interests, description, status, ai_summary, created_at,
       items:matchmaking_items(
         id, match_type, score, reason,
         profile:profiles!matchmaking_items_matched_user_id_fkey(id, first_name, last_name, avatar_path),
         group:conversations!matchmaking_items_matched_group_id_fkey(id, name, description, interests)
       )`
    )
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  return (data ?? []) as unknown as MatchmakingRequest[];
}
