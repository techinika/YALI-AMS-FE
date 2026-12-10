"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import dayjs from "dayjs";
import relativeTime from "dayjs/plugin/relativeTime";
import { Building2, History, RefreshCw, UserCog } from "lucide-react";
import { listProfileActivity } from "@/lib/data/activity";
import {
  filterProfileActivityEvents,
  formatProfileActivityEvent,
  type ProfileActivityFilter,
} from "@/lib/utils/activity-timeline";

dayjs.extend(relativeTime);

interface ProfileActivityTimelineProps {
  userId: string;
  isSelf: boolean;
}

const FILTER_OPTIONS: Array<{ id: ProfileActivityFilter; label: string }> = [
  { id: "all", label: "All" },
  { id: "profile", label: "Profile" },
  { id: "organization", label: "Organizations" },
];

export function ProfileActivityTimeline({ userId, isSelf }: ProfileActivityTimelineProps) {
  const [filter, setFilter] = useState<ProfileActivityFilter>("all");
  const [limit, setLimit] = useState(15);

  const { data, isLoading, isFetching, isError, refetch } = useQuery({
    queryKey: ["profile-activity", userId, limit],
    enabled: Boolean(userId),
    queryFn: () => listProfileActivity({ userId, limit: limit + 1, offset: 0 }),
  });

  const hasMore = (data?.length ?? 0) > limit;
  const visibleEvents = useMemo(() => (data ?? []).slice(0, limit), [data, limit]);

  const filteredItems = useMemo(() => {
    const filtered = filterProfileActivityEvents(visibleEvents, filter);
    return filtered.map((event) => formatProfileActivityEvent(event, isSelf));
  }, [visibleEvents, filter, isSelf]);

  return (
    <section
      aria-labelledby="profile-activity-heading"
      className="rounded-xl border border-border bg-card p-5 sm:p-6"
    >
      <div className="flex flex-col gap-4 border-b border-border pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2
            id="profile-activity-heading"
            className="flex items-center gap-2 text-base font-semibold text-foreground sm:text-lg"
          >
            <History className="h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
            <span>Recent activity</span>
          </h2>
          <p className="mt-1 text-xs text-muted-foreground sm:text-sm">
            {isSelf
              ? "Timeline of your historical profile updates and organization changes."
              : "Timeline of this member's profile updates and organization changes."}
          </p>
        </div>

        <div
          role="group"
          aria-label="Filter recent activity"
          className="inline-flex w-full items-center gap-1 rounded-lg bg-muted p-1 sm:w-auto"
        >
          {FILTER_OPTIONS.map((opt) => {
            const active = filter === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                aria-pressed={active}
                onClick={() => setFilter(opt.id)}
                className={`min-h-[36px] flex-1 whitespace-nowrap shrink-0 rounded-md px-3 py-1.5 text-xs font-medium transition-colors sm:flex-initial ${
                  active
                    ? "bg-card text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="mt-5">
        {isLoading ? (
          <ol className="space-y-4" aria-label="Loading recent activity">
            {Array.from({ length: 3 }).map((_, idx) => (
              <li key={idx} className="flex items-start gap-3.5 animate-pulse">
                <div className="h-8 w-8 shrink-0 rounded-full bg-muted" />
                <div className="flex-1 space-y-2 pt-0.5">
                  <div className="h-4 w-44 rounded bg-muted" />
                  <div className="h-3.5 w-72 max-w-full rounded bg-muted" />
                  <div className="h-3 w-36 rounded bg-muted" />
                </div>
              </li>
            ))}
          </ol>
        ) : isError ? (
          <div className="flex flex-col items-start justify-between gap-3 rounded-lg border border-red-200 bg-red-50 p-4 sm:flex-row sm:items-center">
            <p className="text-sm text-red-700">
              Could not load your recent activity right now.
            </p>
            <button
              type="button"
              onClick={() => refetch()}
              className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 transition hover:bg-red-100"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Retry
            </button>
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border bg-muted/20 px-5 py-8 text-center">
            <p className="text-sm font-medium text-foreground">
              {filter === "all"
                ? "No historical updates recorded yet."
                : `No ${filter === "organization" ? "organization changes" : "profile updates"} recorded yet.`}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {filter === "all"
                ? "Changes saved to personal details or linked organizations will appear here."
                : "Try switching filters or save an update above to see new entries here."}
            </p>
            {filter !== "all" && (
              <button
                type="button"
                onClick={() => setFilter("all")}
                className="mt-3 inline-flex min-h-[36px] items-center justify-center rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-semibold text-foreground transition hover:bg-accent"
              >
                Show all activity
              </button>
            )}
          </div>
        ) : (
          <>
            <ol className="relative space-y-5 before:absolute before:bottom-3 before:left-4 before:top-3 before:w-px before:bg-border">
              {filteredItems.map((item) => {
                const Icon = item.category === "organization" ? Building2 : UserCog;
                const exactTimestamp = dayjs(item.occurredAt).format("MMM D, YYYY [at] h:mm A");
                const relativeTimestamp = dayjs(item.occurredAt).fromNow();

                return (
                  <li key={item.id} className="relative flex items-start gap-3.5 pl-0">
                    <span className="relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-border bg-card text-primary">
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </span>

                    <div className="min-w-0 flex-1 pt-0.5">
                      <div className="flex flex-col gap-0.5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
                        <h3 className="text-sm font-semibold text-foreground">{item.title}</h3>
                        <time
                          dateTime={item.occurredAt}
                          title={exactTimestamp}
                          className="shrink-0 text-xs text-muted-foreground tabular-nums"
                        >
                          {relativeTimestamp}
                        </time>
                      </div>

                      <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground sm:text-sm">
                        {item.description}
                      </p>

                      <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                        {item.metaParts.map((part, partIdx) => (
                          <span key={`${item.id}-meta-${partIdx}`} className="inline-flex items-center gap-2">
                            {partIdx > 0 && <span aria-hidden="true">·</span>}
                            <span>{part}</span>
                          </span>
                        ))}
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">{exactTimestamp}</span>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ol>

            {hasMore && (
              <div className="mt-5 flex justify-center border-t border-border pt-4">
                <button
                  type="button"
                  onClick={() => setLimit((prev) => prev + 15)}
                  disabled={isFetching}
                  className="inline-flex min-h-[40px] items-center justify-center rounded-lg border border-border bg-card px-4 py-2 text-xs font-semibold text-foreground transition hover:bg-accent disabled:opacity-60"
                >
                  {isFetching ? "Loading more..." : "Load older activity"}
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}
