import { getSupabaseBrowserClient } from "./client";

export type ConversationType = "community" | "private" | "group";
export type MembershipStatus =
  | "admin_approval_pending"
  | "member_joining_pending"
  | "approved"
  | "admin_rejected"
  | "member_rejected"
  | "member_left";

export type SenderProfile = {
  id: string;
  first_name: string | null;
  last_name: string | null;
  avatar_path: string | null;
};

export type ConversationSummary = {
  id: string;
  type: ConversationType;
  name: string | null;
  description: string | null;
  interests: string[];
  created_at: string;
  member_count: number;
  my_role: "member" | "admin" | null;
  my_status: MembershipStatus | null;
  peer: SenderProfile | null;
  last_message: { content: string; created_at: string; sender_id: string } | null;
};

export type ChatMessage = {
  id: string;
  conversation_id: string;
  sender_id: string;
  content: string;
  created_at: string;
  sender: SenderProfile | null;
};

const MESSAGE_SELECT = `
  id, conversation_id, sender_id, content, created_at,
  sender:profiles!messages_sender_id_fkey(id, first_name, last_name, avatar_path)
`;

const senderProfileCache = new Map<string, SenderProfile>();

export async function resolveSenderProfile(senderId: string): Promise<SenderProfile | null> {
  if (!senderId) return null;
  const cached = senderProfileCache.get(senderId);
  if (cached) return cached;

  const supabase = getSupabaseBrowserClient();
  const { data } = await supabase
    .from("profiles")
    .select("id, first_name, last_name, avatar_path")
    .eq("id", senderId)
    .maybeSingle();

  if (!data) return null;
  const profile = data as SenderProfile;
  senderProfileCache.set(senderId, profile);
  return profile;
}

export async function listMyConversations() {
  const supabase = getSupabaseBrowserClient();
  const { data, error } = await supabase.rpc("list_my_conversations");
  if (error) throw error;
  return (data ?? []) as ConversationSummary[];
}

export async function listConversationMessages(
  conversationId: string,
  optsOrLimit: number | { limit?: number; before?: string } = 50
) {
  const limit = typeof optsOrLimit === "number" ? optsOrLimit : (optsOrLimit.limit ?? 50);
  const before = typeof optsOrLimit === "object" ? optsOrLimit.before : undefined;

  const supabase = getSupabaseBrowserClient();
  let query = supabase
    .from("messages")
    .select(MESSAGE_SELECT)
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: false })
    .limit(limit);

  if (before) {
    query = query.lt("created_at", before);
  }

  const { data, error } = await query;
  if (error) throw error;

  const rows = ((data ?? []).reverse() as unknown) as ChatMessage[];
  for (const row of rows) {
    if (row.sender?.id) {
      senderProfileCache.set(row.sender.id, row.sender);
    }
  }
  return rows;
}

export async function searchConversationMessages(
  conversationId: string,
  searchQuery: string,
  limit = 50
) {
  const trimmed = searchQuery.trim();
  if (!trimmed) return [] as ChatMessage[];
  const escaped = trimmed.replace(/[%_]/g, "\\$&");

  const supabase = getSupabaseBrowserClient();
  const { data, error } = await supabase
    .from("messages")
    .select(MESSAGE_SELECT)
    .eq("conversation_id", conversationId)
    .ilike("content", `%${escaped}%`)
    .order("created_at", { ascending: true })
    .limit(limit);

  if (error) throw error;
  const rows = ((data ?? []) as unknown) as ChatMessage[];
  for (const row of rows) {
    if (row.sender?.id) {
      senderProfileCache.set(row.sender.id, row.sender);
    }
  }
  return rows;
}

export async function sendMessage(conversationId: string, content: string) {
  const supabase = getSupabaseBrowserClient();
  const { data: auth } = await supabase.auth.getUser();
  const senderId = auth.user?.id;
  if (!senderId) throw new Error("You must be signed in to send a message.");
  const body = content.trim();
  if (!body) throw new Error("Message cannot be empty.");

  const { data, error } = await supabase
    .from("messages")
    .insert({ conversation_id: conversationId, sender_id: senderId, content: body })
    .select(MESSAGE_SELECT)
    .single();
  if (error) throw error;
  const msg = data as unknown as ChatMessage;
  if (msg.sender?.id) {
    senderProfileCache.set(msg.sender.id, msg.sender);
  }
  return msg;
}

export async function getOrCreateDirectConversation(otherUserId: string) {
  const supabase = getSupabaseBrowserClient();
  const { data, error } = await supabase.rpc("get_or_create_direct_conversation", {
    p_other_user: otherUserId,
  });
  if (error) throw error;
  return data as string;
}

