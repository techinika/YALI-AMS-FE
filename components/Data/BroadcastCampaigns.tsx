"use client";

import { useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";
import relativeTime from "dayjs/plugin/relativeTime";
import {
  Bell,
  Clock,
  Mail,
  Megaphone,
  Play,
  RefreshCw,
  RotateCcw,
  Send,
} from "lucide-react";
import RichTextEditor from "../ui/rich-text-editor";
import { Button } from "../ui/Button";
import { toastError, toastSuccess, toastWarning } from "@/lib/toast";
import {
  NOTIFICATION_ACTION_OPTIONS,
  parseNotificationActions,
  resolveNotificationEmailActions,
  sanitizeNotificationHtml,
} from "@/lib/notifications/format";
import {
  listCohortsAdmin,
  listNotificationTemplates,
  listTracksAdmin,
  type NotificationTemplateRow,
} from "@/lib/data/reference-admin";
import {
  dispatchEmailQueueNow,
  changeCampaign,
  getEmailQueueSummary,
  listBroadcastCampaigns,
  listEmailQueue,
  retryEmailQueueItem,
  sendBroadcastCampaign,
} from "@/lib/data/campaigns-health";

dayjs.extend(relativeTime);

function statusLabelClass(status: string) {
  switch (status) {
    case "sent":
      return "text-emerald-700 font-semibold";
    case "failed":
      return "text-red-700 font-semibold";
    case "processing":
      return "text-amber-700 font-semibold";
    case "skipped":
      return "text-muted-foreground font-medium";
    case "pending":
    default:
      return "text-primary font-semibold";
  }
}

export default function BroadcastCampaigns() {
  const qc = useQueryClient();

  const [selectedTemplateUsage, setSelectedTemplateUsage] = useState<string>("");
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [linkIds, setLinkIds] = useState<string[]>(["dashboard", "members"]);
  const [cohortId, setCohortId] = useState<string>("");
  const [trackId, setTrackId] = useState<string>("");
  const [memberStatus, setMemberStatus] = useState<string>("all");
  const [onlyIncomplete, setOnlyIncomplete] = useState(false);
  const [sendInApp, setSendInApp] = useState(true);
  const [sendEmail, setSendEmail] = useState(true);
  const [scheduleMode, setScheduleMode] = useState<"now" | "later">("now");
  const [scheduledAt, setScheduledAt] = useState("");
  const [previewMode, setPreviewMode] = useState<"email" | "in-app">("email");

  const { data: templates = [] } = useQuery({
    queryKey: ["admin", "notification_templates"],
    queryFn: async () => (await listNotificationTemplates()).data ?? [],
  });
  const { data: cohorts = [] } = useQuery({
    queryKey: ["admin", "cohorts"],
    queryFn: async () => (await listCohortsAdmin()).data ?? [],
  });
  const { data: tracks = [] } = useQuery({
    queryKey: ["admin", "tracks"],
    queryFn: async () => (await listTracksAdmin()).data ?? [],
  });

  const {
    data: queueSummary,
    isLoading: summaryLoading,
    refetch: refetchSummary,
  } = useQuery({
    queryKey: ["admin", "email-queue", "summary"],
    queryFn: getEmailQueueSummary,
  });

  const {
    data: queueItems = [],
    isLoading: queueLoading,
    isError: queueError,
    refetch: refetchQueue,
  } = useQuery({
    queryKey: ["admin", "email-queue", "items"],
    queryFn: () => listEmailQueue(40),
  });

  const {
    data: campaigns = [],
    isLoading: campaignsLoading,
    refetch: refetchCampaigns,
  } = useQuery({
    queryKey: ["admin", "broadcast-campaigns"],
    queryFn: () => listBroadcastCampaigns(15),
  });

  const refreshQueueAndCampaigns = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["admin", "email-queue"] }),
      qc.invalidateQueries({ queryKey: ["admin", "broadcast-campaigns"] }),
      qc.invalidateQueries({ queryKey: ["dashboard", "stats"] }),
    ]);
  };

  const applyTemplate = (usage: string) => {
    setSelectedTemplateUsage(usage);
    if (!usage) return;
    const tpl = (templates as NotificationTemplateRow[]).find((t) => t.usage === usage);
    if (!tpl) return;
    setMessage(tpl.message || "");
    const parsedIds = parseNotificationActions(tpl.link)
      .map((a) => a.id)
      .filter((id) => id !== "open");
    if (parsedIds.length > 0) setLinkIds(parsedIds);
    if (!title.trim()) {
      setTitle(`YALI Chapter Update: ${tpl.usage.charAt(0).toUpperCase() + tpl.usage.slice(1)}`);
    }
  };

  const campaignRequest = useRef<{ content: string; id: string } | null>(null);
  const change = useMutation({
    mutationFn: (edit: { id: string; due: string | null; title?: string; message?: string }) => changeCampaign(edit.id, edit.due, edit.title, edit.message),
    onSuccess: refreshQueueAndCampaigns,
    onError: () => toastError("Could not change this schedule. Refresh and try again."),
  });
  const broadcastMutation = useMutation({
    mutationFn: () => {
      let scheduledIso: string | null = null;
      if (scheduleMode === "later") {
        if (!scheduledAt) throw new Error("Choose a date and time for scheduled delivery.");
        const parsed = new Date(scheduledAt);
        if (!(parsed.getTime() > Date.now())) throw new Error("Choose a date and time in the future.");
        scheduledIso = parsed.toISOString();
      }
      const content = JSON.stringify([title, selectedTemplateUsage, message, linkIds, sendInApp, sendEmail, scheduledIso, cohortId, trackId, memberStatus, onlyIncomplete]);
      if (campaignRequest.current?.content !== content) campaignRequest.current = { content, id: crypto.randomUUID() };
      return sendBroadcastCampaign({
        requestId: campaignRequest.current.id,
        title: title.trim(),
        templateUsage: selectedTemplateUsage || null,
        message: message.trim(),
        link: linkIds.join("+") || null,
        sendInApp,
        sendEmail,
        scheduledFor: scheduledIso,
        audience: {
          cohortId: cohortId ? Number(cohortId) : null,
          trackId: trackId || null,
          status: memberStatus === "all" ? null : memberStatus,
          onlyIncomplete,
        },
      });
    },
    onSuccess: async (res) => {
      await refreshQueueAndCampaigns();
      const parts: string[] = [`${res.recipients} alumni targeted`];
      if (res.inAppSent > 0) parts.push(`${res.inAppSent} in-app sent`);
      if (res.emailsQueued > 0) parts.push(`${res.emailsQueued} emails queued`);
      if (res.emailsSkipped > 0) parts.push(`${res.emailsSkipped} opted out/skipped`);
      campaignRequest.current = null;
      toastSuccess(`Announcement processed: ${parts.join(" · ")}.`);
      setTitle("");
    },
    onError: (err: Error) => {
      toastError(err.message || "Could not send broadcast announcement.");
    },
  });

  const dispatchMutation = useMutation({
    mutationFn: (runCron: boolean) =>
      dispatchEmailQueueNow({ limit: 50, runProfileReminderCron: runCron }),
    onSuccess: async (res) => {
      await refreshQueueAndCampaigns();
      if (!res.emailConfigured) {
        toastWarning("RESEND_API_KEY is not configured; due emails stay pending in the queue.");
        return;
      }
      toastSuccess(
        `Queue run finished: ${res.sent} accepted · ${res.deferred} deferred · ${res.skipped} skipped · ${res.failed} failed${
          res.remindersQueued > 0 ? ` · ${res.remindersQueued} new reminder(s) queued` : ""
        }.`
      );
    },
    onError: (err: Error) => {
      toastError(err.message || "Could not dispatch queued emails.");
    },
  });

  const retryMutation = useMutation({
    mutationFn: (id: string) => retryEmailQueueItem(id),
    onSuccess: async (result) => {
      await refreshQueueAndCampaigns();
      if (result.dispatch?.failed || result.dispatch?.skipped) toastError("Email not accepted. Review the queue status.");
      else toastSuccess(result.dispatch?.sent ? "Email accepted for delivery." : "Email item requeued.");
    },
    onError: (err: Error) => {
      toastError(err.message || "Could not retry email.");
    },
  });

  const previewLink = linkIds.join("+");
  const appOrigin =
    typeof window !== "undefined" && window.location?.origin
      ? window.location.origin
      : "https://ams.yalirwandachapter.org";
  const inAppActions = useMemo(() => parseNotificationActions(previewLink), [previewLink]);
  const emailActions = useMemo(
    () => resolveNotificationEmailActions(previewLink, appOrigin),
    [previewLink, appOrigin]
  );

  const toggleAction = (actionId: string) => {
    setLinkIds((prev) =>
      prev.includes(actionId) ? prev.filter((id) => id !== actionId) : [...prev, actionId]
    );
  };

  return (
    <div className="space-y-6">
      {/* Queue Status & Cron Dispatch Bar */}
      <section
        aria-label="Scheduled email queue status"
        className="rounded-xl border border-border bg-card p-5 space-y-4"
      >
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-foreground">Scheduled email dispatch queue</h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              Signup welcomes, profile-update confirmations, 6-month reminders, and broadcast emails queue here and respect each member&apos;s Settings opt-in.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => dispatchMutation.mutate(true)}
              disabled={dispatchMutation.isPending}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-border bg-background px-3.5 py-2 text-xs font-semibold text-foreground hover:bg-accent disabled:opacity-50"
            >
              <Clock className="h-3.5 w-3.5" aria-hidden="true" />
              Run reminder check &amp; send
            </button>
            <Button
              size="md"
              icon={Play}
              onClick={() => dispatchMutation.mutate(false)}
              disabled={dispatchMutation.isPending}
            >
              {dispatchMutation.isPending ? "Processing..." : "Process queue now"}
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-6 gap-3 border-t border-border pt-4">
          {[
            { label: "Due now", value: queueSummary?.due_now_count ?? 0, tone: "text-primary" },
            { label: "Pending total", value: queueSummary?.pending_count ?? 0, tone: "text-foreground" },
            { label: "Accepted", value: queueSummary?.sent_count ?? 0, tone: "text-emerald-700" },
            { label: "Failed", value: queueSummary?.failed_count ?? 0, tone: "text-red-700" },
            { label: "Skipped", value: queueSummary?.skipped_count ?? 0, tone: "text-muted-foreground" },
            { label: "Processing", value: queueSummary?.processing_count ?? 0, tone: "text-muted-foreground" },
          ].map((stat) => (
            <div key={stat.label} className="rounded-lg border border-border bg-background px-3.5 py-2.5">
              <p className="text-xs text-muted-foreground">{stat.label}</p>
              {summaryLoading ? (
                <div className="mt-1 h-6 w-12 animate-pulse rounded bg-muted" />
              ) : (
                <p className={`mt-0.5 text-xl font-bold tabular-nums ${stat.tone}`}>
                  {stat.value.toLocaleString()}
                </p>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* Broadcast Announcement Composer */}
      <section
        aria-label="Broadcast announcement composer"
        className="rounded-xl border border-border bg-card p-5 sm:p-6 space-y-5"
      >
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-border pb-4">
          <div className="flex items-start gap-2.5">
            <Megaphone className="h-5 w-5 text-primary shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <h3 className="text-base font-semibold text-foreground">
                Broadcast announcement campaign
              </h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                Start from an existing notification template, target an alumni segment, and deliver in-app and via email.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="campaign-template-select" className="text-xs font-medium text-muted-foreground whitespace-nowrap">
              Load template:
            </label>
            <select
              id="campaign-template-select"
              value={selectedTemplateUsage}
              onChange={(e) => applyTemplate(e.target.value)}
              className="min-h-[38px] rounded-lg border border-input bg-background px-3 py-1.5 text-xs font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            >
              <option value="">Blank announcement</option>
              {(templates as NotificationTemplateRow[]).map((tpl) => (
                <option key={tpl.id} value={tpl.usage}>
                  {tpl.usage}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
          <div className="xl:col-span-7 space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="broadcast-title" className="block text-sm font-medium text-foreground">
                Announcement subject / title
              </label>
              <input
                id="broadcast-title"
                type="text"
                maxLength={160}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Kigali Alumni Chapter Meetup & Directory Check-In"
                className="w-full min-h-[42px] rounded-lg border border-input bg-background px-3.5 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <p className="text-sm font-medium text-foreground">Message body</p>
                <span className="text-xs text-muted-foreground">
                  Supports <code className="rounded bg-muted px-1 py-0.5 text-[11px]">[name]</code> personalization
                </span>
              </div>
              <RichTextEditor message={message} setMessage={setMessage} />
            </div>

            <div className="space-y-2">
              <p className="text-sm font-medium text-foreground">CTA buttons (In-App &amp; Email)</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {NOTIFICATION_ACTION_OPTIONS.filter((opt) => opt.kind === "link").map((opt) => {
                  const checked = linkIds.includes(opt.id);
                  return (
                    <label
                      key={opt.id}
                      className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs cursor-pointer transition ${
                        checked
                          ? "border-primary/50 bg-primary/5 font-semibold text-foreground"
                          : "border-border bg-background text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleAction(opt.id)}
                        className="h-4 w-4 rounded border-input text-primary focus:ring-ring shrink-0"
                      />
                      <span className="truncate">{opt.label}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="rounded-xl border border-border bg-muted/20 p-4 space-y-3">
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Audience &amp; delivery schedule
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label htmlFor="audience-cohort" className="block text-xs font-medium text-foreground mb-1">
                    Cohort
                  </label>
                  <select
                    id="audience-cohort"
                    value={cohortId}
                    onChange={(e) => setCohortId(e.target.value)}
                    className="w-full min-h-[38px] rounded-lg border border-input bg-background px-2.5 py-1.5 text-xs text-foreground"
                  >
                    <option value="">All cohorts</option>
                    {(cohorts as Array<{ id: number; name: string | null }>).map((c) => (
                      <option key={c.id} value={String(c.id)}>
                        {c.name || `Cohort ${c.id}`}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="audience-track" className="block text-xs font-medium text-foreground mb-1">
                    Track
                  </label>
                  <select
                    id="audience-track"
                    value={trackId}
                    onChange={(e) => setTrackId(e.target.value)}
                    className="w-full min-h-[38px] rounded-lg border border-input bg-background px-2.5 py-1.5 text-xs text-foreground"
                  >
                    <option value="">All tracks</option>
                    {(tracks as Array<{ id: string; name: string }>).map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="audience-status" className="block text-xs font-medium text-foreground mb-1">
                    Account status
                  </label>
                  <select
                    id="audience-status"
                    value={memberStatus}
                    onChange={(e) => setMemberStatus(e.target.value)}
                    className="w-full min-h-[38px] rounded-lg border border-input bg-background px-2.5 py-1.5 text-xs text-foreground"
                  >
                    <option value="all">All active, inactive &amp; invited</option>
                    <option value="active">Active only</option>
                    <option value="invited">Invited only</option>
                    <option value="inactive">Inactive only</option>
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap gap-4 pt-1">
                <label className="inline-flex items-center gap-2 text-xs font-medium text-foreground cursor-pointer">
                  <input
                    type="checkbox"
                    checked={onlyIncomplete}
                    onChange={(e) => setOnlyIncomplete(e.target.checked)}
                    className="h-4 w-4 rounded border-input text-primary"
                  />
                  Only incomplete profiles
                </label>
                <label className="inline-flex items-center gap-2 text-xs font-medium text-foreground cursor-pointer">
                  <input
                    type="checkbox"
                    checked={sendInApp}
                    onChange={(e) => setSendInApp(e.target.checked)}
                    className="h-4 w-4 rounded border-input text-primary"
                  />
                  In-app inbox
                </label>
                <label className="inline-flex items-center gap-2 text-xs font-medium text-foreground cursor-pointer">
                  <input
                    type="checkbox"
                    checked={sendEmail}
                    onChange={(e) => setSendEmail(e.target.checked)}
                    className="h-4 w-4 rounded border-input text-primary"
                  />
                  Email (respects opt-in)
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-3 border-t border-border pt-3">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setScheduleMode("now")}
                    className={`min-h-[34px] rounded-lg px-3 py-1 text-xs font-semibold transition ${
                      scheduleMode === "now"
                        ? "bg-primary text-primary-foreground"
                        : "border border-border bg-background text-foreground"
                    }`}
                  >
                    Send immediately
                  </button>
                  <button
                    type="button"
                    onClick={() => setScheduleMode("later")}
                    className={`min-h-[34px] rounded-lg px-3 py-1 text-xs font-semibold transition ${
                      scheduleMode === "later"
                        ? "bg-primary text-primary-foreground"
                        : "border border-border bg-background text-foreground"
                    }`}
                  >
                    Schedule for later
                  </button>
                </div>
                {scheduleMode === "later" && (
                  <input
                    type="datetime-local"
                    aria-label="Scheduled dispatch time"
                    value={scheduledAt}
                    onChange={(e) => setScheduledAt(e.target.value)}
                    className="min-h-[36px] rounded-lg border border-input bg-background px-2.5 py-1 text-xs text-foreground"
                  />
                )}
                <div className="ml-auto">
                  <Button
                    size="md"
                    icon={Send}
                    disabled={
                      broadcastMutation.isPending ||
                      !title.trim() ||
                      !message.trim() ||
                      (!sendInApp && !sendEmail)
                    }
                    onClick={() => broadcastMutation.mutate()}
                  >
                    {broadcastMutation.isPending
                      ? "Sending..."
                      : scheduleMode === "later"
                        ? "Schedule announcement"
                        : "Send announcement"}
                  </Button>
                </div>
              </div>
            </div>
          </div>

          {/* Live Campaign Preview */}
          <div className="xl:col-span-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setPreviewMode("email")}
                  className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-semibold ${
                    previewMode === "email"
                      ? "bg-primary text-primary-foreground"
                      : "border border-border bg-background text-foreground"
                  }`}
                >
                  <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                  Email preview
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewMode("in-app")}
                  className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-semibold ${
                    previewMode === "in-app"
                      ? "bg-primary text-primary-foreground"
                      : "border border-border bg-background text-foreground"
                  }`}
                >
                  <Bell className="h-3.5 w-3.5" aria-hidden="true" />
                  In-app preview
                </button>
              </div>
              <span className="text-[11px] text-muted-foreground">[name] → Aline</span>
            </div>

            {previewMode === "email" ? (
              <div className="overflow-hidden rounded-xl border border-border bg-background">
                <div className="bg-[#0f3d2e] px-5 py-4 text-white">
                  <p className="text-[11px] font-bold uppercase tracking-widest text-emerald-200">
                    YALI AMS
                  </p>
                  <p className="mt-1 text-base font-bold">
                    {title.trim() || "Announcement Subject"}
                  </p>
                </div>
                <div className="p-5 space-y-4">
                  <div
                    className="prose prose-sm max-w-none text-foreground [&_a]:text-[#0f3d2e] [&_a]:underline"
                    dangerouslySetInnerHTML={{
                      __html: sanitizeNotificationHtml(
                        (message || "Write your announcement message to preview how it will appear in alumni inboxes.").replace(
                          /\[name\]/gi,
                          "Aline"
                        )
                      ),
                    }}
                  />
                  {emailActions.length > 0 && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      {emailActions.map((act, idx) => (
                        <span
                          key={act.id}
                          className={`inline-flex min-h-[36px] items-center rounded-lg px-4 py-1.5 text-xs font-semibold ${
                            idx === 0
                              ? "bg-[#0f3d2e] text-white"
                              : "border border-border bg-card text-[#0f3d2e]"
                          }`}
                        >
                          {act.label}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="rounded-xl border border-border bg-background p-5 space-y-3">
                <p className="text-base font-bold text-foreground">
                  {title.trim() || "Announcement Subject"}
                </p>
                <div
                  className="prose prose-sm max-w-none text-foreground [&_a]:text-primary [&_a]:underline"
                  dangerouslySetInnerHTML={{
                    __html: sanitizeNotificationHtml(
                      (message || "Write your announcement message to preview it here.").replace(
                        /\[name\]/gi,
                        "Aline"
                      )
                    ),
                  }}
                />
                {inAppActions.length > 0 && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {inAppActions.map((act) => (
                      <span
                        key={act.id}
                        className="inline-flex min-h-[36px] items-center rounded-lg bg-primary px-4 py-1.5 text-xs font-semibold text-primary-foreground"
                      >
                        {act.label}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Recent Campaigns & Queue Log */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <section
          aria-label="Recent broadcast campaigns"
          className="rounded-xl border border-border bg-card overflow-hidden"
        >
          <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
            <h3 className="text-sm font-semibold text-foreground">Recent broadcast campaigns</h3>
            <button
              type="button"
              onClick={() => refetchCampaigns()}
              className="text-xs font-medium text-muted-foreground hover:text-foreground inline-flex items-center gap-1"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Refresh
            </button>
          </div>
          {campaignsLoading ? (
            <div className="p-5 space-y-2.5">
              {Array.from({ length: 3 }).map((_, idx) => (
                <div key={idx} className="h-12 animate-pulse rounded-lg bg-muted" />
              ))}
            </div>
          ) : campaigns.length === 0 ? (
            <div className="p-8 text-center text-sm text-muted-foreground">
              No broadcast campaigns sent yet.
            </div>
          ) : (
            <ul className="divide-y divide-border/60">
              {campaigns.map((c) => (
                <li key={c.id} className="px-5 py-3.5 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-foreground truncate">{c.title}</p>
                    <span className="text-xs text-muted-foreground tabular-nums shrink-0">
                      {dayjs(c.created_at).fromNow()}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground tabular-nums">
                    {c.recipient_count} recipients · {c.queued_email_count} email queued ·{" "}
                    {[c.send_in_app ? "In-app" : null, c.send_email ? "Email" : null]
                      .filter(Boolean)
                      .join(" & ")}
                  </p>
                  {c.cancelled_at ? <p className="text-xs">Cancelled</p> : !c.published_at && (
                    <details className="text-xs">
                    <summary className="cursor-pointer">Scheduled {dayjs(c.scheduled_for).format("MMM D, YYYY HH:mm")} · Edit or cancel</summary>
                    <form className="flex flex-wrap items-center gap-3 text-xs pt-3" onSubmit={event => {
                      event.preventDefault();
                      const values = new FormData(event.currentTarget);
                      const date = new Date(String(values.get("due")));
                      if (!(date.getTime() > Date.now())) return toastError("Choose a future time.");
                      change.mutate({ id: c.id, due: date.toISOString(), title: String(values.get("title")), message: String(values.get("message")) });
                    }}>
                      <input aria-label="Campaign title" name="title" className="w-full rounded border p-2" defaultValue={c.title} required maxLength={160} />
                      <textarea aria-label="Campaign content (HTML supported)" name="message" className="w-full rounded border p-2" defaultValue={c.message} required maxLength={20000} />
                      <input aria-label={`Schedule for ${c.title}`} name="due" type="datetime-local" required defaultValue={dayjs(c.scheduled_for).format("YYYY-MM-DDTHH:mm")} />
                      <button className="text-primary" disabled={change.isPending}>Save changes</button>
                      <button className="text-red-700" type="button" disabled={change.isPending} onClick={() => change.mutate({ id: c.id, due: null })}>Cancel campaign</button>
                    </form>
                    </details>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section
          aria-label="Recent email queue activity"
          className="rounded-xl border border-border bg-card overflow-hidden"
        >
          <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
            <h3 className="text-sm font-semibold text-foreground">Recent email queue</h3>
            <button
              type="button"
              onClick={() => {
                refetchSummary();
                refetchQueue();
              }}
              className="text-xs font-medium text-muted-foreground hover:text-foreground inline-flex items-center gap-1"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Refresh
            </button>
          </div>

          {queueLoading ? (
            <div className="p-5 space-y-2.5">
              {Array.from({ length: 4 }).map((_, idx) => (
                <div key={idx} className="h-12 animate-pulse rounded-lg bg-muted" />
              ))}
            </div>
          ) : queueError ? (
            <div className="p-6 text-center text-sm text-red-600">
              Could not load email queue items.
            </div>
          ) : queueItems.length === 0 ? (
            <div className="p-8 text-center text-sm text-muted-foreground">
              The email queue is currently empty.
            </div>
          ) : (
            <div className="overflow-x-auto max-h-96 overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-muted/60 text-muted-foreground border-b border-border">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">Recipient</th>
                    <th className="px-4 py-2.5 font-semibold">Category</th>
                    <th className="px-4 py-2.5 font-semibold">Status</th>
                    <th className="px-4 py-2.5 font-semibold text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {queueItems.map((item) => (
                    <tr key={item.id} className="hover:bg-muted/30">
                      <td className="px-4 py-2.5 max-w-[180px]">
                        <p className="font-medium text-foreground truncate">
                          {item.recipient_name || item.recipient_email}
                        </p>
                        <p className="text-[11px] text-muted-foreground truncate">
                          {item.recipient_email}
                        </p>
                      </td>
                      <td className="px-4 py-2.5 text-muted-foreground">
                        <p className="capitalize">{item.category.replace(/_/g, " ")}</p>
                        <p className="text-[11px] truncate max-w-[160px]">{item.subject}</p>
                      </td>
                      <td className="px-4 py-2.5">
                        <span className={`capitalize ${statusLabelClass(item.status)}`}>
                          {item.delivery_state || (item.status === "sent" ? "accepted" : item.status)}
                        </span>
                        {item.last_error && (
                          <p
                            className="text-[11px] text-muted-foreground truncate max-w-[160px]"
                            title={item.last_error}
                          >
                            {item.last_error}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap">
                        {item.status === "failed" ? (
                          <button
                            type="button"
                            onClick={() => retryMutation.mutate(item.id)}
                            disabled={retryMutation.isPending}
                            className="inline-flex items-center gap-1 rounded border border-border bg-background px-2.5 py-1 text-[11px] font-semibold text-foreground hover:bg-accent"
                          >
                            <RotateCcw className="h-3 w-3" aria-hidden="true" />
                            Retry
                          </button>
                        ) : (
                          <span className="text-[11px] text-muted-foreground tabular-nums">
                            {item.sent_at
                              ? dayjs(item.sent_at).fromNow()
                              : dayjs(item.scheduled_for).fromNow()}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
