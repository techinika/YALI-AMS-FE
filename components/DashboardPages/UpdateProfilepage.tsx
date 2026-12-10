"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "next/navigation";
import { Check, Download, Edit2, RotateCcw, Save, Sparkles, Upload, X } from "lucide-react";
import Loading from "@/app/loading";
import { PageHeader } from "../parts/PageHeader";
import { AutoSaveStatus } from "../parts/AutoSaveStatus";
import { RequiredProgress } from "../parts/RequiredProgress";
import { TextAreaField } from "../ui/textarea";
import { TailwindInput } from "../ui/TailInput";
import { Combobox } from "../ui/combobox";
import { PhoneInputTailwind } from "../ui/tail-phone";
import { Button } from "../ui/Button";
import { ShowOrganizationToUpdate } from "../parts/update/ShowOrganizations";
import { ProfileActivityTimeline } from "../parts/update/ProfileActivityTimeline";
import { useCurrentUser } from "@/lib/data/use-current-user";
import { getProfileById, profileToMember } from "@/lib/data/profiles";
import { useProfileCvExport } from "@/lib/hooks/use-profile-cv-export";
import {
  listCountries,
  listDistricts,
  listSectorsByDistrict,
  listStatesByCountry,
  listCohorts,
  listGenders,
  listTracks,
} from "@/lib/data/reference";
import { listOrganizations, listUserOrganizations } from "@/lib/data/organizations";
import { splitOrganizationsByRelation } from "@/lib/utils/organization-relation";
import { fileToAvatar, updateMember } from "@/lib/data/members-admin";
import { generateProfileBio } from "@/lib/data/matchmaking";
import { toastError, toastSuccess } from "@/lib/toast";
import { readStoredDraft, useFormAutoSave } from "@/lib/hooks/use-form-autosave";
import { validateAvatarFile } from "@/lib/utils/avatar";

type FormValues = {
  firstName: string;
  middleName: string;
  lastName: string;
  phoneNumber: string;
  whatsAppNumber: string;
  bio: string;
  linkedin: string;
  instagram: string;
  twitter: string;
  facebook: string;
  genderId: string;
  countryId: string;
  stateId: string;
  districtId: string;
  sectorId: string;
  cohortId: string;
  trackId: string;
  nearestLandmark: string;
};

const emptyValues: FormValues = {
  firstName: "",
  middleName: "",
  lastName: "",
  phoneNumber: "",
  whatsAppNumber: "",
  bio: "",
  linkedin: "",
  instagram: "",
  twitter: "",
  facebook: "",
  genderId: "",
  countryId: "",
  stateId: "",
  districtId: "",
  sectorId: "",
  cohortId: "",
  trackId: "",
  nearestLandmark: "",
};

const toOption = (row: { id: string | number; name?: string | null }) => ({
  id: String(row.id),
  name: row.name ?? "",
});

function valuesFromProfile(profile: any): FormValues {
  if (!profile) return emptyValues;
  return {
    firstName: profile.first_name ?? "",
    middleName: profile.middle_name ?? "",
    lastName: profile.last_name ?? "",
    phoneNumber: profile.phone ?? "",
    whatsAppNumber: profile.whatsapp ?? "",
    bio: profile.bio ?? "",
    linkedin: profile.linkedin ?? "",
    instagram: profile.instagram ?? "",
    twitter: profile.twitter ?? "",
    facebook: profile.facebook ?? "",
    genderId: profile.gender_id != null ? String(profile.gender_id) : "",
    countryId: profile.country_id ?? "",
    stateId: profile.state_id ?? "",
    districtId: profile.district_id ?? "",
    sectorId: profile.sector_id ?? "",
    cohortId: profile.cohort_id != null ? String(profile.cohort_id) : "",
    trackId: profile.track_id ?? "",
    nearestLandmark: profile.nearest_landmark ?? "",
  };
}

