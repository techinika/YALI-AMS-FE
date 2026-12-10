"use client";

import { useCallback, useMemo } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { Activity, BellRing, Briefcase, Compass, Layers, Megaphone } from "lucide-react";
import Cohorts from "../Data/Cohorts";
import Tracks from "../Data/Tracks";
import WorkingSector from "../Data/WorkingSector";
import NotificationSetup from "../Data/NotificationSetup";
import BroadcastCampaigns from "../Data/BroadcastCampaigns";
import DataHealthDashboard from "../Data/DataHealthDashboard";
import { OnlyAdmin } from "../Other/AccessDashboard";
import { PageHeader } from "../parts/PageHeader";
import {
  listCohortsAdmin,
  listNotificationTemplates,
  listTracksAdmin,
  listWorkingSectorsAdmin,
} from "@/lib/data/reference-admin";
import { getEmailQueueSummary, getProfileDataHealth } from "@/lib/data/campaigns-health";

type TabId = "templates" | "campaigns" | "health" | "cohorts" | "tracks" | "sectors";

const TABS: Array<{
  id: TabId;
  label: string;
  description: string;
  Icon: typeof BellRing;
}> = [
  {
    id: "templates",
    label: "Notification templates",
    description: "Edit automated messages, suggested actions, and email CTAs.",
    Icon: BellRing,
  },
  {
    id: "campaigns",
    label: "Campaigns & email queue",
    description: "Send broadcast announcements and monitor automated email dispatch.",
    Icon: Megaphone,
  },
  {
    id: "health",
    label: "Data health",
    description: "Track profile completeness, cohort/sector reach, and send targeted nudges.",
    Icon: Activity,
  },
  {
    id: "cohorts",
    label: "Cohorts",
    description: "Group members who joined the programme together.",
    Icon: Layers,
  },
  {
    id: "tracks",
    label: "Tracks",
    description: "Classify members by their YALI leadership track.",
    Icon: Compass,
  },
  {
    id: "sectors",
    label: "Working sectors",
    description: "Maintain standard industry sectors for members and organizations.",
    Icon: Briefcase,
  },
];

export default function DataPage() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const activeTab = useMemo<TabId>(() => {
    const raw = searchParams.get("tab")?.toLowerCase();
    if (
      raw === "campaigns" ||
      raw === "health" ||
      raw === "cohorts" ||
      raw === "tracks" ||
      raw === "sectors" ||
      raw === "templates"
    ) {
      return raw;
    }
    return "templates";
  }, [searchParams]);

  const selectTab = useCallback(
    (next: TabId) => {
      const params = new URLSearchParams(searchParams.toString());
      params.set("tab", next);
      router.replace(`${pathname}?${params.toString()}`, { scroll: false });
    },
    [pathname, router, searchParams]
  );

  const { data: templates = [] } = useQuery({
    queryKey: ["admin", "notification_templates"],
    queryFn: async () => (await listNotificationTemplates()).data ?? [],
  });
  const { data: queueSummary } = useQuery({
    queryKey: ["admin", "email-queue", "summary"],
    queryFn: getEmailQueueSummary,
  });
  const { data: healthSummary } = useQuery({
    queryKey: ["admin", "data-health", "summary"],
    queryFn: getProfileDataHealth,
  });
  const { data: cohorts = [] } = useQuery({
    queryKey: ["admin", "cohorts"],
    queryFn: async () => (await listCohortsAdmin()).data ?? [],
  });
  const { data: tracks = [] } = useQuery({
    queryKey: ["admin", "tracks"],
    queryFn: async () => (await listTracksAdmin()).data ?? [],
  });
  const { data: sectors = [] } = useQuery({
    queryKey: ["admin", "working_sectors"],
    queryFn: async () => (await listWorkingSectorsAdmin()).data ?? [],
  });

  const incompleteCount = Math.max(
    0,
    (healthSummary?.total_members ?? 0) - (healthSummary?.fully_complete_count ?? 0)
  );

  const counts: Record<TabId, string | number> = {
    templates: templates.length,
    campaigns: queueSummary?.pending_count ?? 0,
    health: healthSummary ? `${Math.round(healthSummary.avg_completeness_pct)}%` : incompleteCount,
    cohorts: cohorts.length,
    tracks: tracks.length,
    sectors: sectors.length,
  };

  const activeSection = TABS.find((t) => t.id === activeTab) ?? TABS[0];

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft" && e.key !== "Home" && e.key !== "End") {
      return;
    }
    e.preventDefault();
    let nextIndex = index;
    if (e.key === "ArrowRight") nextIndex = (index + 1) % TABS.length;
    if (e.key === "ArrowLeft") nextIndex = (index - 1 + TABS.length) % TABS.length;
    if (e.key === "Home") nextIndex = 0;
    if (e.key === "End") nextIndex = TABS.length - 1;
    const nextTab = TABS[nextIndex];
    selectTab(nextTab.id);
    document.getElementById(`data-tab-${nextTab.id}`)?.focus();
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Data management"
        description="Manage templates, broadcast campaigns, data health, and reference categories."
      />

      <OnlyAdmin>
        <div className="space-y-5">
          <div className="border-b border-border overflow-x-auto">
            <nav
              role="tablist"
              aria-label="Data management sections"
              className="flex gap-1 sm:gap-2 min-w-max"
            >
              {TABS.map((tab, index) => {
                const isActive = tab.id === activeTab;
                const Icon = tab.Icon;
                return (
                  <button
                    key={tab.id}
                    id={`data-tab-${tab.id}`}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    aria-controls={`data-panel-${tab.id}`}
                    tabIndex={isActive ? 0 : -1}
                    onClick={() => selectTab(tab.id)}
                    onKeyDown={(e) => handleTabKeyDown(e, index)}
                    className={`inline-flex min-h-[44px] items-center gap-2 whitespace-nowrap shrink-0 border-b-2 px-3.5 py-2.5 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                      isActive
                        ? "border-primary text-primary"
                        : "border-transparent text-muted-foreground hover:border-border hover:text-foreground"
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{tab.label}</span>
                    <span
                      className={`text-xs font-medium tabular-nums ${
                        isActive ? "text-primary" : "text-muted-foreground"
                      }`}
                    >
                      ({counts[tab.id]})
                    </span>
                  </button>
                );
              })}
            </nav>
          </div>

          <section
            id={`data-panel-${activeSection.id}`}
            role="tabpanel"
            aria-labelledby={`data-tab-${activeSection.id}`}
            className="space-y-4"
          >
            <div>
              <h2 className="text-lg font-semibold text-foreground">{activeSection.label}</h2>
              <p className="text-sm text-muted-foreground">{activeSection.description}</p>
            </div>

            {activeTab === "templates" && <NotificationSetup />}
            {activeTab === "campaigns" && <BroadcastCampaigns />}
            {activeTab === "health" && <DataHealthDashboard />}
            {activeTab === "cohorts" && <Cohorts />}
            {activeTab === "tracks" && <Tracks />}
            {activeTab === "sectors" && <WorkingSector />}
          </section>
        </div>
      </OnlyAdmin>
    </div>
  );
}