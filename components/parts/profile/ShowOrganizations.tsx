"use client";

import { Building2, PlusCircle } from "lucide-react";
import DisplayField from "../../ui/DisplayField";
import { useState } from "react";
import OrganizationLinkModal from "../models/OrganizationLinkModal";
import { useCurrentUser } from "@/lib/data/use-current-user";
import type { NormalizedOrgRelation } from "@/lib/utils/organization-relation";

export const NoOrg = ({
  organizations,
  targetId,
  organizationsLoading = false,
  defaultRelation = "founded",
  onLinked,
}: {
  organizations: any[];
  targetId: string;
  organizationsLoading?: boolean;
  defaultRelation?: NormalizedOrgRelation;
  onLinked?: (result: { organizationId: string; relation: NormalizedOrgRelation }) => void | Promise<void>;
}) => {
  const { user, role } = useCurrentUser();
  const [orgLinkModalOpen, setOrgLinkModalOpen] = useState(false);
  const isSelf = targetId === user?.id;
  const canManage = isSelf || role === "admin";

  return (
    <div className="flex flex-col items-center justify-center text-center p-8 border border-dashed border-border rounded-xl bg-muted/30">
      {orgLinkModalOpen && (
        <OrganizationLinkModal
          closeModal={() => setOrgLinkModalOpen(false)}
          organizations={organizations ?? []}
          userId={targetId}
          isLoading={organizationsLoading}
          defaultRelation={defaultRelation}
          onSuccess={onLinked}
        />
      )}
      <Building2 className="w-10 h-10 text-muted-foreground mb-3" aria-hidden="true" />
      <h3 className="text-base font-semibold text-foreground">
        No organizations yet
      </h3>
      <p className="text-sm text-muted-foreground mt-1 mb-4 max-w-sm">
        {isSelf
          ? "You haven't added or been linked to any organization yet. Link one below so it appears here."
          : "This member hasn't added or been linked to any organization yet."}
      </p>
      {canManage && (
        <button
          type="button"
          onClick={() => setOrgLinkModalOpen(true)}
          className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 transition cursor-pointer"
        >
          <PlusCircle className="w-4 h-4" aria-hidden="true" />
          Add or Link an Organization
        </button>
      )}
    </div>
  );
};

export const ShowOrganizationOnProfile = ({
  orgs,
  targetId,
  allOrganizations,
  allOrganizationsLoading = false,
  defaultRelation = "founded",
  onLinked,
}: {
  orgs: any[];
  targetId: string;
  allOrganizations: any[];
  allOrganizationsLoading?: boolean;
  defaultRelation?: NormalizedOrgRelation;
  onLinked?: (result: { organizationId: string; relation: NormalizedOrgRelation }) => void | Promise<void>;
}) => {
  const { user } = useCurrentUser();
  const isSelf = targetId === user?.id;

  if (orgs.length === 0) {
    return (
      <NoOrg
        organizations={allOrganizations}
        targetId={targetId}
        organizationsLoading={allOrganizationsLoading}
        defaultRelation={defaultRelation}
        onLinked={onLinked}
      />
    );
  }

  return (
    <div className="space-y-5">
      {orgs.map((org, index) => (
        <div
          key={org?.id ?? index}
          className="p-5 rounded-xl border border-border bg-card"
        >
          <div className="flex items-center justify-between mb-4 pb-3 border-b border-border/60">
            <h3 className="text-base font-semibold text-foreground">
              Organization {index + 1}
            </h3>
            {org?.relation && (
              <span className="text-xs font-medium text-muted-foreground capitalize">
                {org.relation}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4">
            <div className="flex flex-col">
              <span className="text-xs font-semibold text-muted-foreground mb-1">
                Company Name
              </span>
              <DisplayField text={org?.name} />
            </div>

            <div className="flex flex-col">
              <span className="text-xs font-semibold text-muted-foreground mb-1">
                Company Sectors
              </span>
              <DisplayField
                text={(org?.workingSectors ?? [])
                  .map((v: any) => v?.name)
                  .join(", ")}
              />
            </div>

            <div className="flex flex-col">
              <span className="text-xs font-semibold text-muted-foreground mb-1">
                {isSelf ? "Your Position" : "Position / Role"}
              </span>
              <DisplayField text={org?.position} />
            </div>

            <div className="flex flex-col">
              <span className="text-xs font-semibold text-muted-foreground mb-1">
                Website
              </span>
              <DisplayField text={org?.website} asLink />
            </div>

            <div className="flex flex-col">
              <span className="text-xs font-semibold text-muted-foreground mb-1">
                Country
              </span>
              <DisplayField text={org?.country?.name} />
            </div>

            {org?.country?.id === "RW" && (
              <>
                <div className="flex flex-col">
                  <span className="text-xs font-semibold text-muted-foreground mb-1">
                    District
                  </span>
                  <DisplayField text={org?.district?.name} />
                </div>

                <div className="flex flex-col">
                  <span className="text-xs font-semibold text-muted-foreground mb-1">
                    Sector
                  </span>
                  <DisplayField text={org?.sector?.name} />
                </div>
              </>
            )}

            {Boolean(org?.country?.id) && org?.country?.id !== "RW" && (
              <div className="flex flex-col">
                <span className="text-xs font-semibold text-muted-foreground mb-1">
                  State
                </span>
                <DisplayField text={org?.state?.name} />
              </div>
            )}
          </div>
        </div>
      ))}
    </div>
  );
};
