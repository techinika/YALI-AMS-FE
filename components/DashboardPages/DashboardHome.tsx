"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Activity, User, MessageSquare, Clock, Bell, BarChart3, RefreshCw, Trophy, Megaphone } from "lucide-react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { getDashboardStats } from "@/lib/data/stats";
import { listActivityTrend, listTopMembers } from "@/lib/data/activity";
import { getProfileDataHealth } from "@/lib/data/campaigns-health";
import { useCurrentUser } from "@/lib/data/use-current-user";
import { RecentEventsCard } from "../parts/RecentEvents";
import { PageHeader } from "../parts/PageHeader";

type Tone = "brand" | "amber" | "green" | "rose";

interface StatCardProps {
  title: string;
  value: number;
  icon: React.ReactNode;
  href: string;
  tone: Tone;
  loading?: boolean;
}

const tones: Record<Tone, { iconBg: string; icon: string }> = {
  brand: { iconBg: "bg-primary/10", icon: "text-primary" },
  amber: { iconBg: "bg-amber-100", icon: "text-amber-700" },
  green: { iconBg: "bg-emerald-100", icon: "text-emerald-700" },
  rose: { iconBg: "bg-rose-100", icon: "text-rose-700" },
};

const StatCard: React.FC<StatCardProps> = React.memo(({ title, value, icon, href, tone, loading }) => {
  const t = tones[tone];
  return (
    <Link
      href={href}
      className="group block rounded-xl border border-border bg-card p-5 sm:p-6 transition-colors hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
    >
      <div className="flex items-start gap-4">
        <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-lg ${t.iconBg} ${t.icon}`}>
          {icon}
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-muted-foreground">{title}</p>
          {loading ? (
            <div className="mt-2 h-8 w-20 animate-pulse rounded bg-muted" aria-hidden="true" />
          ) : (
            <p className="mt-1 text-2xl font-bold tracking-tight text-foreground sm:text-3xl tabular-nums">
              {value.toLocaleString()}
            </p>
          )}
        </div>
      </div>
    </Link>
  );
});
StatCard.displayName = "StatCard";

const ActivityTrendCard = ({
  points,
  loading,
  isError,
  onRetry,
}: {
  points?: { date: string; count: number }[];
  loading?: boolean;
  isError?: boolean;
  onRetry?: () => void;
}) => {
  const max = Math.max(1, ...(points ?? []).map((point) => point.count));
  return (
    <div className="flex min-h-[18rem] flex-col rounded-xl border border-border bg-card p-5 sm:p-6">
      <h2 className="mb-4 flex items-center text-base sm:text-lg font-semibold text-foreground">
        <BarChart3 className="mr-2 h-5 w-5 text-primary" aria-hidden="true" />
        7-day activity trend
      </h2>
      {loading ? (
        <div className="flex flex-1 items-end gap-2">
          {Array.from({ length: 7 }).map((_, i) => (
            <div key={i} className="h-40 flex-1 animate-pulse rounded-t bg-muted" />
          ))}
        </div>
      ) : isError ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 rounded-xl border border-red-200 bg-red-50 p-6 text-center">
          <p className="text-sm text-red-700">Could not load activity trend right now.</p>
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Retry
            </button>
          )}
        </div>
      ) : (points?.length ?? 0) > 0 ? (
        <ul className="flex flex-1 items-end gap-2" aria-label="Messages per day">
          {points?.map((point) => (
            <li key={point.date} className="flex flex-1 flex-col items-center gap-1.5 min-w-0">
              <span className="text-[11px] font-medium text-muted-foreground tabular-nums">
                {point.count}
              </span>
              <div className="flex h-36 w-full items-end" title={`${point.count} messages on ${point.date}`}>
                <div
                  className="w-full rounded-t bg-primary/75 transition-[height] duration-300"
                  style={{ height: `${Math.max(4, Math.round((point.count / max) * 100))}%` }}
                />
              </div>
              <span className="text-[11px] text-muted-foreground tabular-nums truncate max-w-full">
                {point.date.slice(5)}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <div className="flex flex-1 items-center justify-center rounded-xl border border-dashed border-border bg-muted/30 p-6 text-center">
          <p className="text-sm text-muted-foreground">No messages yet.</p>
        </div>
      )}
    </div>
  );
};

const MemberAvatar = ({
  avatarPath,
  firstName,
  lastName,
}: {
  avatarPath: string | null;
  firstName: string;
  lastName: string;
}) => {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [avatarPath]);

  if (avatarPath && !imgFailed) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={avatarPath}
        alt=""
        onError={() => setImgFailed(true)}
        className="h-9 w-9 rounded-full object-cover shrink-0"
      />
    );
  }

  return (
    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
      {`${firstName.charAt(0)}${lastName.charAt(0)}`.toUpperCase() || "?"}
    </span>
  );
};

const TopMembersCard = ({
  members,
  loading,
  isError,
  onRetry,
}: {
  members?: { id: string; firstName: string; lastName: string; avatarPath: string | null; messageCount: number }[];
  loading?: boolean;
  isError?: boolean;
  onRetry?: () => void;
}) => {
  return (
    <section aria-label="Top members" className="rounded-xl border border-border bg-card p-5 sm:p-6">
      <h2 className="mb-4 flex items-center text-base sm:text-lg font-semibold text-foreground">
        <Trophy className="mr-2 h-5 w-5 text-amber-600" aria-hidden="true" />
        Top active members
      </h2>
      {loading ? (
        <ul className="space-y-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <li key={i} className="h-10 animate-pulse rounded-lg bg-muted" />
          ))}
        </ul>
      ) : isError ? (
        <div className="flex flex-col items-start justify-between gap-3 rounded-xl border border-red-200 bg-red-50 p-4 sm:flex-row sm:items-center">
          <p className="text-sm text-red-700">Could not load top active members right now.</p>
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Retry
            </button>
          )}
        </div>
      ) : (members?.length ?? 0) > 0 ? (
        <ol className="space-y-3">
          {members?.map((member, index) => (
            <li key={member.id} className="flex items-center gap-3">
              <span className="w-5 text-sm font-semibold text-muted-foreground tabular-nums">{index + 1}</span>
              <MemberAvatar
                avatarPath={member.avatarPath}
                firstName={member.firstName}
                lastName={member.lastName}
              />
              <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">
                {[member.firstName, member.lastName].filter(Boolean).join(" ")}
              </span>
              <span className="text-xs text-muted-foreground tabular-nums shrink-0">
                {member.messageCount.toLocaleString()} messages
              </span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-sm text-muted-foreground">No activity yet.</p>
      )}
    </section>
  );
};

const AdminDataHealthCard = ({ enabled }: { enabled: boolean }) => {
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["admin", "data-health", "summary"],
    queryFn: getProfileDataHealth,
    enabled,
  });

  if (!enabled) return null;

  const total = data?.total_members ?? 0;
  const pct = (n: number) => (total > 0 ? Math.round((n / total) * 100) : 0);
  const pillars = [
    { label: "Bio", rate: pct(data?.with_bio_count ?? 0), count: data?.with_bio_count ?? 0 },
    { label: "Organization", rate: pct(data?.with_organization_count ?? 0), count: data?.with_organization_count ?? 0 },
    { label: "Location", rate: pct(data?.with_location_count ?? 0), count: data?.with_location_count ?? 0 },
    { label: "Track", rate: pct(data?.with_track_count ?? 0), count: data?.with_track_count ?? 0 },
  ];

  return (
    <section
      aria-label="Profile completeness and outreach"
      className="rounded-xl border border-border bg-card p-5 sm:p-6 space-y-4"
    >
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="flex items-center text-base sm:text-lg font-semibold text-foreground">
            <Activity className="mr-2 h-5 w-5 text-primary" aria-hidden="true" />
            Alumni profile completeness &amp; outreach
          </h2>
          <p className="text-xs text-muted-foreground mt-0.5 tabular-nums">
            {isLoading
              ? "Loading completeness metrics..."
              : `${Number(data?.avg_completeness_pct ?? 0).toFixed(0)}% average completeness · ${(data?.fully_complete_count ?? 0).toLocaleString()} / ${total.toLocaleString()} alumni have all 4 pillars`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/dashboard/data?tab=campaigns"
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-border bg-background px-3.5 py-1.5 text-xs font-semibold text-foreground hover:bg-accent whitespace-nowrap"
          >
            <Megaphone className="h-3.5 w-3.5" aria-hidden="true" />
            Broadcast announcement
          </Link>
          <Link
            href="/dashboard/data?tab=health"
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-foreground hover:bg-primary/90 whitespace-nowrap"
          >
            Open Data Health &amp; Nudges
          </Link>
        </div>
      </div>

      {isError ? (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 p-3">
          <p className="text-xs text-red-700">Could not load profile completeness metrics.</p>
          <button
            type="button"
            onClick={() => refetch()}
            className="text-xs font-semibold text-red-700 underline"
          >
            Retry
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 border-t border-border pt-4">
          {pillars.map((p) => (
            <div key={p.label} className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-foreground">{p.label}</span>
                <span className="font-semibold text-foreground tabular-nums">{p.rate}%</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full bg-primary transition-[width] duration-300"
                  style={{ width: `${isLoading ? 0 : p.rate}%` }}
                />
              </div>
              <p className="text-[11px] text-muted-foreground tabular-nums">
                {isLoading ? "…" : `${p.count.toLocaleString()} / ${total.toLocaleString()}`}
              </p>
            </div>
          ))}
        </div>
      )}
    </section>
  );
};

export default function DashboardHome() {
  const { role } = useCurrentUser();
  const {
    data: stats,
    isLoading,
    isError: statsError,
    refetch: refetchStats,
  } = useQuery({
    queryKey: ["dashboard", "stats"],
    queryFn: getDashboardStats,
  });
  const {
    data: trend,
    isLoading: trendLoading,
    isError: trendError,
    refetch: refetchTrend,
  } = useQuery({
    queryKey: ["dashboard", "trend"],
    queryFn: () => listActivityTrend(7),
  });
  const {
    data: topMembers,
    isLoading: topMembersLoading,
    isError: topMembersError,
    refetch: refetchTopMembers,
  } = useQuery({
    queryKey: ["dashboard", "top-members"],
    queryFn: () => listTopMembers(3),
  });

  const cards = useMemo(
    () => [
      { title: "Total members", value: stats?.users || 0, icon: <User className="h-5 w-5" aria-hidden="true" />, href: "/dashboard/members", tone: "brand" as const },
      { title: "Total messages", value: stats?.messages || 0, icon: <MessageSquare className="h-5 w-5" aria-hidden="true" />, href: "/dashboard/chat", tone: "brand" as const },
      { title: "Unopened notifications", value: stats?.notificationsUnopened || 0, icon: <Clock className="h-5 w-5" aria-hidden="true" />, href: "/dashboard/notifications", tone: "amber" as const },
      { title: "Notifications sent", value: stats?.sentNotifications || 0, icon: <Bell className="h-5 w-5" aria-hidden="true" />, href: "/dashboard/notifications", tone: "green" as const },
    ],
    [stats]
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Dashboard overview"
        description="A quick glance at key community metrics and recent activity."
      />

      <section aria-label="Key metrics">
        {statsError ? (
          <div className="flex flex-col items-start justify-between gap-3 rounded-xl border border-red-200 bg-red-50 p-4 sm:flex-row sm:items-center">
            <p className="text-sm text-red-700">Could not load key community metrics right now.</p>
            <button
              type="button"
              onClick={() => refetchStats()}
              className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Retry
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {cards.map((card) => (
              <StatCard key={card.title} {...card} loading={isLoading} />
            ))}
          </div>
        )}
      </section>

      <AdminDataHealthCard enabled={role === "admin"} />

      <section
        aria-label="Activity and insights"
        className={`grid grid-cols-1 gap-6 ${role === "admin" ? "xl:grid-cols-2" : ""}`}
      >
        {role === "admin" && <RecentEventsCard />}
        <ActivityTrendCard points={trend} loading={trendLoading} isError={trendError} onRetry={() => refetchTrend()} />
      </section>

      <TopMembersCard members={topMembers} loading={topMembersLoading} isError={topMembersError} onRetry={() => refetchTopMembers()} />
    </div>
  );
}
