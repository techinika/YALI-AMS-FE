"use client";

import React, { useEffect, useState, useCallback, useMemo } from "react";
import { Sparkles, Upload } from "lucide-react";
import { AutoSaveStatus } from "@/components/parts/AutoSaveStatus";
import { RequiredProgress } from "@/components/parts/RequiredProgress";
import { readStoredDraft, useFormAutoSave } from "@/lib/hooks/use-form-autosave";
import { Country, ResidentDistrict } from "@/types/user";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  listCohorts,
  listGenders,
  listSectorsByDistrict,
  listStatesByCountry,
  listTracks,
} from "@/lib/data/reference";
import { listOrganizations } from "@/lib/data/organizations";
import { createMember, fileToAvatar } from "@/lib/data/members-admin";
import { generateProfileBio } from "@/lib/data/matchmaking";
import { TailwindInput } from "@/components/ui/TailInput";
import { PhoneInputTailwind } from "@/components/ui/tail-phone";
import { Combobox } from "@/components/ui/combobox";
import { Button } from "@/components/ui/Button";
import { TailwindAlert } from "@/components/ui/tail0alert";
import { toastError, toastSuccess } from "@/lib/toast";
import { validateAvatarFile } from "@/lib/utils/avatar";
import { normalizeExternalHref } from "@/lib/utils/url";

interface FormValues {
  bio: string;
  firstName: string;
  middleName: string;
  lastName: string;
  email: string;
  linkedin: string;
  instagram: string;
  twitter: string;
  facebook: string;
  genderId: string;
  phoneNumber: string;
  districtId: string;
  sectorId: string;
  countryId: string;
  whatsAppNumber: string;
  nearestLandmark: string;
  trackId: string;
  cohortId: string;
  stateId: string;
  role: "user" | "admin";
  organizationName: string;
  organizationRelation: "employed" | "founded";
  organizationPosition: string;
}

interface FormErrors {
  [key: string]: string;
}

const initialValues: FormValues = {
  bio: "",
  firstName: "",
  middleName: "",
  lastName: "",
  email: "",
  linkedin: "",
  instagram: "",
  twitter: "",
  facebook: "",
  genderId: "",
  phoneNumber: "",
  districtId: "",
  sectorId: "",
  countryId: "",
  whatsAppNumber: "",
  nearestLandmark: "",
  trackId: "",
  cohortId: "",
  stateId: "",
  role: "user",
  organizationName: "",
  organizationRelation: "employed",
  organizationPosition: "",
};

const ADD_MEMBER_DRAFT_KEY = "yali.draft.add-member";

const hasMemberFormContent = (values: FormValues) =>
  Object.entries(values).some(([key, val]) => {
    if (key === "role" || key === "organizationRelation") return false;
    return typeof val === "string" && val.trim().length > 0;
  });

const validate = (values: FormValues) => {
  const errors: FormErrors = {};

  if (!values.firstName.trim()) {
    errors.firstName = "First name is required.";
  }
  if (!values.lastName.trim()) {
    errors.lastName = "Last name is required.";
  }
  if (!values.email.trim()) {
    errors.email = "Email is required.";
  } else if (!/^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i.test(values.email.trim())) {
    errors.email = "Invalid email address.";
  }
  if (values.bio.length > 500) {
    errors.bio = "Bio cannot exceed 500 characters.";
  }
  if (values.linkedin.trim() && !normalizeExternalHref(values.linkedin)) {
    errors.linkedin = "Enter a valid LinkedIn URL starting with https://.";
  }
  if (values.instagram.trim() && !normalizeExternalHref(values.instagram)) {
    errors.instagram = "Enter a valid Instagram URL starting with https://.";
  }
  if (values.twitter.trim() && !normalizeExternalHref(values.twitter)) {
    errors.twitter = "Enter a valid X (Twitter) URL starting with https://.";
  }
  if (values.facebook.trim() && !normalizeExternalHref(values.facebook)) {
    errors.facebook = "Enter a valid Facebook URL starting with https://.";
  }
  if (values.phoneNumber && !/^\+?[0-9\s-]+$/i.test(values.phoneNumber)) {
    errors.phoneNumber = "Phone number must contain valid digits.";
  }
  if (values.whatsAppNumber && !/^\+?[0-9\s-]+$/i.test(values.whatsAppNumber)) {
    errors.whatsAppNumber = "WhatsApp number must contain valid digits.";
  }
  if (!values.countryId) {
    errors.countryId = "Resident country is required.";
  }

  if (values.countryId === "RW") {
    if (!values.districtId) errors.districtId = "District is required.";
    if (!values.sectorId) errors.sectorId = "Sector is required.";
  } else if (values.countryId && !values.stateId) {
    errors.stateId = "State or province is required.";
  }

  return errors;
};

