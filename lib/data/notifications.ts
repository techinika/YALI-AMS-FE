import { getSupabaseBrowserClient } from "./client";

export type NotificationRow = {
  id: string;
  receiver_id: string;
  title: string;
  message: string;
  link: string | null;
  type: string;
  opened: boolean;
  created_at: string;
};

export async function listMyNotifications({
  limit = 100,
  offset = 0,
}: { limit?: number; offset?: number } = {}) {
  const supabase = getSupabaseBrowserClient();
  return supabase
    .from("notifications")
    .select("*", { count: "exact" })
    .order("created_at", { ascending: false })
    .range(offset, offset + limit - 1);
}

export async function markNotificationOpened(id: string) {
  const supabase = getSupabaseBrowserClient();
  return supabase.from("notifications").update({ opened: true }).eq("id", id);
}

export async function markAllNotificationsOpened() {
  const supabase = getSupabaseBrowserClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) throw new Error("You must be signed in.");
  return supabase
    .from("notifications")
    .update({ opened: true })
    .eq("receiver_id", auth.user.id)
    .eq("opened", false);
}

export function subscribeToMyNotifications(
  userId: string,
  onInsert: (notification: NotificationRow) => void
) {
  const supabase = getSupabaseBrowserClient();
  const channel = supabase
    .channel(`notifications:${userId}`)
    .on(
      "postgres_changes",
      {
        event: "INSERT",
        schema: "public",
        table: "notifications",
        filter: `receiver_id=eq.${userId}`,
      },
      (payload) => {
        onInsert(payload.new as NotificationRow);
      }
    )
    .subscribe();

  return () => {
    supabase.removeChannel(channel);
  };
}