export default function UpdateProfilePage() {
  const qc = useQueryClient();
  const searchParams = useSearchParams();
  const { user, role, loading: authLoading } = useCurrentUser();

  const requestedId = searchParams.get("userId");
  const isAdmin = role === "admin";
  const targetId = isAdmin && requestedId ? requestedId : user?.id ?? "";
  const isSelf = targetId === user?.id;

  const [values, setValues] = useState<FormValues>(emptyValues);
  const [errors, setErrors] = useState<Partial<Record<keyof FormValues, string>>>({});
  const [activeTab, setActiveTab] = useState(0);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [avatarRemoved, setAvatarRemoved] = useState(false);
  const [message, setMessage] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const [previousBio, setPreviousBio] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { exporting: exportingCv, downloadCv } = useProfileCvExport();

  const { data: profile, isLoading: profileLoading } = useQuery({
    queryKey: ["profile", targetId],
    enabled: Boolean(targetId),
    queryFn: async () => {
      const { data, error } = await getProfileById(targetId);
      if (error) throw error;
      return data;
    },
  });

  const { data: genders = [] } = useQuery({ queryKey: ["ref", "genders"], queryFn: async () => (await listGenders()).data ?? [] });
  const { data: countries = [] } = useQuery({ queryKey: ["ref", "countries"], queryFn: async () => (await listCountries()).data ?? [] });
  const { data: districts = [] } = useQuery({ queryKey: ["ref", "districts"], queryFn: async () => (await listDistricts()).data ?? [] });
  const { data: cohorts = [] } = useQuery({ queryKey: ["ref", "cohorts"], queryFn: async () => (await listCohorts()).data ?? [] });
  const { data: tracks = [] } = useQuery({ queryKey: ["ref", "tracks"], queryFn: async () => (await listTracks()).data ?? [] });

  const { data: states = [] } = useQuery({
    queryKey: ["ref", "states", values.countryId],
    enabled: Boolean(values.countryId) && values.countryId !== "RW",
    queryFn: async () => (await listStatesByCountry(values.countryId)).data ?? [],
  });
  const { data: sectors = [] } = useQuery({
    queryKey: ["ref", "sectors", values.districtId],
    enabled: Boolean(values.districtId) && values.countryId === "RW",
    queryFn: async () => (await listSectorsByDistrict(values.districtId)).data ?? [],
  });

  const {
    data: userOrganizations = [],
    isLoading: userOrgsLoading,
    isError: userOrgsError,
    refetch: refetchUserOrgs,
  } = useQuery({
    queryKey: ["user-organizations", targetId],
    enabled: Boolean(targetId),
    queryFn: async () => {
      const { data, error } = await listUserOrganizations(targetId);
      if (error) throw error;
      return (data ?? []) as any[];
    },
  });
  const { data: organizations = [], isLoading: orgsLoading } = useQuery({
    queryKey: ["organizations"],
    queryFn: async () => {
      const { data, error } = await listOrganizations();
      if (error) throw error;
      return (data ?? []) as any[];
    },
  });

  const baselineValues = useMemo(() => valuesFromProfile(profile), [profile]);
  const draftStorageKey = targetId ? `yali.draft.profile-update.${targetId}` : null;
  const [hydratedTargetId, setHydratedTargetId] = useState<string | null>(null);

  const {
    lastSavedAt,
    hasDraft,
    restoredFromDraft,
    markRestored,
    clearDraft,
  } = useFormAutoSave<FormValues>({
    storageKey: draftStorageKey,
    values,
    baseline: baselineValues,
    enabled: Boolean(profile) && hydratedTargetId === targetId,
  });

  useEffect(() => {
    setErrors({});
    setMessage(null);
    setPreviousBio(null);
    setAvatarFile(null);
    setAvatarRemoved(false);
    setHydratedTargetId(null);
  }, [targetId]);

  useEffect(() => {
    if (!profile || !targetId) return;
    if (hydratedTargetId === targetId) return;

    const stored = readStoredDraft<Partial<FormValues>>(draftStorageKey);
    const merged = stored?.data ? { ...baselineValues, ...stored.data } : baselineValues;
    const isDifferent = JSON.stringify(merged) !== JSON.stringify(baselineValues);

    setValues(merged);
    markRestored(isDifferent);
    setImagePreview(profile.avatar_path ?? null);
    setAvatarRemoved(false);
    setHydratedTargetId(targetId);
  }, [profile, targetId, hydratedTargetId, draftStorageKey, baselineValues, markRestored]);

  const { founded, employed } = useMemo(
    () => splitOrganizationsByRelation(userOrganizations),
    [userOrganizations]
  );

  const requiredProgress = useMemo(() => {
    const items: Array<{ label: string; filled: boolean }> = [
      { label: "First name", filled: values.firstName.trim().length > 0 },
      { label: "Last name", filled: values.lastName.trim().length > 0 },
      { label: "Resident country", filled: Boolean(values.countryId) },
    ];
    if (values.countryId === "RW") {
      items.push(
        { label: "District", filled: Boolean(values.districtId) },
        { label: "Sector", filled: Boolean(values.sectorId) }
      );
    } else if (values.countryId) {
      items.push({ label: "State / province", filled: Boolean(values.stateId) });
    } else {
      items.push({ label: "Location region", filled: false });
    }
    const completed = items.filter((item) => item.filled).length;
    const total = items.length;
    return {
      completed,
      total,
      percent: Math.round((completed / total) * 100),
      missingLabels: items.filter((item) => !item.filled).map((item) => item.label),
    };
  }, [values.firstName, values.lastName, values.countryId, values.districtId, values.sectorId, values.stateId]);

  const validate = () => {
    const next: Partial<Record<keyof FormValues, string>> = {};
    if (!values.firstName.trim()) next.firstName = "First name is required.";
    if (!values.lastName.trim()) next.lastName = "Last name is required.";
    if (!values.countryId) next.countryId = "Resident country is required.";
    if (values.countryId === "RW") {
      if (!values.districtId) next.districtId = "District is required.";
      if (!values.sectorId) next.sectorId = "Sector is required.";
    } else if (values.countryId && !values.stateId) {
      next.stateId = "State or province is required.";
    }
    const isHttpUrl = (val: string) => {
      try {
        const parsed = new URL(val.trim());
        return parsed.protocol === "http:" || parsed.protocol === "https:";
      } catch {
        return false;
      }
    };
    if (values.linkedin && !isHttpUrl(values.linkedin)) next.linkedin = "Enter a valid URL starting with https://.";
    if (values.twitter && !isHttpUrl(values.twitter)) next.twitter = "Enter a valid URL starting with https://.";
    if (values.instagram && !isHttpUrl(values.instagram)) next.instagram = "Enter a valid URL starting with https://.";
    if (values.facebook && !isHttpUrl(values.facebook)) next.facebook = "Enter a valid URL starting with https://.";
    if (values.bio.length > 500) next.bio = "Bio cannot exceed 500 characters.";
    setErrors(next);
    const errorKeys = Object.keys(next) as (keyof FormValues)[];
    if (errorKeys.length > 0) {
      setActiveTab(0);
      const firstKey = errorKeys[0];
      requestAnimationFrame(() => {
        const el = document.getElementById(String(firstKey));
        if (el) {
          el.scrollIntoView({ behavior: "smooth", block: "center" });
          el.focus?.();
        }
      });
    }
    return errorKeys.length === 0;
  };

  const save = useMutation({
    mutationFn: async () => {
      if (!targetId) throw new Error("No member selected.");
      if (!validate()) throw new Error("Please fix the highlighted fields.");
      const avatar = avatarFile ? await fileToAvatar(avatarFile) : undefined;
      const { error } = await updateMember(
        targetId,
        {
          first_name: values.firstName.trim(),
          middle_name: values.middleName.trim(),
          last_name: values.lastName.trim(),
          phone: values.phoneNumber.trim(),
          whatsapp: values.whatsAppNumber.trim(),
          bio: values.bio.trim(),
          linkedin: values.linkedin.trim(),
          instagram: values.instagram.trim(),
          twitter: values.twitter.trim(),
          facebook: values.facebook.trim(),
          gender_id: values.genderId ? Number(values.genderId) : null,
          cohort_id: values.cohortId ? Number(values.cohortId) : null,
          track_id: values.trackId || null,
          country_id: values.countryId || null,
          state_id: values.countryId === "RW" ? null : values.stateId || null,
          district_id: values.countryId === "RW" ? values.districtId || null : null,
          sector_id: values.countryId === "RW" ? values.sectorId || null : null,
          nearest_landmark: values.nearestLandmark.trim(),
          ...(avatarRemoved && !avatarFile ? { avatar_path: null } : {}),
        },
        avatar
      );
      if (error) throw new Error(typeof error === "string" ? error : "Could not save the profile.");
    },
    onSuccess: async () => {
      clearDraft();
      setMessage({ kind: "success", text: "Profile updated successfully." });
      setAvatarFile(null);
      setAvatarRemoved(false);
      await qc.invalidateQueries({ queryKey: ["profile", targetId] });
      await qc.invalidateQueries({ queryKey: ["profile", "me"] });
      await qc.invalidateQueries({ queryKey: ["profile", "me-chat"] });
      await qc.invalidateQueries({ queryKey: ["profiles"] });
      await qc.invalidateQueries({ queryKey: ["profile-activity", targetId] });
      setHydratedTargetId(null);
    },
    onError: (error: Error) => setMessage({ kind: "error", text: error.message }),
  });

  const bioAssist = useMutation({
    mutationFn: async (mode: "draft" | "polish" | "shorten") => {
      const trackName = tracks.find((t: any) => String(t.id) === values.trackId)?.name;
      const cohortName = cohorts.find((c: any) => String(c.id) === values.cohortId)?.name;
      const countryName = countries.find((c: any) => String(c.id) === values.countryId)?.name;
      const districtName = districts.find((d: any) => String(d.id) === values.districtId)?.name;
      const orgContext = userOrganizations.map((uo: any) => ({
        name: uo?.organization?.name,
        position: uo?.position,
        relation: uo?.relation,
      }));
      return generateProfileBio({
        firstName: values.firstName.trim(),
        lastName: values.lastName.trim(),
        track: trackName ?? undefined,
        cohort: cohortName ?? undefined,
        country: countryName ?? undefined,
        district: districtName ?? undefined,
        organizations: orgContext,
        currentBio: values.bio.trim(),
        mode,
      });
    },
    onSuccess: ({ bio }) => {
      setPreviousBio(values.bio);
      setValues((prev) => ({ ...prev, bio: bio.slice(0, 500) }));
      setErrors((prev) => ({ ...prev, bio: undefined }));
      toastSuccess("Bio updated. Review and save changes when ready.");
    },
    onError: (error: Error) => toastError(error.message || "Could not generate bio."),
  });

  const update = (id: keyof FormValues) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    const value = e.target.value;
    setValues((prev) => {
      const next = { ...prev, [id]: value };
      if (id === "countryId") {
        next.stateId = "";
        next.districtId = "";
        next.sectorId = "";
      }
      if (id === "districtId") next.sectorId = "";
      return next;
    });
    setErrors((prev) => ({ ...prev, [id]: undefined }));
  };

  const select = (id: keyof FormValues) => (value: string) => {
    setValues((prev) => {
      const next = { ...prev, [id]: value };
      if (id === "countryId") {
        next.stateId = "";
        next.districtId = "";
        next.sectorId = "";
      }
      if (id === "districtId") next.sectorId = "";
      return next;
    });
    setErrors((prev) => ({ ...prev, [id]: undefined }));
  };

  if (authLoading || (profileLoading && !profile)) return <Loading />;
  if (!targetId) {
    return (
      <div className="mx-auto max-w-xl rounded-xl border border-border bg-card p-6 text-center">
        <h1 className="text-lg font-semibold text-foreground">Profile unavailable</h1>
        <p className="mt-2 text-sm text-muted-foreground">Sign in again to edit your profile.</p>
      </div>
    );
  }

  const tabs = [
    {
      label: "Personal & social",
      statusText: `${requiredProgress.completed}/${requiredProgress.total}`,
      complete: requiredProgress.completed === requiredProgress.total,
      content: (
        <div className="grid gap-4 sm:grid-cols-2">
          <TailwindInput id="firstName" label="First name" value={values.firstName} onChange={update("firstName")} error={!!errors.firstName} helperText={errors.firstName} required />
          <TailwindInput id="middleName" label="Middle name" value={values.middleName} onChange={update("middleName")} />
          <TailwindInput id="lastName" label="Last name" value={values.lastName} onChange={update("lastName")} error={!!errors.lastName} helperText={errors.lastName} required />
          <TailwindInput id="email" label="Email (managed by your account)" value={profile?.email ?? ""} onChange={() => {}} disabled helperText="Contact an administrator to change your login email." />
          <PhoneInputTailwind id="phoneNumber" label="Phone number" value={values.phoneNumber} onChange={update("phoneNumber")} error={!!errors.phoneNumber} helperText={errors.phoneNumber} />
          <PhoneInputTailwind id="whatsAppNumber" label="WhatsApp number" value={values.whatsAppNumber} onChange={update("whatsAppNumber")} error={!!errors.whatsAppNumber} helperText={errors.whatsAppNumber} />
          <Combobox id="genderId" label="Gender" value={values.genderId} onChange={select("genderId")} options={genders.map(toOption)} placeholder="Select gender" />
          <Combobox id="countryId" label="Resident country" value={values.countryId} onChange={select("countryId")} options={countries.map(toOption)} error={errors.countryId} required />
          {values.countryId && values.countryId !== "RW" && (
            <Combobox id="stateId" label="State / province" value={values.stateId} onChange={select("stateId")} options={states.map(toOption)} error={errors.stateId} required />
          )}
          {values.countryId === "RW" && (
            <>
              <Combobox id="districtId" label="District" value={values.districtId} onChange={select("districtId")} options={districts.map(toOption)} error={errors.districtId} required />
              <Combobox id="sectorId" label="Sector" value={values.sectorId} onChange={select("sectorId")} options={sectors.map(toOption)} error={errors.sectorId} required />
            </>
          )}
          <Combobox id="cohortId" label="Cohort" value={values.cohortId} onChange={select("cohortId")} options={cohorts.map(toOption)} placeholder="Select cohort" />
          <Combobox id="trackId" label="Track" value={values.trackId} onChange={select("trackId")} options={tracks.map(toOption)} placeholder="Select track" />
          <TailwindInput id="nearestLandmark" label="Nearest landmark" value={values.nearestLandmark} onChange={update("nearestLandmark")} />
          <TailwindInput id="linkedin" label="LinkedIn URL" value={values.linkedin} onChange={update("linkedin")} error={!!errors.linkedin} helperText={errors.linkedin} />
          <TailwindInput id="twitter" label="X (Twitter) URL" value={values.twitter} onChange={update("twitter")} error={!!errors.twitter} helperText={errors.twitter} />
          <TailwindInput id="instagram" label="Instagram URL" value={values.instagram} onChange={update("instagram")} error={!!errors.instagram} helperText={errors.instagram} />
          <TailwindInput id="facebook" label="Facebook URL" value={values.facebook} onChange={update("facebook")} error={!!errors.facebook} helperText={errors.facebook} />
        </div>
      ),
    },
    {
      label: "Initiatives (founded)",
      statusText: String(founded.length),
      complete: false,
      content: userOrgsLoading ? (
        <div className="rounded-xl border border-border bg-muted/30 p-8 text-center text-sm text-muted-foreground">
          Loading organizations...
        </div>
      ) : userOrgsError ? (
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
      ) : (
        <ShowOrganizationToUpdate
          orgs={founded}
          userId={targetId}
          refetch={async () => {
            await qc.invalidateQueries({ queryKey: ["user-organizations", targetId] });
            await qc.invalidateQueries({ queryKey: ["profile-activity", targetId] });
            await qc.refetchQueries({ queryKey: ["user-organizations", targetId], type: "active" });
          }}
          organizations={organizations}
          organizationsLoading={orgsLoading}
          defaultRelation="founded"
          onLinked={({ relation }) => setActiveTab(relation === "employed" ? 2 : 1)}
        />
      ),
    },
    {
      label: "Employment",
      statusText: String(employed.length),
      complete: false,
      content: userOrgsLoading ? (
        <div className="rounded-xl border border-border bg-muted/30 p-8 text-center text-sm text-muted-foreground">
          Loading organizations...
        </div>
      ) : userOrgsError ? (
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
      ) : (
        <ShowOrganizationToUpdate
          orgs={employed}
          userId={targetId}
          refetch={async () => {
            await qc.invalidateQueries({ queryKey: ["user-organizations", targetId] });
            await qc.invalidateQueries({ queryKey: ["profile-activity", targetId] });
            await qc.refetchQueries({ queryKey: ["user-organizations", targetId], type: "active" });
          }}
          organizations={organizations}
          organizationsLoading={orgsLoading}
          defaultRelation="employed"
          onLinked={({ relation }) => setActiveTab(relation === "employed" ? 2 : 1)}
        />
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title={isSelf ? "Update my profile" : "Update member profile"}
        description="Update the member's details, then save your changes."
        actionTitle="Save changes"
        Icon={Save}
        onAction={() => save.mutate()}
        loading={save.isPending}
        disabled={false}
        second={Boolean(profile)}
        actionTitle2="Download CV"
        Icon2={Download}
        onAction2={() =>
          downloadCv({
            user: profileToMember(profile),
            targetId,
            foundedOrganizations: founded,
            employedOrganizations: employed,
            canReadActivity: isSelf || isAdmin,
            isSelf,
          })
        }
        loading2={exportingCv}
        disabled2={!profile}
      />

      {message && (
        <div
          role={message.kind === "error" ? "alert" : "status"}
          className={`rounded-xl border px-4 py-3 text-sm ${
            message.kind === "error" ? "border-red-300 bg-red-50 text-red-700" : "border-emerald-300 bg-emerald-50 text-emerald-700"
          }`}
        >
          {message.text}
        </div>
      )}

      <div className="rounded-xl border border-border bg-card p-5 sm:p-6">
        <AutoSaveStatus
          lastSavedAt={lastSavedAt}
          hasDraft={hasDraft}
          restoredFromDraft={restoredFromDraft}
          onDiscard={() => {
            clearDraft();
            setValues(baselineValues);
            setErrors({});
          }}
          className="mb-5"
        />
        <div className="mb-6 flex flex-col gap-6 border-b border-border pb-6 lg:flex-row">
          <div className="flex w-full shrink-0 flex-col items-center lg:w-56 lg:items-start">
            <h2 className="mb-3 text-sm font-semibold text-foreground">Profile picture</h2>
            <div className="relative h-32 w-32 sm:h-36 sm:w-36">
              {imagePreview ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={imagePreview}
                  alt="Profile preview"
                  onError={() => setImagePreview(null)}
                  className="h-full w-full rounded-full border border-border object-cover"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center rounded-full border border-dashed border-border bg-muted text-xs text-muted-foreground">No picture</div>
              )}
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="absolute bottom-0 right-0 inline-flex h-10 w-10 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-sm transition hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                aria-label="Change profile picture"
              >
                <Edit2 className="h-4 w-4" aria-hidden="true" />
              </button>
              <input
                ref={fileInputRef}
                id="profile-image-upload"
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                className="sr-only"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  const validationError = validateAvatarFile(file);
                  if (validationError) {
                    toastError(validationError);
                    e.target.value = "";
                    return;
                  }
                  setAvatarFile(file);
                  setAvatarRemoved(false);
                  const reader = new FileReader();
                  reader.onloadend = () => setImagePreview(String(reader.result ?? ""));
                  reader.readAsDataURL(file);
                }}
              />
            </div>
            {avatarFile && (
              <button
                type="button"
                onClick={() => save.mutate()}
                className="mt-3 inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-emerald-700"
              >
                <Upload className="h-4 w-4" aria-hidden="true" /> Save picture
              </button>
            )}
            {(imagePreview || profile?.avatar_path) && (
              <button
                type="button"
                onClick={() => {
                  setImagePreview(null);
                  setAvatarFile(null);
                  setAvatarRemoved(Boolean(profile?.avatar_path));
                }}
                className="mt-2 inline-flex min-h-[36px] items-center gap-1 text-xs font-medium text-red-600 transition hover:text-red-700"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" /> {profile?.avatar_path ? "Remove picture" : "Clear selection"}
              </button>
            )}
          </div>

          <div className="flex-1">
            <TextAreaField
              label="Biography (max 500 characters)"
              placeholder="A short biography: mission, experience, interests."
              value={values.bio}
              onChange={update("bio")}
              name="bio"
              rows={5}
            />
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                {values.bio.trim().length === 0 ? (
                  <button
                    type="button"
                    onClick={() => bioAssist.mutate("draft")}
                    disabled={bioAssist.isPending}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-primary/40 bg-primary/5 px-3 py-1.5 text-xs font-semibold text-primary transition hover:bg-primary/10 disabled:opacity-50"
                  >
                    <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                    {bioAssist.isPending ? "Drafting..." : "Draft bio with AI"}
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => bioAssist.mutate("polish")}
                      disabled={bioAssist.isPending}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-primary/40 bg-primary/5 px-3 py-1.5 text-xs font-semibold text-primary transition hover:bg-primary/10 disabled:opacity-50"
                    >
                      <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                      {bioAssist.isPending ? "Polishing..." : "Polish with AI"}
                    </button>
                    {values.bio.length > 260 && (
                      <button
                        type="button"
                        onClick={() => bioAssist.mutate("shorten")}
                        disabled={bioAssist.isPending}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground transition hover:bg-accent disabled:opacity-50"
                      >
                        Shorten
                      </button>
                    )}
                  </>
                )}
                {previousBio !== null && (
                  <button
                    type="button"
                    onClick={() => {
                      setValues((prev) => ({ ...prev, bio: previousBio }));
                      setPreviousBio(null);
                    }}
                    className="inline-flex min-h-[38px] items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-muted-foreground transition hover:text-foreground"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" /> Undo
                  </button>
                )}
              </div>
              <span
                className={`text-xs tabular-nums ${
                  values.bio.length > 500 ? "font-semibold text-red-600" : "text-muted-foreground"
                }`}
              >
                {values.bio.length}/500
              </span>
            </div>
            {errors.bio && <p className="mt-1.5 text-xs text-red-600">{errors.bio}</p>}
          </div>
        </div>

        <div>
          <RequiredProgress
            label="Profile form completion"
            completed={requiredProgress.completed}
            total={requiredProgress.total}
            missingLabels={requiredProgress.missingLabels}
            className="mb-5 border-b border-border pb-4"
          />

          <div className="border-b border-border overflow-x-auto" role="tablist" aria-label="Update profile sections">
            <div className="flex -mb-px whitespace-nowrap">
              {tabs.map((tab, index) => (
                <button
                  key={tab.label}
                  id={`update-profile-tab-${index}`}
                  type="button"
                  role="tab"
                  tabIndex={index === activeTab ? 0 : -1}
                  aria-selected={index === activeTab}
                  aria-controls={`update-profile-tabpanel-${index}`}
                  onClick={() => setActiveTab(index)}
                  onKeyDown={(e) => {
                    if (e.key === "ArrowRight") {
                      e.preventDefault();
                      const next = (index + 1) % tabs.length;
                      setActiveTab(next);
                      document.getElementById(`update-profile-tab-${next}`)?.focus();
                    } else if (e.key === "ArrowLeft") {
                      e.preventDefault();
                      const prev = (index - 1 + tabs.length) % tabs.length;
                      setActiveTab(prev);
                      document.getElementById(`update-profile-tab-${prev}`)?.focus();
                    } else if (e.key === "Home") {
                      e.preventDefault();
                      setActiveTab(0);
                      document.getElementById("update-profile-tab-0")?.focus();
                    } else if (e.key === "End") {
                      e.preventDefault();
                      const last = tabs.length - 1;
                      setActiveTab(last);
                      document.getElementById(`update-profile-tab-${last}`)?.focus();
                    }
                  }}
                  className={`inline-flex min-h-[44px] shrink-0 items-center gap-2 whitespace-nowrap px-4 py-3 text-sm font-medium border-b-2 transition-colors cursor-pointer ${
                    index === activeTab
                      ? "border-primary font-semibold text-primary"
                      : "border-transparent text-muted-foreground hover:border-border hover:text-foreground"
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`inline-flex items-center gap-0.5 text-xs tabular-nums ${
                      tab.complete
                        ? "font-semibold text-emerald-700"
                        : index === activeTab
                          ? "text-primary/80"
                          : "text-muted-foreground"
                    }`}
                  >
                    {tab.complete && <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                    {tab.statusText}
                  </span>
                </button>
              ))}
            </div>
          </div>
          <div
            id={`update-profile-tabpanel-${activeTab}`}
            aria-labelledby={`update-profile-tab-${activeTab}`}
            className="mt-5"
            role="tabpanel"
          >
            {tabs[activeTab].content}
          </div>
        </div>

        <div className="mt-8 flex justify-end border-t border-border pt-4">
          <Button onClick={() => save.mutate()} disabled={save.isPending} className="w-full sm:w-auto">
            {save.isPending ? "Saving..." : "Save changes"}
          </Button>
        </div>
      </div>

      <ProfileActivityTimeline userId={targetId} isSelf={isSelf} />
    </div>
  );
}

export const dynamic = "force-dynamic";