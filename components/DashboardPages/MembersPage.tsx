"use client";
import React, { useEffect, useMemo, useState, useCallback, useId } from "react";
import { PageHeader } from "../parts/PageHeader";
import { Download, Edit, Eye, Mail, MessageCircle, RefreshCw, Search, Sparkles, Trash2, UserPlus, X } from "lucide-react";
import { EmptyState } from "../parts/EmptyState";
import { CardSkeleton, TableRowSkeleton } from "../ui/skeleton";
import { FilterDropdown } from "../ui/filter-dropdown";
import { Member, userStatusTypes } from "@/types/user";
import InviteUserModal from "../parts/models/InviteUser";
import ConfirmModal from "../parts/models/confirmModal";
import { toastError, toastSuccess } from "@/lib/toast";
import { USER_STATUSES } from "@/helpers/data";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { listProfiles, profileToMember } from "@/lib/data/profiles";
import { deleteMember, exportMembers, reinviteMember } from "@/lib/data/members-admin";
import { getOrCreateDirectConversation, type ConversationSummary } from "@/lib/data/chat";
import { upsertDirectConversationCache } from "@/lib/utils/chat-title";
import { listCohorts, listCountries, listTracks } from "@/lib/data/reference";
import { parseDirectorySearch } from "@/lib/data/matchmaking";
import { useCurrentUser } from "@/lib/data/use-current-user";

function csvCell(value: unknown) {
  const text = value === null || value === undefined ? "" : String(value);
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
}

