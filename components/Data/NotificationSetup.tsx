"use client";

import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";
import relativeTime from "dayjs/plugin/relativeTime";
import { AutoSaveStatus } from "../parts/AutoSaveStatus";
import { Button } from "../ui/Button";
import { toastError, toastSuccess, toastWarning } from "@/lib/toast";
import RichTextEditor from "../ui/rich-text-editor";
import { readStoredDraft, useFormAutoSave } from "@/lib/hooks/use-form-autosave";
import { parseNotificationActions, sanitizeNotificationHtml } from "@/lib/notifications/format";
import {
  listNotificationTemplates,
  updateNotificationTemplate,
  type NotificationTemplateRow,
} from "@/lib/data/reference-admin";

dayjs.extend(relativeTime);

export const actionOptions = [
  { id: "confirm", action: "Confirm to update" },
  { id: "decline", action: "Decline to update" },
  { id: "login", action: "Login" },
];

export default function NotificationSetup() {
  const qc = useQueryClient();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [linkIds, setLinkIds] = useState<string[]>([]);

  const { data: templates = [], isLoading, isError } = useQuery({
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

  const draftBaseline = useMemo(
    () => ({
      message: selected ? selected.message || "Add the notification here" : "",
      linkIds: selected?.link ? selected.link.split("+").filter(Boolean) : [],
    }),
    [selected]
  );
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
      toastSuccess("Notification updated successfully!");
    },
    onError: (error: Error) => toastError(error.message || "An error occurred while updating."),
  });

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

  return (
    <div className="rounded-xl border border-border bg-card p-5 sm:p-6">
      <div className="flex flex-col gap-5 lg:flex-row lg:h-[68vh] lg:min-h-[28rem]">
        <section aria-labelledby="notification-types" className="shrink-0 overflow-y-auto max-h-60 lg:max-h-none rounded-xl border border-border bg-background lg:w-1/3">
          <h2 id="notification-types" className="sticky top-0 z-10 border-b border-border bg-background px-4 py-3 text-base font-semibold text-foreground">
            Notification type
          </h2>
          <ul className="flex flex-col divide-y divide-border/60">
            {isLoading && <li className="px-4 py-6 text-center text-sm text-muted-foreground">Loading templates...</li>}
            {isError && <li className="px-4 py-6 text-center text-sm text-red-600">Failed to load templates.</li>}
            {!isLoading && !isError && templates.length === 0 && (
              <li className="px-4 py-6 text-center text-sm text-muted-foreground">No notification templates found.</li>
            )}
            {!isLoading &&
              !isError &&
              templates.map((template) => {
                const active = template.id === selectedId;
                return (
                  <li key={template.id}>
                    <button
                      type="button"
                      onClick={() => setSelectedId(template.id)}
                      aria-current={active ? "true" : undefined}
                      className={`w-full min-h-[52px] px-4 py-3 text-left transition ${
                        active ? "bg-primary/10 font-semibold text-primary" : "hover:bg-accent"
                      }`}
                    >
                      <span className="mb-0.5 block text-[11px] text-primary">
                        {template.updated_at ? dayjs(template.updated_at).fromNow() : "Never updated"}
                      </span>
                      <span className="block text-sm capitalize text-foreground">{template.usage}</span>
                    </button>
                  </li>
                );
              })}
          </ul>
        </section>

        <section aria-labelledby="notification-editor" className="flex flex-1 flex-col rounded-xl border border-border bg-background lg:w-2/3">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-background px-4 py-3">
            <h2 id="notification-editor" className="text-base font-semibold capitalize text-foreground">
              {selected?.usage ?? "No notification selected"}
            </h2>
            <Button size="md" onClick={handleSubmit} disabled={update.isPending || !selected}>
              {update.isPending ? "Saving..." : "Save"}
            </Button>
          </div>

          {selected ? (
            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-5">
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
                <p className="mb-2 text-sm font-semibold text-foreground">
                  Message
                </p>
                <RichTextEditor message={message} setMessage={setMessage} />
              </div>
              <fieldset>
                <legend className="mb-2 block text-sm font-semibold text-foreground">Actions</legend>
                <div className="flex flex-wrap gap-4 rounded-lg border border-border bg-muted/40 p-3.5">
                  {actionOptions.map((action) => (
                    <label key={action.id} htmlFor={`action-${action.id}`} className="inline-flex min-h-[36px] items-center gap-2 cursor-pointer text-sm text-foreground">
                      <input
                        type="checkbox"
                        id={`action-${action.id}`}
                        name={action.id}
                        value={action.id}
                        checked={linkIds.includes(action.id)}
                        onChange={(e) => onActionChange(e, action.id)}
                        className="h-4 w-4 rounded border-input text-primary focus:ring-ring"
                      />
                      <span>{action.action}</span>
                    </label>
                  ))}
                </div>
              </fieldset>

              <div className="rounded-xl border border-border bg-card p-4 space-y-3">
                <div className="flex items-center justify-between border-b border-border pb-2">
                  <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Live preview
                  </p>
                  <span className="text-[11px] text-muted-foreground">
                    Sample variable: [name] → Aline
                  </span>
                </div>
                <div
                  className="prose prose-sm max-w-none leading-relaxed text-foreground [&_a]:text-primary [&_a]:underline"
                  dangerouslySetInnerHTML={{
                    __html: sanitizeNotificationHtml(message.replace(/\[name\]/gi, "Aline")),
                  }}
                />
                {(() => {
                  const previewActions = parseNotificationActions(linkIds.join("+"));
                  if (previewActions.length === 0) return null;
                  return (
                    <div className="flex flex-wrap gap-2 pt-1">
                      {previewActions.map((act) => (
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
                  );
                })()}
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