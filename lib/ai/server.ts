import { createClient } from "@supabase/supabase-js";
import { createServer } from "@/lib/supabase/server";
import { checkAiRateLimit } from "./rate-limit";
import { budget } from "../../supabase/functions/_shared/ai-budget";
import type { Reserve } from "./providers";
import { z } from "zod";

export function service() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
}

type Context = { db: ReturnType<typeof service>; userId: string; isAdmin: boolean; reserve: Reserve };
export function aiRoute<T>(scope: string, limit: number, schema: z.ZodType<T>, run: (body: T, context: Context) => Promise<unknown>) {
  return async (request: Request) => {
    try {
      const client = await createServer();
      const { data: { user } } = await client.auth.getUser();
      if (!user) return Response.json({ error: "Sign in required." }, { status: 401 });
      const { data, error } = await client.from("profiles").select("role,status").eq("id", user.id).single();
      if (error || data.status !== "active") return Response.json({ error: "Active membership required." }, { status: 403 });
      const rate = await checkAiRateLimit(scope, `user:${user.id}`, { limit, windowMs: 60000 });
      if (!rate.allowed) return Response.json({ error: "Please wait before trying again." }, { status: 429, headers: { "Retry-After": String(rate.retryAfterSec) } });
      if (Number(request.headers.get("content-length")) > 32000) return new Response(null, { status: 413 });
      const parsed = schema.safeParse(await request.json().catch(() => null));
      if (!parsed.success) return Response.json({ error: "Check your input and try again." }, { status: 400 });
      const db = service();
      return Response.json(await run(parsed.data, { db, userId: user.id, isAdmin: data.role === "admin", reserve: budget(db) }));
    } catch {
      return Response.json({ error: "This feature is temporarily unavailable. Please retry later." }, { status: 503 });
    }
  };
}