type Option = { id: string; name: string };
const toOption = (row: { id: string | number; name?: string | null }): Option => ({
  id: String(row.id),
  name: row.name ?? "",
});

function AddPersonalInfo({
  districts,
  countries,
  onSuccess,
  onError,
  setUserId,
}: {
  districts: ResidentDistrict[];
  countries: Country[];
  onSuccess: (result: {
    inviteLink: string | null;
    emailSent: boolean;
    emailError: string | null;
    email: string;
  }) => void;
  onError: () => void;
  setUserId: (v: string) => void;
}) {
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [imageData, setImageData] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);

  const [formValues, setFormValues] = useState<FormValues>(initialValues);
  const [formErrors, setFormErrors] = useState<FormErrors>({});
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [hydrated, setHydrated] = useState(false);

  const {
    lastSavedAt,
    hasDraft,
    restoredFromDraft,
    markRestored,
    clearDraft,
  } = useFormAutoSave<FormValues>({
    storageKey: ADD_MEMBER_DRAFT_KEY,
    values: formValues,
    baseline: initialValues,
    enabled: hydrated,
    hasContent: hasMemberFormContent,
  });

  useEffect(() => {
    const stored = readStoredDraft<Partial<FormValues> & { nearlestLandmark?: string }>(ADD_MEMBER_DRAFT_KEY);
    if (stored?.data) {
      const merged: FormValues = {
        ...initialValues,
        ...stored.data,
        nearestLandmark: stored.data.nearestLandmark ?? stored.data.nearlestLandmark ?? "",
      };
      if (hasMemberFormContent(merged)) {
        setFormValues(merged);
        markRestored(true);
      }
    }
    setHydrated(true);
  }, [markRestored]);

  const countryId = formValues.countryId;
  const districtId = formValues.districtId;

  const requiredProgress = useMemo(() => {
    const emailValid = /^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i.test(formValues.email.trim());
    const items: Array<{ label: string; filled: boolean }> = [
      { label: "First name", filled: formValues.firstName.trim().length > 0 },
      { label: "Last name", filled: formValues.lastName.trim().length > 0 },
      { label: "Valid email", filled: emailValid },
      { label: "Resident country", filled: Boolean(formValues.countryId) },
    ];
    if (formValues.countryId === "RW") {
      items.push(
        { label: "District", filled: Boolean(formValues.districtId) },
        { label: "Sector", filled: Boolean(formValues.sectorId) }
      );
    } else if (formValues.countryId) {
      items.push({ label: "State / province", filled: Boolean(formValues.stateId) });
    } else {
      items.push({ label: "Location region", filled: false });
    }
    const completed = items.filter((item) => item.filled).length;
    return {
      completed,
      total: items.length,
      missingLabels: items.filter((item) => !item.filled).map((item) => item.label),
    };
  }, [
    formValues.firstName,
    formValues.lastName,
    formValues.email,
    formValues.countryId,
    formValues.districtId,
    formValues.sectorId,
    formValues.stateId,
  ]);

  const { data: genders = [] } = useQuery({
    queryKey: ["ref", "genders"],
    queryFn: async () => (await listGenders()).data ?? [],
  });
  const { data: cohorts = [] } = useQuery({
    queryKey: ["ref", "cohorts"],
    queryFn: async () => (await listCohorts()).data ?? [],
  });
  const { data: tracks = [] } = useQuery({
    queryKey: ["ref", "tracks"],
    queryFn: async () => (await listTracks()).data ?? [],
  });
  const { data: existingOrganizations = [] } = useQuery({
    queryKey: ["organizations"],
    queryFn: async () => (await listOrganizations()).data ?? [],
  });
  const { data: states = [] } = useQuery({
    queryKey: ["ref", "states", countryId],
    enabled: Boolean(countryId) && countryId !== "RW",
    queryFn: async () => (await listStatesByCountry(countryId)).data ?? [],
  });
  const { data: sectors = [] } = useQuery({
    queryKey: ["ref", "sectors", districtId],
    enabled: Boolean(districtId) && countryId === "RW",
    queryFn: async () => (await listSectorsByDistrict(districtId)).data ?? [],
  });

  const bioAssist = useMutation({
    mutationFn: async () => {
      const trackName = (tracks as Array<{ id: string; name: string }>).find((t) => String(t.id) === formValues.trackId)?.name;
      const cohortName = (cohorts as Array<{ id: number | string; name: string }>).find((c) => String(c.id) === formValues.cohortId)?.name;
      const countryName = countries.find((c) => String(c.id) === formValues.countryId)?.name;
      const districtName = districts.find((d) => String(d.id) === formValues.districtId)?.name;
      return generateProfileBio({
        firstName: formValues.firstName.trim(),
        lastName: formValues.lastName.trim(),
        track: trackName ?? undefined,
        cohort: cohortName ?? undefined,
        country: countryName ?? undefined,
        district: districtName ?? undefined,
        organizations: formValues.organizationName.trim()
          ? [
              {
                name: formValues.organizationName.trim(),
                relation: formValues.organizationRelation,
                position: formValues.organizationPosition.trim() || undefined,
              },
            ]
          : undefined,
        currentBio: formValues.bio.trim(),
        mode: formValues.bio.trim() ? "polish" : "draft",
      });
    },
    onSuccess: ({ bio }) => {
      setFormValues((prev) => ({ ...prev, bio: bio.slice(0, 500) }));
      setFormErrors((prev) => ({ ...prev, bio: "" }));
      toastSuccess("Bio draft generated. Review before submitting.");
    },
    onError: (err: Error) => toastError(err.message || "Could not generate bio draft."),
  });

  const handleChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>
  ) => {
    const { id, value } = e.target;
    setFormValues((prev) => {
      const next = { ...prev, [id]: value };
      if (id === "countryId") {
        next.districtId = "";
        next.sectorId = "";
        next.stateId = "";
      }
      if (id === "districtId") {
        next.sectorId = "";
      }

      if (touched[id]) {
        const newErrors = validate(next);
        setFormErrors((errPrev) => ({
          ...errPrev,
          [id]: newErrors[id] || "",
          ...(id === "countryId" ? { districtId: "", sectorId: "", stateId: "" } : {}),
          ...(id === "districtId" ? { sectorId: "" } : {}),
        }));
      }
      return next;
    });
  };

  const handleComboboxChange = useCallback(
    (id: keyof FormValues) => (value: string) => {
      setTouched((prev) => ({ ...prev, [id]: true }));
      setFormValues((prev) => {
        const next = { ...prev, [id]: value };
        if (id === "countryId") {
          next.districtId = "";
          next.sectorId = "";
          next.stateId = "";
        }
        if (id === "districtId") {
          next.sectorId = "";
        }
        const errs = validate(next);
        setFormErrors((errPrev) => ({
          ...errPrev,
          [id]: errs[id] || "",
          ...(id === "countryId" ? { districtId: "", sectorId: "", stateId: "" } : {}),
          ...(id === "districtId" ? { sectorId: "" } : {}),
        }));
        return next;
      });
    },
    []
  );

  const handleBlur = (
    e: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>
  ) => {
    const { id } = e.target;
    setTouched((prev) => ({ ...prev, [id]: true }));
    const newErrors = validate(formValues);
    setFormErrors((prev) => ({ ...prev, [id]: newErrors[id] || "" }));
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const validationError = validateAvatarFile(file);
    if (validationError) {
      toastError(validationError);
      e.target.value = "";
      return;
    }
    setImageData(file);
    const reader = new FileReader();
    reader.onloadend = () => {
      setImagePreview(reader.result as string);
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const errors = validate(formValues);
    setFormErrors(errors);

    const newTouched: Record<string, boolean> = {};
    Object.keys(formValues).forEach((key) => {
      newTouched[key] = true;
    });
    setTouched(newTouched);

    if (Object.keys(errors).length > 0) {
      setError("Please fix the highlighted fields before submitting.");
      const firstKey = Object.keys(errors)[0];
      if (firstKey) {
        requestAnimationFrame(() => {
          const el = document.getElementById(firstKey);
          if (el) {
            el.scrollIntoView({ behavior: "smooth", block: "center" });
            el.focus?.();
          }
        });
      }
      return;
    }

    setLoading(true);
    setError("");
    setSuccess("");

    try {
      const avatar = imageData ? await fileToAvatar(imageData) : undefined;
      const orgName = formValues.organizationName.trim();

      const res = await createMember({
        firstName: formValues.firstName.trim(),
        middleName: formValues.middleName.trim(),
        lastName: formValues.lastName.trim(),
        email: formValues.email.trim(),
        bio: formValues.bio.trim(),
        linkedin: normalizeExternalHref(formValues.linkedin) ?? undefined,
        instagram: normalizeExternalHref(formValues.instagram) ?? undefined,
        twitter: normalizeExternalHref(formValues.twitter) ?? undefined,
        facebook: normalizeExternalHref(formValues.facebook) ?? undefined,
        phoneNumber: formValues.phoneNumber.trim(),
        whatsAppNumber: formValues.whatsAppNumber.trim(),
        nearestLandmark: formValues.nearestLandmark.trim(),
        nearlestLandmark: formValues.nearestLandmark.trim(),
        genderId: formValues.genderId || undefined,
        cohortId: formValues.cohortId || undefined,
        trackId: formValues.trackId || undefined,
        countryId: formValues.countryId,
        districtId: formValues.countryId === "RW" ? formValues.districtId : undefined,
        sectorId: formValues.countryId === "RW" ? formValues.sectorId : undefined,
        stateId: formValues.countryId === "RW" ? undefined : formValues.stateId,
        role: formValues.role,
        organizations: orgName
          ? [
              {
                name: orgName,
                relation: formValues.organizationRelation,
                position: formValues.organizationPosition.trim() || undefined,
              },
            ]
          : undefined,
        avatar,
      });

      clearDraft();
      setUserId(res.user.id);
      setSuccess("Member profile created successfully!");
      onSuccess({
        inviteLink: res.inviteLink ?? null,
        emailSent: res.emailSent,
        emailError: res.emailError,
        email: res.user.email,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create the member.");
      onError();
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      {success && <TailwindAlert severity="success">{success}</TailwindAlert>}
      {error && <TailwindAlert severity="error">{error}</TailwindAlert>}

      <div className="flex flex-col sm:flex-row sm:items-center gap-4 border-b border-border pb-5">
        {imagePreview ? (
          /* eslint-disable-next-line @next/next/no-img-element */
          <img
            src={imagePreview}
            alt="Profile preview"
            className="h-20 w-20 rounded-xl object-cover border border-border shrink-0"
          />
        ) : null}
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <label
              htmlFor="profileImage"
              className="inline-flex min-h-[40px] items-center gap-2 px-4 py-2 font-semibold text-xs sm:text-sm text-primary-foreground bg-primary hover:bg-primary/90 rounded-lg cursor-pointer transition-colors"
            >
              <Upload className="w-4 h-4" aria-hidden="true" />
              {imagePreview ? "Change Profile Picture" : "Upload Profile Picture"}
              <input
                id="profileImage"
                type="file"
                className="sr-only"
                onChange={handleFileChange}
                accept="image/jpeg,image/png,image/webp,image/gif"
              />
            </label>
            {imagePreview && (
              <Button
                size="sm"
                variant="danger"
                onClick={() => {
                  setImagePreview(null);
                  setImageData(null);
                }}
              >
                Clear
              </Button>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            Optional. JPEG, PNG, WebP, or GIF up to 3 MB. Saved on submit.
          </p>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-6" noValidate>
        <AutoSaveStatus
          lastSavedAt={lastSavedAt}
          hasDraft={hasDraft}
          restoredFromDraft={restoredFromDraft}
          onDiscard={() => {
            clearDraft();
            setFormValues(initialValues);
            setFormErrors({});
            setTouched({});
          }}
        />
        <RequiredProgress
          label="Required member fields"
          completed={requiredProgress.completed}
          total={requiredProgress.total}
          missingLabels={requiredProgress.missingLabels}
          className="border-b border-border pb-4"
        />

        <section className="space-y-4">
          <h3 className="text-sm font-semibold text-foreground border-b border-border pb-2">
            Identity &amp; Contact Information
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <TailwindInput
              id="firstName"
              label="First Name"
              value={formValues.firstName}
              onChange={handleChange}
              onBlur={handleBlur}
              placeholder="First Name"
              required
              error={!!formErrors.firstName}
              helperText={formErrors.firstName}
            />
            <TailwindInput
              id="middleName"
              label="Middle Name (Optional)"
              value={formValues.middleName}
              onChange={handleChange}
              onBlur={handleBlur}
              placeholder="Middle Name"
              error={!!formErrors.middleName}
              helperText={formErrors.middleName}
            />
            <TailwindInput
              id="lastName"
              label="Last Name"
              value={formValues.lastName}
              onChange={handleChange}
              onBlur={handleBlur}
              placeholder="Last Name"
              required
              error={!!formErrors.lastName}
              helperText={formErrors.lastName}
            />
            <TailwindInput
              id="email"
              label="Email"
              type="email"
              value={formValues.email}
              onChange={handleChange}
              onBlur={handleBlur}
              placeholder="member@example.org"
              required
              error={!!formErrors.email}
              helperText={formErrors.email}
            />
            <PhoneInputTailwind
              id="phoneNumber"
              label="Phone Number (Optional)"
              value={formValues.phoneNumber}
              onChange={handleChange}
              placeholder="e.g. +250 788 123 456"
              error={!!formErrors.phoneNumber}
              helperText={formErrors.phoneNumber}
            />
            <PhoneInputTailwind
              id="whatsAppNumber"
              label="WhatsApp Number (Optional)"
              value={formValues.whatsAppNumber}
              onChange={handleChange}
              placeholder="e.g. +250 788 123 456"
              error={!!formErrors.whatsAppNumber}
              helperText={formErrors.whatsAppNumber}
            />
            <Combobox
              id="genderId"
              label="Gender (Optional)"
              value={formValues.genderId}
              onChange={handleComboboxChange("genderId")}
              options={genders.map(toOption)}
              placeholder="Select Gender"
              error={formErrors.genderId}
            />
            <div>
              <label htmlFor="role" className="block text-sm font-medium text-foreground mb-1.5">
                Account Role
              </label>
              <select
                id="role"
                value={formValues.role}
                onChange={handleChange}
                className="w-full min-h-[44px] sm:min-h-[40px] rounded-lg border border-input bg-card px-3 py-2 text-base md:text-sm text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-ring/30"
              >
                <option value="user">Member (Standard)</option>
                <option value="admin">Administrator</option>
              </select>
            </div>
          </div>
        </section>

        <section className="space-y-4">
          <h3 className="text-sm font-semibold text-foreground border-b border-border pb-2">
            Programme &amp; Residence
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Combobox
              id="cohortId"
              label="Cohort (Optional)"
              value={formValues.cohortId}
              onChange={handleComboboxChange("cohortId")}
              options={cohorts.map(toOption)}
              placeholder="Select Cohort"
              error={formErrors.cohortId}
            />
            <Combobox
              id="trackId"
              label="Track (Optional)"
              value={formValues.trackId}
              onChange={handleComboboxChange("trackId")}
              options={tracks.map(toOption)}
              placeholder="Select Track"
              error={formErrors.trackId}
            />
            <Combobox
              id="countryId"
              label="Resident Country"
              value={formValues.countryId}
              onChange={handleComboboxChange("countryId")}
              options={countries.map(toOption)}
              required
              placeholder="Select Country"
              error={formErrors.countryId}
            />
            {formValues.countryId && formValues.countryId !== "RW" && (
              <Combobox
                id="stateId"
                label="State / Province"
                value={formValues.stateId}
                onChange={handleComboboxChange("stateId")}
                options={states.map(toOption)}
                required
                placeholder="Select State/Province"
                error={formErrors.stateId}
              />
            )}
            {formValues.countryId === "RW" && (
              <>
                <Combobox
                  id="districtId"
                  label="District"
                  value={formValues.districtId}
                  onChange={handleComboboxChange("districtId")}
                  options={districts.map(toOption)}
                  required
                  placeholder="Select District"
                  error={formErrors.districtId}
                />
                <Combobox
                  id="sectorId"
                  label="Sector"
                  value={formValues.sectorId}
                  onChange={handleComboboxChange("sectorId")}
                  options={sectors.map(toOption)}
                  required
                  placeholder="Select Sector"
                  error={formErrors.sectorId}
                />
              </>
            )}
            <TailwindInput
              id="nearestLandmark"
              label="Nearest Landmark (Optional)"
              value={formValues.nearestLandmark}
              onChange={handleChange}
              onBlur={handleBlur}
              placeholder="Popular place near member's residence"
              error={!!formErrors.nearestLandmark}
              helperText={formErrors.nearestLandmark}
            />
          </div>
        </section>

        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2">
            <h3 className="text-sm font-semibold text-foreground">
              Biography &amp; Social Profiles
            </h3>
            <div className="flex items-center gap-3">
              <span className="text-xs text-muted-foreground tabular-nums">
                {formValues.bio.length} / 500
              </span>
              <button
                type="button"
                onClick={() => bioAssist.mutate()}
                disabled={bioAssist.isPending || !formValues.firstName.trim()}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-1 text-xs font-semibold text-primary hover:bg-accent disabled:opacity-50"
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                {bioAssist.isPending ? "Drafting..." : formValues.bio.trim() ? "Polish with AI" : "Draft Bio with AI"}
              </button>
            </div>
          </div>

          <TailwindInput
            id="bio"
            label="Biography (Optional)"
            multiline
            rows={4}
            value={formValues.bio}
            onChange={handleChange}
            onBlur={handleBlur}
            placeholder="Brief alumni biography, leadership focus, and current impact..."
            error={!!formErrors.bio}
            helperText={formErrors.bio}
          />

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <TailwindInput
              id="linkedin"
              label="LinkedIn Account (Optional)"
              value={formValues.linkedin}
              onChange={handleChange}
              onBlur={handleBlur}
              placeholder="https://linkedin.com/in/..."
              error={!!formErrors.linkedin}
              helperText={formErrors.linkedin}
            />
            <TailwindInput
              id="twitter"
              label="X (Twitter) Account (Optional)"
              value={formValues.twitter}
              onChange={handleChange}
              onBlur={handleBlur}
              placeholder="https://x.com/..."
              error={!!formErrors.twitter}
              helperText={formErrors.twitter}
            />
            <TailwindInput
              id="instagram"
              label="Instagram Account (Optional)"
              value={formValues.instagram}
              onChange={handleChange}
              onBlur={handleBlur}
              placeholder="https://instagram.com/..."
              error={!!formErrors.instagram}
              helperText={formErrors.instagram}
            />
            <TailwindInput
              id="facebook"
              label="Facebook Account (Optional)"
              value={formValues.facebook}
              onChange={handleChange}
              onBlur={handleBlur}
              placeholder="https://facebook.com/..."
              error={!!formErrors.facebook}
              helperText={formErrors.facebook}
            />
          </div>
        </section>

        <section className="space-y-4">
          <h3 className="text-sm font-semibold text-foreground border-b border-border pb-2">
            Initial Organization Link (Optional)
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <TailwindInput
                id="organizationName"
                label="Organization Name"
                value={formValues.organizationName}
                onChange={handleChange}
                placeholder="e.g. Kigali Green Ventures"
                list={existingOrganizations.length > 0 ? "existing-orgs-datalist" : undefined}
              />
              {existingOrganizations.length > 0 && (
                <datalist id="existing-orgs-datalist">
                  {(existingOrganizations as Array<{ id: string; name: string }>).map((org) => (
                    <option key={org.id} value={org.name} />
                  ))}
                </datalist>
              )}
            </div>
            <div>
              <label htmlFor="organizationRelation" className="block text-sm font-medium text-foreground mb-1.5">
                Relationship
              </label>
              <select
                id="organizationRelation"
                value={formValues.organizationRelation}
                onChange={handleChange}
                className="w-full min-h-[44px] sm:min-h-[40px] rounded-lg border border-input bg-card px-3 py-2 text-base md:text-sm text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-ring/30"
              >
                <option value="employed">Employed / Member</option>
                <option value="founded">Founded / Initiative</option>
              </select>
            </div>
            <TailwindInput
              id="organizationPosition"
              label="Position / Title"
              value={formValues.organizationPosition}
              onChange={handleChange}
              placeholder="e.g. Founder, Operations Lead"
            />
          </div>
        </section>

        <div className="flex justify-end pt-4 border-t border-border">
          <Button type="submit" disabled={loading} className="w-full sm:w-auto">
            {loading ? "Creating Member..." : "Create & Invite Member"}
          </Button>
        </div>
      </form>
    </div>
  );
}

export default AddPersonalInfo;
