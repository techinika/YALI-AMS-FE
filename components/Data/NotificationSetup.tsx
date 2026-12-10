"use client";

import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";
import relativeTime from "dayjs/plugin/relativeTime";
import { Bell, Mail, RefreshCw, Send, Sparkles } from "lucide-react";
import { AutoSaveStatus } from "../parts/AutoSaveStatus";
import { Button } from "../ui/Button";
import { toastError, toastSuccess, toastWarning } from "@/lib/toast";
import RichTextEditor from "../ui/rich-text-editor";
import { readStoredDraft, useFormAutoSave } from "@/lib/hooks/use-form-autosave";
import {
  getSuggestedActionsForTemplate,
  NOTIFICATION_ACTION_OPTIONS,
  parseNotificationActions,
  resolveNotificationEmailActions,
  sanitizeNotificationHtml,
  type NotificationActionOption,
} from "@/lib/notifications/format";
import {
  listNotificationTemplates,
  updateNotificationTemplate,
  type NotificationTemplateRow,
} from "@/lib/data/reference-admin";
import { sendTemplateTestEmail } from "@/lib/data/members-admin";

dayjs.extend(relativeTime);

export const actionOptions = NOTIFICATION_ACTION_OPTIONS.map((opt) => ({
  id: opt.id,
  action: opt.label,
}));

const ACTION_CATEGORIES: NotificationActionOption["category"][] = [
  "Profile & Account",
  "Community & Networking",
  "Inbox",
];

