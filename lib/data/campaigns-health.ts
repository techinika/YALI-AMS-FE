import { getSupabaseBrowserClient } from "./client";

export type EmailPreferences = {
  matching_enabled: boolean;
  ai_topics_enabled: boolean;
  email_account_enabled: boolean;
  email_reminders_enabled: boolean;
  email_announcements_enabled: boolean;
};

export type EmailQueueSummary = {
  pending_count: number;
  processing_count: number;
  sent_count: number;
  failed_count: number;
  skipped_count: number;
  due_now_count: number;
};

export type EmailQueueItem = {
  delivery_state: string | null;
  id: string;
  recipient_id: string | null;
  recipient_email: string;
  recipient_name: string | null;
  category: string;
  template_usage: string | null;
  subject: string;
  body: string;
  link: string | null;
  campaign_id: string | null;
  status: string;
  attempts: number;
  last_error: string | null;
  scheduled_for: string;
  sent_at: string | null;
  created_at: string;
};

export type BroadcastCampaignRow = {
  published_at: string | null;
  cancelled_at: string | null;
  id: string;
  title: string;
  template_usage: string | null;
  message: string;
  link: string | null;
  audience_filter: {
    cohortId?: number | null;
    trackId?: string | null;
    status?: string | null;
    onlyIncomplete?: boolean;
  };
  send_in_app: boolean;
  send_email: boolean;
  recipient_count: number;
  queued_email_count: number;
  scheduled_for: string;
  created_at: string;
};

export type ProfileDataHealthSummary = {
  total_members: number;
  active_members: number;
  invited_members: number;
  fully_complete_count: number;
  avg_completeness_pct: number;
  with_bio_count: number;
  with_organization_count: number;
  with_location_count: number;
  with_track_count: number;
  email_reminders_opted_in: number;
  email_announcements_opted_in: number;
};

export type CohortDistributionRow = {
  cohort_id: number | null;
  cohort_name: string;
  member_count: number;
  complete_count: number;
};

export type TrackDistributionRow = {
  track_id: string | null;
  track_name: string;
  member_count: number;
  complete_count: number;
};

export type SectorDistributionRow = {
  sector_id: string;
  sector_name: string;
  member_count: number;
};

export type IncompleteMemberRow = {
  id: string;
  first_name: string;
  last_name: string;
  email: string;
  status: string;
  cohort_id: number | null;
  cohort_name: string | null;
  track_name: string | null;
  has_bio: boolean;
  has_organization: boolean;
  has_location: boolean;
  has_track: boolean;
  completeness_pct: number;
  email_reminders_enabled: boolean;
  last_nudged_at: string | null;
};

async function invokeAdminMembers<T>(body: Record<string, unknown>): Promise<T> {
  const supabase = getSupabaseBrowserClient();
  const { data, error } = await supabase.functions.invoke("admin-members", { body });
  if (error) {
    let message = error.message;
    const context = (error as { context?: { json?: () => Promise<unknown> } }).context;
    if (context?.json) {
      try {
        const payload = (await context.json()) as { error?: string };
        if (payload?.error) message = payload.error;
      } catch {
        // ignore parse fallback
      }
    }
    throw new Error(message);
  }
  const result = data as (T & { error?: string }) | null;
  if (!result) throw new Error("Empty response from server.");
  if (result.error) throw new Error(result.error);
  return result;
}

const preferenceFields = "email_reminders_enabled,email_announcements_enabled,email_account_enabled,matching_enabled,ai_topics_enabled";
export async function getMyEmailPreferences(): Promise<EmailPreferences> {
  const supabase = getSupabaseBrowserClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) throw new Error("You must be signed in.");
  const { data, error } = await supabase
    .from("profiles")
    .select(preferenceFields)
    .eq("id", auth.user.id)
    .single();
  if (error) throw error;
  return data;
}

export async function updateMyEmailPreferences(prefs: Partial<EmailPreferences>) {
  const supabase = getSupabaseBrowserClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) throw new Error("You must be signed in.");
  const { data, error } = await supabase
    .from("profiles")
    .update(prefs)
    .eq("id", auth.user.id)
    .select(preferenceFields)
    .single();
  if (error) throw error;
  return data as EmailPreferences;
}

export async function getProfileDataHealth(): Promise<ProfileDataHealthSummary> {
  const supabase = getSupabaseBrowserClient();
  const { data, error } = await supabase.rpc("admin_profile_data_health");
  if (error) throw error;
  const row = data?.[0];
  return {
    total_members: Number(row?.total_members ?? 0),
    active_members: Number(row?.active_members ?? 0),
    invited_members: Number(row?.invited_members ?? 0),
    fully_complete_count: Number(row?.fully_complete_count ?? 0),
    avg_completeness_pct: Number(row?.avg_completeness_pct ?? 0),
    with_bio_count: Number(row?.with_bio_count ?? 0),
    with_organization_count: Number(row?.with_organization_count ?? 0),
    with_location_count: Number(row?.with_location_count ?? 0),
    with_track_count: Number(row?.with_track_count ?? 0),
    email_reminders_opted_in: Number(row?.email_reminders_opted_in ?? 0),
    email_announcements_opted_in: Number(row?.email_announcements_opted_in ?? 0),
  };
}

export async function listCohortDistribution(): Promise<CohortDistributionRow[]> {
  const supabase = getSupabaseBrowserClient();
  const { data, error } = await supabase.rpc("admin_cohort_distribution");
  if (error) throw error;
  return (data ?? []).map((row) => ({
    cohort_id: row.cohort_id,
    cohort_name: row.cohort_name,
    member_count: Number(row.member_count ?? 0),
    complete_count: Number(row.complete_count ?? 0),
  }));
}

