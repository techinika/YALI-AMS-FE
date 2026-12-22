import { z } from "zod";
import { aiRoute } from "@/lib/ai/server";
import { embed, generate, redact } from "@/lib/ai/providers";

const input = z.object({
  interests: z.array(z.string().trim().min(1).max(80)).max(20),
  description: z.string().trim().max(1000).default(""),
}).refine(b => b.interests.length || b.description.length >= 8);
const stop = new Set("and the with from into your about for looking who are that have working find want this would like".split(" "));
type Result = { entity: string; kind: "user" | "group"; details: object; topics: string; score: number; hits: number };

export const POST = aiRoute("matchmaking", 8, input, async ({ interests, description }, { db, userId, reserve }) => {
  const query = redact([...interests, description].join(" "));
  const terms = [...new Set(query.toLowerCase().match(/[\p{L}\p{N}+]{2,64}/gu) ?? [])].filter(t => !stop.has(t)).slice(0, 48);
  const embedding = query ? await embed(query, reserve).catch(() => null) : null;
  const { data, error } = await db.rpc("rank_matches", { p_caller: userId, p_terms: terms,
    p_model: embedding?.model ?? null, p_vector: embedding?.vector ?? null });
  if (error) throw error;
  const rows = data as Result[];
  const candidates = rows.flatMap((r, index) => r.topics ? [{ index, topics: r.topics }] : []);
  const explanations = candidates.length ? await generate(z.object({ reasons: z.array(z.object({
    index: z.number().int().min(0).max(rows.length - 1), reason: z.string().trim().min(1).max(160),
  })).max(candidates.length) }), "Explain topic overlap with the search for each index in one short sentence, based only on its topics. Do not infer qualifications or mention identifiers.",
  { query, candidates }, reserve).catch(() => null) : null;
  const items = rows.map((r, index) => ({ ...r, reason: (r.topics && explanations?.reasons.find(e => e.index === index)?.reason)
    || (r.hits ? `${r.hits} shared search term${r.hits === 1 ? "" : "s"}.` : "Related professional topics.") }));
  const summary = rows.length ? `Ranked by ${embedding ? "topic similarity and " : ""}keyword overlap. Scores indicate relevance, not probability.` : "No matches found. Try broader terms.";
  const { data: requestId, error: saveError } = await db.rpc("record_matches", {
    p_user: userId, p_interests: interests.join(", ") || redact(description).slice(0, 500), p_description: redact(description),
    p_summary: summary, p_model: embedding?.model || "local", p_items: items.map(({ kind, entity, score, reason }) => ({ kind, entity, score, reason })),
  });
  if (saveError || !requestId) throw new Error("History unavailable");
  return { requestId, summary,
    matches: items.filter(r => r.kind === "user").map(r => ({ user: r.details, score: r.score, reason: r.reason })),
    groupMatches: items.filter(r => r.kind === "group").map(r => ({ group: r.details, score: r.score, reason: r.reason })) };
});
