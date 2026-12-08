import { NextResponse } from "next/server";
import { Type } from "@google/genai";
import { createClient as createSupabaseAdmin } from "@supabase/supabase-js";
import { createServer } from "@/lib/supabase/server";
import {
  cosineSimilarity,
  embedTexts768,
  GeminiApiError,
  generateStructuredJson,
} from "@/lib/ai/gemini";

const STOP_WORDS = new Set([
  "and",
  "the",
  "for",
  "with",
  "from",
  "your",
  "into",
  "about",
  "in",
  "on",
  "of",
  "to",
  "a",
  "an",
  "or",
  "looking",
]);

const SHORT_DOMAIN_TOKENS = new Set([
  "ai",
  "ml",
  "ui",
  "ux",
  "hr",
  "pr",
  "it",
  "law",
  "tax",
  "esg",
  "ict",
  "ngo",
  "sme",
  "gis",
  "bio",
  "ops",
  "dev",
  "web",
  "app",
]);

function tokenize(input: string): string[] {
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

type ProfileCandidate = {
  id: string;
  first_name: string | null;
  last_name: string | null;
  avatar_path: string | null;
  bio: string | null;
  search_text: string | null;
  track_id: string | null;
  cohort_id: number | null;
  district_id: string | null;
  sector_id: string | null;
  track?: { name: string | null } | null;
  cohort?: { name: string | null } | null;
  district?: { name: string | null } | null;
};

type GroupCandidate = {
  id: string;
  name: string | null;
  description: string | null;
  interests: string[] | null;
};

type MatchExplanationResponse = {
  summary: string;
  memberReasons: Array<{ id: string; reason: string }>;
  groupReasons: Array<{ id: string; reason: string }>;
};

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    const interests: string[] = Array.isArray(body?.interests)
      ? body.interests.map((v: unknown) => String(v).trim()).filter(Boolean).slice(0, 20)
      : [];
    const description = typeof body?.description === "string" ? body.description.trim().slice(0, 1000) : "";

    if (interests.length === 0 && description.length < 8) {
      return NextResponse.json(
        { error: "Select at least one interest or describe your goals (at least 8 characters)." },
        { status: 400 }
      );
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);

    const supabase = await createServer();
    let currentUserId: string | null = null;

    if (isSupabaseConfigured) {
      const {
        data: { user },
        error: authError,
      } = await supabase.auth.getUser();
      if (authError || !user) {
        return NextResponse.json({ error: "Unauthorized. Please sign in to match with members." }, { status: 401 });
      }
      currentUserId = user.id;
    }

    const dbClient =
      isSupabaseConfigured && serviceRoleKey && supabaseUrl
        ? createSupabaseAdmin(supabaseUrl, serviceRoleKey, {
            auth: { persistSession: false, autoRefreshToken: false },
          })
        : supabase;

    const queryText = [
      interests.length ? `Interests: ${interests.join(", ")}` : "",
      description ? `Goals: ${description}` : "",
    ]
      .filter(Boolean)
      .join("\n");

    let myProfile: Partial<ProfileCandidate> | null = null;
    let rawCandidates: ProfileCandidate[] = [];
    let rawGroups: GroupCandidate[] = [];

    if (isSupabaseConfigured && currentUserId) {
      const [myRes, candRes, groupRes] = await Promise.all([
        dbClient
          .from("profiles")
          .select("id, first_name, last_name, bio, search_text, track_id, cohort_id, district_id, sector_id")
          .eq("id", currentUserId)
          .maybeSingle(),
        dbClient
          .from("profiles")
          .select(
            `id, first_name, last_name, avatar_path, bio, search_text, track_id, cohort_id, district_id, sector_id,
             track:tracks(name),
             cohort:cohorts(name),
             district:districts!profiles_district_id_fkey(name)`
          )
          .neq("id", currentUserId)
          .in("status", ["active", "inactive"])
          .order("updated_at", { ascending: false })
          .limit(350),
        dbClient
          .from("conversations")
          .select("id, name, description, interests")
          .eq("type", "group")
          .limit(120),
      ]);

      myProfile = (myRes.data as Partial<ProfileCandidate> | null) ?? null;
      rawCandidates = ((candRes.data ?? []) as unknown) as ProfileCandidate[];
      rawGroups = ((groupRes.data ?? []) as unknown) as GroupCandidate[];
    }

    const interestTerms = Array.from(new Set([...interests.flatMap(tokenize), ...tokenize(description)]));

    // Pre-rank candidates with lexical + structured signals, keeping a diverse pool for semantic embedding.
    const preScoredCandidates = rawCandidates.map((c) => {
      const haystack = [
        c.search_text ?? "",
        c.bio ?? "",
        c.track?.name ?? "",
        c.cohort?.name ?? "",
        c.district?.name ?? "",
      ]
        .join(" ")
        .toLowerCase();

      const lexicalHits = interestTerms.filter((term) => hasTerm(haystack, term));
      let structuredBonus = 0;
      const sharedSignals: string[] = [];

      if (lexicalHits.length > 0) {
        structuredBonus += Math.min(25, lexicalHits.length * 10);
        sharedSignals.push(`keywords: ${lexicalHits.slice(0, 3).join(", ")}`);
      }
      if (myProfile?.track_id && c.track_id === myProfile.track_id) {
        structuredBonus += 12;
        sharedSignals.push(`same track (${c.track?.name ?? "track"})`);
      }
      if (myProfile?.cohort_id && c.cohort_id === myProfile.cohort_id) {
        structuredBonus += 8;
        sharedSignals.push(`same cohort (${c.cohort?.name ?? "cohort"})`);
      }
      if (myProfile?.sector_id && c.sector_id === myProfile.sector_id) {
        structuredBonus += 6;
        sharedSignals.push("same sector");
      }
      if (myProfile?.district_id && c.district_id === myProfile.district_id) {
        structuredBonus += 4;
        sharedSignals.push(`same district (${c.district?.name ?? "district"})`);
      }

      const profileText = [
        [c.first_name, c.last_name].filter(Boolean).join(" "),
        c.track?.name ? `Track: ${c.track.name}` : "",
        c.cohort?.name ? `Cohort: ${c.cohort.name}` : "",
        c.district?.name ? `Location: ${c.district.name}` : "",
        c.bio ? `Bio: ${c.bio}` : "",
        c.search_text ? `Profile & Organizations: ${c.search_text}` : "",
      ]
        .filter(Boolean)
        .join(". ");

      return {
        candidate: c,
        lexicalHits,
        structuredBonus,
        sharedSignals,
        profileText,
        preScore: lexicalHits.length * 25 + structuredBonus,
      };
    });

    const candidatePool = [...preScoredCandidates]
      .sort((a, b) => b.preScore - a.preScore)
      .slice(0, 24);

    const preScoredGroups = rawGroups.map((g) => {
      const groupTags = Array.isArray(g.interests) ? g.interests : [];
      const haystack = [g.name ?? "", g.description ?? "", ...groupTags].join(" ").toLowerCase();
      const lexicalHits = interestTerms.filter((term) => hasTerm(haystack, term));
      const directTags = interests.filter((label) =>
        groupTags.some((tag) => tag.toLowerCase() === label.toLowerCase())
      );

      const groupText = [
        g.name ? `Group: ${g.name}` : "Community Group",
        groupTags.length ? `Interests: ${groupTags.join(", ")}` : "",
        g.description ? `Description: ${g.description}` : "",
      ]
        .filter(Boolean)
        .join(". ");

      return {
        group: g,
        lexicalHits,
        directTags,
        groupText,
        preScore: directTags.length * 35 + lexicalHits.length * 20,
      };
    });

    const groupPool = [...preScoredGroups]
      .sort((a, b) => b.preScore - a.preScore)
      .slice(0, 10);

    // Generate 768-dim Gemini embeddings for the query + candidate profiles + candidate groups in one batch.
    const textsToEmbed = [
      queryText,
      ...candidatePool.map((c) => c.profileText),
      ...groupPool.map((g) => g.groupText),
    ];
    const embeddings = await embedTexts768(textsToEmbed);
    const queryEmbedding = embeddings[0] ?? [];
    const candidateEmbeddings = embeddings.slice(1, 1 + candidatePool.length);
    const groupEmbeddings = embeddings.slice(1 + candidatePool.length);

    // Persist caller's query vector for vector index parity if DB is available.
    const scoredMembers = candidatePool
      .map((entry, idx) => {
        const sim = cosineSimilarity(queryEmbedding, candidateEmbeddings[idx] ?? []);
        const semanticPoints = Math.max(0, (sim - 0.25) / 0.55) * 70;
        const score = Math.round(Math.min(100, Math.max(0, semanticPoints + entry.structuredBonus)));
        return {
          ...entry,
          similarity: sim,
          score,
        };
      })
      .filter((entry) => entry.score >= 28 || entry.lexicalHits.length > 0 || entry.similarity >= 0.45)
      .sort((a, b) => b.score - a.score)
      .slice(0, 12);

    const scoredGroups = groupPool
      .map((entry, idx) => {
        const sim = cosineSimilarity(queryEmbedding, groupEmbeddings[idx] ?? []);
        const semanticPoints = Math.max(0, (sim - 0.25) / 0.55) * 65;
        const tagBonus = Math.min(35, entry.directTags.length * 20 + entry.lexicalHits.length * 10);
        const score = Math.round(Math.min(100, Math.max(0, semanticPoints + tagBonus)));
        return {
          ...entry,
          similarity: sim,
          score,
        };
      })
      .filter((entry) => entry.score >= 30 || entry.directTags.length > 0 || entry.similarity >= 0.48)
      .sort((a, b) => b.score - a.score)
      .slice(0, 6);

    // Ask Gemini to write personalized, grounded explanations & overall summary.
    const aiPrompt = [
      `Caller request:`,
      `- Selected interests: ${interests.join(", ") || "None"}`,
      `- Goal description: ${description || "None provided"}`,
      myProfile?.bio ? `- Caller background: ${myProfile.bio}` : "",
      "",
      `Top matched alumni candidates (${scoredMembers.length}):`,
      scoredMembers.length
        ? scoredMembers
            .map(
              (m) =>
                `- ID: ${m.candidate.id} | Name: ${[m.candidate.first_name, m.candidate.last_name].filter(Boolean).join(" ") || "Member"} | Score: ${m.score}% | Signals: ${m.sharedSignals.join(", ") || "semantic alignment"} | Summary: ${m.profileText.slice(0, 280)}`
            )
            .join("\n")
        : "None found in directory yet.",
      "",
      `Top matched groups (${scoredGroups.length}):`,
      scoredGroups.length
        ? scoredGroups
            .map(
              (g) =>
                `- ID: ${g.group.id} | Name: ${g.group.name ?? "Group"} | Score: ${g.score}% | Details: ${g.groupText.slice(0, 260)}`
            )
            .join("\n")
        : "None found yet.",
    ]
      .filter(Boolean)
      .join("\n");

    const aiResponse = await generateStructuredJson<MatchExplanationResponse>({
      systemInstruction:
        "You are an alumni community matchmaker for YALI (Young African Leaders Initiative). Write concise, warm, strictly factual explanations grounded ONLY in the candidate and group summaries provided. Every individual reason must be under 160 characters. Never invent credentials, companies, or skills not present in the provided text.",
      prompt: aiPrompt,
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          summary: {
            type: Type.STRING,
            description: "1-2 short plain sentences summarizing the match outcome.",
          },
          memberReasons: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                id: { type: Type.STRING },
                reason: { type: Type.STRING },
              },
              required: ["id", "reason"],
            },
          },
          groupReasons: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                id: { type: Type.STRING },
                reason: { type: Type.STRING },
              },
              required: ["id", "reason"],
            },
          },
        },
        required: ["summary", "memberReasons", "groupReasons"],
      },
    });

    const memberReasonMap = new Map(
      (aiResponse.memberReasons ?? []).map((r) => [r.id, r.reason.trim().slice(0, 200)])
    );
    const groupReasonMap = new Map(
      (aiResponse.groupReasons ?? []).map((r) => [r.id, r.reason.trim().slice(0, 200)])
    );

    const finalSummary = aiResponse.summary?.trim() || "Matched based on your interests and goals.";
    const finalMatches = scoredMembers.map((entry) => ({
      user: {
        id: entry.candidate.id,
        first_name: entry.candidate.first_name,
        last_name: entry.candidate.last_name,
        avatar_path: entry.candidate.avatar_path,
      },
      score: entry.score,
      reason:
        memberReasonMap.get(entry.candidate.id) ||
        entry.sharedSignals.join(" · ").slice(0, 200) ||
        "Aligned background and goals.",
    }));

    const finalGroupMatches = scoredGroups.map((entry) => ({
      group: {
        id: entry.group.id,
        name: entry.group.name,
        description: entry.group.description,
        interests: entry.group.interests ?? [],
      },
      score: entry.score,
      reason:
        groupReasonMap.get(entry.group.id) ||
        (entry.directTags.length
          ? `Shared focus on ${entry.directTags.slice(0, 3).join(", ")}.`
          : "Aligned community topics and goals."),
    }));

    let requestId: string = crypto.randomUUID();
    if (isSupabaseConfigured && currentUserId) {
      const { data: savedRequest, error: saveReqErr } = await dbClient
        .from("matchmaking_requests")
        .insert({
          user_id: currentUserId,
          interests: interests.join(", ") || description.slice(0, 500),
          description: description || null,
          status: "completed",
          ai_summary: finalSummary,
          ai_notes: "gemini-embedding-2 + gemini-4-hydrogen",
        } as never)
        .select("id")
        .maybeSingle();

      if (!saveReqErr && savedRequest?.id) {
        requestId = savedRequest.id as string;
        const itemsPayload = [
          ...finalMatches.map((m) => ({
            request_id: requestId,
            match_type: "user",
            matched_user_id: m.user.id,
            score: m.score,
            reason: m.reason.slice(0, 200),
          })),
          ...finalGroupMatches.map((g) => ({
            request_id: requestId,
            match_type: "group",
            matched_group_id: g.group.id,
            score: g.score,
            reason: g.reason.slice(0, 200),
          })),
        ];

        if (itemsPayload.length > 0) {
          await dbClient.from("matchmaking_items").insert(itemsPayload as never);
        }
      }
    }

    return NextResponse.json({
      requestId,
      summary: finalSummary,
      matches: finalMatches,
      groupMatches: finalGroupMatches,
    });
  } catch (err) {
    if (err instanceof GeminiApiError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    const message = err instanceof Error ? err.message : "Matchmaking failed.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
