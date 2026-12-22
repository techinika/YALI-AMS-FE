import { z } from "zod";
import { aiRoute } from "@/lib/ai/server";
import { generate, redact } from "@/lib/ai/providers";

export const POST = aiRoute("directory-search", 20, z.object({ query: z.string().trim().min(2).max(300) }), async ({ query }, { db, isAdmin, reserve }) => {
  const [countries, cohorts, tracks] = await Promise.all(["countries", "cohorts", "tracks"].map(async table => {
    const { data, error } = await db.from(table).select("name").limit(300);
    if (error) throw error;
    return data.map(x => String(x.name).slice(0, 100));
  }));
  const statuses = isAdmin ? ["active", "inactive", "invited"] : [];
  const filter = z.string().max(120);
  const parsed = await generate(z.object({ search: filter, country: filter, cohort: filter, track: filter, status: filter }),
    "Extract exact directory filters from the allowed lists. Use empty strings for missing fields. Put remaining keywords only in search.",
    { query: redact(query), countries, cohorts, tracks, statuses }, reserve);
  const match = (values: string[], input: string) => values.find(v => v.toLowerCase() === input.trim().toLowerCase()) || "";
  const filters = { search: parsed.search.trim(), country: match(countries, parsed.country), cohort: match(cohorts, parsed.cohort), track: match(tracks, parsed.track), status: match(statuses, parsed.status) };
  return { ...filters, explanation: Object.values(filters).filter(Boolean).join(" · ") || "No filters recognized." };
});
