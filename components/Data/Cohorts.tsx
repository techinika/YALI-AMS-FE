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
  createCohort,
  deleteCohort,
  isDefaultReference,
  listCohortsAdmin,
} from "@/lib/data/reference-admin";

const COHORT_DRAFT_KEY = "yali.draft.data.cohort";
const emptyCohortDraft = { name: "", description: "" };

export default function Cohorts() {
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [errors, setErrors] = useState<{ name?: string; description?: string }>({});
  const [hydrated, setHydrated] = useState(false);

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

  const { data: cohorts = [], isLoading, isError } = useQuery({
    queryKey: ["admin", "cohorts"],
    queryFn: async () => {
      const { data, error } = await listCohortsAdmin();
      if (error) throw error;
      return data ?? [];
    },
  });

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
    mutationFn: deleteCohort,
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["admin", "cohorts"] });
      await qc.invalidateQueries({ queryKey: ["ref", "cohorts"] });
      toastSuccess("Cohort deleted successfully!");
    },
    onError: (error: Error) => toastError(error.message || "Failed to delete cohort."),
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
          <h2 id="cohort-list" className="mb-4 border-b border-border pb-2 text-base font-semibold text-foreground">
            Cohorts
          </h2>

          {isLoading && <p className="py-6 text-center text-sm text-muted-foreground">Loading cohorts...</p>}
          {isError && <p className="py-6 text-center text-sm text-red-600">Failed to load cohorts.</p>}
          {!isLoading && !isError && cohorts.length === 0 && (
            <p className="py-6 text-center text-sm text-muted-foreground">No cohorts found.</p>
          )}

          {!isLoading && !isError && cohorts.length > 0 && (
            <>
              <div className="space-y-2.5 md:hidden">
                {cohorts.map((cohort) => {
                  const isDefault = isDefaultReference(cohort.name);
                  return (
                    <div key={cohort.id} className="flex items-start justify-between gap-3 rounded-lg border border-border bg-card p-3.5">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-foreground truncate">{cohort.name}</p>
                        <p className="text-xs text-muted-foreground line-clamp-2 mt-0.5">{cohort.description || "—"}</p>
                        <p className="text-[11px] text-muted-foreground mt-1 tabular-nums">
                          {cohort.created_at ? dayjs(cohort.created_at).format("DD-MM-YYYY") : "—"}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => remove.mutate(cohort.id)}
                        disabled={isDefault || remove.isPending}
                        aria-label={isDefault ? "Default cohort cannot be deleted" : `Delete ${cohort.name}`}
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
                      <th scope="col" className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-muted-foreground">Description</th>
                      <th scope="col" className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-muted-foreground">Created</th>
                      <th scope="col" className="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wider text-muted-foreground">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {cohorts.map((cohort) => {
                      const isDefault = isDefaultReference(cohort.name);
                      return (
                        <tr key={cohort.id}>
                          <td className="whitespace-nowrap px-4 py-3 font-medium text-foreground">{cohort.name}</td>
                          <td className="max-w-xs truncate px-4 py-3 text-muted-foreground">{cohort.description || "—"}</td>
                          <td className="whitespace-nowrap px-4 py-3 text-muted-foreground tabular-nums">
                            {cohort.created_at ? dayjs(cohort.created_at).format("DD-MM-YYYY") : "—"}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-right">
                            <button
                              type="button"
                              onClick={() => remove.mutate(cohort.id)}
                              disabled={isDefault || remove.isPending}
                              title={isDefault ? "Cannot delete the default cohort" : "Delete cohort"}
                              aria-label={`Delete ${cohort.name}`}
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