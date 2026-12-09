"use client";

import { TailwindInput } from "@/components/ui/TailInput";
import { TailwindSelect } from "@/components/ui/tail-select";
import { Check, Loader2, Search } from "lucide-react";

export function LinkOrganization({
  filtered,
  setQuery,
  query,
  formData,
  setFormData,
  isLoading = false,
}: {
  filtered: any[];
  setQuery: (q: string) => void;
  query: string;
  formData: any;
  setFormData: React.Dispatch<React.SetStateAction<any>>;
  isLoading?: boolean;
}) {
  return (
    <div className="p-4 sm:p-5 space-y-4">
      <div className="relative">
        <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <input
          type="search"
          aria-label="Search organization"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search organization..."
          className="w-full min-h-[44px] pl-10 pr-3 py-2 text-sm bg-card border border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-ring/30 focus:border-primary"
        />
      </div>

      {isLoading ? (
        <div className="border border-border bg-card rounded-lg p-6 flex items-center justify-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="w-4 h-4 animate-spin text-primary" aria-hidden="true" />
          <span>Loading organizations...</span>
        </div>
      ) : filtered.length > 0 ? (
        <div className="border border-border bg-card rounded-lg divide-y divide-border max-h-48 overflow-auto">
          {filtered.map((org) => {
            const selected = String(formData?.orgId) === String(org?.id);
            const locationLabel = [org?.district?.name || org?.state?.name, org?.country?.name || org?.country_id]
              .filter(Boolean)
              .join(", ");
            return (
              <button
                key={org.id}
                type="button"
                aria-pressed={selected}
                onClick={() =>
                  setFormData((prev: any) => ({
                    ...prev,
                    orgId: String(org?.id),
                  }))
                }
                className={`w-full min-h-[44px] flex items-center justify-between gap-2 text-left px-4 py-2.5 text-sm transition-colors cursor-pointer ${
                  selected ? "bg-primary/10 text-primary font-semibold" : "text-foreground hover:bg-accent"
                }`}
              >
                <div className="min-w-0">
                  <span className="block truncate">{org.name}</span>
                  {locationLabel && (
                    <span className="block truncate text-xs font-normal text-muted-foreground">
                      {locationLabel}
                    </span>
                  )}
                </div>
                {selected && <Check className="w-4 h-4 shrink-0 text-primary" aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      ) : (
        <div className="border border-border bg-card rounded-lg p-4 text-center text-sm text-muted-foreground">
          <p>{query.trim() ? "No matching organization found." : "No organizations available yet."}</p>
        </div>
      )}

      {formData.orgId && (
        <div className="border-t border-border pt-4 space-y-3">
          <p className="text-sm font-medium text-foreground">
            Role Details
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <TailwindInput
              label="Your position in this organization"
              id="position"
              value={formData.position}
              onChange={(e) =>
                setFormData((prev: any) => ({
                  ...prev,
                  position: e.target.value,
                }))
              }
              placeholder="e.g. Co-Founder, Program Lead"
            />
            <TailwindSelect
              label="Relationship with this organization"
              id="relation"
              value={formData.relation}
              onChange={(e) =>
                setFormData((prev: any) => ({
                  ...prev,
                  relation: e.target.value,
                }))
              }
              options={[
                { id: "founded", name: "Organization You Founded" },
                { id: "employed", name: "Organization that Employs you" },
              ]}
            />
          </div>
        </div>
      )}
    </div>
  );
}

export default LinkOrganization;
