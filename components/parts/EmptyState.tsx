import { SearchX, Users } from "lucide-react";

export const EmptyState = ({ isFiltered }: { isFiltered: boolean }) => (
  <div className="flex flex-col items-center justify-center px-6 py-10 sm:p-12 bg-muted/40 rounded-xl border border-dashed border-border text-muted-foreground mt-3">
    {isFiltered ? (
      <>
        <SearchX className="w-10 h-10 mb-3 text-muted-foreground" aria-hidden="true" />
        <h3 className="text-lg font-semibold text-foreground mb-1.5">No Members Found</h3>
        <p className="text-sm text-center max-w-sm">
          Your current search or filter criteria returned no results. Try
          adjusting your filters or clearing the search bar.
        </p>
      </>
    ) : (
      <>
        <Users className="w-10 h-10 mb-3 text-muted-foreground" aria-hidden="true" />
        <h3 className="text-lg font-semibold text-foreground mb-1.5">Member List is Empty</h3>
        <p className="text-sm text-center max-w-sm">
          It looks like no users have been added yet. Use Invite New User to get started.
        </p>
      </>
    )}
  </div>
);
