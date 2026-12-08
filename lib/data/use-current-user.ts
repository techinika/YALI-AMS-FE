"use client";

import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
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
 * Cached and shared via React Query so shell, sidebar, and pages avoid
 * duplicate auth/profile requests.
 */
export function useCurrentUser(): CurrentUser {
  const qc = useQueryClient();

  const { data, isLoading } = useQuery({
    queryKey: QUERY_KEY,
    queryFn: fetchCurrentUser,
    staleTime: 60_000,
  });

  useEffect(() => {
    const supabase = getSupabaseBrowserClient();
    let prevUserId: string | undefined;
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      const nextUserId = session?.user?.id;
      if (event === "SIGNED_OUT" || (prevUserId && nextUserId && prevUserId !== nextUserId)) {
        qc.clear();
      } else {
        qc.invalidateQueries({ queryKey: QUERY_KEY });
      }
      prevUserId = nextUserId;
    });
    return () => {
      subscription.unsubscribe();
    };
  }, [qc]);

  return {
    user: data?.user ?? null,
    loading: isLoading,
    role: data?.role ?? null,
  };
}