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
  createWorkingSector,
  deleteWorkingSector,
  isDefaultReference,
  listWorkingSectorsAdmin,
  updateWorkingSector,
} from "@/lib/data/reference-admin";

const SECTOR_DRAFT_KEY = "yali.draft.data.working-sector";
const emptySectorDraft = { name: "" };

export default function WorkingSector() {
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
    storageKey: SECTOR_DRAFT_KEY,
    values: draftValues,
    baseline: emptySectorDraft,
    enabled: hydrated,
    hasContent: (v) => v.name.trim().length > 0,
  });

  useEffect(() => {
    const stored = readStoredDraft<{ name?: string }>(SECTOR_DRAFT_KEY);
    if (stored?.data?.name?.trim()) {
      setName(stored.data.name);
      markRestored(true);
    }
    setHydrated(true);
  }, [markRestored]);

  const { data: sectors = [], isLoading, isError, refetch } = useQuery({
    queryKey: ["admin", "working_sectors"],
    queryFn: async () => {
      const { data, error: err } = await listWorkingSectorsAdmin();
      if (err) throw err;
      return data ?? [];
    },
  });

  const filteredSectors = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return sectors;
    return sectors.filter((s) => s.name.toLowerCase().includes(q));
  }, [sectors, search]);

  const create = useMutation({
    mutationFn: createWorkingSector,
    onSuccess: async () => {
      clearDraft();
      setName("");
      setError(undefined);
      await qc.invalidateQueries({ queryKey: ["admin", "working_sectors"] });
      await qc.invalidateQueries({ queryKey: ["ref", "working_sectors"] });
      toastSuccess("Working sector added successfully!");
    },
    onError: (err: Error) => toastError(err.message || "Failed to add working sector. It might already exist."),
  });

  const remove = useMutation({
    mutationFn: async (id: string) => {
      const { error: err } = await deleteWorkingSector(id);
      if (err) throw err;
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["admin", "working_sectors"] });
      await qc.invalidateQueries({ queryKey: ["ref", "working_sectors"] });
      setDeleteTarget(null);
      toastSuccess("Working sector deleted successfully!");
    },
    onError: (err: Error) => toastError(err.message || "Failed to delete working sector."),
  });

  const update = useMutation({
    mutationFn: ({ id, name: nextName }: { id: string; name: string }) =>
      updateWorkingSector(id, { name: nextName }),
    onSuccess: async () => {
      setEditingId(null);
      await qc.invalidateQueries({ queryKey: ["admin", "working_sectors"] });
      await qc.invalidateQueries({ queryKey: ["ref", "working_sectors"] });
      toastSuccess("Working sector updated successfully!");
    },
    onError: (err: Error) => toastError(err.message || "Failed to update working sector."),
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError("Working sector name is required.");
      return;
    }
    create.mutate({ name });
  };

  return (
    <div className="rounded-xl border border-border bg-card p-5 sm:p-6">
      {deleteTarget && (
        <ConfirmModal
          title="Delete working sector"
          description={`Are you sure you want to delete "${deleteTarget.name}"?`}
          confirmText="Delete"
          cancelText="Cancel"
          isLoading={remove.isPending}
          action={() => remove.mutate(deleteTarget.id)}
          closeModal={() => !remove.isPending && setDeleteTarget(null)}
        />
      )}
      <div className="flex flex-col gap-5 lg:flex-row">
        <section aria-labelledby="add-working-sector" className="h-fit rounded-xl border border-border bg-background p-4 sm:p-5 lg:w-1/3">
          <h2 id="add-working-sector" className="mb-4 border-b border-border pb-2 text-base font-semibold text-foreground">
            Add working sector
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
              <label htmlFor="working-sector-name" className="mb-1.5 block text-sm font-medium text-foreground">
                Working sector name
              </label>
              <input
                id="working-sector-name"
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
              {create.isPending ? "Adding..." : "Add working sector"}
            </button>
          </form>
        </section>

        <section aria-labelledby="working-sector-list" className="rounded-xl border border-border bg-background p-4 sm:p-5 lg:w-2/3">
          <div className="mb-4 flex flex-col gap-3 border-b border-border pb-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-baseline gap-2">
              <h2 id="working-sector-list" className="text-base font-semibold text-foreground">
                Working sectors
              </h2>
              <span className="text-xs text-muted-foreground tabular-nums">
                {filteredSectors.length} of {sectors.length}
              </span>
            </div>
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter working sectors..."
                aria-label="Filter working sectors"
                className="w-full min-h-[38px] rounded-lg border border-input bg-card pl-9 pr-3 py-1.5 text-sm text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-ring/30"
              />
            </div>
          </div>

          {isLoading && <p className="py-6 text-center text-sm text-muted-foreground">Loading working sectors...</p>}
          {isError && (
            <div className="py-6 text-center space-y-2">
              <p className="text-sm text-red-600">Failed to load working sectors.</p>
              <button
                type="button"
                onClick={() => refetch()}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-semibold text-foreground hover:bg-accent"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" /> Retry
              </button>
            </div>
          )}
          {!isLoading && !isError && filteredSectors.length === 0 && (
            <p className="py-6 text-center text-sm text-muted-foreground">
              {search.trim() ? "No working sectors match your filter." : "No working sectors found."}
            </p>
          )}

          {!isLoading && !isError && filteredSectors.length > 0 && (
            <>
              <div className="space-y-2.5 md:hidden">
                {filteredSectors.map((sector) => {
                  const isDefault = isDefaultReference(sector.name);
                  const isEditing = editingId === sector.id;
                  return (
                    <div key={sector.id} className="rounded-lg border border-border bg-card p-3.5">
                      {isEditing ? (
                        <div className="space-y-2">
                          <input
                            type="text"
                            aria-label="Working sector name"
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
                              onClick={() => update.mutate({ id: sector.id, name: editName })}
                              className="inline-flex min-h-[38px] items-center gap-1 rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                            >
                              <Check className="h-3.5 w-3.5" aria-hidden="true" /> Save
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-foreground truncate">{sector.name}</p>
                            <p className="text-[11px] text-muted-foreground mt-0.5 tabular-nums">
                              {sector.created_at ? dayjs(sector.created_at).format("DD-MM-YYYY") : "—"}
                            </p>
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingId(sector.id);
                                setEditName(sector.name);
                              }}
                              disabled={isDefault}
                              aria-label={isDefault ? "Default sector cannot be edited" : `Edit ${sector.name}`}
                              className="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-border bg-card text-foreground transition hover:bg-accent disabled:cursor-not-allowed disabled:opacity-40"
                            >
                              <Edit2 className="h-4 w-4" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget({ id: sector.id, name: sector.name })}
                              disabled={isDefault || remove.isPending}
                              aria-label={isDefault ? "Default sector cannot be deleted" : `Delete ${sector.name}`}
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
                    {filteredSectors.map((sector) => {
                      const isDefault = isDefaultReference(sector.name);
                      const isEditing = editingId === sector.id;
                      return (
                        <tr key={sector.id}>
                          <td className="px-4 py-3 font-medium text-foreground">
                            {isEditing ? (
                              <input
                                type="text"
                                aria-label="Working sector name"
                                value={editName}
                                onChange={(e) => setEditName(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter" && editName.trim()) {
                                    update.mutate({ id: sector.id, name: editName });
                                  } else if (e.key === "Escape") {
                                    setEditingId(null);
                                  }
                                }}
                                className="w-full min-w-[160px] rounded-md border border-input bg-background px-2.5 py-1.5 text-sm"
                              />
                            ) : (
                              <span className="whitespace-nowrap">{sector.name}</span>
                            )}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-muted-foreground tabular-nums">
                            {sector.created_at ? dayjs(sector.created_at).format("DD-MM-YYYY") : "—"}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              {isEditing ? (
                                <>
                                  <button
                                    type="button"
                                    disabled={update.isPending || !editName.trim()}
                                    onClick={() => update.mutate({ id: sector.id, name: editName })}
                                    aria-label={`Save ${sector.name}`}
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
                                      setEditingId(sector.id);
                                      setEditName(sector.name);
                                    }}
                                    disabled={isDefault}
                                    title={isDefault ? "Cannot edit the default working sector" : "Edit working sector"}
                                    aria-label={`Edit ${sector.name}`}
                                    className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-card text-foreground transition hover:bg-accent disabled:cursor-not-allowed disabled:opacity-40"
                                  >
                                    <Edit2 className="h-4 w-4" aria-hidden="true" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setDeleteTarget({ id: sector.id, name: sector.name })}
                                    disabled={isDefault || remove.isPending}
                                    title={isDefault ? "Cannot delete the default working sector" : "Delete working sector"}
                                    aria-label={`Delete ${sector.name}`}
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