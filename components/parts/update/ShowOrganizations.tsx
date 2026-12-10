"use client";

import { PlusCircle, Trash2 } from "lucide-react";
import DisplayField from "../../ui/DisplayField";
import { NoOrg } from "../profile/ShowOrganizations";
import { toastError, toastSuccess } from "@/lib/toast";
import { useState } from "react";
import ConfirmModal from "../models/confirmModal";
import { useRouter } from "next/navigation";
import OrganizationLinkModal from "../models/OrganizationLinkModal";
import { removeUserOrganization } from "@/lib/data/organizations";
import { useCurrentUser } from "@/lib/data/use-current-user";
import { useQueryClient } from "@tanstack/react-query";
import type { NormalizedOrgRelation } from "@/lib/utils/organization-relation";

export const ShowOrganizationToUpdate = ({
  orgs,
  userId,
  refetch,
  organizations,
  organizationsLoading = false,
  defaultRelation = "founded",
  onLinked,
}: {
  orgs: any[];
  userId: string;
  refetch: any;
  organizations: any[];
  organizationsLoading?: boolean;
  defaultRelation?: NormalizedOrgRelation;
  onLinked?: (result: { organizationId: string; relation: NormalizedOrgRelation }) => void | Promise<void>;
}) => {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { user } = useCurrentUser();
  const isSelf = userId === user?.id;
  const initDeleteData = {
    orgId: "",
    userId: "",
    connectionId: "",
    relation: "",
  };
  const [deleteData, setDeleteData] = useState(initDeleteData);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [orgLinkModalOpen, setOrgLinkModalOpen] = useState(false);

  const handleLinked = async (result: { organizationId: string; relation: NormalizedOrgRelation }) => {
    if (typeof refetch === "function") await refetch();
    if (onLinked) await onLinked(result);
  };

  const handleRemoveOrganization = async () => {
    setDeleteLoading(true);
    try {
      const { error } = await removeUserOrganization(
        deleteData?.connectionId,
        userId,
        deleteData?.orgId
      );
      if (error) throw error;
      setDeleteData(initDeleteData);
      toastSuccess("Organization removed successfully!");
      await queryClient.invalidateQueries({ queryKey: ["user-organizations", userId] });
      await queryClient.invalidateQueries({ queryKey: ["organizations"] });
      await queryClient.invalidateQueries({ queryKey: ["profile-activity", userId] });
      if (typeof refetch === "function") await refetch();
      router.refresh();
    } catch {
      toastError(
        "Error removing the organization, please try again or contact support."
      );
    } finally {
      setDeleteLoading(false);
      setDeleteOpen(false);
    }
  };

  if (orgs.length === 0) {
    return (
      <NoOrg
        organizations={organizations}
        targetId={userId}
        organizationsLoading={organizationsLoading}
        defaultRelation={defaultRelation}
        onLinked={handleLinked}
      />
    );
  }

  return (
    <div className="space-y-5">
      {deleteOpen && (
        <ConfirmModal
          title="Remove Organization"
          description="Are you sure you want to remove this organization from your profile? You can link it again later if you wish."
          confirmText="Remove"
          cancelText="Cancel"
          isLoading={deleteLoading}
          action={handleRemoveOrganization}
          closeModal={() => setDeleteOpen(false)}
        />
      )}
      {orgLinkModalOpen && (
        <OrganizationLinkModal
          closeModal={() => setOrgLinkModalOpen(false)}
          organizations={organizations ?? []}
          userId={userId}
          isLoading={organizationsLoading}
          defaultRelation={defaultRelation}
          onSuccess={handleLinked}
        />
      )}

      <div className="flex items-center justify-end">
        <button
          type="button"
          onClick={() => setOrgLinkModalOpen(true)}
          className="inline-flex min-h-[44px] w-full sm:w-auto items-center justify-center gap-2 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 transition cursor-pointer"
        >
          <PlusCircle className="w-4 h-4" aria-hidden="true" />
          Add or Link an Organization
        </button>
      </div>

      {orgs.map((org, index) => (
        <div
          key={org?.connectId || org?.id || index}
          className="p-5 rounded-xl border border-border bg-card"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4 pb-3 border-b border-border/60">
            <div className="flex items-center gap-3">
              <h3 className="text-base font-semibold text-foreground">
                Organization {index + 1}
              </h3>
              {org?.relation && (
                <span className="text-xs font-medium text-muted-foreground capitalize">
                  {org.relation}
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                setDeleteData({
                  orgId: org?.id,
                  userId: org?.user || org?.userId || userId,
                  connectionId: org?.connectId,
                  relation: org?.relation,
                });
                setDeleteOpen(true);
              }}
              className="inline-flex min-h-[38px] items-center gap-1.5 cursor-pointer text-xs font-semibold px-3 py-1.5 rounded-lg border border-red-200 bg-red-50 text-red-700 hover:bg-red-100 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              Remove
            </button>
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
