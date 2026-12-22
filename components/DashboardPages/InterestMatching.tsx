"use client";

import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import dayjs from "dayjs";
import relativeTime from "dayjs/plugin/relativeTime";
import { ExternalLink, MessageSquare, Search, Sparkles, UserPlus, Users, X } from "lucide-react";
import { PageHeader } from "../parts/PageHeader";
import { AutoSaveStatus } from "../parts/AutoSaveStatus";
import { AVAILABLE_INTERESTS } from "@/helpers/data";
import { getOrCreateDirectConversation, type ConversationSummary } from "@/lib/data/chat";
import { upsertDirectConversationCache } from "@/lib/utils/chat-title";
import {
  listMatchmakingHistory,
  runMatchmaking,
  type MatchGroup,
  type MatchResult,
} from "@/lib/data/matchmaking";
import { toastError } from "@/lib/toast";
import { useCurrentUser } from "@/lib/data/use-current-user";
import { getSupabaseBrowserClient } from "@/lib/data/client";
import { readStoredDraft, useFormAutoSave } from "@/lib/hooks/use-form-autosave";

dayjs.extend(relativeTime);

function displayName(user: MatchResult["user"]) {
  return [user.first_name, user.last_name].filter(Boolean).join(" ") || "Member";
}

function groupName(group: MatchGroup) {
  return group.name?.trim() || "Community Group";
}

function MatchAvatar({ user }: { user: MatchResult["user"] }) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [user.avatar_path]);

  if (user.avatar_path && !failed) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={user.avatar_path}
        alt=""
        onError={() => setFailed(true)}
        className="h-11 w-11 shrink-0 rounded-full object-cover"
      />
    );
  }
  return (
    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-bold text-primary" aria-hidden="true">
      {displayName(user).charAt(0)}
    </span>
  );
}

const MATCH_DRAFT_KEY = "yali.draft.interest-matching";

type MatchDraft = {
  selected: string[];
  description: string;
};

const emptyMatchDraft: MatchDraft = {
  selected: [],
  description: "",
};

const hasMatchDraftContent = (val: MatchDraft) =>
  val.selected.length > 0 || val.description.trim().length > 0;

export const InterestMatching = () => {
  const { user } = useCurrentUser();
  return user ? <MemberMatching key={user.id} userId={user.id} /> : null;
};

