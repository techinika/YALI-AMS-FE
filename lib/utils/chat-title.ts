import type { ConversationSummary, SenderProfile } from "@/lib/data/chat";

export function formatMemberName(profile?: SenderProfile | null): string {
  if (!profile) return "Unknown member";
  return [profile.first_name, profile.last_name].filter(Boolean).join(" ").trim() || "Unknown member";
}

export function getConversationTitle(
  conversation?: ConversationSummary | null,
  fallbackPeer?: SenderProfile | null
): string {
  if (conversation?.type === "community") return "Community chat";
  if (conversation?.peer) return formatMemberName(conversation.peer);
  if (fallbackPeer) return formatMemberName(fallbackPeer);
  if (conversation?.name) return conversation.name;
  return "Conversation";
}

export function upsertDirectConversationCache(
  conversations: ConversationSummary[] | undefined,
  {
    conversationId,
    peer,
  }: {
    conversationId: string;
    peer?: SenderProfile | null;
  }
): ConversationSummary[] {
  const existingList = Array.isArray(conversations) ? conversations : [];
  const existing = existingList.find((c) => c.id === conversationId);

  if (existing) {
    if (!peer || existing.peer) return existingList;
    return existingList.map((c) => (c.id === conversationId ? { ...c, peer } : c));
  }

  const seeded: ConversationSummary = {
    id: conversationId,
    type: "private",
    name: null,
    description: null,
    interests: [],
    created_at: new Date().toISOString(),
    member_count: 2,
    my_role: "admin",
    my_status: "approved",
    peer: peer ?? null,
    last_message: null,
  };

  return [seeded, ...existingList];
}
