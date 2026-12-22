"use client";

import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";
import relativeTime from "dayjs/plugin/relativeTime";
import { BellRing, RefreshCw, Search, Send, Users } from "lucide-react";
import { Button } from "../ui/Button";
import { toastError, toastSuccess, toastWarning } from "@/lib/toast";
import { formatMissingFieldLabels } from "@/lib/utils/data-health";
import { listCohortsAdmin } from "@/lib/data/reference-admin";
import {
  getProfileDataHealth,
  listCohortDistribution,
  listIncompleteMembers,
  listSectorDistribution,
  listTrackDistribution,
  sendProfileNudges,
  dailyAiUsage,
} from "@/lib/data/campaigns-health";

dayjs.extend(relativeTime);

type MissingFilter = "" | "bio" | "organization" | "location" | "track";

function pct(part: number, total: number): number {
  if (total <= 0) return 0;
  return Math.round((part / total) * 100);
}

export default function DataHealthDashboard() {
  const qc = useQueryClient();
  const [missingField, setMissingField] = useState<MissingFilter>("");
  const usage = useQuery({ queryKey: ["admin", "ai-usage"], queryFn: dailyAiUsage, refetchInterval: 60000 });
  const [cohortId, setCohortId] = useState<string>("");
  const [search, setSearch] = useState("");
  const [showAllSectors, setShowAllSectors] = useState(false);

  const {
    data: health,
    isLoading: healthLoading,
    isError: healthError,
    refetch: refetchHealth,
  } = useQuery({
    queryKey: ["admin", "data-health", "summary"],
    queryFn: getProfileDataHealth,
  });

  const { data: cohortsDist = [], isLoading: cohortsLoading } = useQuery({
    queryKey: ["admin", "data-health", "cohorts"],
    queryFn: listCohortDistribution,
  });

  const { data: tracksDist = [], isLoading: tracksLoading } = useQuery({
    queryKey: ["admin", "data-health", "tracks"],
    queryFn: listTrackDistribution,
  });

  const { data: sectorsDist = [], isLoading: sectorsLoading } = useQuery({
    queryKey: ["admin", "data-health", "sectors"],
    queryFn: listSectorDistribution,
  });

  const { data: cohortOptions = [] } = useQuery({
    queryKey: ["admin", "cohorts"],
    queryFn: async () => (await listCohortsAdmin()).data ?? [],
  });

  const {
    data: incompleteMembers = [],
    isLoading: incompleteLoading,
    isError: incompleteError,
    refetch: refetchIncomplete,
  } = useQuery({
    queryKey: ["admin", "data-health", "incomplete", missingField, cohortId, search],
    queryFn: () =>
      listIncompleteMembers({
        missingField: missingField || null,
        cohortId: cohortId ? Number(cohortId) : null,
        search: search || null,
        limit: 120,
      }),
  });

  const nudgeMutation = useMutation({
    mutationFn: (input: { userIds?: string[]; force?: boolean }) =>
      sendProfileNudges({
        userIds: input.userIds,
        missingField: input.userIds ? null : missingField || null,
        cohortId: input.userIds ? null : cohortId ? Number(cohortId) : null,
        search: input.userIds ? null : search || null,
        force: input.force,
      }),
    onSuccess: async (res) => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["admin", "data-health", "incomplete"] }),
        qc.invalidateQueries({ queryKey: ["admin", "email-queue"] }),
        qc.invalidateQueries({ queryKey: ["dashboard", "stats"] }),
      ]);
      if (res.nudged === 0 && res.skippedRecentlyNudged > 0) {
        toastWarning(
          `Skipped ${res.skippedRecentlyNudged} member(s) already nudged in the last 24 hours.`
        );
        return;
      }
      const details = [
        `${res.nudged} member(s) nudged`,
        res.emailsQueued > 0 ? `${res.emailsQueued} reminder email(s) queued` : null,
        res.emailsSkippedOptOut > 0 ? `${res.emailsSkippedOptOut} opted out` : null,
        res.skippedRecentlyNudged > 0
          ? `${res.skippedRecentlyNudged} skipped (nudged <24h)`
          : null,
      ]
        .filter(Boolean)
        .join(" · ");
      toastSuccess(details);
    },
    onError: (err: Error) => {
      toastError(err.message || "Could not send profile nudges.");
    },
  });

  const totalMembers = health?.total_members ?? 0;
  const fullyCompletePct = pct(health?.fully_complete_count ?? 0, totalMembers);

  const pillars = useMemo(
    () => [
      {
        id: "bio" as const,
        label: "Biography",
        count: health?.with_bio_count ?? 0,
        rate: pct(health?.with_bio_count ?? 0, totalMembers),
      },
      {
        id: "organization" as const,
        label: "Organization",
        count: health?.with_organization_count ?? 0,
        rate: pct(health?.with_organization_count ?? 0, totalMembers),
      },
      {
        id: "location" as const,
        label: "Location",
        count: health?.with_location_count ?? 0,
        rate: pct(health?.with_location_count ?? 0, totalMembers),
      },
      {
        id: "track" as const,
        label: "Leadership Track",
        count: health?.with_track_count ?? 0,
        rate: pct(health?.with_track_count ?? 0, totalMembers),
      },
    ],
    [health, totalMembers]
  );

  const maxCohortCount = Math.max(1, ...cohortsDist.map((c) => c.member_count));
  const maxSectorCount = Math.max(1, ...sectorsDist.map((s) => s.member_count));
  const visibleSectors = showAllSectors ? sectorsDist : sectorsDist.slice(0, 10);

  return (
    <div className="space-y-6">
      <section className="space-y-2 rounded-xl border border-border bg-card p-5 text-sm" aria-label="AI usage">
        <h3 className="font-semibold">AI usage today (UTC)</h3>
        {usage.isError ? <p>Usage temporarily unavailable.</p> : usage.isLoading ? <p>Loading usage…</p> : !usage.data?.length ? <p>No provider calls recorded.</p> : usage.data.map(row => (
          <p key={`${row.provider}/${row.model}/${row.kind}`} className="flex flex-wrap justify-between gap-2 text-xs text-muted-foreground">
            <span>{row.provider} · {row.model} · {row.kind}</span>
            <span>{row.calls} requests · {row.input_tokens} input / {row.output_tokens} output tokens reported</span>
          </p>
        ))}
      </section>
      {/* Completeness Overview */}
      <section aria-label="Profile completeness overview" className="space-y-4">
        {healthError ? (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 p-4">
            <p className="text-sm text-red-700">Could not load profile completeness metrics.</p>
            <button
              type="button"
              onClick={() => refetchHealth()}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 text-xs font-semibold text-red-700 hover:bg-red-100"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" /> Retry
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-6 gap-4">
            <div className="xl:col-span-2 rounded-xl border border-border bg-card p-5 space-y-2">
              <p className="text-xs font-medium text-muted-foreground">
                Overall profile completeness
              </p>
              {healthLoading ? (
                <div className="h-9 w-28 animate-pulse rounded bg-muted" />
              ) : (
                <>
                  <div className="flex items-baseline gap-2.5">
                    <span className="text-3xl font-bold tracking-tight text-foreground tabular-nums">
                      {Number(health?.avg_completeness_pct ?? 0).toFixed(0)}%
                    </span>
                    <span className="text-xs text-muted-foreground tabular-nums">
                      avg across {totalMembers.toLocaleString()} alumni
                    </span>
                  </div>
                  <p className="text-xs text-foreground tabular-nums">
                    <span className="font-semibold text-primary">
                      {(health?.fully_complete_count ?? 0).toLocaleString()} ({fullyCompletePct}%)
                    </span>{" "}
                    have all 4 pillars filled
                  </p>
                  <p className="text-[11px] text-muted-foreground tabular-nums pt-1 border-t border-border">
                    Reminders opt-in: {(health?.email_reminders_opted_in ?? 0).toLocaleString()} ·
                    Announcements opt-in: {(health?.email_announcements_opted_in ?? 0).toLocaleString()}
                  </p>
                </>
              )}
            </div>

            {pillars.map((pillar) => {
              const selected = missingField === pillar.id;
              return (
                <button
                  key={pillar.id}
                  type="button"
                  onClick={() => setMissingField(selected ? "" : pillar.id)}
                  className={`rounded-xl border p-5 text-left transition ${
                    selected
                      ? "border-primary bg-primary/5"
                      : "border-border bg-card hover:border-primary/40"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-muted-foreground">
                      {pillar.label}
                    </span>
                    <span className="text-[11px] font-semibold text-primary">
                      {selected ? "Filtered" : "Filter missing"}
                    </span>
                  </div>
                  {healthLoading ? (
                    <div className="mt-2 h-7 w-16 animate-pulse rounded bg-muted" />
                  ) : (
                    <>
                      <p className="mt-1.5 text-2xl font-bold text-foreground tabular-nums">
                        {pillar.rate}%
                      </p>
                      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-muted">
                        <div
                          className="h-full rounded-full bg-primary transition-[width] duration-300"
                          style={{ width: `${pillar.rate}%` }}
                        />
                      </div>
                      <p className="mt-1.5 text-[11px] text-muted-foreground tabular-nums">
                        {pillar.count.toLocaleString()} / {totalMembers.toLocaleString()} filled
                      </p>
                    </>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Distribution Views: Cohorts, Tracks & Working Sectors */}
      <section aria-label="Alumni distribution views" className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <div className="xl:col-span-5 rounded-xl border border-border bg-card p-5 space-y-4">
          <div className="flex items-center justify-between gap-2 border-b border-border pb-3">
            <div>
              <h3 className="text-sm font-semibold text-foreground">Cohort distribution</h3>
              <p className="text-xs text-muted-foreground">
                Click a cohort to inspect incomplete profiles
              </p>
            </div>
            <span className="text-xs text-muted-foreground tabular-nums">
              {cohortsDist.length} groups
            </span>
          </div>

          {cohortsLoading ? (
            <div className="space-y-2.5">
              {Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="h-8 animate-pulse rounded bg-muted" />
              ))}
            </div>
          ) : cohortsDist.length === 0 ? (
            <p className="text-sm text-muted-foreground">No cohort data available.</p>
          ) : (
            <ul className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
              {cohortsDist.map((row) => {
                const isSelected = row.cohort_id !== null && String(row.cohort_id) === cohortId;
                const completeRate = pct(row.complete_count, row.member_count);
                return (
                  <li key={row.cohort_name}>
                    <button
                      type="button"
                      disabled={row.cohort_id === null}
                      onClick={() => {
                        if (row.cohort_id === null) return;
                        setCohortId(isSelected ? "" : String(row.cohort_id));
                      }}
                      className={`w-full rounded-lg px-2.5 py-2 text-left transition ${
                        isSelected
                          ? "bg-primary/10"
                          : row.cohort_id !== null
                            ? "hover:bg-muted/50"
                            : "cursor-default"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-medium text-foreground truncate">{row.cohort_name}</span>
                        <span className="text-muted-foreground tabular-nums shrink-0">
                          {row.member_count.toLocaleString()} alumni · {completeRate}% complete
                        </span>
                      </div>
                      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-muted">
                        <div
                          className="h-full rounded-full bg-primary/80"
                          style={{
                            width: `${Math.max(4, Math.round((row.member_count / maxCohortCount) * 100))}%`,
                          }}
                        />
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          {/* Track breakdown */}
          <div className="border-t border-border pt-4 space-y-2.5">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Leadership track breakdown
            </p>
            {tracksLoading ? (
              <div className="h-16 animate-pulse rounded bg-muted" />
            ) : (
              <ul className="space-y-1.5 text-xs">
                {tracksDist.map((t) => (
                  <li key={t.track_name} className="flex items-center justify-between gap-2">
                    <span className="text-foreground truncate">{t.track_name}</span>
                    <span className="text-muted-foreground tabular-nums shrink-0">
                      {t.member_count.toLocaleString()} ({pct(t.member_count, totalMembers)}%) ·{" "}
                      {pct(t.complete_count, t.member_count)}% complete
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <div className="xl:col-span-7 rounded-xl border border-border bg-card p-5 space-y-4">
          <div className="flex items-center justify-between gap-2 border-b border-border pb-3">
            <div>
              <h3 className="text-sm font-semibold text-foreground">Working sector distribution</h3>
              <p className="text-xs text-muted-foreground">
                Alumni represented across linked organization &amp; personal working sectors
              </p>
            </div>
            {sectorsDist.length > 10 && (
              <button
                type="button"
                onClick={() => setShowAllSectors((prev) => !prev)}
                className="text-xs font-semibold text-primary hover:underline whitespace-nowrap"
              >
                {showAllSectors ? "Show top 10" : `Show all (${sectorsDist.length})`}
              </button>
            )}
          </div>

          {sectorsLoading ? (
            <div className="space-y-2.5">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="h-7 animate-pulse rounded bg-muted" />
              ))}
            </div>
          ) : sectorsDist.length === 0 ? (
            <p className="text-sm text-muted-foreground">No working sectors configured.</p>
          ) : (
            <ul className="space-y-2.5 max-h-96 overflow-y-auto pr-1">
              {visibleSectors.map((sector) => (
                <li key={sector.sector_id} className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-foreground truncate">{sector.sector_name}</span>
                    <span className="text-muted-foreground tabular-nums shrink-0">
                      {sector.member_count.toLocaleString()} alumni
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full rounded-full bg-emerald-600/80"
                      style={{
                        width:
                          sector.member_count === 0
                            ? "0%"
                            : `${Math.max(4, Math.round((sector.member_count / maxSectorCount) * 100))}%`,
                      }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      {/* Incomplete Alumni & One-Click Targeted Nudges */}
      <section
        aria-label="Incomplete profiles and targeted nudges"
        className="rounded-xl border border-border bg-card overflow-hidden"
      >
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 border-b border-border p-5">
          <div>
            <h3 className="text-base font-semibold text-foreground flex items-center gap-2">
              <Users className="h-4 w-4 text-primary" aria-hidden="true" />
              Incomplete profiles &amp; targeted nudges
              <span className="text-xs font-medium text-muted-foreground tabular-nums">
                ({incompleteMembers.length})
              </span>
            </h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              Send a one-click personalized reminder naming each member&apos;s missing fields. Members nudged in the last 24h are skipped automatically during bulk runs.
            </p>
          </div>
          <Button
            size="md"
            icon={BellRing}
            disabled={nudgeMutation.isPending || incompleteMembers.length === 0}
            onClick={() => nudgeMutation.mutate({})}
          >
            {nudgeMutation.isPending
              ? "Sending nudges..."
              : `Nudge all shown (${incompleteMembers.length})`}
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-3 border-b border-border bg-muted/20 px-5 py-3">
          <div className="relative flex-1 min-w-[200px]">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter incomplete alumni by name or email..."
              className="w-full min-h-[38px] rounded-lg border border-input bg-background pl-9 pr-3 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </div>

          <select
            aria-label="Filter by missing field"
            value={missingField}
            onChange={(e) => setMissingField(e.target.value as MissingFilter)}
            className="min-h-[38px] rounded-lg border border-input bg-background px-3 text-xs text-foreground"
          >
            <option value="">Any missing field</option>
            <option value="bio">Missing biography</option>
            <option value="organization">Missing organization</option>
            <option value="location">Missing location</option>
            <option value="track">Missing leadership track</option>
          </select>

          <select
            aria-label="Filter by cohort"
            value={cohortId}
            onChange={(e) => setCohortId(e.target.value)}
            className="min-h-[38px] rounded-lg border border-input bg-background px-3 text-xs text-foreground"
          >
            <option value="">All cohorts</option>
            {(cohortOptions as Array<{ id: number; name: string | null }>).map((c) => (
              <option key={c.id} value={String(c.id)}>
                {c.name || `Cohort ${c.id}`}
              </option>
            ))}
          </select>
        </div>

        {incompleteLoading ? (
          <div className="p-5 space-y-2.5">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="h-12 animate-pulse rounded-lg bg-muted" />
            ))}
          </div>
        ) : incompleteError ? (
          <div className="p-6 text-center space-y-2">
            <p className="text-sm text-red-600">Could not load incomplete alumni list.</p>
            <button
              type="button"
              onClick={() => refetchIncomplete()}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-border bg-background px-3 text-xs font-semibold text-foreground"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" /> Retry
            </button>
          </div>
        ) : incompleteMembers.length === 0 ? (
          <div className="p-10 text-center text-sm text-muted-foreground">
            All alumni matching this filter have complete profiles.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-muted/40 text-muted-foreground border-b border-border">
                <tr>
                  <th className="px-4 py-3 font-semibold">Alumni</th>
                  <th className="px-4 py-3 font-semibold">Cohort &amp; Track</th>
                  <th className="px-4 py-3 font-semibold">Score</th>
                  <th className="px-4 py-3 font-semibold">Missing fields</th>
                  <th className="px-4 py-3 font-semibold">Email &amp; last nudge</th>
                  <th className="px-4 py-3 font-semibold text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {incompleteMembers.map((m) => {
                  const missingLabels = formatMissingFieldLabels(m);
                  return (
                    <tr key={m.id} className="hover:bg-muted/20">
                      <td className="px-4 py-3">
                        <p className="font-semibold text-foreground">
                          {[m.first_name, m.last_name].filter(Boolean).join(" ") || "Unnamed"}
                        </p>
                        <p className="text-[11px] text-muted-foreground">{m.email}</p>
                      </td>
                      <td className="px-4 py-3 text-muted-foreground">
                        {[m.cohort_name, m.track_name].filter(Boolean).join(" · ") || "Not assigned"}
                      </td>
                      <td className="px-4 py-3 font-semibold text-foreground tabular-nums">
                        {m.completeness_pct}%
                      </td>
                      <td className="px-4 py-3 text-amber-800 font-medium">
                        {missingLabels.join(" · ")}
                      </td>
                      <td className="px-4 py-3 text-muted-foreground">
                        <p>{m.email_reminders_enabled ? "Reminders on" : "Opted out"}</p>
                        <p className="text-[11px] tabular-nums">
                          {m.last_nudged_at
                            ? `Nudged ${dayjs(m.last_nudged_at).fromNow()}`
                            : "Never nudged"}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          disabled={nudgeMutation.isPending}
                          onClick={() => nudgeMutation.mutate({ userIds: [m.id], force: true })}
                          className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-accent disabled:opacity-50"
                        >
                          <Send className="h-3 w-3" aria-hidden="true" />
                          Nudge
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