function MemberMatching({ userId }: { userId: string }) {
  const draftKey = `${MATCH_DRAFT_KEY}.${userId}`;
  const router = useRouter();
  const qc = useQueryClient();
  const [selected, setSelected] = useState<string[]>([]);
  const [interestFilter, setInterestFilter] = useState("");
  const [description, setDescription] = useState("");
  const [hydrated, setHydrated] = useState(false);

  const draftValues = useMemo<MatchDraft>(() => ({ selected, description }), [selected, description]);

  const {
    lastSavedAt,
    hasDraft,
    restoredFromDraft,
    markRestored,
    clearDraft,
  } = useFormAutoSave<MatchDraft>({
    storageKey: draftKey,
    values: draftValues,
    baseline: emptyMatchDraft,
    enabled: hydrated,
    hasContent: hasMatchDraftContent,
  });

  useEffect(() => {
    const stored = readStoredDraft<Partial<MatchDraft>>(draftKey);
    if (stored?.data) {
      const nextSelected = Array.isArray(stored.data.selected) ? stored.data.selected : [];
      const nextDescription = typeof stored.data.description === "string" ? stored.data.description : "";
      if (nextSelected.length > 0 || nextDescription.trim().length > 0) {
        setSelected(nextSelected);
        setDescription(nextDescription);
        markRestored(true);
      }
    }
    setHydrated(true);
  }, [markRestored, draftKey]);

  const { data: history = [], isError: historyError } = useQuery({
    queryKey: ["matchmaking", "history", userId],
    queryFn: () => listMatchmakingHistory(6),
  });

  const match = useMutation({
    mutationFn: () =>
      runMatchmaking(
        selected.map((id) => AVAILABLE_INTERESTS.find((interest) => interest.id === id)?.label ?? id),
        description
      ),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["matchmaking", "history"] });
    },
    onError: (error: Error) => toastError(error.message || "Matching failed. Try again."),
  });

  const [pendingUserId, setPendingUserId] = useState<string | null>(null);
  const message = useMutation({
    mutationFn: async (targetUser: {
      id: string;
      first_name: string | null;
      last_name: string | null;
      avatar_path: string | null;
    }) => {
      const conversationId = await getOrCreateDirectConversation(targetUser.id);
      return { conversationId, targetUser };
    },
    onMutate: (targetUser) => setPendingUserId(targetUser.id),
    onSuccess: ({ conversationId, targetUser }) => {
      qc.setQueryData<ConversationSummary[]>(["chat", "conversations"], (prev) =>
        upsertDirectConversationCache(prev, { conversationId, peer: targetUser })
      );
      qc.invalidateQueries({ queryKey: ["chat", "conversations"] });
      router.push(`/dashboard/chat?rid=${conversationId}`);
    },
    onError: (error: Error) => toastError(error.message || "Could not open the chat."),
    onSettled: () => setPendingUserId(null),
  });

  const matches = match.data?.matches ?? [];
  const groupMatches = match.data?.groupMatches ?? [];
  const selectedLabels = useMemo(
    () => selected.map((id) => AVAILABLE_INTERESTS.find((i) => i.id === id)?.label ?? id),
    [selected]
  );

  const visibleInterests = useMemo(() => {
    const q = interestFilter.trim().toLowerCase();
    if (!q) return AVAILABLE_INTERESTS;
    return AVAILABLE_INTERESTS.filter((i) => i.label.toLowerCase().includes(q));
  }, [interestFilter]);

  const canSubmit = selected.length > 0 || description.trim().length >= 8;

  const toggle = (id: string) =>
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id].slice(0, 20)));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Interest matching"
        description="Choose up to 20 interests. Your search may be processed by Amazon Bedrock or Google Gemini. Omit personal contact details."
        actionTitle="Browse members"
        Icon={Sparkles}
        onAction={() => router.push("/dashboard/members")}
        loading={false}
        disabled={false}
      />

      <section aria-labelledby="match-form" className="rounded-xl border border-border bg-card p-5 sm:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 id="match-form" className="text-lg font-semibold text-foreground">
              What are you interested in?
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Pick one or more interests or describe what kind of alumni or community you want to connect with.
            </p>
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <input
              type="search"
              value={interestFilter}
              onChange={(e) => setInterestFilter(e.target.value)}
              placeholder="Filter interests..."
              aria-label="Filter interests"
              className="w-full min-h-[42px] rounded-lg border border-input bg-background pl-9 pr-8 text-base md:text-sm text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-ring/30"
            />
            {interestFilter && (
              <button
                type="button"
                onClick={() => setInterestFilter("")}
                aria-label="Clear interest filter"
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        <fieldset className="mt-4">
          <legend className="sr-only">Interests</legend>
          {visibleInterests.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {visibleInterests.map((interest) => {
                const active = selected.includes(interest.id);
                return (
                  <button
                    key={interest.id}
                    type="button"
                    onClick={() => toggle(interest.id)}
                    aria-pressed={active}
                    className={`inline-flex min-h-[40px] items-center gap-2 rounded-lg border px-3.5 py-2 text-xs sm:text-sm font-medium transition cursor-pointer ${
                      active
                        ? "border-primary bg-primary/10 text-primary font-semibold"
                        : "border-border bg-background text-foreground hover:bg-accent"
                    }`}
                  >
                    <span aria-hidden="true">{interest.icon}</span>
                    {interest.label}
                  </button>
                );
              })}
            </div>
          ) : (
            <p className="rounded-lg border border-dashed border-border p-3 text-xs text-muted-foreground">
              No preset topics match &ldquo;{interestFilter}&rdquo;—describe your goal below instead.
            </p>
          )}
        </fieldset>

        <div className="mt-5">
          <label htmlFor="match-description" className="mb-1.5 block text-sm font-medium text-foreground">
            What are you hoping to find? (optional)
          </label>
          <textarea
            id="match-description"
            maxLength={1000}
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="e.g. Looking for co-founders working on clean energy or climate-smart agriculture in Kigali."
            className="w-full resize-none rounded-lg border border-input bg-background p-3 text-base md:text-sm text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-ring/30"
          />
        </div>

        <AutoSaveStatus
          lastSavedAt={lastSavedAt}
          hasDraft={hasDraft}
          restoredFromDraft={restoredFromDraft}
          compact
          className="mt-3"
          onDiscard={() => {
            clearDraft();
            setSelected([]);
            setDescription("");
          }}
        />

        <div className="mt-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-xs font-medium text-muted-foreground tabular-nums">
              {selectedLabels.length} selected
            </p>
            {selected.length > 0 && (
              <button
                type="button"
                onClick={() => setSelected([])}
                className="text-xs font-medium text-primary hover:underline"
              >
                Clear selection
              </button>
            )}
            {!canSubmit && (
              <p className="text-xs text-muted-foreground">
                Pick at least 1 interest or enter 8+ characters above.
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => match.mutate()}
            disabled={match.isPending || !canSubmit}
            className="inline-flex min-h-[44px] w-full sm:w-auto items-center justify-center gap-2 rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground transition hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Sparkles className="h-4 w-4" aria-hidden="true" />
            {match.isPending ? "Matching..." : "Find matches"}
          </button>
        </div>

        {match.data && (
          <p className="mt-3 text-sm text-muted-foreground tabular-nums" role="status">
            {match.data.summary} ({matches.length} {matches.length === 1 ? "member" : "members"}
            {groupMatches.length > 0
              ? `, ${groupMatches.length} ${groupMatches.length === 1 ? "group" : "groups"}`
              : ""}
            )
          </p>
        )}
      </section>

      {matches.length > 0 && (
        <section aria-labelledby="match-results">
          <h2 id="match-results" className="mb-3 text-lg font-semibold text-foreground">
            Suggested members
          </h2>
          <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {matches.map((entry) => (
              <li key={entry.user.id} className="flex flex-col rounded-xl border border-border bg-card p-4">
                <div className="flex items-center gap-3">
                  <MatchAvatar user={entry.user} />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-foreground">{displayName(entry.user)}</p>
                    <p className="text-xs font-medium text-primary tabular-nums">{entry.score}% match</p>
                  </div>
                </div>
                <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-muted" role="presentation">
                  <div className="h-full rounded-full bg-primary" style={{ width: `${entry.score}%` }} />
                </div>
                <p className="mt-3 flex-1 text-xs leading-relaxed text-muted-foreground">
                  {entry.reason || "Shared interests and profile details."}
                </p>
                <div className="mt-3 flex items-center gap-2">
                  <Link
                    href={`/dashboard/profile?userId=${entry.user.id}`}
                    className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-lg border border-border bg-background px-3 py-2 text-xs font-semibold text-foreground transition hover:bg-accent"
                  >
                    <ExternalLink className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" /> Profile
                  </Link>
                  <button
                    type="button"
                    onClick={() => message.mutate(entry.user)}
                    disabled={pendingUserId === entry.user.id}
                    className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-lg border border-primary px-3 py-2 text-xs font-semibold text-primary transition hover:bg-primary hover:text-primary-foreground disabled:opacity-60"
                  >
                    <MessageSquare className="h-4 w-4" aria-hidden="true" />
                    {pendingUserId === entry.user.id ? "Opening..." : "Message"}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {groupMatches.length > 0 && (
        <section aria-labelledby="group-match-results">
          <h2 id="group-match-results" className="mb-3 text-lg font-semibold text-foreground">
            Suggested groups
          </h2>
          <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {groupMatches.map((entry) => (
              <li key={entry.group.id} className="flex flex-col rounded-xl border border-border bg-card p-4">
                <div className="flex items-center gap-3">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary" aria-hidden="true">
                    <Users className="h-5 w-5" />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-foreground">{groupName(entry.group)}</p>
                    <p className="text-xs font-medium text-primary tabular-nums">{entry.score}% match</p>
                  </div>
                </div>
                <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-muted" role="presentation">
                  <div className="h-full rounded-full bg-primary" style={{ width: `${entry.score}%` }} />
                </div>
                <p className="mt-3 flex-1 text-xs leading-relaxed text-muted-foreground">
                  {entry.reason || entry.group.description || "Community group aligned with your interests."}
                </p>
                {entry.group.interests.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {entry.group.interests.slice(0, 3).map((tag) => (
                      <span
                        key={tag}
                        className="rounded-md border border-border bg-muted/50 px-2 py-0.5 text-[11px] font-medium text-muted-foreground"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                )}
                <Link
                  href={`/dashboard/chat/groups?gid=${entry.group.id}`}
                  className="mt-3 inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-primary px-3 py-2 text-xs font-semibold text-primary transition hover:bg-primary hover:text-primary-foreground"
                >
                  <Users className="h-4 w-4" aria-hidden="true" /> Open group
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="match-history">
        <h2 id="match-history" className="mb-3 text-lg font-semibold text-foreground">
          Recent matches
        </h2>
        {history.length > 0 && <button type="button" className="text-sm text-primary mb-3" onClick={async () => {
          if (!window.confirm("Delete all your saved match requests?")) return;
          const { error } = await getSupabaseBrowserClient().from("matchmaking_requests").delete().eq("user_id", userId);
          if (error) return toastError("Could not clear history.");
          await qc.invalidateQueries({ queryKey: ["matchmaking", "history", userId] });
        }}>Clear history (automatically removed after 90 days)</button>}
        {historyError ? <p role="alert">Could not load your history.</p> : history.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border bg-muted/30 p-6 text-center text-sm text-muted-foreground">
            No match requests yet. Pick a few interests to get started.
          </p>
        ) : (
          <ul className="space-y-3">
            {history.map((request) => (
              <li key={request.id} className="rounded-xl border border-border bg-card p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="truncate text-sm font-semibold text-foreground">{request.interests || "Interests"}</p>
                  <time dateTime={request.created_at} className="shrink-0 text-xs text-muted-foreground">
                    {dayjs(request.created_at).fromNow()}
                  </time>
                </div>
                {request.ai_summary && <p className="mt-1 text-xs text-muted-foreground">{request.ai_summary}</p>}
                {request.items.length > 0 && (
                  <ul className="mt-3 flex flex-wrap gap-2">
                    {request.items.map((item) => {
                      if (item.match_type === "group" && item.group) {
                        return (
                          <li key={item.id}>
                            <Link
                              href={`/dashboard/chat/groups?gid=${item.group.id}`}
                              className="inline-flex min-h-[38px] items-center gap-2 rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground transition hover:bg-accent"
                            >
                              <Users className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                              <span>{groupName(item.group)}</span>
                              {item.score != null && <span className="text-muted-foreground tabular-nums">· {item.score}%</span>}
                            </Link>
                          </li>
                        );
                      }
                      return (
                        <li key={item.id}>
                          <button
                            type="button"
                            onClick={() => item.profile && message.mutate(item.profile)}
                            disabled={!item.profile || pendingUserId === item.profile.id}
                            className="inline-flex min-h-[38px] items-center gap-2 rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground transition hover:bg-accent disabled:opacity-60"
                          >
                            <UserPlus className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                            <span>{item.profile ? displayName(item.profile) : "Member"}</span>
                            {item.score != null && <span className="text-muted-foreground tabular-nums">· {item.score}%</span>}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
};
