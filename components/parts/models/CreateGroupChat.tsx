"use client";

import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Check, Search, X } from "lucide-react";
import { AutoSaveStatus } from "@/components/parts/AutoSaveStatus";
import { createGroupConversation } from "@/lib/data/chat";
import { listProfiles } from "@/lib/data/profiles";
import { toastError, toastSuccess } from "@/lib/toast";
import { readStoredDraft, useFormAutoSave } from "@/lib/hooks/use-form-autosave";

type MemberLike = {
  id: string;
  firstName?: string | null;
  lastName?: string | null;
  first_name?: string | null;
  last_name?: string | null;
};

function memberName(member: MemberLike) {
  return [member.firstName ?? member.first_name, member.lastName ?? member.last_name].filter(Boolean).join(" ") || "Member";
}

const CREATE_GROUP_DRAFT_KEY = "yali.draft.create-group";

function CreateGroupChat({
  setShowCreateModal,
  members = [],
  onCreated,
}: {
  setShowCreateModal: React.Dispatch<React.SetStateAction<boolean>>;
  user?: unknown;
  members?: MemberLike[];
  source?: string;
  groupRefetching?: unknown;
  onCreated?: (conversationId: string) => void;
}) {
  const [name, setName] = useState("");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [hydrated, setHydrated] = useState(false);

  const initialMemberIds = useMemo(() => members.map((m) => m.id), [members]);
  const draftBaseline = useMemo(
    () => ({ name: "", selected: initialMemberIds }),
    [initialMemberIds]
  );
  const draftValues = useMemo(() => ({ name, selected }), [name, selected]);

  const { lastSavedAt, hasDraft, restoredFromDraft, markRestored, clearDraft } = useFormAutoSave({
    storageKey: CREATE_GROUP_DRAFT_KEY,
    values: draftValues,
    baseline: draftBaseline,
    enabled: hydrated,
    hasContent: (v) => v.name.trim().length > 0 || v.selected.length > initialMemberIds.length,
  });

  useEffect(() => {
    const stored = readStoredDraft<{ name?: string; selected?: string[] }>(CREATE_GROUP_DRAFT_KEY);
    const storedName = typeof stored?.data?.name === "string" ? stored.data.name : "";
    const storedSelected = Array.isArray(stored?.data?.selected) ? stored.data.selected : [];
    const mergedSelected = Array.from(new Set([...initialMemberIds, ...storedSelected]));
    const hasRestored =
      storedName.trim().length > 0 || mergedSelected.length > initialMemberIds.length;

    setName(storedName);
    setSelected(mergedSelected);
    markRestored(hasRestored);
    setHydrated(true);
  }, [initialMemberIds, markRestored]);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") setShowCreateModal(false);
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", handler);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handler);
    };
  }, [setShowCreateModal]);

  const { data: directory = [] } = useQuery({
    queryKey: ["chat", "directory", "group", search],
    enabled: search.trim().length > 0,
    queryFn: async () => {
      const { data } = await listProfiles({ search: search.trim(), limit: 8 });
      return data ?? [];
    },
  });

  const candidates = useMemo(() => {
    const map = new Map<string, MemberLike>();
    for (const member of members) map.set(member.id, member);
    for (const profile of directory as unknown as MemberLike[]) map.set(profile.id, profile);
    return Array.from(map.values());
  }, [members, directory]);

  const create = useMutation({
    mutationFn: () =>
      createGroupConversation({
        name,
        memberIds: selected,
      }),
    onSuccess: (conversationId) => {
      clearDraft();
      toastSuccess("Group created successfully!");
      setShowCreateModal(false);
      onCreated?.(conversationId);
    },
    onError: (error: Error) => toastError(error.message || "Failed to create the group."),
  });

  return (
    <div
      className="fixed inset-0 z-[110] flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-group-title"
      onClick={() => setShowCreateModal(false)}
    >
      <div
        className="flex max-h-[90dvh] w-full sm:max-w-lg flex-col overflow-hidden rounded-t-2xl sm:rounded-2xl border border-border bg-card shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-start justify-between border-b border-border px-5 py-4">
          <div>
            <h3 id="create-group-title" className="text-base font-bold text-foreground">New group</h3>
            <p className="text-xs text-muted-foreground">Bring members together around shared interests.</p>
          </div>
          <button
            type="button"
            onClick={() => setShowCreateModal(false)}
            className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-muted-foreground transition hover:bg-accent"
            aria-label="Close"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto space-y-5 p-5">
          <AutoSaveStatus
            lastSavedAt={lastSavedAt}
            hasDraft={hasDraft}
            restoredFromDraft={restoredFromDraft}
            compact
            className="border-b border-border pb-2.5"
            onDiscard={() => {
              clearDraft();
              setName("");
              setSelected(initialMemberIds);
            }}
          />
          <div>
            <label htmlFor="group-name" className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Group name
            </label>
            <input
              id="group-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Next-Gen SaaS Founders"
              className="w-full min-h-[44px] rounded-lg border border-input bg-background px-3.5 py-2 text-sm text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-ring/30"
            />
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label htmlFor="group-member-search" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Members
              </label>
              <span className="text-xs font-semibold text-primary tabular-nums">{selected.length} selected</span>
            </div>
            <div className="relative mb-2.5">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <input
                id="group-member-search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search members..."
                className="w-full min-h-[44px] rounded-lg border border-input bg-background py-2 pl-10 pr-3 text-sm text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-ring/30"
              />
            </div>
            <ul className="max-h-52 space-y-2 overflow-y-auto pr-1">
              {candidates.length === 0 && <li className="py-3 text-center text-xs text-muted-foreground">No members found.</li>}
              {candidates.map((member) => {
                const isSelected = selected.includes(member.id);
                return (
                  <li key={member.id}>
                    <button
                      type="button"
                      onClick={() => setSelected((prev) => (isSelected ? prev.filter((id) => id !== member.id) : [...prev, member.id]))}
                      aria-pressed={isSelected}
                      className={`flex min-h-[48px] w-full items-center gap-3 rounded-lg border px-3 py-2 text-left transition ${
                        isSelected ? "border-primary bg-primary/5" : "border-border hover:bg-accent"
                      }`}
                    >
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground" aria-hidden="true">
                        {memberName(member).charAt(0)}
                      </span>
                      <span className="flex-1 truncate text-sm font-medium text-foreground">{memberName(member)}</span>
                      <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${isSelected ? "border-primary bg-primary text-primary-foreground" : "border-border"}`} aria-hidden="true">
                        {isSelected && <Check className="h-3 w-3" />}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>

        <div className="flex shrink-0 flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5 border-t border-border px-5 py-4">
          <button
            type="button"
            onClick={() => setShowCreateModal(false)}
            className="min-h-[44px] rounded-lg border border-border px-4 py-2 text-sm font-semibold text-foreground transition hover:bg-accent"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => create.mutate()}
            disabled={!name.trim() || create.isPending}
            className="min-h-[44px] rounded-lg bg-primary px-5 py-2 text-sm font-semibold text-primary-foreground transition hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {create.isPending ? "Creating..." : "Create group"}
          </button>
        </div>
      </div>
    </div>
  );
}

export default CreateGroupChat;