import { createBrowserClient } from "@supabase/ssr";
import type { Database } from "@/lib/data/types";
import { createMockSupabaseClient } from "./mock";

let client: ReturnType<typeof createBrowserClient<Database>> | null = null;

export function createClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) {
    if (!client) {
      client = createMockSupabaseClient();
    }
    return client!;
  }
  if (!client) {
    client = createBrowserClient<Database>(url, key);
  }
  return client;
}
