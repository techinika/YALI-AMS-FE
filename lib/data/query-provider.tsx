"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import { getSupabaseBrowserClient } from "./client";
import { clearAllFormDrafts } from "@/lib/hooks/use-form-autosave";

export function QueryProvider({ children }: { children: ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { staleTime: 60_000, refetchOnWindowFocus: false, retry: 1 },
        },
      })
  );

  useEffect(() => {
    const supabase = getSupabaseBrowserClient();
    let prevUserId: string | undefined;

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      const nextUserId = session?.user?.id;
      if (event === "SIGNED_OUT" || (prevUserId && nextUserId && prevUserId !== nextUserId)) {
        clearAllFormDrafts();
        client.clear();
      } else {
        client.invalidateQueries({ queryKey: ["auth", "current-user"] });
      }
      prevUserId = nextUserId;
    });

    return () => {
      subscription.unsubscribe();
    };
  }, [client]);

  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
