"use client";

import { ModalButton } from "@/components/ui/modal-button";
import { AutoSaveStatus } from "@/components/parts/AutoSaveStatus";
import { toastError, toastSuccess } from "@/lib/toast";
import { useRouter } from "next/navigation";
import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import LinkOrganization from "../update/LinkOrganization";
import { associateUserToOrganization } from "@/lib/data/organizations";
import { normalizeOrganizationRelation, type NormalizedOrgRelation } from "@/lib/utils/organization-relation";
import { useQueryClient } from "@tanstack/react-query";
import { readStoredDraft, useFormAutoSave } from "@/lib/hooks/use-form-autosave";
import { useModalAccessibility } from "@/lib/hooks/use-modal-a11y";

type Organization = {
  id: string;
  name: string;
  [key: string]: any;
};

interface OrganizationLinkModalProps {
  closeModal: () => void;
  organizations?: Organization[];
  userId: string;
  isLoading?: boolean;
  defaultRelation?: NormalizedOrgRelation;
  onSuccess?: (result: { organizationId: string; relation: NormalizedOrgRelation }) => void | Promise<void>;
}

export default function OrganizationLinkModal({
  closeModal,
  organizations = [],
  userId,
  isLoading = false,
  defaultRelation = "founded",
  onSuccess,
}: OrganizationLinkModalProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const baselineForm = React.useMemo(
    () => ({
      orgId: "",
      relation: defaultRelation,
      position: "",
    }),
    [defaultRelation]
  );
  const [formData, setFormData] = useState(baselineForm);
  const [saving, setSaving] = useState(false);
  const [query, setQuery] = useState("");
  const [hydrated, setHydrated] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);

  useModalAccessibility(true, dialogRef, closeModal, saving);

  const draftKey = userId ? `yali.draft.link-org.${userId}` : null;
  const { lastSavedAt, hasDraft, restoredFromDraft, markRestored, clearDraft } = useFormAutoSave({
    storageKey: draftKey,
    values: formData,
    baseline: baselineForm,
    enabled: Boolean(draftKey) && hydrated,
    hasContent: (v) => Boolean(v.orgId || v.position.trim()),
  });

  useEffect(() => {
    if (!draftKey) return;
    const stored = readStoredDraft<Partial<typeof baselineForm>>(draftKey);
    if (stored?.data && (stored.data.orgId || stored.data.position?.trim())) {
      setFormData({
        ...baselineForm,
        ...stored.data,
        relation: normalizeOrganizationRelation(stored.data.relation || defaultRelation),
      });
      markRestored(true);
    } else {
      setFormData(baselineForm);
    }
    setHydrated(true);
  }, [draftKey, baselineForm, defaultRelation, markRestored]);

  const filtered = React.useMemo(() => {
    return organizations.filter((org) =>
      org.name.toLowerCase().includes(query.toLowerCase())
    );
  }, [organizations, query]);

  const handleOrgLink = async () => {
    if (!formData.orgId) {
      toastError("Please select an organization.");
      return;
    }
    setSaving(true);
    try {
      const resolvedRelation = normalizeOrganizationRelation(
        formData.relation || defaultRelation
      );
      const { data: linkedRow, error } = await associateUserToOrganization({
        organizationId: formData.orgId,
        userId,
        relation: resolvedRelation,
        position: formData.position.trim() || null,
      });
      if (error) throw error;

      const selectedOrg = organizations.find(
        (org) => String(org.id) === String(formData.orgId)
      );
      if (selectedOrg) {
        queryClient.setQueryData<any[]>(["user-organizations", userId], (prev) => {
          const list = Array.isArray(prev) ? prev : [];
          const nextItem = {
            ...selectedOrg,
            id: selectedOrg.id,
            organization_id: selectedOrg.id,
            connectId: linkedRow?.id,
            user: userId,
            userId,
            relation: resolvedRelation,
            position: formData.position.trim(),
            organization: selectedOrg,
          };
          const withoutDup = list.filter(
            (item) => String(item?.id ?? item?.organization_id) !== String(selectedOrg.id)
          );
          return [nextItem, ...withoutDup];
        });
      }

      clearDraft();
      toastSuccess("Organization linked successfully!");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["user-organizations", userId] }),
        queryClient.invalidateQueries({ queryKey: ["organizations"] }),
        queryClient.invalidateQueries({ queryKey: ["profile-activity", userId] }),
      ]);
      await queryClient.refetchQueries({
        queryKey: ["user-organizations", userId],
        type: "active",
      });
      if (onSuccess) {
        await onSuccess({ organizationId: formData.orgId, relation: resolvedRelation });
      }
      router.refresh();
      closeModal();
    } catch {
      toastError("Failed to add or link the organization.");
    } finally {
      setSaving(false);
    }
  };

  if (typeof document === "undefined") return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[110] flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="link-org-title"
      onClick={() => !saving && closeModal()}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="relative flex max-h-[90dvh] w-full sm:max-w-3xl flex-col overflow-hidden rounded-t-2xl sm:rounded-2xl border border-border bg-card shadow-xl focus:outline-none"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-start justify-between px-5 sm:px-6 py-4 border-b border-border">
          <div>
            <h3 id="link-org-title" className="text-lg font-bold text-foreground">
              Link Organization
            </h3>
            <p className="text-xs sm:text-sm text-muted-foreground mt-0.5">
              Search for an existing organization and specify your role.
            </p>
          </div>
          <button
            type="button"
            onClick={closeModal}
            disabled={saving}
            aria-label="Close modal"
            className="inline-flex h-11 w-11 items-center justify-center text-muted-foreground hover:text-foreground rounded-lg hover:bg-accent"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 sm:px-6 py-4 space-y-3">
          <AutoSaveStatus
            lastSavedAt={lastSavedAt}
            hasDraft={hasDraft}
            restoredFromDraft={restoredFromDraft}
            compact
            onDiscard={() => {
              clearDraft();
              setFormData(baselineForm);
            }}
          />
          <div className="border border-border rounded-xl bg-muted/30">
            <LinkOrganization
              filtered={filtered}
              formData={formData}
              setFormData={setFormData}
              query={query}
              setQuery={setQuery}
              isLoading={isLoading}
            />
          </div>
        </div>

        <div className="flex shrink-0 flex-col-reverse sm:flex-row sm:justify-end gap-2.5 border-t border-border px-5 sm:px-6 py-4">
          <ModalButton variant="cancel" onClick={closeModal} disabled={saving}>
            Cancel
          </ModalButton>

          <ModalButton variant="confirm" onClick={handleOrgLink} disabled={saving}>
            {saving ? "Saving..." : "Save"}
          </ModalButton>
        </div>
      </div>
    </div>,
    document.body
  );
}
