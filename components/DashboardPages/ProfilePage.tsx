"use client";

import { useEffect, useState } from "react";
import relativeTime from "dayjs/plugin/relativeTime";
import dayjs from "dayjs";
import Loading from "@/app/loading";
import { Member } from "@/types/user";
import { PageHeader } from "../parts/PageHeader";
import { Download, EditIcon } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { RoleChip } from "../ui/role-chip";
import { Personal } from "../parts/profile/ProfilePagePersonal";
import { ShowOrganizationOnProfile } from "../parts/profile/ShowOrganizations";
import ConfirmModal from "../parts/models/confirmModal";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getProfileById, getMyProfile, profileToMember } from "@/lib/data/profiles";
import { listOrganizations, listUserOrganizations } from "@/lib/data/organizations";
import { splitOrganizationsByRelation } from "@/lib/utils/organization-relation";
import { setMemberRole } from "@/lib/data/members-admin";
import { useCurrentUser } from "@/lib/data/use-current-user";
import { useProfileCvExport } from "@/lib/hooks/use-profile-cv-export";
import { toastError, toastSuccess } from "@/lib/toast";

dayjs.extend(relativeTime);

function ProfilePage() {
  const { user: authUser, role, loading: authLoading } = useCurrentUser();
  const qc = useQueryClient();
  const router = useRouter();
  const searchParams = useSearchParams();
  const userId = searchParams.get("userId");
  const [activeTab, setActiveTab] = useState(0);
  const [roleConfirmOpen, setRoleConfirmOpen] = useState(false);
  const [avatarStep, setAvatarStep] = useState<"primary" | "placeholder" | "initials">("primary");
  const { exporting: exportingCv, downloadCv } = useProfileCvExport();

  const targetId = userId || authUser?.id || "";

  const { data: profileRes, isLoading: userLoading, isError: userError } = useQuery({
    queryKey: ["profile", targetId || "me"],
    enabled: !!targetId || (!authLoading && !userId),
    queryFn: async () => {
      const res = userId ? await getProfileById(userId) : await getMyProfile();
      if (res.error) throw res.error;
      return res.data ? profileToMember(res.data) : null;
    },
  });

  const {
    data: userOrgsRes,
    isLoading: userOrgsLoading,
    isError: userOrgsError,
    refetch: refetchUserOrgs,
  } = useQuery({
    queryKey: ["user-organizations", targetId],
    enabled: !!targetId,
    queryFn: async () => {
      const { data, error } = await listUserOrganizations(targetId);
      if (error) throw error;
      return data ?? [];
    },
  });

  const { data: allOrgsRes, isLoading: allOrgsLoading } = useQuery({
    queryKey: ["organizations"],
    queryFn: async () => {
      const { data, error } = await listOrganizations();
      if (error) throw error;
      return data ?? [];
    },
  });

  const roleMutation = useMutation({
    mutationFn: ({ targetUserId, nextRole }: { targetUserId: string; nextRole: "admin" | "user" }) =>
      setMemberRole(targetUserId, nextRole),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["profile"] });
      qc.invalidateQueries({ queryKey: ["profiles"] });
      setRoleConfirmOpen(false);
      toastSuccess("Member role updated.");
    },
    onError: (error: Error) => toastError(error.message || "Could not update the member role."),
  });

  const user = profileRes as Member | null;
  const isAdmin = role === "admin";
  const avatarLink = user?.profileImage?.link ?? null;

  useEffect(() => {
    setAvatarStep(avatarLink ? "primary" : "placeholder");
  }, [avatarLink]);

  if (userError) {
    return (
      <div className="bg-card border border-border rounded-xl p-8 text-center">
        <h2 className="text-lg font-bold text-foreground mb-2">Unable to load profile</h2>
        <p className="text-sm text-muted-foreground">The member profile could not be fetched. Please try again later.</p>
      </div>
    );
  }

  if (authLoading || userLoading) return <Loading />;

  if (!user) {
    return (
      <div className="bg-card border border-border rounded-xl p-8 text-center">
        <h2 className="text-lg font-bold text-foreground mb-2">Profile unavailable</h2>
        <p className="text-sm text-muted-foreground">Sign in or select a valid member to view their profile.</p>
      </div>
    );
  }

  const currentRole = (user.role?.name || "USER").toUpperCase();
  const canChangeRole = isAdmin && user.id !== authUser?.id && !roleMutation.isPending;
  const nextRole: "admin" | "user" = currentRole === "ADMIN" ? "user" : "admin";
  const nextRoleLabel = nextRole === "admin" ? "administrator" : "regular member";

  const userOrgRows = (userOrgsRes ?? []) as any[];
  const { founded: foundedOrganizations, employed: employedOrganizations } =
    splitOrganizationsByRelation(userOrgRows);
  const allOrganizations = (allOrgsRes ?? []) as any[];

  const renderOrgTabContent = (orgs: any[], defaultRelation: "founded" | "employed") => {
    if (userOrgsLoading) {
      return (
        <div className="rounded-xl border border-border bg-muted/30 p-8 text-center text-sm text-muted-foreground">
          Loading organizations...
        </div>
      );
    }
    if (userOrgsError) {
      return (
        <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-center text-sm text-red-700 space-y-3">
          <p>Could not load organizations right now.</p>
          <button
            type="button"
            onClick={() => refetchUserOrgs()}
            className="inline-flex min-h-[36px] items-center rounded-lg border border-red-300 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50"
          >
            Try again
          </button>
        </div>
      );
    }
    return (
      <ShowOrganizationOnProfile
        orgs={orgs}
        targetId={targetId}
        allOrganizations={allOrganizations}
        allOrganizationsLoading={allOrgsLoading}
        defaultRelation={defaultRelation}
        onLinked={({ relation }) => setActiveTab(relation === "employed" ? 2 : 1)}
      />
    );
  };

  const tabs = [
    { label: "Personal Details", content: <Personal user={user} /> },
    { label: "Initiative / Organization", content: renderOrgTabContent(foundedOrganizations, "founded") },
    { label: "Employment History", content: renderOrgTabContent(employedOrganizations, "employed") },
  ];

  const fullName = `${user?.firstName || ""} ${user?.middleName || ""} ${user?.lastName || ""}`.trim();
  const isSelf = Boolean(authUser?.id && targetId === authUser.id);
  const canEdit = isAdmin || !userId || isSelf;
  const handleDownloadCv = () =>
    downloadCv({
      user,
      targetId,
      foundedOrganizations,
      employedOrganizations,
      canReadActivity: isSelf || isAdmin,
      isSelf,
    });

  return (
    <div className="space-y-6">
      {roleConfirmOpen && (
        <ConfirmModal
          title="Change Member Role"
          description={`Change ${user.firstName}'s role to ${nextRoleLabel}?`}
          confirmText="Change Role"
          cancelText="Cancel"
          isLoading={roleMutation.isPending}
          action={() => roleMutation.mutate({ targetUserId: user.id, nextRole })}
          closeModal={() => setRoleConfirmOpen(false)}
        />
      )}

      <PageHeader
        title={userId ? "Member Profile" : "My Profile"}
        description={userId ? "View member's profile." : "View and manage your profile information."}
        actionTitle={canEdit ? "Update Profile" : "Download CV"}
        Icon={canEdit ? EditIcon : Download}
        onAction={
          canEdit
            ? () => router.push(userId ? `/dashboard/profile/update?userId=${userId}` : "/dashboard/profile/update")
            : handleDownloadCv
        }
        loading={canEdit ? false : exportingCv}
        disabled={false}
        second={canEdit}
        actionTitle2="Download CV"
        Icon2={Download}
        onAction2={handleDownloadCv}
        loading2={exportingCv}
        disabled2={!canEdit}
      />

      <div className="bg-card border border-border rounded-xl overflow-hidden p-5 sm:p-6">
        <div className="flex flex-col sm:flex-row gap-5 items-start border-b border-border pb-6 mb-6">
          <div className="shrink-0">
            {avatarStep !== "initials" ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={avatarStep === "primary" && avatarLink ? avatarLink : "/placeholder.svg"}
                alt={`${user?.firstName}'s profile`}
                onError={() =>
                  setAvatarStep((prev) => (prev === "primary" ? "placeholder" : "initials"))
                }
                className="w-24 h-24 sm:w-32 sm:h-32 object-cover rounded-full border border-border"
              />
            ) : (
              <div
                aria-label={`${user?.firstName}'s profile`}
                className="w-24 h-24 sm:w-32 sm:h-32 rounded-full border border-border bg-primary/10 text-primary font-bold text-2xl sm:text-3xl flex items-center justify-center select-none"
              >
                {`${user?.firstName?.charAt(0) ?? ""}${user?.lastName?.charAt(0) ?? ""}`.toUpperCase() || "?"}
              </div>
            )}
          </div>

          <div className="flex-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2.5 mb-2">
              <h2 className="font-bold text-2xl sm:text-3xl text-foreground truncate">{fullName}</h2>
              <RoleChip
                roleName={currentRole}
                clickable={canChangeRole}
                onClick={() => canChangeRole && setRoleConfirmOpen(true)}
              />
            </div>

            <p className="text-muted-foreground text-sm sm:text-base leading-relaxed mb-3">
              {user?.bio || "No biography provided."}
            </p>

            <div className="text-muted-foreground text-xs flex flex-wrap gap-4">
              <p>Created: <strong className="text-foreground">{dayjs(user?.createdAt).format("DD MMM YYYY")}</strong></p>
              <p>Last updated: <strong className="text-foreground">{dayjs(user?.updatedAt).fromNow()}</strong></p>
            </div>
          </div>
        </div>

        <div>
          <div className="border-b border-border overflow-x-auto" role="tablist" aria-label="Profile sections">
            <div className="flex -mb-px whitespace-nowrap">
              {tabs.map((tab, index) => (
                <button
                  key={tab.label}
                  id={`profile-tab-${index}`}
                  type="button"
                  role="tab"
                  tabIndex={index === activeTab ? 0 : -1}
                  aria-selected={index === activeTab}
                  aria-controls={`profile-tabpanel-${index}`}
                  onClick={() => setActiveTab(index)}
                  onKeyDown={(e) => {
                    if (e.key === "ArrowRight") {
                      e.preventDefault();
                      const next = (index + 1) % tabs.length;
                      setActiveTab(next);
                      document.getElementById(`profile-tab-${next}`)?.focus();
                    } else if (e.key === "ArrowLeft") {
                      e.preventDefault();
                      const prev = (index - 1 + tabs.length) % tabs.length;
                      setActiveTab(prev);
                      document.getElementById(`profile-tab-${prev}`)?.focus();
                    } else if (e.key === "Home") {
                      e.preventDefault();
                      setActiveTab(0);
                      document.getElementById("profile-tab-0")?.focus();
                    } else if (e.key === "End") {
                      e.preventDefault();
                      const last = tabs.length - 1;
                      setActiveTab(last);
                      document.getElementById(`profile-tab-${last}`)?.focus();
                    }
                  }}
                  className={`inline-flex min-h-[44px] shrink-0 items-center whitespace-nowrap px-4 py-3 text-sm font-medium border-b-2 transition-colors cursor-pointer ${
                    index === activeTab
                      ? "text-primary border-primary font-semibold"
                      : "border-transparent text-muted-foreground hover:text-foreground hover:border-border"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
          <div
            id={`profile-tabpanel-${activeTab}`}
            aria-labelledby={`profile-tab-${activeTab}`}
            className="mt-5"
            role="tabpanel"
          >
            {tabs[activeTab].content}
          </div>
        </div>
      </div>
    </div>
  );
}

export default ProfilePage;
