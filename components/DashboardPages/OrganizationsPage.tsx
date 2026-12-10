"use client";

import React, { useEffect, useMemo, useState } from "react";
import { TailwindInput } from "../ui/TailInput";
import { MultiSelectSearch } from "../ui/multi-select-search";
import { TailwindSelect } from "../ui/tail-select";
import { Combobox } from "../ui/combobox";
import { PageHeader } from "../parts/PageHeader";
import { AutoSaveStatus } from "../parts/AutoSaveStatus";
import { Building2, ChevronDown, ChevronUp, Edit, Globe, Link2, MapPin, PlusCircle, Save, Search, X } from "lucide-react";
import { toastError, toastSuccess } from "@/lib/toast";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCurrentUser } from "@/lib/data/use-current-user";
import { readStoredDraft, useFormAutoSave } from "@/lib/hooks/use-form-autosave";
import OrganizationLinkModal from "../parts/models/OrganizationLinkModal";
import {
  associateUserToOrganization,
  createOrganization,
  listOrganizations,
  listUserOrganizations,
  setOrganizationWorkingSectors,
  setUserOrganizationWorkingSectors,
  updateOrganization,
} from "@/lib/data/organizations";
import { normalizeOrganizationRelation } from "@/lib/utils/organization-relation";
import { normalizeExternalHref } from "@/lib/utils/url";
import {
  listCountries,
  listDistricts,
  listSectorsByDistrict,
  listStatesByCountry,
  listWorkingSectors,
} from "@/lib/data/reference";

const OrganizationCard = React.memo(
  ({
    org,
    selectedOrgId,
    onEdit,
  }: {
    org: any;
    selectedOrgId: string | null;
    onEdit: () => void;
  }) => {
    const isSelected = selectedOrgId === org?.id;
    const sectorNames = (org.workingSectors || [])
      .map((s: any) => s?.name)
      .filter(Boolean)
      .join(", ");

    const safeWebsiteHref = normalizeExternalHref(org?.website);

    return (
      <article
        className={`bg-card p-5 sm:p-6 rounded-xl border transition-colors ${
          isSelected ? "border-primary ring-2 ring-primary/20" : "border-border hover:border-primary/40"
        }`}
      >
        <div className="flex justify-between items-start gap-2 mb-3">
          <div className="w-10 h-10 bg-primary/10 rounded-lg flex items-center justify-center text-primary shrink-0">
            <Building2 size={20} aria-hidden="true" />
          </div>
          <div className="flex items-center gap-1">
            {safeWebsiteHref && (
              <a
                href={safeWebsiteHref}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`Visit ${org?.name} website`}
                className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-primary transition-colors"
              >
                <Globe size={16} aria-hidden="true" />
              </a>
            )}
            <button
              type="button"
              onClick={onEdit}
              aria-label={`Edit ${org?.name}`}
              className="inline-flex h-10 items-center gap-1.5 px-3 rounded-lg border border-border bg-card text-xs font-semibold text-foreground hover:bg-accent transition-colors"
            >
              <Edit size={14} aria-hidden="true" />
              Edit
            </button>
          </div>
        </div>

        <h3 className="font-bold text-base text-foreground mb-1 truncate">{org?.name}</h3>
        <div className="flex items-center gap-1.5 text-xs text-muted-foreground mb-3">
          <MapPin size={14} className="shrink-0" aria-hidden="true" />
          <span className="truncate">
            {[org?.district?.name || org?.state?.name, org?.country?.name || org?.countryId]
              .filter(Boolean)
              .join(", ") || "Location not specified"}
          </span>
        </div>

        {sectorNames && (
          <p className="text-xs text-muted-foreground border-t border-border/60 pt-2.5 line-clamp-2">
            {sectorNames}
          </p>
        )}
      </article>
    );
  }
);
OrganizationCard.displayName = "OrganizationCard";

const initData = {
  name: "",
  website: "",
  countryId: "",
  districtId: "",
  sectorId: "",
  stateId: "",
  relation: "founded",
  position: "",
  workingSectors: [] as string[],
};

type OrgFormData = typeof initData;

