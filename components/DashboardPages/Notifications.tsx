"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import dayjs from "dayjs";
import relativeTime from "dayjs/plugin/relativeTime";
import { Bell, ArrowLeft, AlertTriangle, Settings, Clock, RefreshCw } from "lucide-react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { PageHeader } from "../parts/PageHeader";
import { NotificationSkeleton } from "../ui/skeleton";
import { listMyNotifications, markNotificationOpened } from "@/lib/data/notifications";
import { parseNotificationActions, sanitizeNotificationHtml } from "@/lib/notifications/format";

dayjs.extend(relativeTime);

type NotificationItem = {
  id: string;
  title: string;
  message: string;
  link?: string | null;
  created_at: string;
  opened: boolean;
  type?: "system" | "alert" | "update" | string;
};

const NotificationIcon = ({ type }: { type?: string }) => {
  switch (type) {
    case "alert":
      return <AlertTriangle className="w-5 h-5 text-red-500" aria-hidden="true" />;
    case "update":
      return <Clock className="w-5 h-5 text-primary" aria-hidden="true" />;
    case "system":
    default:
      return <Bell className="w-5 h-5 text-muted-foreground" aria-hidden="true" />;
  }
};

function Notifications() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const deepLinkId = searchParams.get("id");
  const [currentNotificationId, setCurrentNotificationId] = useState<string | null>(deepLinkId);
  const qc = useQueryClient();

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["notifications", "me"],
    queryFn: async () => {
      const { data, error } = await listMyNotifications();
      if (error) throw error;
      return (data ?? []) as NotificationItem[];
    },
  });

  const openMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await markNotificationOpened(id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["notifications", "me"] }),
  });

  const sortedNotifications = useMemo(
    () => [...(data ?? [])].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()),
    [data]
  );

  const selectedNotification = useMemo(
    () => sortedNotifications.find((n) => n.id === currentNotificationId),
    [sortedNotifications, currentNotificationId]
  );

  const handleOpenNotification = useCallback(
    async (id: string) => {
      setCurrentNotificationId(id);
      const n = sortedNotifications.find((x) => x.id === id);
      if (n && !n.opened) openMutation.mutate(id);
    },
    [sortedNotifications, openMutation]
  );

  // Sync with ?id= deep-link from NotificationBell; otherwise pre-select first on desktop only.
  useEffect(() => {
    if (isLoading || sortedNotifications.length === 0) return;
    if (deepLinkId) {
      const target = sortedNotifications.find((n) => n.id === deepLinkId);
      if (target) {
        setCurrentNotificationId(target.id);
        if (!target.opened) openMutation.mutate(target.id);
        return;
      }
    }
    if (typeof window === "undefined") return;
    if (!window.matchMedia("(min-width: 1024px)").matches) return;
    if (!currentNotificationId) {
      const firstUnread = sortedNotifications.find((n) => !n.opened);
      setCurrentNotificationId((firstUnread ?? sortedNotifications[0]).id);
    }
  }, [deepLinkId, sortedNotifications, currentNotificationId, isLoading, openMutation]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Notifications"
        description="Access system messages, alerts, and updates related to your account."
        actionTitle=""
        onAction={() => {}}
        Icon={Settings}
        loading={false}
        disabled={true}
      />

      <div className="flex flex-col lg:flex-row bg-card border border-border rounded-xl overflow-hidden min-h-[480px] lg:h-[72vh]">
        <aside
          aria-label="Notification list"
          className={`w-full lg:w-96 border-b lg:border-b-0 lg:border-r border-border shrink-0 ${
            currentNotificationId ? "hidden lg:block" : "block"
          }`}
        >
          <div className="sticky top-0 bg-muted/50 backdrop-blur-sm z-10 px-4 py-3.5 border-b border-border flex items-center justify-between">
            <h2 className="text-base font-bold text-foreground">Inbox</h2>
            <span className="text-xs font-medium text-muted-foreground tabular-nums">
              {sortedNotifications.filter((n) => !n.opened).length} unread
            </span>
          </div>

          <div className="overflow-y-auto max-h-[65vh] divide-y divide-border/60">
            {isLoading && Array.from({ length: 5 }).map((_, i) => <NotificationSkeleton key={i} />)}

            {isError && (
              <div className="p-6 text-center space-y-3">
                <p className="text-sm text-muted-foreground">Could not load notifications.</p>
                <button
                  type="button"
                  onClick={() => refetch()}
                  className="inline-flex items-center gap-2 min-h-[40px] px-4 py-2 text-xs font-semibold rounded-lg border border-border bg-card hover:bg-accent"
                >
                  <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                  Retry
                </button>
              </div>
            )}

            {!isLoading && !isError && sortedNotifications.length === 0 && (
              <div className="p-8 text-center text-muted-foreground">
                <Bell className="w-8 h-8 mx-auto mb-3 opacity-60" aria-hidden="true" />
                <p className="text-sm">No notifications right now. Check back later.</p>
              </div>
            )}

            {!isLoading &&
              !isError &&
              sortedNotifications.map((noti) => {
                const isSelected = noti.id === currentNotificationId;
                return (
                  <button
                    key={noti.id}
                    type="button"
                    onClick={() => handleOpenNotification(noti.id)}
                    aria-current={isSelected ? "true" : undefined}
                    className={`w-full text-left flex items-start gap-3.5 px-4 py-3.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring ${
                      isSelected
                        ? "bg-primary/10"
                        : noti.opened
                          ? "hover:bg-accent"
                          : "bg-card hover:bg-accent"
                    }`}
                  >
                    <div className="shrink-0 pt-0.5">
                      <NotificationIcon type={noti.type} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex justify-between items-center gap-2 mb-1">
                        <p className={`text-sm truncate ${!noti.opened ? "font-semibold text-foreground" : "font-medium text-muted-foreground"}`}>
                          {noti.title}
                        </p>
                        {!noti.opened && (
                          <span className="w-2 h-2 bg-primary rounded-full shrink-0" aria-label="Unread" />
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground">{dayjs(noti.created_at).fromNow()}</p>
                    </div>
                  </button>
                );
              })}
          </div>
        </aside>

        <section
          aria-label="Notification detail"
          className={`w-full lg:flex-1 overflow-y-auto ${!currentNotificationId ? "hidden lg:flex lg:items-center lg:justify-center" : "block"}`}
        >
          <div className="p-4 sm:p-6 w-full">
            {currentNotificationId && (
              <button
                type="button"
                onClick={() => setCurrentNotificationId(null)}
                className="lg:hidden inline-flex items-center gap-2 min-h-[44px] text-sm text-primary hover:text-primary/80 mb-3 font-semibold transition"
              >
                <ArrowLeft className="w-4 h-4" aria-hidden="true" /> Back to Inbox
              </button>
            )}

            {selectedNotification ? (
              <div className="space-y-5">
                <div className="border-b border-border pb-4">
                  <h2 className="text-xl sm:text-2xl font-bold text-foreground">
                    {selectedNotification.title}
                  </h2>
                  <p className="text-xs sm:text-sm text-muted-foreground mt-1.5">
                    {dayjs(selectedNotification.created_at).format("MMMM D, YYYY h:mm A")}
                  </p>
                </div>
                <div
                  className="prose prose-sm sm:prose-base max-w-none leading-relaxed text-foreground [&_a]:text-primary [&_a]:underline [&_a]:font-medium"
                  dangerouslySetInnerHTML={{
                    __html: sanitizeNotificationHtml(selectedNotification.message),
                  }}
                />
                {(() => {
                  const actions = parseNotificationActions(selectedNotification.link);
                  if (actions.length === 0) return null;
                  return (
                    <div className="flex flex-wrap gap-2.5 pt-1">
                      {actions.map((act) => {
                        if (act.kind === "dismiss") {
                          return (
                            <button
                              key={act.id}
                              type="button"
                              onClick={() => {
                                if (!selectedNotification.opened) {
                                  openMutation.mutate(selectedNotification.id);
                                }
                              }}
                              disabled={selectedNotification.opened || openMutation.isPending}
                              className="min-h-[44px] w-full sm:w-auto px-5 py-2 border border-border bg-card text-foreground text-sm font-semibold rounded-lg hover:bg-accent transition-colors disabled:opacity-50"
                            >
                              {selectedNotification.opened ? "Read" : act.label}
                            </button>
                          );
                        }
                        if (act.external && act.href) {
                          return (
                            <a
                              key={act.id}
                              href={act.href}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex min-h-[44px] w-full sm:w-auto items-center justify-center px-5 py-2 bg-primary text-primary-foreground text-sm font-semibold rounded-lg hover:bg-primary/90 transition-colors"
                            >
                              {act.label}
                            </a>
                          );
                        }
                        if (act.href) {
                          return (
                            <button
                              key={act.id}
                              type="button"
                              onClick={() => router.push(act.href!)}
                              className="min-h-[44px] w-full sm:w-auto px-5 py-2 bg-primary text-primary-foreground text-sm font-semibold rounded-lg hover:bg-primary/90 transition-colors"
                            >
                              {act.label}
                            </button>
                          );
                        }
                        return null;
                      })}
                    </div>
                  );
                })()}
              </div>
            ) : (
              <div className="py-12 text-center text-sm text-muted-foreground">
                Select a notification to read its message.
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}

export default Notifications;
