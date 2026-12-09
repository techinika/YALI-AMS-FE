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
  createWorkingSector,
  deleteWorkingSector,
  isDefaultReference,
  listWorkingSectorsAdmin,
} from "@/lib/data/reference-admin";

const SECTOR_DRAFT_KEY = "yali.draft.data.working-sector";
const emptySectorDraft = { name: "" };

export default function WorkingSector() {
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const [error, setError] = useState<string | undefined>();
  const [hydrated, setHydrated] = useState(false);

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

  const { data: sectors = [], isLoading, isError } = useQuery({
    queryKey: ["admin", "working_sectors"],
    queryFn: async () => {
      const { data, error: err } = await listWorkingSectorsAdmin();
      if (err) throw err;
      return data ?? [];
    },
  });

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
    mutationFn: deleteWorkingSector,
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["admin", "working_sectors"] });
      await qc.invalidateQueries({ queryKey: ["ref", "working_sectors"] });
      toastSuccess("Working sector deleted successfully!");
    },
    onError: (err: Error) => toastError(err.message || "Failed to delete working sector."),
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
          <h2 id="working-sector-list" className="mb-4 border-b border-border pb-2 text-base font-semibold text-foreground">
            Working sectors
          </h2>

          {isLoading && <p className="py-6 text-center text-sm text-muted-foreground">Loading working sectors...</p>}
          {isError && <p className="py-6 text-center text-sm text-red-600">Failed to load working sectors.</p>}
          {!isLoading && !isError && sectors.length === 0 && (
            <p className="py-6 text-center text-sm text-muted-foreground">No working sectors found.</p>
          )}

          {!isLoading && !isError && sectors.length > 0 && (
            <>
              <div className="space-y-2.5 md:hidden">
                {sectors.map((sector) => {
                  const isDefault = isDefaultReference(sector.name);
                  return (
                    <div key={sector.id} className="flex items-center justify-between gap-3 rounded-lg border border-border bg-card p-3.5">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-foreground truncate">{sector.name}</p>
                        <p className="text-[11px] text-muted-foreground mt-0.5 tabular-nums">
                          {sector.created_at ? dayjs(sector.created_at).format("DD-MM-YYYY") : "—"}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => remove.mutate(sector.id)}
                        disabled={isDefault || remove.isPending}
                        aria-label={isDefault ? "Default sector cannot be deleted" : `Delete ${sector.name}`}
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
                    {sectors.map((sector) => {
                      const isDefault = isDefaultReference(sector.name);
                      return (
                        <tr key={sector.id}>
                          <td className="whitespace-nowrap px-4 py-3 font-medium text-foreground">{sector.name}</td>
                          <td className="whitespace-nowrap px-4 py-3 text-muted-foreground tabular-nums">
                            {sector.created_at ? dayjs(sector.created_at).format("DD-MM-YYYY") : "—"}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-right">
                            <button
                              type="button"
                              onClick={() => remove.mutate(sector.id)}
                              disabled={isDefault || remove.isPending}
                              title={isDefault ? "Cannot delete the default working sector" : "Delete working sector"}
                              aria-label={`Delete ${sector.name}`}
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