function formValuesFromOrg(org: any): OrgFormData {
  if (!org) return initData;
  return {
    name: org?.name ?? "",
    website: org?.website ?? "",
    countryId: org?.country?.id ?? org?.countryId ?? "",
    districtId: org?.district?.id ?? org?.districtId ?? "",
    sectorId: org?.sector?.id ?? org?.sectorId ?? "",
    stateId: org?.state?.id ?? org?.stateId ?? "",
    relation: normalizeOrganizationRelation(org?.relation),
    position: org?.position ?? "",
    workingSectors: (org?.workingSectors ?? []).map((ws: any) => ws.id),
  };
}

function OrganizationsPage() {
  const { user, role } = useCurrentUser();
  const isAdmin = role === "admin";
  const queryClient = useQueryClient();
  const [formData, setFormData] = useState(initData);
  const [searchTerm, setSearchTerm] = useState("");
  const [editMode, setEditMode] = useState(false);
  const [mobileFormOpen, setMobileFormOpen] = useState(false);
  const [linkModalOpen, setLinkModalOpen] = useState(false);
  const [selectedOrgId, setSelectedOrgId] = useState<string | null>(null);

  const userId = user?.id || "";
  const [hydratedUserId, setHydratedUserId] = useState<string | null>(null);
  const { data: workingSectorsData } = useQuery({
    queryKey: ["ref", "working_sectors"],
    queryFn: async () => {
      const { data, error } = await listWorkingSectors();
      if (error) throw error;
      return data ?? [];
    },
  });
  const { data: countriesData } = useQuery({
    queryKey: ["ref", "countries"],
    queryFn: async () => {
      const { data, error } = await listCountries();
      if (error) throw error;
      return data ?? [];
    },
  });
  const { data: districtsData } = useQuery({
    queryKey: ["ref", "districts"],
    queryFn: async () => {
      const { data, error } = await listDistricts();
      if (error) throw error;
      return data ?? [];
    },
  });
  const { data: sectorsData } = useQuery({
    queryKey: ["ref", "sectors", formData.districtId],
    enabled: !!formData.districtId && formData.countryId === "RW",
    queryFn: async () => {
      const { data, error } = await listSectorsByDistrict(formData.districtId);
      if (error) throw error;
      return data ?? [];
    },
  });
  const { data: statesData } = useQuery({
    queryKey: ["ref", "states", formData.countryId],
    enabled: !!formData.countryId && formData.countryId !== "RW",
    queryFn: async () => {
      const { data, error } = await listStatesByCountry(formData.countryId);
      if (error) throw error;
      return data ?? [];
    },
  });
  const {
    data: orgData,
    isLoading: orgLoading,
    isError: orgError,
    refetch: refetchUserOrgs,
  } = useQuery({
    queryKey: ["user-organizations", userId],
    enabled: !!userId,
    queryFn: async () => {
      const { data, error } = await listUserOrganizations(userId);
      if (error) throw error;
      return data ?? [];
    },
  });
  const { data: allOrganizations = [], isLoading: allOrgsLoading } = useQuery({
    queryKey: ["organizations"],
    queryFn: async () => {
      const { data, error } = await listOrganizations();
      if (error) throw error;
      return data ?? [];
    },
  });

  const organizations = useMemo(() => orgData || [], [orgData]);
  const filteredOrgs = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return organizations;
    return organizations.filter((o: any) => {
      const sectors = (o?.workingSectors ?? []).map((s: any) => s?.name ?? "").join(" ");
      const haystack = [o?.name, o?.country?.name, o?.countryId, o?.district?.name, sectors]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [organizations, searchTerm]);

  const countries = countriesData || [];
  const districts = districtsData || [];
  const sectors = sectorsData || [];
  const states = statesData || [];
  const workingSectors = useMemo(() => workingSectorsData || [], [workingSectorsData]);
  const wsOptions = useMemo(
    () => workingSectors.filter((ws: any) => ws && ws.name).map((ws: any) => ({ id: ws.id, name: ws.name })),
    [workingSectors]
  );

  const selectedOrg = useMemo(
    () => organizations.find((o: any) => o?.id === selectedOrgId) ?? null,
    [organizations, selectedOrgId]
  );
  const canEditOrgDetails = !editMode || isAdmin || selectedOrg?.added_by === userId;
  const draftBaseline = useMemo(
    () => (editMode && selectedOrg ? formValuesFromOrg(selectedOrg) : initData),
    [editMode, selectedOrg]
  );
  const draftStorageKey = userId
    ? `yali.draft.organization.${userId}.${editMode && selectedOrgId ? selectedOrgId : "new"}`
    : null;

  const {
    lastSavedAt,
    hasDraft,
    restoredFromDraft,
    markRestored,
    clearDraft,
  } = useFormAutoSave<OrgFormData>({
    storageKey: draftStorageKey,
    values: formData,
    baseline: draftBaseline,
    enabled: Boolean(userId) && hydratedUserId === userId,
  });

  useEffect(() => {
    if (!userId || hydratedUserId === userId) return;
    const newDraftKey = `yali.draft.organization.${userId}.new`;
    const stored = readStoredDraft<Partial<OrgFormData>>(newDraftKey);
    if (stored?.data) {
      const merged = { ...initData, ...stored.data };
      if (JSON.stringify(merged) !== JSON.stringify(initData)) {
        setFormData(merged);
        markRestored(true);
        setMobileFormOpen(true);
      }
    }
    setHydratedUserId(userId);
  }, [userId, hydratedUserId, markRestored]);

  const saveMutation = useMutation({
    mutationFn: async (mode: "create" | "update") => {
      if (!userId) throw new Error("You must be signed in.");
      if (!formData.name.trim()) throw new Error("Organization name is required.");
      const payload = {
        name: formData.name.trim(),
        website: formData.website?.trim() || null,
        countryId: formData.countryId || null,
        districtId: formData.countryId === "RW" ? formData.districtId || null : null,
        sectorId: formData.countryId === "RW" ? formData.sectorId || null : null,
        stateId: formData.countryId && formData.countryId !== "RW" ? formData.stateId || null : null,
      };
      if (mode === "create") {
        const { data, error } = await createOrganization({ ...payload, addedById: userId });
        if (error || !data) throw error || new Error("Failed to create organization.");
        const orgId = data.id;
        const { error: assocError } = await associateUserToOrganization({
          userId,
          organizationId: orgId,
          relation: formData.relation || "founded",
          position: formData.position || null,
        });
        if (assocError) throw assocError;
        const { error: orgWsError } = await setOrganizationWorkingSectors(orgId, formData.workingSectors);
        if (orgWsError) throw orgWsError;
        const { error: linkWsError } = await setUserOrganizationWorkingSectors(userId, orgId, formData.workingSectors);
        if (linkWsError) throw linkWsError;
        return;
      }
      if (!selectedOrgId) throw new Error("Select an organization to edit.");
      if (canEditOrgDetails) {
        const { error: updError } = await updateOrganization(selectedOrgId, payload);
        if (updError) throw updError;
        const { error: orgWsError } = await setOrganizationWorkingSectors(selectedOrgId, formData.workingSectors);
        if (orgWsError) throw orgWsError;
      }
      const { error: assocError } = await associateUserToOrganization({
        userId,
        organizationId: selectedOrgId,
        relation: formData.relation || "founded",
        position: formData.position || null,
      });
      if (assocError) throw assocError;
      const { error: linkWsError } = await setUserOrganizationWorkingSectors(userId, selectedOrgId, formData.workingSectors);
      if (linkWsError) throw linkWsError;
    },
    onSuccess: async (_data, mode) => {
      clearDraft();
      toastSuccess(mode === "create" ? "Organization created and added successfully!" : "Organization updated successfully!");
      setFormData(initData);
      setEditMode(false);
      setSelectedOrgId(null);
      setMobileFormOpen(false);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["user-organizations", userId] }),
        queryClient.invalidateQueries({ queryKey: ["organizations"] }),
        queryClient.invalidateQueries({ queryKey: ["profile-activity", userId] }),
      ]);
      await queryClient.refetchQueries({
        queryKey: ["user-organizations", userId],
        type: "active",
      });
    },
    onError: (error: unknown) => {
      toastError(error instanceof Error ? error.message : "Failed to save organization. Please try again.");
    },
  });

  const populateFormFromOrg = (org: any) => {
    const base = formValuesFromOrg(org);
    const editKey = userId && org?.id ? `yali.draft.organization.${userId}.${org.id}` : null;
    const stored = readStoredDraft<Partial<OrgFormData>>(editKey);
    if (stored?.data) {
      const merged = { ...base, ...stored.data };
      if (JSON.stringify(merged) !== JSON.stringify(base)) {
        setFormData(merged);
        markRestored(true);
        return;
      }
    }
    setFormData(base);
    markRestored(false);
  };

  const resetEdit = () => {
    setEditMode(false);
    setSelectedOrgId(null);
    const newDraftKey = userId ? `yali.draft.organization.${userId}.new` : null;
    const stored = readStoredDraft<Partial<OrgFormData>>(newDraftKey);
    if (stored?.data) {
      const merged = { ...initData, ...stored.data };
      if (JSON.stringify(merged) !== JSON.stringify(initData)) {
        setFormData(merged);
        markRestored(true);
        return;
      }
    }
    setFormData(initData);
    markRestored(false);
  };

  const saving = saveMutation.isPending;

  return (
    <div className="space-y-6">
      {linkModalOpen && userId && (
        <OrganizationLinkModal
          closeModal={() => setLinkModalOpen(false)}
          organizations={allOrganizations}
          userId={userId}
          isLoading={allOrgsLoading}
        />
      )}

      <PageHeader
        title="Organizations"
        description="Manage your founded initiatives and employment organizations."
        actionTitle={editMode ? "Cancel Update" : "Link Existing"}
        Icon={editMode ? X : Link2}
        onAction={editMode ? resetEdit : () => setLinkModalOpen(true)}
        loading={saving}
        disabled={false}
      />

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <div className="xl:col-span-5">
          <div className="bg-card rounded-xl border border-border overflow-hidden">
            <button
              type="button"
              onClick={() => setMobileFormOpen((prev) => !prev)}
              aria-expanded={mobileFormOpen}
              className="w-full xl:hidden px-5 py-3.5 bg-muted/40 border-b border-border flex items-center justify-between gap-2 text-left"
            >
              <span className="flex items-center gap-2 font-bold text-sm text-foreground">
                <PlusCircle size={18} className="text-primary" aria-hidden="true" />
                {editMode ? "Edit Organization" : "Register Organization"}
              </span>
              {mobileFormOpen ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
            </button>

            <div className="hidden xl:flex px-5 py-4 bg-muted/40 border-b border-border items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <PlusCircle size={18} className="text-primary" aria-hidden="true" />
                <h2 className="font-bold text-base text-foreground">
                  {editMode ? "Edit Organization" : "Register Organization"}
                </h2>
              </div>
              {editMode && (
                <button
                  type="button"
                  onClick={resetEdit}
                  className="text-xs font-semibold text-primary hover:underline"
                >
                  New instead
                </button>
              )}
            </div>

            <div className={`${mobileFormOpen || editMode ? "block" : "hidden"} xl:block p-5 space-y-4`}>
              <AutoSaveStatus
                lastSavedAt={lastSavedAt}
                hasDraft={hasDraft}
                restoredFromDraft={restoredFromDraft}
                compact
                className="border-b border-border pb-2.5"
                onDiscard={() => {
                  clearDraft();
                  setFormData(draftBaseline);
                }}
              />
              {editMode && !canEditOrgDetails && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
                  You linked this organization. You can update your working sectors, position, and relationship below; shared organization details can only be edited by its creator or an administrator.
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <TailwindInput
                  label="Name"
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  disabled={!canEditOrgDetails}
                  required
                />
                <TailwindInput
                  label="Website"
                  value={formData.website}
                  onChange={(e) => setFormData({ ...formData, website: e.target.value })}
                  disabled={!canEditOrgDetails}
                />
              </div>

              <MultiSelectSearch
                label="Working Sectors"
                options={wsOptions}
                value={formData.workingSectors}
                onChange={(vals) => setFormData({ ...formData, workingSectors: vals })}
              />

              <div className={`grid grid-cols-1 sm:grid-cols-2 gap-4 ${!canEditOrgDetails ? "pointer-events-none opacity-60" : ""}`} aria-disabled={!canEditOrgDetails}>
                <Combobox
                  label="Country"
                  options={countries}
                  value={formData?.countryId}
                  onChange={(value: string) => {
                    setFormData((prev) => ({ ...prev, countryId: value, districtId: "", sectorId: "", stateId: "" }));
                  }}
                  placeholder="Select Country"
                />
                {formData?.countryId === "RW" ? (
                  <>
                    <Combobox
                      label="District"
                      options={districts}
                      value={formData.districtId}
                      onChange={(value: string) => setFormData((prev) => ({ ...prev, districtId: value, sectorId: "" }))}
                      placeholder="Select District"
                    />
                    <Combobox
                      label="Sector"
                      options={sectors}
                      value={formData.sectorId}
                      onChange={(value: string) => setFormData((prev) => ({ ...prev, sectorId: value }))}
                      placeholder="Select Sector"
                    />
                  </>
                ) : (
                  formData.countryId && (
                    <Combobox
                      label="State/Province"
                      options={states}
                      value={formData.stateId}
                      onChange={(value: string) => setFormData((prev) => ({ ...prev, stateId: value }))}
                      placeholder="Select State/Province"
                    />
                  )
                )}
              </div>

              <div className="pt-4 border-t border-border grid grid-cols-1 sm:grid-cols-2 gap-4">
                <TailwindInput
                  label="Your Position"
                  value={formData?.position}
                  onChange={(e) => setFormData({ ...formData, position: e.target.value })}
                />
                <TailwindSelect
                  label="Relationship"
                  value={formData?.relation}
                  onChange={(e) => setFormData({ ...formData, relation: e.target.value })}
                  options={[
                    { id: "founded", name: "Founder" },
                    { id: "employed", name: "Employee" },
                  ]}
                />
              </div>

              <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
                {editMode && (
                  <button
                    type="button"
                    onClick={() => {
                      resetEdit();
                      setMobileFormOpen(false);
                    }}
                    className="min-h-[44px] px-4 py-2 rounded-lg border border-border text-sm font-semibold text-foreground hover:bg-accent"
                  >
                    Cancel
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => saveMutation.mutate(editMode ? "update" : "create")}
                  disabled={saving || (editMode && !selectedOrgId)}
                  className="flex-1 min-h-[44px] bg-primary text-primary-foreground py-2.5 px-4 rounded-lg text-sm font-semibold hover:bg-primary/90 disabled:opacity-50 flex items-center justify-center gap-2 transition-colors"
                >
                  {saving ? (
                    <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  ) : (
                    <Save size={16} aria-hidden="true" />
                  )}
                  {editMode ? "Update Organization" : "Save Organization"}
                </button>
              </div>
            </div>
          </div>
        </div>

        <div className="xl:col-span-7 space-y-4">
          <div className="relative">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground" size={16} aria-hidden="true" />
            <input
              type="search"
              aria-label="Search organizations"
              className="w-full min-h-[44px] pl-10 pr-4 py-2.5 bg-card border border-input rounded-lg text-base md:text-sm focus:outline-none focus:ring-2 focus:ring-ring/30 focus:border-primary"
              placeholder="Search organizations..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {orgLoading && (
              <div className="col-span-full py-12 text-center bg-card rounded-xl border border-border">
                <p className="text-sm text-muted-foreground">Loading your organizations...</p>
              </div>
            )}
            {orgError && !orgLoading && (
              <div className="col-span-full py-10 px-6 text-center bg-red-50 rounded-xl border border-red-200 text-red-700 space-y-3">
                <p className="text-sm">Could not load your organizations.</p>
                <button
                  type="button"
                  onClick={() => refetchUserOrgs()}
                  className="inline-flex min-h-[36px] items-center rounded-lg border border-red-300 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50"
                >
                  Try again
                </button>
              </div>
            )}
            {!orgLoading && !orgError && filteredOrgs.map((org: any, index: number) => (
              <OrganizationCard
                key={org?.connectId || org?.id || index}
                org={org}
                selectedOrgId={selectedOrgId}
                onEdit={() => {
                  setEditMode(true);
                  setMobileFormOpen(true);
                  setSelectedOrgId(org?.id);
                  populateFormFromOrg(org);
                }}
              />
            ))}
            {!orgLoading && !orgError && filteredOrgs.length === 0 && (
              <div className="col-span-full py-12 text-center bg-card rounded-xl border border-dashed border-border">
                <p className="text-sm text-muted-foreground">No organizations found.</p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default OrganizationsPage;
