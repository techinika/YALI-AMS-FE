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
  createCohort,
  deleteCohort,
  isDefaultReference,
  listCohortsAdmin,
  updateCohort,
} from "@/lib/data/reference-admin";

const COHORT_DRAFT_KEY = "yali.draft.data.cohort";
const emptyCohortDraft = { name: "", description: "" };

export default function Cohorts() {
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [errors, setErrors] = useState<{ name?: string; description?: string }>({});
  const [hydrated, setHydrated] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editName, setEditName] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<{ id: number; name: string } | null>(null);
  const [search, setSearch] = useState("");

  const draftValues = useMemo(() => ({ name, description }), [name, description]);
  const { lastSavedAt, hasDraft, restoredFromDraft, markRestored, clearDraft } = useFormAutoSave({
    storageKey: COHORT_DRAFT_KEY,
    values: draftValues,
    baseline: emptyCohortDraft,
    enabled: hydrated,
    hasContent: (v) => v.name.trim().length > 0 || v.description.trim().length > 0,
  });

  useEffect(() => {
    const stored = readStoredDraft<{ name?: string; description?: string }>(COHORT_DRAFT_KEY);
    if (stored?.data && (stored.data.name?.trim() || stored.data.description?.trim())) {
      setName(stored.data.name ?? "");
      setDescription(stored.data.description ?? "");
      markRestored(true);
    }
    setHydrated(true);
  }, [markRestored]);

  const { data: cohorts = [], isLoading, isError, refetch } = useQuery({
    queryKey: ["admin", "cohorts"],
    queryFn: async () => {
      const { data, error } = await listCohortsAdmin();
      if (error) throw error;
      return data ?? [];
    },
  });

  const filteredCohorts = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return cohorts;
    return cohorts.filter(
      (c) =>
        (c.name ?? "").toLowerCase().includes(q) ||
        (c.description ?? "").toLowerCase().includes(q)
    );
  }, [cohorts, search]);

  const create = useMutation({
    mutationFn: createCohort,
    onSuccess: async () => {
      clearDraft();
      setName("");
      setDescription("");
      setErrors({});
      await qc.invalidateQueries({ queryKey: ["admin", "cohorts"] });
      await qc.invalidateQueries({ queryKey: ["ref", "cohorts"] });
      toastSuccess("Cohort added successfully!");
    },
    onError: (error: Error) => toastError(error.message || "Failed to add cohort."),
  });

  const remove = useMutation({
    mutationFn: async (id: number) => {
      const { error } = await deleteCohort(id);
      if (error) throw error;
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["admin", "cohorts"] });
      await qc.invalidateQueries({ queryKey: ["ref", "cohorts"] });
      setDeleteTarget(null);
      toastSuccess("Cohort deleted successfully!");
    },
    onError: (error: Error) => toastError(error.message || "Failed to delete cohort."),
  });

  const update = useMutation({
    mutationFn: ({ id, name: nextName, description: nextDesc }: { id: number; name: string; description: string }) =>
      updateCohort(id, { name: nextName, description: nextDesc }),
    onSuccess: async () => {
      setEditingId(null);
      await qc.invalidateQueries({ queryKey: ["admin", "cohorts"] });
      await qc.invalidateQueries({ queryKey: ["ref", "cohorts"] });
      toastSuccess("Cohort updated successfully!");
    },
    onError: (error: Error) => toastError(error.message || "Failed to update cohort."),
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const next: { name?: string; description?: string } = {};
    if (!name.trim()) next.name = "Cohort name is required.";
    if (!description.trim()) next.description = "Description is required.";
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    create.mutate({ name, description });
  };

  return (
    <div className="rounded-xl border border-border bg-card p-5 sm:p-6">
      {deleteTarget && (
        <ConfirmModal
          title="Delete cohort"
          description={`Are you sure you want to delete "${deleteTarget.name}"? Members in this cohort may need to be reassigned.`}
          confirmText="Delete"
          cancelText="Cancel"
          isLoading={remove.isPending}
          action={() => remove.mutate(deleteTarget.id)}
          closeModal={() => !remove.isPending && setDeleteTarget(null)}
        />
      )}
      <div className="flex flex-col gap-5 lg:flex-row">
        <section aria-labelledby="add-cohort" className="h-fit rounded-xl border border-border bg-background p-4 sm:p-5 lg:w-1/3">
          <h2 id="add-cohort" className="mb-4 border-b border-border pb-2 text-base font-semibold text-foreground">
            Add cohort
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
                setDescription("");
                setErrors({});
              }}
            />
            <div>
              <label htmlFor="cohort-name" className="mb-1.5 block text-sm font-medium text-foreground">
                Cohort name
              </label>
              <input
                id="cohort-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                aria-invalid={Boolean(errors.name)}
                className="w-full min-h-[44px] sm:min-h-[40px] rounded-lg border border-input bg-card px-3 py-2 text-base md:text-sm text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-ring/30"
                required
              />
              <CustomInputError error={errors.name} />
            </div>
            <div>
              <label htmlFor="cohort-description" className="mb-1.5 block text-sm font-medium text-foreground">
                Description
              </label>
              <textarea
                id="cohort-description"
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                aria-invalid={Boolean(errors.description)}
                className="w-full resize-none rounded-lg border border-input bg-card px-3 py-2 text-base md:text-sm text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-ring/30"
                required
              />
              <CustomInputError error={errors.description} />
            </div>
            <button
              type="submit"
              disabled={create.isPending}
              className="w-full min-h-[44px] rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {create.isPending ? "Adding..." : "Add cohort"}
            </button>
          </form>
        </section>

        <section aria-labelledby="cohort-list" className="rounded-xl border border-border bg-background p-4 sm:p-5 lg:w-2/3">
          <div className="mb-4 flex flex-col gap-3 border-b border-border pb-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-baseline gap-2">
              <h2 id="cohort-list" className="text-base font-semibold text-foreground">
                Cohorts
              </h2>
              <span className="text-xs text-muted-foreground tabular-nums">
                {filteredCohorts.length} of {cohorts.length}
              </span>
            </div>
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter cohorts..."
                aria-label="Filter cohorts"
                className="w-full min-h-[38px] rounded-lg border border-input bg-card pl-9 pr-3 py-1.5 text-sm text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-ring/30"
              />
            </div>
          </div>

          {isLoading && <p className="py-6 text-center text-sm text-muted-foreground">Loading cohorts...</p>}
          {isError && (
            <div className="py-6 text-center space-y-2">
              <p className="text-sm text-red-600">Failed to load cohorts.</p>
              <button
                type="button"
                onClick={() => refetch()}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-semibold text-foreground hover:bg-accent"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" /> Retry
              </button>
            </div>
          )}
          {!isLoading && !isError && filteredCohorts.length === 0 && (
            <p className="py-6 text-center text-sm text-muted-foreground">
              {search.trim() ? "No cohorts match your filter." : "No cohorts found."}
            </p>
          )}

          {!isLoading && !isError && filteredCohorts.length > 0 && (
            <>
              <div className="space-y-2.5 md:hidden">
                {filteredCohorts.map((cohort) => {
                  const isDefault = isDefaultReference(cohort.name);
                  const isEditing = editingId === cohort.id;
                  return (
                    <div key={cohort.id} className="rounded-lg border border-border bg-card p-3.5 space-y-2.5">
                      {isEditing ? (
                        <div className="space-y-2">
                          <input
                            type="text"
                            aria-label="Cohort name"
                            value={editName}
                            onChange={(e) => setEditName(e.target.value)}
                            className="w-full min-h-[40px] rounded-lg border border-input bg-background px-3 py-1.5 text-sm text-foreground"
                          />
                          <textarea
                            rows={2}
                            aria-label="Cohort description"
                            value={editDescription}
                            onChange={(e) => setEditDescription(e.target.value)}
                            className="w-full rounded-lg border border-input bg-background px-3 py-1.5 text-sm text-foreground"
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
                              onClick={() => update.mutate({ id: cohort.id, name: editName, description: editDescription })}
                              className="inline-flex min-h-[38px] items-center gap-1 rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                            >
                              <Check className="h-3.5 w-3.5" aria-hidden="true" /> Save
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-foreground truncate">{cohort.name}</p>
                            <p className="text-xs text-muted-foreground line-clamp-2 mt-0.5">{cohort.description || "—"}</p>
                            <p className="text-[11px] text-muted-foreground mt-1 tabular-nums">
                              {cohort.created_at ? dayjs(cohort.created_at).format("DD-MM-YYYY") : "—"}
                            </p>
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingId(cohort.id);
                                setEditName(cohort.name ?? "");
                                setEditDescription(cohort.description ?? "");
                              }}
                              disabled={isDefault}
                              aria-label={isDefault ? "Default cohort cannot be edited" : `Edit ${cohort.name}`}
                              className="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-border bg-card text-foreground transition hover:bg-accent disabled:cursor-not-allowed disabled:opacity-40"
                            >
                              <Edit2 className="h-4 w-4" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget({ id: cohort.id, name: cohort.name ?? "cohort" })}
                              disabled={isDefault || remove.isPending}
                              aria-label={isDefault ? "Default cohort cannot be deleted" : `Delete ${cohort.name}`}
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
                      <th scope="col" className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-muted-foreground">Description</th>
                      <th scope="col" className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-muted-foreground">Created</th>
                      <th scope="col" className="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wider text-muted-foreground">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {filteredCohorts.map((cohort) => {
                      const isDefault = isDefaultReference(cohort.name);
                      const isEditing = editingId === cohort.id;
                      return (
                        <tr key={cohort.id}>
                          <td className="px-4 py-3 font-medium text-foreground">
                            {isEditing ? (
                              <input
                                type="text"
                                aria-label="Cohort name"
                                value={editName}
                                onChange={(e) => setEditName(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter" && editName.trim()) {
                                    update.mutate({ id: cohort.id, name: editName, description: editDescription });
                                  } else if (e.key === "Escape") {
                                    setEditingId(null);
                                  }
                                }}
                                className="w-full min-w-[140px] rounded-md border border-input bg-background px-2.5 py-1.5 text-sm"
                              />
                            ) : (
                              <span className="whitespace-nowrap">{cohort.name}</span>
                            )}
                          </td>
                          <td className="max-w-xs px-4 py-3 text-muted-foreground">
                            {isEditing ? (
                              <input
                                type="text"
                                aria-label="Cohort description"
                                value={editDescription}
                                onChange={(e) => setEditDescription(e.target.value)}
                                className="w-full min-w-[180px] rounded-md border border-input bg-background px-2.5 py-1.5 text-sm text-foreground"
                              />
                            ) : (
                              <span className="block truncate">{cohort.description || "—"}</span>
                            )}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-muted-foreground tabular-nums">
                            {cohort.created_at ? dayjs(cohort.created_at).format("DD-MM-YYYY") : "—"}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              {isEditing ? (
                                <>
                                  <button
                                    type="button"
                                    disabled={update.isPending || !editName.trim()}
                                    onClick={() => update.mutate({ id: cohort.id, name: editName, description: editDescription })}
                                    aria-label={`Save ${cohort.name}`}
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
                                      setEditingId(cohort.id);
                                      setEditName(cohort.name ?? "");
                                      setEditDescription(cohort.description ?? "");
                                    }}
                                    disabled={isDefault}
                                    title={isDefault ? "Cannot edit the default cohort" : "Edit cohort"}
                                    aria-label={`Edit ${cohort.name}`}
                                    className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-card text-foreground transition hover:bg-accent disabled:cursor-not-allowed disabled:opacity-40"
                                  >
                                    <Edit2 className="h-4 w-4" aria-hidden="true" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setDeleteTarget({ id: cohort.id, name: cohort.name ?? "cohort" })}
                                    disabled={isDefault || remove.isPending}
                                    title={isDefault ? "Cannot delete the default cohort" : "Delete cohort"}
                                    aria-label={`Delete ${cohort.name}`}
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