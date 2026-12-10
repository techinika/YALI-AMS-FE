"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";
import {
  ChevronLeft,
  Hash,
  Info,
  Loader2,
  MessageCircle,
  MessageSquare,
  Plus,
  RefreshCw,
  Search,
  Send,
  UserPlus,
  Users,
} from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { PageHeader } from "../parts/PageHeader";
import { AutoSaveStatus } from "../parts/AutoSaveStatus";
import CreateGroupChat from "../parts/models/CreateGroupChat";
import Modal from "../parts/models/Modal";
import { useCurrentUser } from "@/lib/data/use-current-user";
import { readStoredDraft, useFormAutoSave } from "@/lib/hooks/use-form-autosave";
import { getMyProfile, listProfiles } from "@/lib/data/profiles";
import { loadChatLastReadMap, saveChatLastRead } from "@/lib/utils/chat-read";
import {
  inviteGroupMember,
  listConversationMessages,
  listGroupMembers,
  listMyConversations,
  requestToJoinGroup,
  respondToGroupInvitation,
  reviewGroupMember,
  sendMessage,
  subscribeToConversation,
  type ChatMessage,
  type ConversationSummary,
  type GroupMember,
} from "@/lib/data/chat";
import { toastError, toastSuccess } from "@/lib/toast";

const statusLabel: Record<string, string> = {
  admin_approval_pending: "Awaiting approval",
  member_joining_pending: "Invitation pending",
  approved: "Member",
  admin_rejected: "Request declined",
  member_rejected: "Invitation declined",
  member_left: "Left",
};

function memberName(profile?: GroupMember["profile"] | ChatMessage["sender"]) {
  if (!profile) return "Member";
  return [profile.first_name, profile.last_name].filter(Boolean).join(" ") || "Member";
}