function StatusIndicator({ status }: { status?: string }) {
  const isActive = status === userStatusTypes.ACTIVE;
  const isInactive = status === userStatusTypes.INACTIVE;
  const dotColor = isActive
    ? "bg-emerald-500"
    : isInactive
      ? "bg-amber-500"
      : "bg-red-500";
  const textColor = isActive
    ? "text-emerald-700"
    : isInactive
      ? "text-amber-700"
      : "text-red-700";

  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium capitalize ${textColor}`}>
      <span className={`h-2 w-2 rounded-full ${dotColor}`} aria-hidden="true" />
      {status || "unknown"}
    </span>
  );
}

const MemberRow = React.memo(
  ({
    member,
    isAdmin,
    onDelete,
    onView,
    onEdit,
    onMessage,
    onReinvite,
  }: {
    member: Member;
    isAdmin: boolean;
    onDelete: (id: string) => void;
    onView: (id: string) => void;
    onEdit: (id: string) => void;
    onMessage: (id: string) => void;
    onReinvite: (id: string) => void;
  }) => {
    const fullName = `${member?.firstName ?? ""} ${member?.middleName ? `${member.middleName} ` : ""}${member?.lastName ?? ""}`.trim();
    return (
      <tr className="hover:bg-muted/40 transition-colors">
        <td className="px-5 py-3.5 whitespace-nowrap text-sm font-medium text-foreground">
          {fullName}
        </td>
        <td className="px-5 py-3.5 whitespace-nowrap text-sm text-muted-foreground">{member.email}</td>
        <td className="px-5 py-3.5 whitespace-nowrap text-sm text-muted-foreground">{member?.residentCountry?.name ?? "N/A"}</td>
        <td className="px-5 py-3.5 whitespace-nowrap text-sm text-muted-foreground">
          {member?.cohort?.name ?? "N/A"} / {member?.track?.name ?? "N/A"}
        </td>
        {isAdmin && (
          <td className="px-5 py-3.5 whitespace-nowrap">
            <StatusIndicator status={member.status} />
          </td>
        )}
        <td className="px-5 py-3.5 whitespace-nowrap text-right text-sm font-medium">
          <div className="inline-flex items-center gap-1">
            <button
              type="button"
              onClick={() => onView(member.id)}
              aria-label={`View ${fullName}`}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-primary hover:bg-primary/10 transition-colors"
            >
              <Eye className="w-4 h-4" aria-hidden="true" />
            </button>
            {isAdmin && member.status !== userStatusTypes.DELETED && (
              <button
                type="button"
                onClick={() => onEdit(member.id)}
                aria-label={`Edit ${fullName}`}
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-primary hover:bg-primary/10 transition-colors"
              >
                <Edit className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              onClick={() => onMessage(member.id)}
              aria-label={`Message ${fullName}`}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-primary hover:bg-primary/10 transition-colors"
            >
              <MessageCircle className="w-4 h-4" aria-hidden="true" />
            </button>
            {isAdmin && member.status === userStatusTypes.INVITED && (
              <button
                type="button"
                onClick={() => onReinvite(member.id)}
                aria-label={`Re-invite ${fullName}`}
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-primary hover:bg-primary/10 transition-colors"
              >
                <Mail className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
            {isAdmin && (
              <button
                type="button"
                onClick={() => onDelete(member.id)}
                aria-label={`Delete ${fullName}`}
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-red-600 hover:bg-red-50 transition-colors"
              >
                <Trash2 className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
          </div>
        </td>
      </tr>
    );
  }
);
MemberRow.displayName = "MemberRow";

const MembersPage = () => {
  const router = useRouter();
  const qc = useQueryClient();
  const searchInputId = useId();
  const { user, role } = useCurrentUser();
  const isAdmin = role === "admin";
  const [searchTerm, setSearchTerm] = useState("");
  const [debouncedSearchTerm, setDebouncedSearchTerm] = useState("");
  const [filters, setFilters] = useState({ country: "", cohort: "", track: "", status: "" });
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [itemToDelete, setItemToDelete] = useState("");
  const [currentPage, setCurrentPage] = useState(1);
  const MEMBERS_PER_PAGE = 20;

  useEffect(() => {
    if (searchTerm === "") {
      setDebouncedSearchTerm("");
      return;
    }
    const timer = setTimeout(() => setDebouncedSearchTerm(searchTerm), 300);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  const [aiQuery, setAiQuery] = useState("");
  const [aiSummary, setAiSummary] = useState<string | null>(null);

  const { data: countriesRes } = useQuery({ queryKey: ["ref", "countries"], queryFn: async () => (await listCountries()).data ?? [] });
  const { data: cohortsRes } = useQuery({ queryKey: ["ref", "cohorts"], queryFn: async () => (await listCohorts()).data ?? [] });
  const { data: tracksRes } = useQuery({ queryKey: ["ref", "tracks"], queryFn: async () => (await listTracks()).data ?? [] });
  const countries = useMemo(() => (countriesRes ?? []) as Array<{ id: string; name: string }>, [countriesRes]);
  const cohorts = useMemo(() => (cohortsRes ?? []) as Array<{ id: string | number; name: string }>, [cohortsRes]);
  const tracks = useMemo(() => (tracksRes ?? []) as Array<{ id: string; name: string }>, [tracksRes]);

  const selectedCountryId = useMemo(
    () => countries.find((c) => c.name === filters.country)?.id,
    [countries, filters.country]
  );
  const selectedCohortId = useMemo(
    () => cohorts.find((c) => c.name === filters.cohort)?.id,
    [cohorts, filters.cohort]
  );
  const selectedTrackId = useMemo(
    () => tracks.find((t) => t.name === filters.track)?.id,
    [tracks, filters.track]
  );

  const { data: profilesRes, isLoading, isError, refetch } = useQuery({
    queryKey: ["profiles", currentPage, debouncedSearchTerm, selectedCountryId ?? "", selectedCohortId ?? "", selectedTrackId ?? "", filters.status],
    queryFn: async () => {
      const res = await listProfiles({
        page: currentPage,
        limit: MEMBERS_PER_PAGE,
        search: debouncedSearchTerm || undefined,
        countryId: selectedCountryId,
        cohortId: selectedCohortId,
        trackId: selectedTrackId,
        status: filters.status || undefined,
      });
      if (res.error) throw res.error;
      return { data: (res.data ?? []).map(profileToMember) as Member[], count: res.count ?? 0 };
    },
  });

  const smartSearch = useMutation({
    mutationFn: () =>
      parseDirectorySearch({
        query: aiQuery,
        countries: countries.map((c) => c.name),
        cohorts: cohorts.map((c) => c.name),
        tracks: tracks.map((t) => t.name),
        isAdmin,
      }),
    onSuccess: (parsed) => {
      setSearchTerm(parsed.search);
      setDebouncedSearchTerm(parsed.search);
      setFilters((prev) => ({
        ...prev,
        country: parsed.country,
        cohort: parsed.cohort,
        track: parsed.track,
        status: isAdmin ? parsed.status : "",
      }));
      setCurrentPage(1);
      setAiSummary(parsed.explanation);
    },
    onError: (error: Error) => toastError(error.message || "AI search failed."),
  });

  const members = useMemo(() => profilesRes?.data ?? [], [profilesRes]);
  const totalMembers = profilesRes?.count ?? 0;

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      await deleteMember(id);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["profiles"] });
      toastSuccess("Member deleted.");
    },
    onError: () => toastError("Failed to delete member."),
  });

  const reinviteMutation = useMutation({
    mutationFn: (id: string) => reinviteMember(id),
    onSuccess: async (result) => {
      if (result.emailSent) {
        toastSuccess("Invitation email sent.");
        return;
      }
      if (result.inviteLink) {
        try {
          await navigator.clipboard.writeText(result.inviteLink);
          toastSuccess(
            result.emailError
              ? `Email not sent (${result.emailError}). Invitation link copied instead.`
              : "Invitation link copied to your clipboard."
          );
          return;
        } catch {
          // clipboard unavailable (insecure context); fall through
        }
      }
      toastSuccess("Invitation renewed.");
    },
    onError: (error: Error) => toastError(error.message || "Failed to re-invite the member."),
  });

  const filteredMembers = members;

  const handleView = useCallback((id: string) => router.push(`/dashboard/profile?userId=${id}`), [router]);
  const handleEdit = useCallback((id: string) => router.push(`/dashboard/profile/update?userId=${id}`), [router]);
  const handleMessage = useCallback(
    async (id: string) => {
      try {
        const conversationId = await getOrCreateDirectConversation(id);
        const target = members.find((m) => m.id === id);
        if (target) {
          qc.setQueryData<ConversationSummary[]>(["chat", "conversations"], (prev) =>
            upsertDirectConversationCache(prev, {
              conversationId,
              peer: {
                id: target.id,
                first_name: target.firstName ?? null,
                last_name: target.lastName ?? null,
                avatar_path: target.profileImage?.link ?? null,
              },
            })
          );
        }
        qc.invalidateQueries({ queryKey: ["chat", "conversations"] });
        router.push(`/dashboard/chat?rid=${conversationId}`);
      } catch (error) {
        toastError(error instanceof Error ? error.message : "Could not open the chat.");
      }
    },
    [members, qc, router]
  );

  const handleDelete = async () => {
    if (!itemToDelete) return;
    await deleteMutation.mutateAsync(itemToDelete);
    setDeleteOpen(false);
    setItemToDelete("");
  };

  const exportToExcel = async () => {
    try {
      const rows = await exportMembers();

      const header = [
        "First name", "Middle name", "Last name", "Email", "Phone", "WhatsApp",
        "Gender", "Country", "Province/State", "District", "Sector", "Track",
        "Cohort", "Nearest Landmark", "Organizations", "Relation", "Position",
        "Status", "Created At", "Updated At",
      ];
      const lines = rows.map((row) => [
        row.first_name, row.middle_name ?? "", row.last_name, row.email,
        row.phone ?? "", row.whatsapp ?? "", row.gender_name ?? "",
        row.country_name ?? "", row.state_name ?? "",
        row.district_name ?? "", row.sector_name ?? "",
        row.track_name ?? "", row.cohort_name ?? "", row.nearest_landmark ?? "",
        row.organization_names, row.organization_relations, row.organization_positions,
        row.status,
        row.created_at ? new Date(row.created_at).toLocaleString() : "",
        row.updated_at ? new Date(row.updated_at).toLocaleString() : "",
      ]);

      const csv = [header, ...lines].map((line) => line.map(csvCell).join(",")).join("\n");
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `members-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      toastSuccess(`${rows.length} members exported.`);
    } catch (error) {
      toastError(error instanceof Error ? error.message : "Export failed.");
    }
  };

  const totalPages = Math.max(1, Math.ceil(totalMembers / MEMBERS_PER_PAGE));

  return (
    <div className="space-y-6">
      <InviteUserModal isOpen={isModalOpen} onClose={() => setIsModalOpen(false)} refetchUsers={() => qc.invalidateQueries({ queryKey: ["profiles"] })} />

      {deleteOpen && (
        <ConfirmModal
          title={itemToDelete === user?.id ? "Delete your own profile" : "Delete member"}
          description={itemToDelete === user?.id ? "This will mark your account as deleted. This action may be irreversible." : "Are you sure you want to delete this member?"}
          confirmText="Delete"
          cancelText="Cancel"
          isLoading={deleteMutation.isPending}
          action={handleDelete}
          closeModal={() => setDeleteOpen(false)}
        />
      )}

      <PageHeader
        title="Member Directory"
        description="View and manage all members in the AMS community."
        actionTitle={isAdmin ? "Invite New Member" : ""}
        Icon={UserPlus}
        onAction={() => setIsModalOpen(true)}
        loading={false}
        disabled={!isAdmin}
        second={isAdmin}
        actionTitle2="Export Members"
        onAction2={exportToExcel}
        loading2={false}
        disabled2={!isAdmin}
        Icon2={Download}
      />

      <div className="bg-card border border-border p-5 sm:p-6 rounded-xl space-y-4">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (aiQuery.trim().length >= 2) smartSearch.mutate();
          }}
          className="flex flex-col sm:flex-row gap-2"
        >
          <div className="relative flex-1">
            <Sparkles className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-primary" aria-hidden="true" />
            <input
              type="search"
              value={aiQuery}
              onChange={(e) => setAiQuery(e.target.value)}
              placeholder='Try AI search: e.g. "agritech founders in Kigali" or "Cohort 10 civic leadership"'
              aria-label="Ask AI to filter members"
              className="w-full min-h-[44px] sm:min-h-[40px] pl-9 pr-3 py-2 text-base md:text-sm bg-background border border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-ring/30 focus:border-primary"
            />
          </div>
          <button
            type="submit"
            disabled={smartSearch.isPending || aiQuery.trim().length < 2}
            className="inline-flex min-h-[44px] sm:min-h-[40px] items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Sparkles className="h-4 w-4" aria-hidden="true" />
            {smartSearch.isPending ? "Filtering..." : "AI Filter"}
          </button>
        </form>

        {aiSummary && (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-primary/25 bg-primary/5 px-3 py-2 text-xs text-foreground">
            <span>
              <strong className="font-semibold text-primary">AI Filter:</strong> {aiSummary}
            </span>
            <button
              type="button"
              onClick={() => setAiSummary(null)}
              aria-label="Dismiss AI filter note"
              className="rounded p-1 text-muted-foreground hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end">
          <div className="sm:col-span-2 lg:col-span-4">
            <label htmlFor={searchInputId} className="text-xs font-medium text-muted-foreground mb-1 flex items-center gap-1.5">
              <Search className="w-3.5 h-3.5" aria-hidden="true" />
              Keyword Search (Name, Email, Org, Sector)
            </label>
            <input
              id={searchInputId}
              type="search"
              placeholder="Search by name, email, org..."
              value={searchTerm}
              onChange={(e) => { setSearchTerm(e.target.value); setCurrentPage(1); }}
              className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-base md:text-sm bg-background border border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-ring/30 focus:border-primary"
            />
          </div>

          <div className="lg:col-span-2">
            <FilterDropdown title="Country" options={countries} onChange={(e) => { setFilters((p) => ({ ...p, country: e.target.value })); setCurrentPage(1); }} value={filters.country} />
          </div>
          <div className="lg:col-span-2">
            <FilterDropdown title="Cohort" options={cohorts} onChange={(e) => { setFilters((p) => ({ ...p, cohort: e.target.value })); setCurrentPage(1); }} value={filters.cohort} />
          </div>
          <div className="lg:col-span-2">
            <FilterDropdown title="Track" options={tracks} onChange={(e) => { setFilters((p) => ({ ...p, track: e.target.value })); setCurrentPage(1); }} value={filters.track} />
          </div>
          {isAdmin && (
            <div className="lg:col-span-2">
              <FilterDropdown title="Status" options={USER_STATUSES || []} onChange={(e) => { setFilters((p) => ({ ...p, status: e.target.value })); setCurrentPage(1); }} value={filters.status} />
            </div>
          )}

          <div className={isAdmin ? "sm:col-span-2 lg:col-span-12 lg:flex lg:justify-end" : "lg:col-span-2"}>
            <button
              type="button"
              onClick={() => { setSearchTerm(""); setAiQuery(""); setAiSummary(null); setFilters({ country: "", cohort: "", track: "", status: "" }); setCurrentPage(1); }}
              className="w-full lg:w-auto min-h-[44px] sm:min-h-[40px] px-4 py-2 text-sm font-medium text-foreground bg-card hover:bg-accent border border-border rounded-lg transition-colors"
            >
              Clear Filters
            </button>
          </div>
        </div>

        <p className="text-xs sm:text-sm text-muted-foreground tabular-nums">
          Showing <strong className="text-foreground">{members.length}</strong> of <strong className="text-foreground">{totalMembers}</strong> members.
        </p>
      </div>

      {isError ? (
        <div className="bg-card border border-border rounded-xl p-8 text-center space-y-3">
          <p className="text-sm text-muted-foreground">Unable to load members right now.</p>
          <button
            type="button"
            onClick={() => refetch()}
            className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2 text-sm font-semibold rounded-lg border border-border bg-card hover:bg-accent"
          >
            <RefreshCw className="w-4 h-4" aria-hidden="true" />
            Retry
          </button>
        </div>
      ) : isLoading ? (
        <>
          <div className="grid grid-cols-1 gap-3 md:hidden">
            {Array.from({ length: 4 }).map((_, i) => <CardSkeleton key={i} />)}
          </div>
          <div className="hidden md:block bg-card border border-border rounded-xl overflow-x-auto">
            <table className="min-w-full divide-y divide-border">
              <tbody>{Array.from({ length: 8 }).map((_, i) => <TableRowSkeleton key={i} />)}</tbody>
            </table>
          </div>
        </>
      ) : filteredMembers.length > 0 ? (
        <>
          <div className="grid grid-cols-1 gap-3 md:hidden">
            {filteredMembers.map((member: Member) => {
              const fullName = `${member?.firstName ?? ""} ${member?.middleName ? `${member.middleName} ` : ""}${member?.lastName ?? ""}`.trim();
              return (
                <article
                  key={member.id}
                  className="bg-card border border-border rounded-xl p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="text-base font-semibold text-foreground truncate">{fullName}</h3>
                      <p className="text-xs text-muted-foreground truncate mt-0.5">{member.email}</p>
                    </div>
                    {isAdmin && <StatusIndicator status={member.status} />}
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-xs text-muted-foreground border-t border-border/60 pt-2.5">
                    <div>
                      <span className="block text-[11px] uppercase tracking-wide">Country</span>
                      <span className="font-medium text-foreground">{member?.residentCountry?.name ?? "N/A"}</span>
                    </div>
                    <div>
                      <span className="block text-[11px] uppercase tracking-wide">Cohort / Track</span>
                      <span className="font-medium text-foreground">{member?.cohort?.name ?? "N/A"} / {member?.track?.name ?? "N/A"}</span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 border-t border-border/60 pt-2.5">
                    <button
                      type="button"
                      onClick={() => handleView(member.id)}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 min-h-[44px] px-3 text-xs font-semibold rounded-lg border border-border bg-card text-foreground hover:bg-accent"
                    >
                      <Eye className="w-4 h-4 text-primary" aria-hidden="true" /> View
                    </button>
                    <button
                      type="button"
                      onClick={() => handleMessage(member.id)}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 min-h-[44px] px-3 text-xs font-semibold rounded-lg border border-border bg-card text-foreground hover:bg-accent"
                    >
                      <MessageCircle className="w-4 h-4 text-primary" aria-hidden="true" /> Message
                    </button>
                    {isAdmin && member.status !== userStatusTypes.DELETED && (
                      <button
                        type="button"
                        onClick={() => handleEdit(member.id)}
                        aria-label={`Edit ${fullName}`}
                        className="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-border bg-card text-primary hover:bg-accent"
                      >
                        <Edit className="w-4 h-4" aria-hidden="true" />
                      </button>
                    )}
                    {isAdmin && member.status === userStatusTypes.INVITED && (
                      <button
                        type="button"
                        onClick={() => reinviteMutation.mutate(member.id)}
                        aria-label={`Re-invite ${fullName}`}
                        className="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-border bg-card text-primary hover:bg-accent"
                      >
                        <Mail className="w-4 h-4" aria-hidden="true" />
                      </button>
                    )}
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => { setDeleteOpen(true); setItemToDelete(member.id); }}
                        aria-label={`Delete ${fullName}`}
                        className="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-border bg-card text-red-600 hover:bg-red-50"
                      >
                        <Trash2 className="w-4 h-4" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>

          <div className="hidden md:block bg-card border border-border rounded-xl overflow-x-auto">
            <table className="min-w-full divide-y divide-border">
              <thead className="bg-muted/50">
                <tr>
                  <th className="px-5 py-3 text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider">Name</th>
                  <th className="px-5 py-3 text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider">Email</th>
                  <th className="px-5 py-3 text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider">Country/Province</th>
                  <th className="px-5 py-3 text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider">Cohort/Track</th>
                  {isAdmin && <th className="px-5 py-3 text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider">Status</th>}
                  <th className="px-5 py-3 text-right text-xs font-semibold text-muted-foreground uppercase tracking-wider">Actions</th>
                </tr>
              </thead>
              <tbody className="bg-card divide-y divide-border">
                {filteredMembers.map((member: Member) => (
                  <MemberRow
                    key={member.id}
                    member={member}
                    isAdmin={isAdmin}
                    onDelete={(id) => { setDeleteOpen(true); setItemToDelete(id); }}
                    onView={handleView}
                    onEdit={handleEdit}
                    onMessage={handleMessage}
                    onReinvite={(id) => reinviteMutation.mutate(id)}
                  />
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <EmptyState isFiltered={true} />
      )}

      {totalPages > 1 && (
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 px-4 py-3 bg-card border border-border rounded-xl">
          <p className="text-sm text-muted-foreground tabular-nums">
            Page <strong className="text-foreground">{currentPage}</strong> of <strong className="text-foreground">{totalPages}</strong>
          </p>
          <div className="flex items-center gap-2 w-full sm:w-auto">
            <button
              type="button"
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              disabled={currentPage === 1}
              className="flex-1 sm:flex-initial min-h-[44px] sm:min-h-[38px] px-4 py-2 text-sm font-medium text-foreground bg-card border border-border rounded-lg hover:bg-accent disabled:opacity-50"
            >
              Previous
            </button>
            <button
              type="button"
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              disabled={currentPage >= totalPages}
              className="flex-1 sm:flex-initial min-h-[44px] sm:min-h-[38px] px-4 py-2 text-sm font-medium text-foreground bg-card border border-border rounded-lg hover:bg-accent disabled:opacity-50"
            >
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default MembersPage;
