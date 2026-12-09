export function loadChatLastReadMap(userId?: string): Record<string, string> {
  if (!userId || typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(`yali.chat.lastRead.${userId}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, string>) : {};
  } catch {
    return {};
  }
}

export function saveChatLastRead(
  userId: string | undefined,
  conversationId: string,
  timestamp = new Date().toISOString()
): Record<string, string> {
  const current = loadChatLastReadMap(userId);
  const next = { ...current, [conversationId]: timestamp };
  if (userId && typeof window !== "undefined") {
    try {
      window.localStorage.setItem(`yali.chat.lastRead.${userId}`, JSON.stringify(next));
    } catch {
      // Ignore storage quota / private mode failures
    }
  }
  return next;
}
