"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";
import relativeTime from "dayjs/plugin/relativeTime";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  ChevronLeft,
  Loader2,
  MessageSquare,
  RefreshCw,
  Search,
  Send,
  Settings,
  User,
  Users,
  X,
} from "lucide-react";
import { PageHeader } from "../parts/PageHeader";
import { AutoSaveStatus } from "../parts/AutoSaveStatus";
import { useCurrentUser } from "@/lib/data/use-current-user";
import { readStoredDraft, useFormAutoSave } from "@/lib/hooks/use-form-autosave";
import {
  getDirectConversationPeer,
  getOrCreateDirectConversation,
  listConversationMessages,
  listMyConversations,
  searchConversationMessages,
  sendMessage,
  subscribeToConversation,
  type ChatMessage,
  type ConversationSummary,
} from "@/lib/data/chat";
import { getMyProfile, listProfiles } from "@/lib/data/profiles";
import { loadChatLastReadMap, saveChatLastRead } from "@/lib/utils/chat-read";
import {
  formatMemberName,
  getConversationTitle,
  upsertDirectConversationCache,
} from "@/lib/utils/chat-title";
import { toastError } from "@/lib/toast";

dayjs.extend(relativeTime);

type ProfileLite = {
  id: string;
  first_name: string | null;
  last_name: string | null;
  avatar_path: string | null;
};

const fullName = formatMemberName;
const conversationTitle = getConversationTitle;

function Avatar({ name, src }: { name: string; src?: string | null }) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [src]);

  const initials = name
    .split(" ")
    .map((part) => part[0])
    .filter(Boolean)
    .join("")
    .slice(0, 2)
    .toUpperCase();

  if (src && !imgFailed) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={src}
        alt=""
        onError={() => setImgFailed(true)}
        className="h-9 w-9 shrink-0 rounded-full object-cover"
      />
    );
  }
  return (
    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground" aria-hidden="true">
      {initials || "?"}
    </span>
  );
}