export const GroupChatsPage = () => {
  const router = useRouter();
  const searchParams = useSearchParams();
  const requestedGroupId = searchParams.get("gid");
  const qc = useQueryClient();
  const { user } = useCurrentUser();

  const [activeId, setActiveId] = useState<string | null>(null);
  const handledGroupParam = useRef<string | null>(null);
  const [draft, setDraft] = useState("");
  const [search, setSearch] = useState("");
  const [showCreate, setShowCreate] = useState(false);
  const [pendingGroup, setPendingGroup] = useState<ConversationSummary | null>(null);
  const [showManage, setShowManage] = useState(false);
  const [showGroupInfo, setShowGroupInfo] = useState(false);
  const [inviteSearch, setInviteSearch] = useState("");
  const [lastReadMap, setLastReadMap] = useState<Record<string, string>>({});
  const messagesScrollRef = useRef<HTMLDivElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const lastMessageId = useRef<string | null>(null);

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      setLastReadMap(loadChatLastReadMap(user?.id));
    });
    return () => cancelAnimationFrame(frame);
  }, [user?.id]);

  const { data: myProfile } = useQuery({
    queryKey: ["profile", "me-chat", user?.id],
    enabled: Boolean(user?.id),
    staleTime: 60_000,
    queryFn: async () => {
      const { data } = await getMyProfile();
      return data;
    },
  });

  const {
    data: conversations = [],
    isLoading,
    isError: conversationsError,
    refetch: refetchConversations,
  } = useQuery({
    queryKey: ["chat", "conversations"],
    queryFn: listMyConversations,
  });

  const groups = useMemo(
    () =>
      conversations
        .filter((c) => c.type === "group")
        .filter((c) => (c.name ?? "").toLowerCase().includes(search.trim().toLowerCase())),
    [conversations, search]
  );

  const activeGroup = conversations.find((c) => c.id === activeId) ?? null;

  useEffect(() => {
    if (!requestedGroupId || handledGroupParam.current === requestedGroupId) return;
    const target = conversations.find((c) => c.type === "group" && c.id === requestedGroupId);
    if (!target) return;
    handledGroupParam.current = requestedGroupId;
    if (target.my_status === "approved") {
      setActiveId(target.id);
    } else {
      setPendingGroup(target);
    }
  }, [requestedGroupId, conversations]);

  const CHAT_PAGE_SIZE = 50;
  const pendingOptimisticRef = useRef<Array<{ id: string; content: string }>>([]);
  const [hasOlderMap, setHasOlderMap] = useState<Record<string, boolean>>({});
  const [loadingOlder, setLoadingOlder] = useState(false);

  const {
    data: messages = [],
    isLoading: loadingMessages,
    isError: messagesError,
    refetch: refetchMessages,
  } = useQuery({
    queryKey: ["chat", "messages", activeId],
    enabled: Boolean(activeId),
    queryFn: async () => {
      const id = activeId!;
      const rows = await listConversationMessages(id, { limit: CHAT_PAGE_SIZE });
      setHasOlderMap((prev) => ({ ...prev, [id]: rows.length >= CHAT_PAGE_SIZE }));
      return rows;
    },
  });

  const { data: groupMembers = [] } = useQuery({
    queryKey: ["chat", "group-members", activeId],
    enabled: Boolean(activeId),
    queryFn: () => listGroupMembers(activeId!),
  });

  const { data: inviteCandidates = [] } = useQuery({
    queryKey: ["chat", "directory", "invite", inviteSearch],
    enabled: showManage && inviteSearch.trim().length > 0,
    queryFn: async () => {
      const { data } = await listProfiles({ search: inviteSearch.trim(), limit: 8 });
      return data ?? [];
    },
  });

  const send = useMutation({
    mutationFn: (content: string) => sendMessage(activeId!, content),
    onMutate: async (content) => {
      const convId = activeId!;
      const key = ["chat", "messages", convId];
      await qc.cancelQueries({ queryKey: key });
      const previous = qc.getQueryData<ChatMessage[]>(key);
      const optimisticId = `optimistic-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      pendingOptimisticRef.current.push({ id: optimisticId, content });
      const optimistic: ChatMessage = {
        id: optimisticId,
        conversation_id: convId,
        sender_id: user?.id ?? "",
        content,
        created_at: new Date().toISOString(),
        sender: user
          ? {
              id: user.id,
              first_name: myProfile?.first_name ?? (user.user_metadata?.first_name as string) ?? null,
              last_name: myProfile?.last_name ?? (user.user_metadata?.last_name as string) ?? null,
              avatar_path: myProfile?.avatar_path ?? null,
            }
          : null,
      };
      qc.setQueryData<ChatMessage[]>(key, [...(previous ?? []), optimistic]);
      return { previous, optimisticId, convId };
    },
    onSuccess: (message, _content, context) => {
      if (context?.optimisticId) {
        pendingOptimisticRef.current = pendingOptimisticRef.current.filter(
          (entry) => entry.id !== context.optimisticId
        );
      }
      const targetId = context?.convId ?? activeId;
      qc.setQueryData<ChatMessage[]>(["chat", "messages", targetId], (prev) => {
        const list = (prev ?? []).filter((m) => m.id !== context?.optimisticId);
        return list.some((m) => m.id === message.id) ? list : [...list, message];
      });
      clearDraft();
      setDraft("");
    },
    onError: (_error, _content, context) => {
      if (context?.optimisticId) {
        pendingOptimisticRef.current = pendingOptimisticRef.current.filter(
          (entry) => entry.id !== context.optimisticId
        );
      }
      if (context?.previous) {
        qc.setQueryData(["chat", "messages", context.convId], context.previous);
      }
      toastError("Failed to send message.");
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ["chat", "conversations"] });
    },
  });

  useEffect(() => {
    if (!activeId) return;
    const unsubscribe = subscribeToConversation(activeId, (incoming) => {
      qc.setQueryData<ChatMessage[]>(["chat", "messages", activeId], (prev) => {
        const list = prev ?? [];
        if (list.some((m) => m.id === incoming.id)) return list;
        if (incoming.sender_id === user?.id) {
          const matchIdx = pendingOptimisticRef.current.findIndex(
            (entry) => entry.content === incoming.content
          );
          if (matchIdx !== -1) {
            const [matched] = pendingOptimisticRef.current.splice(matchIdx, 1);
            return list.map((m) => (m.id === matched.id ? incoming : m));
          }
        }
        return [...list, incoming];
      });
      if (user?.id) {
        setLastReadMap(saveChatLastRead(user.id, activeId));
      }
      qc.invalidateQueries({ queryKey: ["chat", "conversations"] });
    });
    return unsubscribe;
  }, [activeId, qc, user?.id]);

  const loadOlderMessages = async () => {
    const oldest = messages[0]?.created_at;
    if (!activeId || !oldest || loadingOlder) return;
    setLoadingOlder(true);
    const container = messagesScrollRef.current;
    const prevHeight = container?.scrollHeight ?? 0;
    const prevTop = container?.scrollTop ?? 0;
    try {
      const older = await listConversationMessages(activeId, { limit: CHAT_PAGE_SIZE, before: oldest });
      setHasOlderMap((prev) => ({ ...prev, [activeId]: older.length >= CHAT_PAGE_SIZE }));
      if (older.length > 0) {
        qc.setQueryData<ChatMessage[]>(["chat", "messages", activeId], (prev) => {
          const existing = prev ?? [];
          const existingIds = new Set(existing.map((m) => m.id));
          const uniqueOlder = older.filter((m) => !existingIds.has(m.id));
          return [...uniqueOlder, ...existing];
        });
        requestAnimationFrame(() => {
          const el = messagesScrollRef.current;
          if (el) {
            el.scrollTop = prevTop + (el.scrollHeight - prevHeight);
          }
        });
      }
    } catch {
      toastError("Could not load older messages.");
    } finally {
      setLoadingOlder(false);
    }
  };

  const prevGroupIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (activeId !== prevGroupIdRef.current) {
      prevGroupIdRef.current = activeId;
      lastMessageId.current = null;
    }
    const last = messages.at(-1);
    if (!last || last.id === lastMessageId.current) return;
    lastMessageId.current = last.id;
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [activeId, messages]);

  const requestJoin = useMutation({
    mutationFn: (conversationId: string) => requestToJoinGroup(conversationId),
    onSuccess: async () => {
      toastSuccess("Join request sent.");
      setPendingGroup(null);
      await qc.invalidateQueries({ queryKey: ["chat", "conversations"] });
    },
    onError: (error: Error) => toastError(error.message || "Could not send the request."),
  });

  const respond = useMutation({
    mutationFn: ({ conversationId, accept }: { conversationId: string; accept: boolean }) =>
      respondToGroupInvitation(conversationId, accept),
    onSuccess: async (_data, variables) => {
      toastSuccess(variables.accept ? "Invitation accepted." : "Invitation declined.");
      setPendingGroup(null);
      await qc.invalidateQueries({ queryKey: ["chat", "conversations"] });
    },
    onError: (error: Error) => toastError(error.message || "Could not update the invitation."),
  });

  const review = useMutation({
    mutationFn: ({ userId, approve }: { userId: string; approve: boolean }) =>
      reviewGroupMember(activeId!, userId, approve),
    onSuccess: async () => {
      toastSuccess("Membership updated.");
      await qc.invalidateQueries({ queryKey: ["chat", "group-members"] });
      await qc.invalidateQueries({ queryKey: ["chat", "conversations"] });
    },
    onError: (error: Error) => toastError(error.message || "Could not update membership."),
  });

  const invite = useMutation({
    mutationFn: (userId: string) => inviteGroupMember(activeId!, userId),
    onSuccess: async () => {
      toastSuccess("Invitation sent.");
      await qc.invalidateQueries({ queryKey: ["chat", "group-members"] });
    },
    onError: (error: Error) => toastError(error.message || "Could not invite the member."),
  });

  const joinRequests = groupMembers.filter((m) => m.status === "admin_approval_pending");
  const memberStatusMap = useMemo(
    () => new Map(groupMembers.map((m) => [m.user_id, m.status])),
    [groupMembers]
  );
  const canChat = activeGroup?.my_status === "approved";

  const [hydratedGroupKey, setHydratedGroupKey] = useState<string | null>(null);
  const draftKey = activeId && canChat ? `yali.draft.group-chat.${activeId}` : null;
  const draftValue = useMemo(() => ({ text: draft }), [draft]);
  const emptyDraftValue = useMemo(() => ({ text: "" }), []);

  const { lastSavedAt, hasDraft, restoredFromDraft, markRestored, clearDraft } = useFormAutoSave({
    storageKey: draftKey,
    values: draftValue,
    baseline: emptyDraftValue,
    debounceMs: 800,
    enabled: Boolean(draftKey) && hydratedGroupKey === draftKey,
    hasContent: (v) => v.text.trim().length > 0,
  });

  useEffect(() => {
    if (!draftKey) {
      setHydratedGroupKey(null);
      return;
    }
    const stored = readStoredDraft<{ text?: string }>(draftKey);
    const nextText = typeof stored?.data?.text === "string" ? stored.data.text : "";
    setDraft(nextText);
    markRestored(nextText.trim().length > 0);
    setHydratedGroupKey(draftKey);
  }, [draftKey, markRestored]);

  const openGroup = (group: ConversationSummary) => {
    if (group.my_status === "approved") {
      setActiveId(group.id);
      setShowGroupInfo(false);
      setLastReadMap(saveChatLastRead(user?.id, group.id));
      return;
    }
    setPendingGroup(group);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const body = draft.trim();
    if (!body || !activeId || send.isPending) return;
    send.mutate(body);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Group chats"
        description="Join communities and collaborate with like-minded members."
        actionTitle="Single chats"
        Icon={MessageCircle}
        onAction={() => router.push("/dashboard/chat")}
        loading={false}
        disabled={false}
      />

      <div className="flex h-[calc(100dvh-11rem)] min-h-[440px] md:h-[72vh] flex-col overflow-hidden rounded-xl border border-border bg-card md:flex-row">
        <aside
          aria-label="Groups"
          className={`w-full shrink-0 flex-col border-b border-border md:flex md:w-80 md:border-b-0 md:border-r ${
            activeId ? "hidden" : "flex flex-1 md:flex-initial"
          }`}
        >
          <div className="border-b border-border p-3.5 sm:p-4">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-base font-semibold text-foreground">Communities</h2>
              <button
                type="button"
                onClick={() => setShowCreate(true)}
                className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10 text-primary transition hover:bg-primary/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                aria-label="Create group"
              >
                <Plus className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Explore groups..."
                aria-label="Search groups"
                className="w-full min-h-[44px] md:min-h-[40px] rounded-lg border border-input bg-background py-2 pl-9 pr-3 text-base md:text-sm text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-ring/30"
              />
            </div>
          </div>

          <ul className="flex-1 overflow-y-auto divide-y divide-border/60 p-1.5">
            {isLoading && <li className="p-4 text-center text-sm text-muted-foreground">Loading groups...</li>}
            {!isLoading && conversationsError && (
              <li className="p-6 text-center space-y-3">
                <p className="text-sm text-red-700">Could not load groups right now.</p>
                <button
                  type="button"
                  onClick={() => refetchConversations()}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-accent"
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  Retry
                </button>
              </li>
            )}
            {!isLoading && !conversationsError && groups.length === 0 && (
              <li className="p-6 text-center text-sm text-muted-foreground">No groups yet. Create one to get started.</li>
            )}
            {groups.map((group) => {
              const active = group.id === activeId;
              const status = group.my_status;
              const lastRead = lastReadMap[group.id];
              const isUnread =
                !active &&
                status === "approved" &&
                Boolean(group.last_message) &&
                group.last_message!.sender_id !== user?.id &&
                (!lastRead || group.last_message!.created_at > lastRead);
              return (
                <li key={group.id}>
                  <button
                    type="button"
                    onClick={() => openGroup(group)}
                    aria-current={active ? "true" : undefined}
                    className={`flex min-h-[60px] w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left transition ${
                      active ? "bg-primary/10" : "hover:bg-accent"
                    }`}
                  >
                    <span className={`relative flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${active ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"}`}>
                      <Hash className="h-4 w-4" aria-hidden="true" />
                      {isUnread && (
                        <span
                          className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-primary ring-2 ring-card"
                          aria-label="Unread messages"
                        />
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center justify-between gap-2">
                        <span className={`truncate text-sm ${isUnread ? "font-bold text-foreground" : active ? "font-semibold text-primary" : "font-semibold text-foreground"}`}>
                          {group.name}
                        </span>
                        {isUnread && <span className="h-2 w-2 shrink-0 rounded-full bg-primary" aria-hidden="true" />}
                      </span>
                      <span className={`block truncate text-xs tabular-nums ${isUnread ? "font-medium text-foreground" : "text-muted-foreground"}`}>
                        {group.member_count} members · {group.last_message?.content ?? "No messages"}
                      </span>
                      {status !== "approved" && (
                        <span className="mt-0.5 block text-[11px] font-medium text-amber-700">
                          {status ? statusLabel[status] ?? status : "Not joined"}
                        </span>
                      )}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </aside>

        <section
          aria-label="Group messages"
          className={`min-w-0 flex-1 flex-col ${activeId ? "flex" : "hidden md:flex"}`}
        >
          {activeGroup ? (
            <>
              <header className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-3.5 py-3 sm:px-4">
                <div className="flex min-w-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setActiveId(null)}
                    className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-primary transition hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:hidden"
                    aria-label="Back to groups"
                  >
                    <ChevronLeft className="h-5 w-5" aria-hidden="true" />
                  </button>
                  <div className="min-w-0">
                    <h2 className="truncate text-base sm:text-lg font-bold text-foreground">{activeGroup.name}</h2>
                    <p className="flex items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
                      <Users className="h-3.5 w-3.5" aria-hidden="true" />
                      {activeGroup.member_count} members
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  {activeGroup.my_role === "admin" && (
                    <button
                      type="button"
                      onClick={() => setShowManage(true)}
                      className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-muted-foreground transition hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      aria-label="Manage members"
                    >
                      <UserPlus className="h-5 w-5" aria-hidden="true" />
                    </button>
                  )}
                  {(activeGroup.description || (activeGroup.interests?.length ?? 0) > 0) && (
                    <button
                      type="button"
                      onClick={() => setShowGroupInfo((prev) => !prev)}
                      aria-expanded={showGroupInfo}
                      aria-label="Toggle group details"
                      className={`inline-flex h-10 w-10 items-center justify-center rounded-lg transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                        showGroupInfo ? "bg-primary/10 text-primary" : "text-muted-foreground hover:bg-accent hover:text-foreground"
                      }`}
                    >
                      <Info className="h-5 w-5" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </header>

              {showGroupInfo && (activeGroup.description || (activeGroup.interests?.length ?? 0) > 0) && (
                <div className="shrink-0 border-b border-border bg-muted/40 px-4 py-3 text-xs space-y-2">
                  {activeGroup.description && (
                    <p className="text-foreground leading-relaxed">{activeGroup.description}</p>
                  )}
                  {(activeGroup.interests?.length ?? 0) > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {activeGroup.interests.map((interest) => (
                        <span
                          key={interest}
                          className="rounded-md border border-border bg-card px-2 py-0.5 text-[11px] font-medium text-muted-foreground"
                        >
                          #{interest}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div ref={messagesScrollRef} className="flex-1 space-y-4 overflow-y-auto bg-muted/25 p-3.5 sm:p-5">
                {!loadingMessages && activeId && hasOlderMap[activeId] && (
                  <div className="flex justify-center">
                    <button
                      type="button"
                      onClick={loadOlderMessages}
                      disabled={loadingOlder}
                      className="inline-flex min-h-[36px] items-center gap-2 rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground hover:bg-accent disabled:opacity-60"
                    >
                      {loadingOlder ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : null}
                      {loadingOlder ? "Loading older..." : "Load older messages"}
                    </button>
                  </div>
                )}
                {loadingMessages && (
                  <p className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Loading messages...
                  </p>
                )}
                {!loadingMessages && messagesError && (
                  <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center">
                    <p className="text-sm text-red-700">Could not load messages right now.</p>
                    <button
                      type="button"
                      onClick={() => refetchMessages()}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-accent"
                    >
                      <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                      Retry
                    </button>
                  </div>
                )}
                {!loadingMessages && !messagesError && messages.length === 0 && (
                  <div className="flex h-full flex-col items-center justify-center gap-2.5 p-8 text-center text-muted-foreground">
                    <MessageSquare className="h-9 w-9 text-primary/40" aria-hidden="true" />
                    <p className="text-sm">{canChat ? "No messages yet. Start the conversation." : "You cannot post in this group yet."}</p>
                  </div>
                )}
                {!loadingMessages &&
                  messages.map((message) => {
                    const mine = message.sender_id === user?.id;
                    return (
                      <article key={message.id} className={`flex ${mine ? "justify-end" : "justify-start"}`}>
                        <div className={`max-w-[85%] sm:max-w-[70%] ${mine ? "text-right" : ""}`}>
                          {!mine && (
                            <p className="mb-1 ml-1 text-[11px] font-semibold text-primary">
                              {memberName(message.sender)}
                            </p>
                          )}
                          <p
                            className={`inline-block whitespace-pre-wrap break-words rounded-2xl px-3.5 py-2 text-left text-sm ${
                              mine
                                ? "rounded-tr-sm bg-primary text-primary-foreground"
                                : "rounded-tl-sm border border-border bg-card text-foreground"
                            }`}
                          >
                            {message.content}
                          </p>
                          <p className="mt-1 text-[11px] text-muted-foreground tabular-nums">
                            <time dateTime={message.created_at}>{dayjs(message.created_at).format("HH:mm")}</time>
                          </p>
                        </div>
                      </article>
                    );
                  })}
                <div ref={endRef} />
              </div>

              <AutoSaveStatus
                lastSavedAt={lastSavedAt}
                hasDraft={hasDraft}
                restoredFromDraft={restoredFromDraft}
                compact
                className="border-t border-border/70 bg-card px-3.5 pt-2 sm:px-4"
                onDiscard={() => {
                  clearDraft();
                  setDraft("");
                }}
              />

              <form onSubmit={handleSubmit} className="flex shrink-0 items-center gap-2.5 border-t border-border bg-card p-3 sm:p-4">
                <label htmlFor="group-draft" className="sr-only">Message</label>
                <input
                  id="group-draft"
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  disabled={!canChat}
                  placeholder={canChat ? `Message ${activeGroup.name}...` : "You are not a member of this group"}
                  className="flex-1 min-h-[44px] rounded-xl border border-input bg-background px-3.5 py-2 text-base md:text-sm text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-ring/30 disabled:cursor-not-allowed disabled:opacity-60"
                />
                <button
                  type="submit"
                  disabled={!draft.trim() || send.isPending || !canChat}
                  className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground transition hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
                  aria-label="Send message"
                >
                  {send.isPending ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> : <Send className="h-5 w-5" aria-hidden="true" />}
                </button>
              </form>
            </>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center gap-2.5 bg-muted/20 p-10 text-center">
              <MessageSquare className="h-10 w-10 text-primary/40" aria-hidden="true" />
              <h2 className="text-lg font-semibold text-foreground">Select a group</h2>
              <p className="max-w-sm text-sm text-muted-foreground">Pick a community on the left, request to join a new one, or create your own.</p>
            </div>
          )}
        </section>
      </div>

      {showCreate && (
        <CreateGroupChat
          setShowCreateModal={setShowCreate}
          onCreated={(id) => {
            setActiveId(id);
            qc.invalidateQueries({ queryKey: ["chat", "conversations"] });
          }}
        />
      )}

      {pendingGroup && (
        <Modal onClose={() => setPendingGroup(null)} title={pendingGroup.name ?? "Group"}>
          {(pendingGroup.my_status === null ||
            pendingGroup.my_status === "member_rejected" ||
            pendingGroup.my_status === "admin_rejected" ||
            pendingGroup.my_status === "member_left") && (
            <>
              <h3 className="text-base font-bold text-foreground">Join {pendingGroup.name}</h3>
              <p className="mt-2 text-sm text-muted-foreground">
                {pendingGroup.my_status === null
                  ? "You are not a member yet. Send a request and a group admin will review it."
                  : "You are not currently a member. Send a new request to rejoin."}
              </p>
              <button
                type="button"
                onClick={() => requestJoin.mutate(pendingGroup.id)}
                disabled={requestJoin.isPending}
                className="mt-5 min-h-[44px] w-full sm:w-auto rounded-lg bg-primary px-5 py-2 text-sm font-semibold text-primary-foreground transition hover:bg-primary/90 disabled:opacity-60"
              >
                {requestJoin.isPending ? "Sending..." : "Request to join"}
              </button>
            </>
          )}

          {pendingGroup.my_status === "admin_approval_pending" && (
            <>
              <h3 className="text-base font-bold text-foreground">Approval pending</h3>
              <p className="mt-2 text-sm text-muted-foreground">Your request to join <strong>{pendingGroup.name}</strong> is waiting for an admin.</p>
            </>
          )}

          {pendingGroup.my_status === "member_joining_pending" && (
            <>
              <h3 className="text-base font-bold text-foreground">Group invitation</h3>
              <p className="mt-2 text-sm text-muted-foreground">You have been invited to join <strong>{pendingGroup.name}</strong>.</p>
              <div className="mt-5 flex flex-col-reverse sm:flex-row gap-2.5">
                <button
                  type="button"
                  onClick={() => respond.mutate({ conversationId: pendingGroup.id, accept: false })}
                  disabled={respond.isPending}
                  className="min-h-[44px] rounded-lg border border-border px-5 py-2 text-sm font-semibold text-foreground transition hover:bg-accent disabled:opacity-60"
                >
                  Decline
                </button>
                <button
                  type="button"
                  onClick={() => respond.mutate({ conversationId: pendingGroup.id, accept: true })}
                  disabled={respond.isPending}
                  className="min-h-[44px] rounded-lg bg-primary px-5 py-2 text-sm font-semibold text-primary-foreground transition hover:bg-primary/90 disabled:opacity-60"
                >
                  Accept
                </button>
              </div>
            </>
          )}
        </Modal>
      )}

      {showManage && activeGroup && (
        <Modal onClose={() => setShowManage(false)} title="Manage members">
          <section aria-labelledby="join-requests">
            <h3 id="join-requests" className="text-sm font-semibold text-muted-foreground tabular-nums">
              Join requests ({joinRequests.length})
            </h3>
            {joinRequests.length === 0 && <p className="mt-2 text-sm text-muted-foreground">No pending requests.</p>}
            <ul className="mt-2 space-y-2">
              {joinRequests.map((member) => (
                <li key={member.user_id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3">
                  <span className="text-sm font-medium text-foreground">{memberName(member.profile)}</span>
                  <span className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => review.mutate({ userId: member.user_id, approve: true })}
                      className="min-h-[38px] rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-emerald-700"
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      onClick={() => review.mutate({ userId: member.user_id, approve: false })}
                      className="min-h-[38px] rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-red-700"
                    >
                      Reject
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          </section>

          <section aria-labelledby="invite-members" className="mt-6 border-t border-border pt-4">
            <h3 id="invite-members" className="text-sm font-semibold text-muted-foreground">Invite members</h3>
            <div className="relative mt-2">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <input
                type="search"
                value={inviteSearch}
                onChange={(e) => setInviteSearch(e.target.value)}
                placeholder="Search members by name..."
                aria-label="Search members to invite"
                className="w-full min-h-[44px] md:min-h-[40px] rounded-lg border border-input bg-background py-2 pl-9 pr-3 text-base md:text-sm text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-ring/30"
              />
            </div>
            <ul className="mt-2 max-h-56 space-y-2 overflow-y-auto">
              {inviteCandidates.filter((m) => m.id !== user?.id).length === 0 && (
                <li className="py-2 text-sm text-muted-foreground">No members found.</li>
              )}
              {inviteCandidates
                .filter((member) => member.id !== user?.id)
                .map((member) => {
                  const status = memberStatusMap.get(member.id);
                  const isBlocked =
                    status === "approved" ||
                    status === "member_joining_pending" ||
                    status === "admin_approval_pending";
                  const buttonLabel =
                    status === "approved"
                      ? "Member"
                      : status === "member_joining_pending"
                        ? "Invited"
                        : status === "admin_approval_pending"
                          ? "Pending"
                          : status
                            ? "Re-invite"
                            : "Invite";
                  return (
                    <li key={member.id} className="flex items-center justify-between gap-2 rounded-lg border border-border p-3">
                      <span className="text-sm text-foreground truncate">{memberName(member as GroupMember["profile"])}</span>
                      <button
                        type="button"
                        onClick={() => invite.mutate(member.id)}
                        disabled={isBlocked || invite.isPending}
                        className="min-h-[38px] shrink-0 rounded-lg border border-primary px-3 py-1.5 text-xs font-semibold text-primary transition hover:bg-primary hover:text-primary-foreground disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {buttonLabel}
                      </button>
                    </li>
                  );
                })}
            </ul>
          </section>
        </Modal>
      )}
    </div>
  );
};