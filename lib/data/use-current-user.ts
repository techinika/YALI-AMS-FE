"use client";

import { useQuery } from "@tanstack/react-query";
import type { User } from "@supabase/supabase-js";
import { getSupabaseBrowserClient } from "./client";

export type CurrentUser = {
  user: User | null;
  loading: boolean;
  role: string | null;
};

const QUERY_KEY = ["auth", "current-user"] as const;

async function fetchCurrentUser(): Promise<{ user: User | null; role: string | null }> {
  const supabase = getSupabaseBrowserClient();
  const { data } = await supabase.auth.getUser();
  const nextUser = data.user ?? null;
  if (!nextUser) {
    return { user: null, role: null };
  }
  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", nextUser.id)
    .maybeSingle();

  const nextRole =
    (profile?.role as string | undefined) ??
    (nextUser.app_metadata?.role as string | undefined) ??
    null;

  return {
    user: nextUser,
    role: nextRole ? nextRole.toLowerCase() : null,
  };
}

/**
 * Resolves the signed-in Supabase user together with their profile role.
 * Cached and shared via React Query; auth state invalidation is handled
 * centrally in QueryProvider.
 */
export function useCurrentUser(): CurrentUser {
  const { data, isLoading } = useQuery({
    queryKey: QUERY_KEY,
    queryFn: fetchCurrentUser,
    staleTime: 60_000,
  });

  return {
    user: data?.user ?? null,
    loading: isLoading,
    role: data?.role ?? null,
  };
}