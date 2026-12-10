import { getSupabaseBrowserClient } from "./client";
import type { ProfileActivityDetails, ProfileActivityEvent } from "../utils/activity-timeline";

export type { ProfileActivityEvent, ProfileActivityDetails };

export type ActivityTrendPoint = { date: string; count: number };

export type TopMember = {
  id: string;
  firstName: string;
  lastName: string;
  avatarPath: string | null;
  messageCount: number;
};

export async function listRecentActivity(limit = 10) {
  const supabase = getSupabaseBrowserClient();
  return supabase
    .from("activity_logs")
    .select("*")
    .order("timestamp", { ascending: false })
    .limit(limit);
}

export async function listProfileActivity({
  userId,
  limit = 25,
  offset = 0,
}: {
  userId: string;
  limit?: number;
  offset?: number;
}): Promise<ProfileActivityEvent[]> {
  const supabase = getSupabaseBrowserClient();
  const { data, error } = await supabase.rpc(
    "list_profile_activity" as never,
    {
      p_user_id: userId,
      p_limit: limit,
      p_offset: offset,
    } as never
  );
  if (error) throw error;
  return ((data ?? []) as unknown as ProfileActivityEvent[]).map((row) => ({
    ...row,
    details: row.details && typeof row.details === "object" ? row.details : {},
  }));
}

export async function listActivityTrend(days = 7): Promise<ActivityTrendPoint[]> {
  const supabase = getSupabaseBrowserClient();
  const { data, error } = await supabase.rpc("dashboard_activity_trend", { p_days: days });
  if (error) throw error;
  return (data ?? []).map((row) => ({ date: row.day, count: Number(row.message_count) }));
}

export async function listTopMembers(limit = 3): Promise<TopMember[]> {
  const supabase = getSupabaseBrowserClient();
  const { data, error } = await supabase.rpc("dashboard_top_members", { p_limit: limit });
  if (error) throw error;
  return (data ?? []).map((row) => ({
    id: row.id,
    firstName: row.first_name,
    lastName: row.last_name,
    avatarPath: row.avatar_path,
    messageCount: Number(row.message_count),
  }));
}