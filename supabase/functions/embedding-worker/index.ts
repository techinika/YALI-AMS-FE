import { createClient } from "@supabase/supabase-js";
import { isScheduler } from "../_shared/cron.ts";
import { budget } from "../_shared/ai-budget.ts";
import { embed, embeddingKey, providers } from "../_shared/ai-providers.ts";

Deno.serve(async req => {
  if (req.method !== "POST") return new Response(null, { status: 405 });
  if (!isScheduler(req)) return new Response(null, { status: 401 });
  const primary = providers(true)[0];
  if (!primary) return Response.json({ error: "No embedding provider configured" }, { status: 503 });
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await db.rpc("claim_match_documents", { p_model: embeddingKey(primary) });
  if (error) return Response.json({ error: "Embedding queue unavailable" }, { status: 503 });
  const jobs = data as { entity: string; revision: string; topics: string }[];
  let saved = 0;
  for (let offset = 0; offset < jobs.length; offset += 4) {
    await Promise.all(jobs.slice(offset, offset + 4).map(async doc => {
      try {
        const result = await embed(doc.topics, budget(db));
        await db.rpc("save_match_vector", {
          p_id: doc.entity, p_revision: doc.revision, p_model: result.model, p_vector: result.vector,
        }).throwOnError();
        saved++;
      } catch {
        // Unacknowledged messages become visible again after the pgmq visibility timeout.
        console.warn("Embedding deferred");
      }
    }));
  }
  return Response.json({ saved, failed: jobs.length - saved }, { status: saved === jobs.length ? 200 : 503 });
});