export default function IndividualChatPage() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const qc = useQueryClient();
  const { user } = useCurrentUser();

  const initialRecipient = searchParams.get("rid") ?? "all";
  const [currentId, setCurrentId] = useState(initialRecipient);
  const [mobileView, setMobileView] = useState<"list" | "thread">(
    initialRecipient !== "all" ? "thread" : "list"
  );
  const [chatSearch, setChatSearch] = useState("");
  const [userSearch, setUserSearch] = useState("");
  const [messageSearch, setMessageSearch] = useState("");
  const [debouncedMessageSearch, setDebouncedMessageSearch] = useState("");
  const [showMobileMsgSearch, setShowMobileMsgSearch] = useState(false);
  const [draft, setDraft] = useState("");
  const [lastReadMap, setLastReadMap] = useState<Record<string, string>>({});
  const messagesScrollRef = useRef<HTMLDivElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const lastMessageId = useRef<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedMessageSearch(messageSearch.trim()), 300);
    return () => clearTimeout(timer);
  }, [messageSearch]);

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      setLastReadMap(loadChatLastReadMap(user?.id));
    });
    return () => cancelAnimationFrame(frame);
  }, [user?.id]);

  useEffect(() => {
    const rid = searchParams.get("rid") ?? "all";
    setCurrentId(rid);
    if (rid !== "all") {
      setMobileView("thread");
    }
  }, [searchParams]);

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
    isLoading: loadingConversations,
    isError: conversationsError,
    refetch: refetchConversations,
  } = useQuery({
    queryKey: ["chat", "conversations"],
    queryFn: listMyConversations,
  });

  const { data: directory = [], isLoading: loadingDirectory } = useQuery({
    queryKey: ["chat", "directory", userSearch],
    enabled: userSearch.trim().length > 0,
    queryFn: async () => {
      const { data } = await listProfiles({ search: userSearch.trim(), limit: 8 });
      return (data ?? []) as unknown as ProfileLite[];
    },
  });

  const [pendingPeers, setPendingPeers] = useState<Record<string, ProfileLite>>({});
  const community = conversations.find((c) => c.type === "community") ?? null;
  const activeConversation: ConversationSummary | null =
    currentId === "all"
      ? community
      : conversations.find((c) => c.id === currentId) ?? null;

  const { data: fallbackPeer = null, isLoading: loadingFallbackPeer } = useQuery({
    queryKey: ["chat", "direct-peer", currentId, user?.id],
    enabled: Boolean(
      currentId &&
        currentId !== "all" &&
        user?.id &&
        !pendingPeers[currentId] &&
        (!activeConversation || (activeConversation.type === "private" && !activeConversation.peer))
    ),
    queryFn: () => getDirectConversationPeer(currentId, user?.id),
  });

  const activePeer =
    activeConversation?.peer ??
    (currentId !== "all" ? pendingPeers[currentId] ?? fallbackPeer : null);

  const mobileViewRef = useRef(mobileView);
  useEffect(() => {
    mobileViewRef.current = mobileView;
  }, [mobileView]);

  const isThreadVisibleOnScreen = () => {
    if (typeof window === "undefined") return false;
    return window.matchMedia("(min-width: 768px)").matches || mobileViewRef.current === "thread";
  };

  useEffect(() => {
    if (!user?.id || !activeConversation?.id) return;
    if (!isThreadVisibleOnScreen()) return;
    const convId = activeConversation.id;
    const frame = requestAnimationFrame(() => {
      setLastReadMap(saveChatLastRead(user.id, convId));
    });
    return () => cancelAnimationFrame(frame);
  }, [user?.id, activeConversation?.id, mobileView]);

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
    queryKey: ["chat", "messages", activeConversation?.id ?? currentId],
    enabled: Boolean(activeConversation?.id),
    queryFn: async () => {
      const id = activeConversation!.id;
      const rows = await listConversationMessages(id, { limit: CHAT_PAGE_SIZE });
      setHasOlderMap((prev) => ({ ...prev, [id]: rows.length >= CHAT_PAGE_SIZE }));
      return rows;
    },
  });

  const { data: serverSearchResults, isFetching: searchingMessages } = useQuery({
    queryKey: ["chat", "search", activeConversation?.id, debouncedMessageSearch],
    enabled: Boolean(activeConversation?.id && debouncedMessageSearch.length >= 2),
    queryFn: () => searchConversationMessages(activeConversation!.id, debouncedMessageSearch, 50),
  });

  const [hydratedConvKey, setHydratedConvKey] = useState<string | null>(null);
  const draftKey = activeConversation?.id ? `yali.draft.chat.${activeConversation.id}` : null;
  const draftValue = useMemo(() => ({ text: draft }), [draft]);
  const emptyDraftValue = useMemo(() => ({ text: "" }), []);

  const { lastSavedAt, hasDraft, restoredFromDraft, markRestored, clearDraft } = useFormAutoSave({
    storageKey: draftKey,
    values: draftValue,
    baseline: emptyDraftValue,
    debounceMs: 800,
    enabled: Boolean(draftKey) && hydratedConvKey === draftKey,
    hasContent: (v) => v.text.trim().length > 0,
  });

  useEffect(() => {
    if (!draftKey) {
      setHydratedConvKey(null);
      return;
    }
    const stored = readStoredDraft<{ text?: string }>(draftKey);
    const nextText = typeof stored?.data?.text === "string" ? stored.data.text : "";
    setDraft(nextText);
    markRestored(nextText.trim().length > 0);
    setHydratedConvKey(draftKey);
  }, [draftKey, markRestored]);

  const send = useMutation({
    mutationFn: (content: string) => sendMessage(activeConversation!.id, content),
    onMutate: async (content) => {
      const convId = activeConversation?.id ?? currentId;
      const key = ["chat", "messages", convId];
      await qc.cancelQueries({ queryKey: key });
      const previous = qc.getQueryData<ChatMessage[]>(key);
      const optimisticId = `optimistic-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      pendingOptimisticRef.current.push({ id: optimisticId, content });
      const optimistic: ChatMessage = {
        id: optimisticId,
        conversation_id: activeConversation?.id ?? "",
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
    onSuccess: (saved, _content, context) => {
      if (context?.optimisticId) {
        pendingOptimisticRef.current = pendingOptimisticRef.current.filter(
          (entry) => entry.id !== context.optimisticId
        );
      }
      const targetConvId = context?.convId ?? activeConversation?.id ?? currentId;
      qc.setQueryData<ChatMessage[]>(["chat", "messages", targetConvId], (prev) => {
        const list = (prev ?? []).filter((m) => m.id !== context?.optimisticId);
        return list.some((m) => m.id === saved.id) ? list : [...list, saved];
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
    if (!activeConversation?.id) return;
    const conversationId = activeConversation.id;
    const unsubscribe = subscribeToConversation(conversationId, (incoming) => {
      qc.setQueryData<ChatMessage[]>(["chat", "messages", conversationId], (prev) => {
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
      if (user?.id && isThreadVisibleOnScreen()) {
        setLastReadMap(saveChatLastRead(user.id, conversationId));
      }
      qc.invalidateQueries({ queryKey: ["chat", "conversations"] });
    });
    return unsubscribe;
  }, [activeConversation?.id, qc, user?.id]);

  const loadOlderMessages = useCallback(async () => {
    const convId = activeConversation?.id;
    const oldest = messages[0]?.created_at;
    if (!convId || !oldest || loadingOlder) return;
    setLoadingOlder(true);
    const container = messagesScrollRef.current;
    const prevHeight = container?.scrollHeight ?? 0;
    const prevTop = container?.scrollTop ?? 0;
    try {
      const older = await listConversationMessages(convId, { limit: CHAT_PAGE_SIZE, before: oldest });
      setHasOlderMap((prev) => ({ ...prev, [convId]: older.length >= CHAT_PAGE_SIZE }));
      if (older.length > 0) {
        qc.setQueryData<ChatMessage[]>(["chat", "messages", convId], (prev) => {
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
  }, [activeConversation?.id, loadingOlder, messages, qc]);

  const directConversations = useMemo(
    () => conversations.filter((c) => c.type === "community" || c.type === "private"),
    [conversations]
  );

  const filteredConversations = useMemo(() => {
    const term = chatSearch.trim().toLowerCase();
    if (!term) return directConversations;
    return directConversations.filter((c) =>
      conversationTitle(c).toLowerCase().includes(term)
    );
  }, [directConversations, chatSearch]);

  const isServerSearch = debouncedMessageSearch.length >= 2;
  const displayedMessages = useMemo(() => {
    if (isServerSearch && serverSearchResults) {
      return [...serverSearchResults].sort((a, b) => a.created_at.localeCompare(b.created_at));
    }
    const sorted = [...messages].sort((a, b) => a.created_at.localeCompare(b.created_at));
    const term = messageSearch.trim().toLowerCase();
    if (!term) return sorted;
    return sorted.filter((m) => m.content.toLowerCase().includes(term));
  }, [isServerSearch, serverSearchResults, messages, messageSearch]);

  const prevConvIdRef = useRef<string | null>(null);
  useEffect(() => {
    const convId = activeConversation?.id ?? null;
    if (convId !== prevConvIdRef.current) {
      prevConvIdRef.current = convId;
      lastMessageId.current = null;
    }
    if (isServerSearch || messageSearch.trim().length > 0) return;
    const last = displayedMessages.at(-1);
    if (!last) return;
    if (last.id === lastMessageId.current) return;
    lastMessageId.current = last.id;
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [activeConversation?.id, displayedMessages, isServerSearch, messageSearch]);

  const startDirectChat = useCallback(
    async (member: ProfileLite) => {
      try {
        const conversationId = await getOrCreateDirectConversation(member.id);
        setPendingPeers((prev) => ({ ...prev, [conversationId]: member }));
        qc.setQueryData<ConversationSummary[]>(["chat", "conversations"], (prev) =>
          upsertDirectConversationCache(prev, { conversationId, peer: member })
        );
        setUserSearch("");
        setCurrentId(conversationId);
        setMobileView("thread");
        router.push(`${pathname}?rid=${conversationId}`);
        await qc.invalidateQueries({ queryKey: ["chat", "conversations"] });
        await qc.refetchQueries({ queryKey: ["chat", "conversations"], type: "active" });
      } catch (error) {
        toastError(error instanceof Error ? error.message : "Could not start the chat.");
      }
    },
    [pathname, qc, router]
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const body = draft.trim();
    if (!body || !activeConversation || send.isPending) return;
    send.mutate(body);
  };

  const title =
    currentId === "all"
      ? "Community chat"
      : activeConversation
        ? conversationTitle(activeConversation, activePeer)
        : activePeer
          ? fullName(activePeer)
          : loadingConversations || loadingFallbackPeer
            ? "Loading conversation..."
            : "Conversation";
  const subtitle =
    currentId === "all" || activeConversation?.type === "community"
      ? `${activeConversation?.member_count ?? 0} members`
      : activeConversation?.type === "group"
        ? `${activeConversation.member_count} members`
        : "Direct message";

  return (
    <div className="space-y-6">
      <PageHeader
        title="Conversations"
        description="Chat with the community and message members privately."
        actionTitle="Settings"
        onAction={() => router.push("/dashboard/settings")}
        loading={false}
        Icon={Settings}
        disabled={false}
      />

      <div className="flex h-[calc(100dvh-11rem)] min-h-[440px] md:h-[72vh] flex-col overflow-hidden rounded-xl border border-border bg-card md:flex-row">
        <aside
          aria-label="Conversations"
          className={`w-full shrink-0 flex-col border-b border-border md:flex md:w-80 md:border-b-0 md:border-r ${
            mobileView === "list" ? "flex flex-1 md:flex-initial" : "hidden"
          }`}
        >
          <div className="border-b border-border bg-primary px-4 py-3.5">
            <h2 className="flex items-center text-base font-semibold text-primary-foreground">
              <MessageSquare className="mr-2 h-4 w-4" aria-hidden="true" />
              Chats
            </h2>
          </div>

          <div className="relative space-y-2 border-b border-border bg-muted/40 p-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <input
                type="search"
                value={chatSearch}
                onChange={(e) => setChatSearch(e.target.value)}
                placeholder="Search chats..."
                aria-label="Search chats"
                className="w-full min-h-[44px] md:min-h-[40px] rounded-lg border border-input bg-background py-2 pl-9 pr-3 text-base md:text-sm text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-ring/30"
              />
            </div>
            <div className="relative">
              <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <input
                type="search"
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="Start a chat with a member..."
                aria-label="Find a member to message"
                className="w-full min-h-[44px] md:min-h-[40px] rounded-lg border border-input bg-background py-2 pl-9 pr-3 text-base md:text-sm text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-ring/30"
              />
              {userSearch.trim().length > 0 && (
                <div className="absolute left-0 right-0 top-full z-20 mt-1 max-h-56 overflow-y-auto rounded-lg border border-border bg-popover shadow-lg">
                  {loadingDirectory && <p className="p-3 text-center text-sm text-muted-foreground">Searching...</p>}
                  {!loadingDirectory && directory.length === 0 && (
                    <p className="p-3 text-center text-sm text-muted-foreground">No members found.</p>
                  )}
                  {directory.map((member) => (
                    <button
                      key={member.id}
                      type="button"
                      onClick={() => startDirectChat(member)}
                      className="flex min-h-[48px] w-full items-center gap-3 px-3 py-2 text-left transition hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
                    >
                      <Avatar name={fullName(member)} src={member.avatar_path} />
                      <span className="truncate text-sm font-medium text-foreground">{fullName(member)}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          <ul className="flex-1 overflow-y-auto divide-y divide-border/60">
            {loadingConversations && <li className="p-4 text-center text-sm text-muted-foreground">Loading chats...</li>}
            {!loadingConversations && conversationsError && (
              <li className="p-6 text-center space-y-3">
                <p className="text-sm text-red-700">Could not load conversations right now.</p>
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
            {!loadingConversations && !conversationsError && filteredConversations.length === 0 && (
              <li className="p-6 text-center text-sm text-muted-foreground">No conversations yet.</li>
            )}
            {filteredConversations.map((conversation) => {
              const isMobileList = mobileView === "list";
              const active =
                (currentId === conversation.id || (currentId === "all" && conversation.type === "community")) &&
                (!isMobileList || (typeof window !== "undefined" && window.matchMedia("(min-width: 768px)").matches));
              const label = conversationTitle(conversation, pendingPeers[conversation.id]);
              const lastRead = lastReadMap[conversation.id];
              const isUnread =
                !active &&
                Boolean(conversation.last_message) &&
                conversation.last_message!.sender_id !== user?.id &&
                (!lastRead || conversation.last_message!.created_at > lastRead);
              return (
                <li key={conversation.id}>
                  <button
                    type="button"
                    onClick={() => {
                      const rid = conversation.type === "community" ? "all" : conversation.id;
                      setCurrentId(rid);
                      setMobileView("thread");
                      setLastReadMap(saveChatLastRead(user?.id, conversation.id));
                      router.push(rid === "all" ? pathname : `${pathname}?rid=${rid}`);
                    }}
                    aria-current={active ? "true" : undefined}
                    className={`flex min-h-[60px] w-full items-center gap-3 px-3.5 py-3 text-left transition ${
                      active ? "bg-primary/10" : "hover:bg-accent"
                    }`}
                  >
                    <span className="relative shrink-0">
                      {conversation.type === "community" ? (
                        <span className={`flex h-9 w-9 items-center justify-center rounded-full ${active ? "bg-primary text-primary-foreground" : "bg-muted text-primary"}`}>
                          <Users className="h-4 w-4" aria-hidden="true" />
                        </span>
                      ) : (
                        <Avatar name={label} src={conversation.peer?.avatar_path} />
                      )}
                      {isUnread && (
                        <span
                          className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-primary ring-2 ring-card"
                          aria-label="Unread messages"
                        />
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center justify-between gap-2">
                        <span className={`truncate text-sm ${isUnread ? "font-bold text-foreground" : active ? "font-semibold text-primary" : "font-semibold text-foreground"}`}>{label}</span>
                        {isUnread && <span className="h-2 w-2 shrink-0 rounded-full bg-primary" aria-hidden="true" />}
                      </span>
                      <span className={`block truncate text-xs ${isUnread ? "font-medium text-foreground" : "text-muted-foreground"}`}>
                        {conversation.last_message?.content ?? (conversation.type === "community" ? "Start the conversation..." : "New conversation.")}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </aside>

        <section
          aria-label="Messages"
          className={`min-w-0 flex-1 flex-col ${
            mobileView === "thread" ? "flex" : "hidden md:flex"
          }`}
        >
          <header className="flex shrink-0 flex-col gap-2 border-b border-border bg-card px-3.5 py-3 sm:px-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => setMobileView("list")}
                  className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-primary transition hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:hidden"
                  aria-label="Back to conversations"
                >
                  <ChevronLeft className="h-5 w-5" aria-hidden="true" />
                </button>
                <div className="min-w-0">
                  <h2 className="truncate text-base sm:text-lg font-bold text-foreground">{title}</h2>
                  <p className="text-xs text-muted-foreground tabular-nums">{subtitle}</p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowMobileMsgSearch((prev) => !prev)}
                  className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent sm:hidden"
                  aria-label="Toggle message search"
                  aria-expanded={showMobileMsgSearch}
                >
                  {showMobileMsgSearch ? <X className="h-4 w-4" /> : <Search className="h-4 w-4" />}
                </button>
                <div className="relative hidden w-56 sm:block">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                  <input
                    type="search"
                    value={messageSearch}
                    onChange={(e) => setMessageSearch(e.target.value)}
                    placeholder="Search messages..."
                    aria-label="Search messages"
                    className="w-full min-h-[38px] rounded-lg border border-input bg-muted/40 py-1.5 pl-9 pr-3 text-sm text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-ring/30"
                  />
                </div>
              </div>
            </div>

            {showMobileMsgSearch && (
              <div className="relative sm:hidden">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                <input
                  type="search"
                  value={messageSearch}
                  onChange={(e) => setMessageSearch(e.target.value)}
                  placeholder="Search messages..."
                  aria-label="Search messages"
                  className="w-full min-h-[44px] rounded-lg border border-input bg-muted/40 py-2 pl-9 pr-3 text-base text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-ring/30"
                />
              </div>
            )}
          </header>

          <div ref={messagesScrollRef} className="flex-1 space-y-4 overflow-y-auto bg-muted/25 p-3.5 sm:p-5">
            {isServerSearch && (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-2 text-xs text-muted-foreground">
                <span>
                  {searchingMessages
                    ? `Searching conversation history for "${debouncedMessageSearch}"...`
                    : `Showing ${displayedMessages.length} matching message${displayedMessages.length === 1 ? "" : "s"} across conversation history`}
                </span>
                <button
                  type="button"
                  onClick={() => setMessageSearch("")}
                  className="font-semibold text-primary hover:underline"
                >
                  Clear
                </button>
              </div>
            )}
            {!loadingMessages && !isServerSearch && activeConversation?.id && hasOlderMap[activeConversation.id] && (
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
            {!loadingMessages && !messagesError && displayedMessages.length === 0 && (
              <div className="flex h-full flex-col items-center justify-center gap-2.5 p-8 text-center text-muted-foreground">
                <MessageSquare className="h-9 w-9 text-primary/40" aria-hidden="true" />
                <p className="text-sm">{messageSearch ? "No messages match your search." : "No messages yet. Send one to start the conversation."}</p>
              </div>
            )}
            {!loadingMessages &&
              displayedMessages.map((message) => {
                const mine = message.sender_id === user?.id;
                const name = mine ? "You" : fullName(message.sender);
                return (
                  <article key={message.id} className={`flex w-full gap-2.5 ${mine ? "justify-end" : "justify-start"}`}>
                    {!mine && <Avatar name={name} src={message.sender?.avatar_path} />}
                    <div className={`flex max-w-[82%] flex-col sm:max-w-lg ${mine ? "items-end" : "items-start"}`}>
                      {!mine && currentId === "all" && <span className="mb-1 text-xs font-semibold text-primary">{name}</span>}
                      <p
                        className={`whitespace-pre-wrap break-words rounded-2xl px-3.5 py-2 text-sm ${
                          mine ? "rounded-br-sm bg-primary text-primary-foreground" : "rounded-tl-sm border border-border bg-card text-foreground"
                        }`}
                      >
                        {message.content}
                      </p>
                      <time dateTime={message.created_at} className="mt-1 text-[11px] text-muted-foreground">
                        {dayjs(message.created_at).fromNow()}
                      </time>
                    </div>
                    {mine && <Avatar name={name} src={message.sender?.avatar_path} />}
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
            <label htmlFor="message-draft" className="sr-only">
              Message
            </label>
            <input
              id="message-draft"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={`Message ${title}...`}
              autoComplete="off"
              className="flex-1 min-h-[44px] rounded-xl border border-input bg-background px-3.5 py-2 text-base md:text-sm text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-ring/30"
            />
            <button
              type="submit"
              disabled={!draft.trim() || send.isPending || !activeConversation}
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground transition hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
              aria-label="Send message"
            >
              {send.isPending ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> : <Send className="h-5 w-5" aria-hidden="true" />}
            </button>
          </form>
        </section>
      </div>
    </div>
  );
}

export const dynamic = "force-dynamic";