export default function NotificationSetup() {
  const qc = useQueryClient();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [linkIds, setLinkIds] = useState<string[]>([]);
  const [previewMode, setPreviewMode] = useState<"in-app" | "email">("in-app");

  const { data: templates = [], isLoading, isError, refetch } = useQuery({
    queryKey: ["admin", "notification_templates"],
    queryFn: async () => {
      const { data, error } = await listNotificationTemplates();
      if (error) throw error;
      return (data ?? []) as NotificationTemplateRow[];
    },
  });

  const selected = useMemo(
    () => templates.find((t) => t.id === selectedId) ?? null,
    [templates, selectedId]
  );

  const [hydratedId, setHydratedId] = useState<string | null>(null);

  const draftBaseline = useMemo(() => {
    const parsedIds = parseNotificationActions(selected?.link).map((a) => a.id).filter((id) => id !== "open");
    return {
      message: selected ? selected.message || "Add the notification here" : "",
      linkIds:
        parsedIds.length > 0
          ? parsedIds
          : selected?.link
            ? selected.link.split("+").filter(Boolean)
            : [],
    };
  }, [selected]);

  const draftValues = useMemo(() => ({ message, linkIds }), [message, linkIds]);
  const draftKey = selectedId ? `yali.draft.data.notification.${selectedId}` : null;

  const { lastSavedAt, hasDraft, restoredFromDraft, markRestored, clearDraft } = useFormAutoSave({
    storageKey: draftKey,
    values: draftValues,
    baseline: draftBaseline,
    enabled: Boolean(selected) && hydratedId === selected?.id,
  });

  useEffect(() => {
    if (selectedId && templates.some((t) => t.id === selectedId)) return;
    const first = templates[0] ?? null;
    setSelectedId(first?.id ?? null);
  }, [templates, selectedId]);

  useEffect(() => {
    if (!selected) return;
    const key = `yali.draft.data.notification.${selected.id}`;
    const stored = readStoredDraft<{ message?: string; linkIds?: string[] }>(key);
    const nextMessage = typeof stored?.data?.message === "string" ? stored.data.message : draftBaseline.message;
    const nextLinks = Array.isArray(stored?.data?.linkIds) ? stored.data.linkIds : draftBaseline.linkIds;
    const isDifferent =
      JSON.stringify({ message: nextMessage, linkIds: nextLinks }) !== JSON.stringify(draftBaseline);

    setMessage(nextMessage);
    setLinkIds(nextLinks);
    markRestored(isDifferent);
    setHydratedId(selected.id);
  }, [selected, draftBaseline, markRestored]);

  const update = useMutation({
    mutationFn: (input: { id: string; message: string; link: string }) =>
      updateNotificationTemplate(input.id, { message: input.message, link: input.link }),
    onSuccess: async () => {
      clearDraft();
      setHydratedId(null);
      await qc.invalidateQueries({ queryKey: ["admin", "notification_templates"] });
      toastSuccess("Notification template updated successfully!");
    },
    onError: (error: Error) => toastError(error.message || "An error occurred while updating."),
  });

  const testEmailMutation = useMutation({
    mutationFn: () => {
      if (!selected) throw new Error("Select a template first.");
      return sendTemplateTestEmail({
        usage: selected.usage,
        message,
        link: linkIds.join("+"),
      });
    },
    onSuccess: (res) => {
      toastSuccess(`Test notification email sent to ${res.to}.`);
    },
    onError: (error: Error) => {
      toastError(error.message || "Could not send test email.");
    },
  });

  const suggestion = useMemo(
    () => getSuggestedActionsForTemplate(selected?.usage),
    [selected?.usage]
  );

  const suggestedSet = useMemo(() => new Set(suggestion.actionIds), [suggestion.actionIds]);

  const suggestionAlreadyApplied = useMemo(
    () =>
      suggestion.actionIds.length > 0 &&
      suggestion.actionIds.every((id) => linkIds.includes(id)) &&
      linkIds.length === suggestion.actionIds.length,
    [linkIds, suggestion.actionIds]
  );

  const onActionChange = (e: React.ChangeEvent<HTMLInputElement>, actionId: string) => {
    setLinkIds((prev) =>
      e.target.checked ? (prev.includes(actionId) ? prev : [...prev, actionId]) : prev.filter((id) => id !== actionId)
    );
  };

  const handleSubmit = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
    if (!selectedId) {
      toastWarning("Please select a notification to update.");
      return;
    }
    update.mutate({ id: selectedId, message, link: linkIds.join("+") });
  };

  const previewLinkString = linkIds.join("+");
  const appOrigin =
    typeof window !== "undefined" && window.location?.origin
      ? window.location.origin
      : "https://ams.yalirwandachapter.org";
  const inAppActions = useMemo(
    () => parseNotificationActions(previewLinkString),
    [previewLinkString]
  );
  const emailActions = useMemo(
    () => resolveNotificationEmailActions(previewLinkString, appOrigin),
    [previewLinkString, appOrigin]
  );

  return (
    <div className="rounded-xl border border-border bg-card p-5 sm:p-6">
      <div className="flex flex-col gap-5 lg:flex-row">
        <section
          aria-labelledby="notification-types"
          className="shrink-0 overflow-y-auto max-h-72 lg:max-h-[75vh] rounded-xl border border-border bg-background lg:w-72"
        >
          <div className="sticky top-0 z-10 flex items-center justify-between border-b border-border bg-background px-4 py-3">
            <h2 id="notification-types" className="text-base font-semibold text-foreground">
              Templates
            </h2>
            <span className="text-xs text-muted-foreground tabular-nums">{templates.length}</span>
          </div>
          <ul className="flex flex-col divide-y divide-border/60">
            {isLoading && (
              <li className="px-4 py-6 text-center text-sm text-muted-foreground">Loading templates...</li>
            )}
            {isError && (
              <li className="px-4 py-6 text-center space-y-2">
                <p className="text-sm text-red-600">Failed to load templates.</p>
                <button
                  type="button"
                  onClick={() => refetch()}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-semibold text-foreground hover:bg-accent"
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" /> Retry
                </button>
              </li>
            )}
            {!isLoading && !isError && templates.length === 0 && (
              <li className="px-4 py-6 text-center text-sm text-muted-foreground">
                No notification templates found.
              </li>
            )}
            {!isLoading &&
              !isError &&
              templates.map((template) => {
                const active = template.id === selectedId;
                const configuredCount = parseNotificationActions(template.link).length;
                return (
                  <li key={template.id}>
                    <button
                      type="button"
                      onClick={() => setSelectedId(template.id)}
                      aria-current={active ? "true" : undefined}
                      className={`w-full min-h-[56px] px-4 py-3 text-left transition ${
                        active ? "bg-primary/10 font-semibold text-primary" : "hover:bg-accent"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm capitalize text-foreground">{template.usage}</span>
                        <span className="text-[11px] font-medium text-muted-foreground tabular-nums">
                          {configuredCount} {configuredCount === 1 ? "action" : "actions"}
                        </span>
                      </div>
                      <span className="mt-0.5 block text-[11px] text-primary">
                        {template.updated_at ? dayjs(template.updated_at).fromNow() : "Never updated"}
                      </span>
                    </button>
                  </li>
                );
              })}
          </ul>
        </section>

        <section
          aria-labelledby="notification-editor"
          className="flex flex-1 flex-col rounded-xl border border-border bg-background min-w-0"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-background px-4 py-3">
            <h2 id="notification-editor" className="text-base font-semibold capitalize text-foreground">
              {selected?.usage ?? "No template selected"}
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => testEmailMutation.mutate()}
                disabled={testEmailMutation.isPending || !selected || !message.trim()}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-border bg-card px-3.5 py-2 text-xs sm:text-sm font-semibold text-foreground transition hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" aria-hidden="true" />
                {testEmailMutation.isPending ? "Sending test..." : "Send test email"}
              </button>
              <Button size="md" onClick={handleSubmit} disabled={update.isPending || !selected}>
                {update.isPending ? "Saving..." : "Save template"}
              </Button>
            </div>
          </div>

          {selected ? (
            <div className="flex-1 p-4 sm:p-5 space-y-5">
              <AutoSaveStatus
                lastSavedAt={lastSavedAt}
                hasDraft={hasDraft}
                restoredFromDraft={restoredFromDraft}
                compact
                className="border-b border-border pb-2.5"
                onDiscard={() => {
                  clearDraft();
                  setMessage(draftBaseline.message);
                  setLinkIds(draftBaseline.linkIds);
                }}
              />

              <div>
                <div className="mb-2 flex items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-foreground">Message content</p>
                  <span className="text-xs text-muted-foreground">
                    Use <code className="rounded bg-muted px-1 py-0.5 text-[11px]">[name]</code> for member&apos;s first name
                  </span>
                </div>
                <RichTextEditor message={message} setMessage={setMessage} />
              </div>

              <div className="rounded-xl border border-primary/25 bg-primary/5 p-4 space-y-2.5">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                  <div className="flex items-start gap-2">
                    <Sparkles className="h-4 w-4 text-primary shrink-0 mt-0.5" aria-hidden="true" />
                    <div>
                      <p className="text-sm font-semibold text-foreground">
                        Suggested actions for &ldquo;{selected.usage}&rdquo;
                      </p>
                      <p className="text-xs text-muted-foreground mt-0.5">{suggestion.summary}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setLinkIds(suggestion.actionIds)}
                    disabled={suggestionAlreadyApplied}
                    className="inline-flex min-h-[38px] shrink-0 items-center justify-center gap-1.5 rounded-lg bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-foreground transition hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                    {suggestionAlreadyApplied ? "Suggested applied" : "Apply suggested"}
                  </button>
                </div>
                <p className="text-xs text-foreground">
                  <span className="font-medium text-muted-foreground">Recommended:</span>{" "}
                  {suggestion.actionIds
                    .map((id) => NOTIFICATION_ACTION_OPTIONS.find((o) => o.id === id)?.label ?? id)
                    .join(" · ")}
                </p>
              </div>

              <fieldset className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <legend className="text-sm font-semibold text-foreground">
                    Actions (In-App Buttons &amp; Email CTAs)
                  </legend>
                  {linkIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setLinkIds([])}
                      className="text-xs font-medium text-muted-foreground hover:text-foreground underline"
                    >
                      Clear selection ({linkIds.length})
                    </button>
                  )}
                </div>

                <div className="space-y-4 rounded-xl border border-border bg-muted/30 p-4">
                  {ACTION_CATEGORIES.map((category) => {
                    const groupOptions = NOTIFICATION_ACTION_OPTIONS.filter(
                      (opt) => opt.category === category
                    );
                    return (
                      <div key={category} className="space-y-2">
                        <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                          {category}
                        </p>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                          {groupOptions.map((action) => {
                            const checked = linkIds.includes(action.id);
                            const isSuggested = suggestedSet.has(action.id);
                            return (
                              <label
                                key={action.id}
                                htmlFor={`action-${action.id}`}
                                className={`flex items-start gap-2.5 rounded-lg border p-3 cursor-pointer transition ${
                                  checked
                                    ? "border-primary/50 bg-card"
                                    : "border-border bg-card/60 hover:bg-card"
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  id={`action-${action.id}`}
                                  name={action.id}
                                  value={action.id}
                                  checked={checked}
                                  onChange={(e) => onActionChange(e, action.id)}
                                  className="mt-0.5 h-4 w-4 rounded border-input text-primary focus:ring-ring shrink-0"
                                />
                                <span className="min-w-0 flex-1 space-y-0.5">
                                  <span className="flex flex-wrap items-center gap-1.5 text-sm font-medium text-foreground">
                                    <span>{action.label}</span>
                                    {isSuggested && (
                                      <span className="text-[11px] font-semibold text-primary">
                                        · Suggested
                                      </span>
                                    )}
                                  </span>
                                  <span className="block text-xs text-muted-foreground">
                                    {action.description}
                                  </span>
                                  {action.href && (
                                    <span className="block text-[11px] font-mono text-muted-foreground">
                                      {action.href}
                                    </span>
                                  )}
                                </span>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </fieldset>

              <div className="rounded-xl border border-border bg-card p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2.5">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setPreviewMode("in-app")}
                      className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-semibold transition ${
                        previewMode === "in-app"
                          ? "bg-primary text-primary-foreground"
                          : "border border-border bg-background text-foreground hover:bg-accent"
                      }`}
                    >
                      <Bell className="h-3.5 w-3.5" aria-hidden="true" />
                      In-app preview
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewMode("email")}
                      className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-semibold transition ${
                        previewMode === "email"
                          ? "bg-primary text-primary-foreground"
                          : "border border-border bg-background text-foreground hover:bg-accent"
                      }`}
                    >
                      <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                      Email preview
                    </button>
                  </div>
                  <span className="text-[11px] text-muted-foreground">
                    Sample variable: [name] → Aline
                  </span>
                </div>

                {previewMode === "in-app" ? (
                  <div className="space-y-3">
                    <div
                      className="prose prose-sm max-w-none leading-relaxed text-foreground [&_a]:text-primary [&_a]:underline"
                      dangerouslySetInnerHTML={{
                        __html: sanitizeNotificationHtml(message.replace(/\[name\]/gi, "Aline")),
                      }}
                    />
                    {inAppActions.length > 0 && (
                      <div className="flex flex-wrap gap-2 pt-1">
                        {inAppActions.map((act) => (
                          <span
                            key={act.id}
                            className={`inline-flex min-h-[36px] items-center rounded-lg px-4 py-1.5 text-xs font-semibold ${
                              act.kind === "dismiss"
                                ? "border border-border bg-background text-foreground"
                                : "bg-primary text-primary-foreground"
                            }`}
                          >
                            {act.label}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="overflow-hidden rounded-xl border border-border bg-background">
                    <div className="bg-[#0f3d2e] px-5 py-4 text-white">
                      <p className="text-[11px] font-bold uppercase tracking-widest text-emerald-200">
                        YALI AMS
                      </p>
                      <p className="mt-1 text-base font-bold capitalize">
                        {selected.usage} notification
                      </p>
                    </div>
                    <div className="p-5 space-y-4">
                      <div
                        className="prose prose-sm max-w-none leading-relaxed text-foreground [&_a]:text-[#0f3d2e] [&_a]:underline"
                        dangerouslySetInnerHTML={{
                          __html: sanitizeNotificationHtml(message.replace(/\[name\]/gi, "Aline")),
                        }}
                      />
                      {emailActions.length > 0 && (
                        <div className="flex flex-wrap gap-2.5 pt-1">
                          {emailActions.map((act, idx) => (
                            <span
                              key={act.id}
                              title={act.url}
                              className={`inline-flex min-h-[38px] items-center rounded-lg px-4 py-2 text-xs font-semibold ${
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
                      {emailActions.length > 0 && (
                        <div className="border-t border-border pt-3 text-[11px] text-muted-foreground space-y-1">
                          <p className="font-semibold text-foreground">Email action links:</p>
                          {emailActions.map((act) => (
                            <p key={act.id} className="truncate font-mono">
                              {act.label}: {act.url}
                            </p>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="flex flex-1 items-center justify-center p-10 text-center text-sm text-muted-foreground">
              Select a notification type to edit its content and actions.
            </div>
          )}
        </section>
      </div>
    </div>
  );
}