"use client";

import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";
import { Trash2 } from "lucide-react";
import { AutoSaveStatus } from "../parts/AutoSaveStatus";
import { CustomInputError } from "../ui/input-error";
import { toastError, toastSuccess } from "@/lib/toast";
import { readStoredDraft, useFormAutoSave } from "@/lib/hooks/use-form-autosave";
import {
  createTrack,
  deleteTrack,
  isDefaultReference,
  listTracksAdmin,
} from "@/lib/data/reference-admin";

const TRACK_DRAFT_KEY = "yali.draft.data.track";
const emptyTrackDraft = { name: "" };

export default function Tracks() {
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const [error, setError] = useState<string | undefined>();
  const [hydrated, setHydrated] = useState(false);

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

  const { data: tracks = [], isLoading, isError } = useQuery({
    queryKey: ["admin", "tracks"],
    queryFn: async () => {
      const { data, error: err } = await listTracksAdmin();
      if (err) throw err;
      return data ?? [];
    },
  });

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
    mutationFn: deleteTrack,
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["admin", "tracks"] });
      await qc.invalidateQueries({ queryKey: ["ref", "tracks"] });
      toastSuccess("Track deleted successfully!");
    },
    onError: (err: Error) => toastError(err.message || "Failed to delete track."),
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
          <h2 id="track-list" className="mb-4 border-b border-border pb-2 text-base font-semibold text-foreground">
            Tracks
          </h2>

          {isLoading && <p className="py-6 text-center text-sm text-muted-foreground">Loading tracks...</p>}
          {isError && <p className="py-6 text-center text-sm text-red-600">Failed to load tracks.</p>}
          {!isLoading && !isError && tracks.length === 0 && (
            <p className="py-6 text-center text-sm text-muted-foreground">No tracks found.</p>
          )}

          {!isLoading && !isError && tracks.length > 0 && (
            <>
              <div className="space-y-2.5 md:hidden">
                {tracks.map((track) => {
                  const isDefault = isDefaultReference(track.name);
                  return (
                    <div key={track.id} className="flex items-center justify-between gap-3 rounded-lg border border-border bg-card p-3.5">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-foreground truncate">{track.name}</p>
                        <p className="text-[11px] text-muted-foreground mt-0.5 tabular-nums">
                          {track.created_at ? dayjs(track.created_at).format("DD-MM-YYYY") : "—"}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => remove.mutate(track.id)}
                        disabled={isDefault || remove.isPending}
                        aria-label={isDefault ? "Default track cannot be deleted" : `Delete ${track.name}`}
                        className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-red-600 text-white transition hover:bg-red-700 disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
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
                    {tracks.map((track) => {
                      const isDefault = isDefaultReference(track.name);
                      return (
                        <tr key={track.id}>
                          <td className="whitespace-nowrap px-4 py-3 font-medium text-foreground">{track.name}</td>
                          <td className="whitespace-nowrap px-4 py-3 text-muted-foreground tabular-nums">
                            {track.created_at ? dayjs(track.created_at).format("DD-MM-YYYY") : "—"}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-right">
                            <button
                              type="button"
                              onClick={() => remove.mutate(track.id)}
                              disabled={isDefault || remove.isPending}
                              title={isDefault ? "Cannot delete the default track" : "Delete track"}
                              aria-label={`Delete ${track.name}`}
                              className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-red-600 text-white transition hover:bg-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground"
                            >
                              <Trash2 className="h-4 w-4" aria-hidden="true" />
                            </button>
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