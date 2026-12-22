import process from "node:process";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Reserve } from "./ai-providers.ts";

export function budget(db: SupabaseClient): Reserve {
  return async (provider, model, kind) => {
    const scope = { p_provider: provider, p_model: model, p_kind: kind };
    const { data, error } = await db.rpc("reserve_ai_call", {
      ...scope, p_limit: Number(process.env.AI_DAILY_CALL_LIMIT || 1000),
    });
    if (error || !data) throw new Error("AI budget unavailable");
    return async (input, output) => {
      await db.rpc("report_ai_tokens", { ...scope, p_input: input, p_output: output }).throwOnError();
    };
  };
}
