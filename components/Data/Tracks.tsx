"use client";

import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";
import { Check, Edit2, RefreshCw, Search, Trash2, X } from "lucide-react";
import { AutoSaveStatus } from "../parts/AutoSaveStatus";
import ConfirmModal from "../parts/models/confirmModal";
import { CustomInputError } from "../ui/input-error";
import { toastError, toastSuccess } from "@/lib/toast";
import { readStoredDraft, useFormAutoSave } from "@/lib/hooks/use-form-autosave";
import {
  createTrack,
  deleteTrack,
  isDefaultReference,
  listTracksAdmin,
  updateTrack,
} from "@/lib/data/reference-admin";

const TRACK_DRAFT_KEY = "yali.draft.data.track";
const emptyTrackDraft = { name: "" };

export default function Tracks() {
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const [error, setError] = useState<string | undefined>();
  const [hydrated, setHydrated] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; name: string } | null>(null);
  const [search, setSearch] = useState("");

  const draftValues = useMemo(() => ({ name }), [name]);
  const { lastSavedAt, hasDraft, restoredFromDraft, markRestored, clearDraft } = useFormAutoSave({
    storageKey: TRACK_DRAFT_KEY,
    values: draftValues,
    baseline: emptyTrackDraft,
    enabled: hydrated,
    hasContent: (v) => v.name.trim().length > 0,
  });

  useEffect(() => {
    const stored = readStoredDraft<{ name?: string }>(TRACK_DRAFT_KEY);
    if (stored?.data?.name?.trim()) {
      setName(stored.data.name);
      markRestored(true);
    }
    setHydrated(true);
  }, [markRestored]);

  const { data: tracks = [], isLoading, isError, refetch } = useQuery({
    queryKey: ["admin", "tracks"],
    queryFn: async () => {
      const { data, error: err } = await listTracksAdmin();
      if (err) throw err;
      return data ?? [];
    },
  });

  const filteredTracks = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return tracks;
    return tracks.filter((t) => t.name.toLowerCase().includes(q));
  }, [tracks, search]);

  const create = useMutation({
    mutationFn: createTrack,
    onSuccess: async () => {
      clearDraft();
      setName("");
      setError(undefined);
      await qc.invalidateQueries({ queryKey: ["admin", "tracks"] });
      await qc.invalidateQueries({ queryKey: ["ref", "tracks"] });
      toastSuccess("Track added successfully!");
    },
    onError: (err: Error) => toastError(err.message || "Failed to add track. It might already exist."),
  });

  const remove = useMutation({
    mutationFn: async (id: string) => {
      const { error: err } = await deleteTrack(id);
      if (err) throw err;
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["admin", "tracks"] });
      await qc.invalidateQueries({ queryKey: ["ref", "tracks"] });
      setDeleteTarget(null);
      toastSuccess("Track deleted successfully!");
    },
    onError: (err: Error) => toastError(err.message || "Failed to delete track."),
  });

  const update = useMutation({
    mutationFn: ({ id, name: nextName }: { id: string; name: string }) =>
      updateTrack(id, { name: nextName }),
    onSuccess: async () => {
      setEditingId(null);
      await qc.invalidateQueries({ queryKey: ["admin", "tracks"] });
      await qc.invalidateQueries({ queryKey: ["ref", "tracks"] });
      toastSuccess("Track updated successfully!");
    },
    onError: (err: Error) => toastError(err.message || "Failed to update track."),
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError("Track name is required.");
      return;
    }
    create.mutate({ name });
  };

  return (
    <div className="rounded-xl border border-border bg-card p-5 sm:p-6">
      {deleteTarget && (
        <ConfirmModal
          title="Delete track"
          description={`Are you sure you want to delete "${deleteTarget.name}"?`}
          confirmText="Delete"
          cancelText="Cancel"
          isLoading={remove.isPending}
          action={() => remove.mutate(deleteTarget.id)}
          closeModal={() => !remove.isPending && setDeleteTarget(null)}
        />
      )}
      <div className="flex flex-col gap-5 lg:flex-row">
        <section aria-labelledby="add-track" className="h-fit rounded-xl border border-border bg-background p-4 sm:p-5 lg:w-1/3">
          <h2 id="add-track" className="mb-4 border-b border-border pb-2 text-base font-semibold text-foreground">
            Add track
          </h2>
          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            <AutoSaveStatus
              lastSavedAt={lastSavedAt}
              hasDraft={hasDraft}
              restoredFromDraft={restoredFromDraft}
              compact
              className="border-b border-border pb-2"
              onDiscard={() => {
                clearDraft();
                setName("");
                setError(undefined);
              }}
            />
            <div>
              <label htmlFor="track-name" className="mb-1.5 block text-sm font-medium text-foreground">
                Track name
              </label>
              <input
                id="track-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                aria-invalid={Boolean(error)}
                className="w-full min-h-[44px] sm:min-h-[40px] rounded-lg border border-input bg-card px-3 py-2 text-base md:text-sm text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-ring/30"
                required
              />
              <CustomInputError error={error} />
            </div>
            <button
              type="submit"
              disabled={create.isPending || !name.trim()}
              className="w-full min-h-[44px] rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {create.isPending ? "Adding..." : "Add track"}
            </button>
          </form>
        </section>

        <section aria-labelledby="track-list" className="rounded-xl border border-border bg-background p-4 sm:p-5 lg:w-2/3">
          <div className="mb-4 flex flex-col gap-3 border-b border-border pb-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-baseline gap-2">
              <h2 id="track-list" className="text-base font-semibold text-foreground">
                Tracks
              </h2>
              <span className="text-xs text-muted-foreground tabular-nums">
                {filteredTracks.length} of {tracks.length}
              </span>
            </div>
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter tracks..."
                aria-label="Filter tracks"
                className="w-full min-h-[38px] rounded-lg border border-input bg-card pl-9 pr-3 py-1.5 text-sm text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-ring/30"
              />
            </div>
          </div>

          {isLoading && <p className="py-6 text-center text-sm text-muted-foreground">Loading tracks...</p>}
          {isError && (
            <div className="py-6 text-center space-y-2">
              <p className="text-sm text-red-600">Failed to load tracks.</p>
              <button
                type="button"
                onClick={() => refetch()}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-semibold text-foreground hover:bg-accent"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" /> Retry
              </button>
            </div>
          )}
          {!isLoading && !isError && filteredTracks.length === 0 && (
            <p className="py-6 text-center text-sm text-muted-foreground">
              {search.trim() ? "No tracks match your filter." : "No tracks found."}
            </p>
          )}

          {!isLoading && !isError && filteredTracks.length > 0 && (
            <>
              <div className="space-y-2.5 md:hidden">
                {filteredTracks.map((track) => {
                  const isDefault = isDefaultReference(track.name);
                  const isEditing = editingId === track.id;
                  return (
                    <div key={track.id} className="rounded-lg border border-border bg-card p-3.5">
                      {isEditing ? (
                        <div className="space-y-2">
                          <input
                            type="text"
                            aria-label="Track name"
                            value={editName}
                            onChange={(e) => setEditName(e.target.value)}
                            className="w-full min-h-[40px] rounded-lg border border-input bg-background px-3 py-1.5 text-sm text-foreground"
                          />
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setEditingId(null)}
                              className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-border px-3 text-xs font-semibold text-foreground hover:bg-accent"
                            >
                              <X className="h-3.5 w-3.5" aria-hidden="true" /> Cancel
                            </button>
                            <button
                              type="button"
                              disabled={update.isPending || !editName.trim()}
                              onClick={() => update.mutate({ id: track.id, name: editName })}
                              className="inline-flex min-h-[38px] items-center gap-1 rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                            >
                              <Check className="h-3.5 w-3.5" aria-hidden="true" /> Save
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-foreground truncate">{track.name}</p>
                            <p className="text-[11px] text-muted-foreground mt-0.5 tabular-nums">
                              {track.created_at ? dayjs(track.created_at).format("DD-MM-YYYY") : "—"}
                            </p>
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingId(track.id);
                                setEditName(track.name);
                              }}
                              disabled={isDefault}
                              aria-label={isDefault ? "Default track cannot be edited" : `Edit ${track.name}`}
                              className="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-border bg-card text-foreground transition hover:bg-accent disabled:cursor-not-allowed disabled:opacity-40"
                            >
                              <Edit2 className="h-4 w-4" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget({ id: track.id, name: track.name })}
                              disabled={isDefault || remove.isPending}
                              aria-label={isDefault ? "Default track cannot be deleted" : `Delete ${track.name}`}
                              className="inline-flex h-11 w-11 items-center justify-center rounded-lg bg-red-600 text-white transition hover:bg-red-700 disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground"
                            >
                              <Trash2 className="h-4 w-4" aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="hidden md:block overflow-x-auto">
                <table className="min-w-full divide-y divide-border text-sm">
                  <thead>
                    <tr>
                      <th scope="col" className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-muted-foreground">Name</th>
                      <th scope="col" className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-muted-foreground">Created</th>
                      <th scope="col" className="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wider text-muted-foreground">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {filteredTracks.map((track) => {
                      const isDefault = isDefaultReference(track.name);
                      const isEditing = editingId === track.id;
                      return (
                        <tr key={track.id}>
                          <td className="px-4 py-3 font-medium text-foreground">
                            {isEditing ? (
                              <input
                                type="text"
                                aria-label="Track name"
                                value={editName}
                                onChange={(e) => setEditName(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter" && editName.trim()) {
                                    update.mutate({ id: track.id, name: editName });
                                  } else if (e.key === "Escape") {
                                    setEditingId(null);
                                  }
                                }}
                                className="w-full min-w-[160px] rounded-md border border-input bg-background px-2.5 py-1.5 text-sm"
                              />
                            ) : (
                              <span className="whitespace-nowrap">{track.name}</span>
                            )}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-muted-foreground tabular-nums">
                            {track.created_at ? dayjs(track.created_at).format("DD-MM-YYYY") : "—"}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              {isEditing ? (
                                <>
                                  <button
                                    type="button"
                                    disabled={update.isPending || !editName.trim()}
                                    onClick={() => update.mutate({ id: track.id, name: editName })}
                                    aria-label={`Save ${track.name}`}
                                    className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-600 text-white transition hover:bg-emerald-700 disabled:opacity-50"
                                  >
                                    <Check className="h-4 w-4" aria-hidden="true" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setEditingId(null)}
                                    aria-label="Cancel editing"
                                    className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-card text-foreground transition hover:bg-accent"
                                  >
                                    <X className="h-4 w-4" aria-hidden="true" />
                                  </button>
                                </>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingId(track.id);
                                      setEditName(track.name);
                                    }}
                                    disabled={isDefault}
                                    title={isDefault ? "Cannot edit the default track" : "Edit track"}
                                    aria-label={`Edit ${track.name}`}
                                    className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-card text-foreground transition hover:bg-accent disabled:cursor-not-allowed disabled:opacity-40"
                                  >
                                    <Edit2 className="h-4 w-4" aria-hidden="true" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setDeleteTarget({ id: track.id, name: track.name })}
                                    disabled={isDefault || remove.isPending}
                                    title={isDefault ? "Cannot delete the default track" : "Delete track"}
                                    aria-label={`Delete ${track.name}`}
                                    className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-red-600 text-white transition hover:bg-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground"
                                  >
                                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                                  </button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}