export async function listTrackDistribution(): Promise<TrackDistributionRow[]> {
  const supabase = getSupabaseBrowserClient();
  const { data, error } = await supabase.rpc("admin_track_distribution");
  if (error) throw error;
  return (data ?? []).map((row) => ({
    track_id: row.track_id,
    track_name: row.track_name,
    member_count: Number(row.member_count ?? 0),
    complete_count: Number(row.complete_count ?? 0),
  }));
}

export async function listSectorDistribution(): Promise<SectorDistributionRow[]> {
  const supabase = getSupabaseBrowserClient();
  const { data, error } = await supabase.rpc("admin_sector_distribution");
  if (error) throw error;
  return (data ?? []).map((row) => ({
    sector_id: row.sector_id,
    sector_name: row.sector_name,
    member_count: Number(row.member_count ?? 0),
  }));
}

export async function listIncompleteMembers(filters?: {
  missingField?: string | null;
  cohortId?: number | null;
  search?: string | null;
  limit?: number;
}): Promise<IncompleteMemberRow[]> {
  const supabase = getSupabaseBrowserClient();
  const { data, error } = await supabase.rpc("admin_incomplete_members", {
    p_missing_field: filters?.missingField || null,
    p_cohort_id: filters?.cohortId ?? null,
    p_search: filters?.search?.trim() || null,
    p_limit: filters?.limit ?? 100,
  });
  if (error) throw error;
  return (data ?? []).map((row) => ({
    ...row,
    completeness_pct: Number(row.completeness_pct ?? 0),
  })) as IncompleteMemberRow[];
}

export async function getEmailQueueSummary(): Promise<EmailQueueSummary> {
  const supabase = getSupabaseBrowserClient();
  const { data, error } = await supabase.rpc("admin_email_queue_summary");
  if (error) throw error;
  const row = data?.[0];
  return {
    pending_count: Number(row?.pending_count ?? 0),
    processing_count: Number(row?.processing_count ?? 0),
    sent_count: Number(row?.sent_count ?? 0),
    failed_count: Number(row?.failed_count ?? 0),
    skipped_count: Number(row?.skipped_count ?? 0),
    due_now_count: Number(row?.due_now_count ?? 0),
  };
}

export async function listEmailQueue(limit = 50): Promise<EmailQueueItem[]> {
  const supabase = getSupabaseBrowserClient();
  const { data, error } = await supabase
    .from("email_queue")
    .select(
      "id, recipient_id, recipient_email, recipient_name, category, template_usage, subject, body, link, campaign_id, status, delivery_state, attempts, last_error, scheduled_for, sent_at, created_at"
    )
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  return (data ?? []) as EmailQueueItem[];
}

export async function listBroadcastCampaigns(limit = 20): Promise<BroadcastCampaignRow[]> {
  const supabase = getSupabaseBrowserClient();
  const { data, error } = await supabase
    .from("broadcast_campaigns")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  return (data ?? []) as BroadcastCampaignRow[];
}

export async function changeCampaign(id: string, due: string | null, title?: string, message?: string) {
  const { error } = await getSupabaseBrowserClient().rpc("change_campaign", { p_id: id, p_due: due, p_title: title, p_message: message });
  if (error) throw error;
}

export async function dailyAiUsage() {
  const { data, error } = await getSupabaseBrowserClient().from("ai_usage").select("*").eq("day", new Date().toISOString().slice(0, 10));
  if (error) throw error;
  return data;
}

export async function sendBroadcastCampaign(input: {
  requestId: string;
  title: string;
  templateUsage?: string | null;
  message: string;
  link?: string | null;
  sendInApp: boolean;
  sendEmail: boolean;
  scheduledFor?: string | null;
  audience: {
    cohortId?: number | null;
    trackId?: string | null;
    status?: string | null;
    onlyIncomplete?: boolean;
  };
}) {
  return invokeAdminMembers<{
    campaign: BroadcastCampaignRow;
    recipients: number;
    inAppSent: number;
    emailsQueued: number;
    emailsSkipped: number;
    dispatch: {
      claimed: number;
      sent: number;
      failed: number;
      skipped: number;
      emailConfigured: boolean;
    } | null;
  }>({
    action: "send-broadcast",
    ...input,
  });
}

export async function sendProfileNudges(input: {
  userIds?: string[];
  missingField?: string | null;
  cohortId?: number | null;
  search?: string | null;
  force?: boolean;
}) {
  return invokeAdminMembers<{
    nudged: number;
    skippedRecentlyNudged: number;
    emailsQueued: number;
    emailsSkippedOptOut: number;
    dispatch: {
      claimed: number;
      sent: number;
      failed: number;
      skipped: number;
      emailConfigured: boolean;
    } | null;
  }>({
    action: "send-profile-nudges",
    ...input,
  });
}

export async function dispatchEmailQueueNow(options?: {
  limit?: number;
  runProfileReminderCron?: boolean;
}) {
  return invokeAdminMembers<{
    remindersQueued: number;
    deferred: number;
    claimed: number;
    sent: number;
    failed: number;
    skipped: number;
    emailConfigured: boolean;
    errors: Array<{ id: string; email: string; error: string }>;
  }>({
    action: "dispatch-email-queue",
    limit: options?.limit ?? 50,
    runProfileReminderCron: Boolean(options?.runProfileReminderCron),
  });
}

export async function retryEmailQueueItem(id: string) {
  return invokeAdminMembers<{
    retried: boolean;
    dispatch: {
      claimed: number;
      sent: number;
      failed: number;
      skipped: number;
    } | null;
  }>({
    action: "retry-email-queue-item",
    id,
  });
}