export async function getDirectConversationPeer(
  conversationId: string,
  currentUserId?: string | null
): Promise<SenderProfile | null> {
  if (!conversationId) return null;
  const supabase = getSupabaseBrowserClient();
  let viewerId = currentUserId ?? null;
  if (!viewerId) {
    const { data: auth } = await supabase.auth.getUser();
    viewerId = auth.user?.id ?? null;
  }
  const { data, error } = await supabase
    .from("conversation_members")
    .select(
      "user_id, profile:profiles!conversation_members_user_id_fkey(id, first_name, last_name, avatar_path)"
    )
    .eq("conversation_id", conversationId);
  if (error || !data) return null;
  const rows = data as unknown as Array<{ user_id: string; profile: SenderProfile | null }>;
  const match = rows.find((row) => row.user_id !== viewerId && row.profile);
  const peer = match?.profile ?? null;
  if (peer?.id) senderProfileCache.set(peer.id, peer);
  return peer;
}

export async function createGroupConversation(input: {
  name: string;
  description?: string | null;
  interests?: string[];
  memberIds?: string[];
}) {
  const supabase = getSupabaseBrowserClient();
  const { data, error } = await supabase.rpc("create_group_conversation", {
    p_name: input.name,
    p_description: input.description ?? null,
    p_interests: input.interests ?? [],
    p_member_ids: input.memberIds ?? [],
  });
  if (error) throw error;
  return data as string;
}

export async function requestToJoinGroup(conversationId: string) {
  const supabase = getSupabaseBrowserClient();
  const { error } = await supabase.rpc("request_to_join_group", { p_conversation: conversationId });
  if (error) throw error;
}

export async function respondToGroupInvitation(conversationId: string, accept: boolean) {
  const supabase = getSupabaseBrowserClient();
  const { error } = await supabase.rpc("respond_to_group_invitation", {
    p_conversation: conversationId,
    p_accept: accept,
  });
  if (error) throw error;
}

export async function reviewGroupMember(conversationId: string, userId: string, approve: boolean) {
  const supabase = getSupabaseBrowserClient();
  const { error } = await supabase.rpc("review_group_member", {
    p_conversation: conversationId,
    p_user: userId,
    p_approve: approve,
  });
  if (error) throw error;
}

export async function inviteGroupMember(conversationId: string, userId: string) {
  const supabase = getSupabaseBrowserClient();
  const { error } = await supabase.rpc("invite_group_member", {
    p_conversation: conversationId,
    p_user: userId,
  });
  if (error) throw error;
}

export type GroupMember = {
  user_id: string;
  role: "member" | "admin";
  status: MembershipStatus;
  profile: SenderProfile | null;
};

export async function listGroupMembers(conversationId: string) {
  const supabase = getSupabaseBrowserClient();
  const { data, error } = await supabase
    .from("conversation_members")
    .select(
      "user_id, role, status, profile:profiles!conversation_members_user_id_fkey(id, first_name, last_name, avatar_path)"
    )
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: true });
  if (error) throw error;
  const members = (data ?? []) as unknown as GroupMember[];
  for (const m of members) {
    if (m.profile?.id) senderProfileCache.set(m.profile.id, m.profile);
  }
  return members;
}

export async function listProfilesByIds(ids: string[]) {
  if (ids.length === 0) return new Map<string, SenderProfile>();
  const supabase = getSupabaseBrowserClient();
  const { data, error } = await supabase
    .from("profiles")
    .select("id, first_name, last_name, avatar_path")
    .in("id", ids);
  if (error) throw error;
  const map = new Map<string, SenderProfile>();
  for (const p of (data ?? []) as SenderProfile[]) {
    senderProfileCache.set(p.id, p);
    map.set(p.id, p);
  }
  return map;
}

/**
 * Subscribes to new messages in a conversation, enriching sender profiles via cache
 * so listeners do not need to refetch the entire message history on every message.
 */
export function subscribeToConversation(conversationId: string, onMessage: (message: ChatMessage) => void) {
  const supabase = getSupabaseBrowserClient();
  const channel = supabase
    .channel(`conversation:${conversationId}`)
    .on(
      "postgres_changes",
      { event: "INSERT", schema: "public", table: "messages", filter: `conversation_id=eq.${conversationId}` },
      async (payload) => {
        const raw = payload.new as ChatMessage;
        const sender = raw.sender ?? (await resolveSenderProfile(raw.sender_id).catch(() => null));
        onMessage({ ...raw, sender });
      }
    )
    .subscribe();

  return () => {
    supabase.removeChannel(channel);
  };
}