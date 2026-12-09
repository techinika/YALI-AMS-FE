"use client";

import React, { useEffect, useState, useCallback, useMemo } from "react";
import { Upload } from "lucide-react";
import { AutoSaveStatus } from "@/components/parts/AutoSaveStatus";
import { RequiredProgress } from "@/components/parts/RequiredProgress";
import { readStoredDraft, useFormAutoSave } from "@/lib/hooks/use-form-autosave";
import { Country, ResidentDistrict } from "@/types/user";
import { useQuery } from "@tanstack/react-query";
import {
  listCohorts,
  listGenders,
  listSectorsByDistrict,
  listStatesByCountry,
  listTracks,
} from "@/lib/data/reference";
import { createMember, fileToAvatar } from "@/lib/data/members-admin";
import { TailwindInput } from "@/components/ui/TailInput";
import { PhoneInputTailwind } from "@/components/ui/tail-phone";
import { Combobox } from "@/components/ui/combobox";
import { Button } from "@/components/ui/Button";
import { TailwindAlert } from "@/components/ui/tail0alert";
import { toastError } from "@/lib/toast";
import { validateAvatarFile } from "@/lib/utils/avatar";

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
  nearlestLandmark: string;
  trackId: string;
  cohortId: string;
  stateId: string;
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
  nearlestLandmark: "",
  trackId: "",
  cohortId: "",
  stateId: "",
};

const ADD_MEMBER_DRAFT_KEY = "yali.draft.add-member";

const hasMemberFormContent = (values: FormValues) =>
  Object.values(values).some((val) => typeof val === "string" && val.trim().length > 0);

const validate = (values: FormValues) => {
  const errors: FormErrors = {};

  if (!values.firstName.trim()) {
    errors.firstName = "First name is required";
  }
  if (!values.lastName.trim()) {
    errors.lastName = "Last name is required";
  }
  if (!values.email.trim()) {
    errors.email = "Email is required";
  } else if (!/^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i.test(values.email.trim())) {
    errors.email = "Invalid email address";
  }
  if (values.bio.length > 500) {
    errors.bio = "Bio cannot exceed 500 characters";
  }
  if (
    values.linkedin &&
    !/^https?:\/\/(www\.)?linkedin\.com\//i.test(values.linkedin)
  ) {
    errors.linkedin = "Invalid LinkedIn URL";
  }
  if (
    values.instagram &&
    !/^https?:\/\/(www\.)?instagram\.com\//i.test(values.instagram)
  ) {
    errors.instagram = "Invalid Instagram URL";
  }
  if (
    values.twitter &&
    !/^https?:\/\/(www\.)?(twitter|x)\.com\//i.test(values.twitter)
  ) {
    errors.twitter = "Invalid Twitter/X URL";
  }
  if (
    values.facebook &&
    !/^https?:\/\/(www\.)?facebook\.com\//i.test(values.facebook)
  ) {
    errors.facebook = "Invalid Facebook URL";
  }
  if (values.phoneNumber && !/^\+?[0-9\s-]+$/i.test(values.phoneNumber)) {
    errors.phoneNumber = "Phone number must contain valid digits";
  }
  if (values.whatsAppNumber && !/^\+?[0-9\s-]+$/i.test(values.whatsAppNumber)) {
    errors.whatsAppNumber = "WhatsApp number must contain valid digits";
  }
  if (!values.genderId) {
    errors.genderId = "Gender is required";
  }
  if (!values.trackId) {
    errors.trackId = "Track is required";
  }
  if (!values.countryId) {
    errors.countryId = "Resident Country is required";
  }

  if (values.countryId === "RW") {
    if (!values.districtId) errors.districtId = "District is required";
    if (!values.sectorId) errors.sectorId = "Sector is required";
  } else if (values.countryId && !values.stateId) {
    errors.stateId = "State/Province is required";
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
    const stored = readStoredDraft<Partial<FormValues>>(ADD_MEMBER_DRAFT_KEY);
    if (stored?.data) {
      const merged = { ...initialValues, ...stored.data };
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
      { label: "Gender", filled: Boolean(formValues.genderId) },
      { label: "Resident country", filled: Boolean(formValues.countryId) },
      { label: "Track", filled: Boolean(formValues.trackId) },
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
    formValues.genderId,
    formValues.countryId,
    formValues.districtId,
    formValues.sectorId,
    formValues.stateId,
    formValues.trackId,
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

  const handleChange = (
    e: React.ChangeEvent<
      HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
    >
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
    e: React.FocusEvent<
      HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
    >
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
      setError("Please fix the validation errors before submitting.");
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

      const res = await createMember({
        firstName: formValues.firstName,
        middleName: formValues.middleName,
        lastName: formValues.lastName,
        email: formValues.email,
        bio: formValues.bio,
        linkedin: formValues.linkedin,
        instagram: formValues.instagram,
        twitter: formValues.twitter,
        facebook: formValues.facebook,
        phoneNumber: formValues.phoneNumber,
        whatsAppNumber: formValues.whatsAppNumber,
        nearlestLandmark: formValues.nearlestLandmark,
        genderId: formValues.genderId,
        cohortId: formValues.cohortId,
        trackId: formValues.trackId,
        countryId: formValues.countryId,
        districtId: formValues.countryId === "RW" ? formValues.districtId : undefined,
        sectorId: formValues.countryId === "RW" ? formValues.sectorId : undefined,
        stateId: formValues.countryId === "RW" ? undefined : formValues.stateId,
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
    <div className="space-y-5">
      {success && <TailwindAlert severity="success">{success}</TailwindAlert>}
      {error && <TailwindAlert severity="error">{error}</TailwindAlert>}

      <div className="border-b border-border pb-4">
        <label
          htmlFor="profileImage"
          className="inline-flex min-h-[44px] items-center gap-2 px-4 py-2 font-semibold text-sm text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg cursor-pointer transition-colors"
        >
          <Upload className="w-4 h-4" aria-hidden="true" />
          Upload Profile Picture
          <input
            id="profileImage"
            type="file"
            className="sr-only"
            onChange={handleFileChange}
            accept="image/jpeg,image/png,image/webp,image/gif"
          />
        </label>
        {imagePreview && (
          <div className="mt-4">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={imagePreview}
              alt="Profile preview"
              className="h-36 w-36 rounded-xl object-cover border border-border"
            />
            <div className="mt-2.5 flex flex-wrap items-center gap-3">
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
              <span className="text-xs text-muted-foreground">
                The picture is saved when you submit.
              </span>
            </div>
          </div>
        )}
      </div>

      <form onSubmit={handleSubmit} className="space-y-5">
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

        <TailwindInput
          id="bio"
          label="Biography"
          multiline
          rows={4}
          value={formValues.bio}
          onChange={handleChange}
          onBlur={handleBlur}
          placeholder="Enter the member's biography..."
          error={!!formErrors.bio}
          helperText={formErrors.bio}
        />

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
            label="Middle Name"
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
            placeholder="Email"
            required
            error={!!formErrors.email}
            helperText={formErrors.email}
          />
          <PhoneInputTailwind
            id="phoneNumber"
            label="Phone Number"
            value={formValues.phoneNumber}
            onChange={handleChange}
            placeholder="e.g. 250 788 123 456"
            error={!!formErrors.phoneNumber}
            helperText={formErrors.phoneNumber}
          />
          <PhoneInputTailwind
            id="whatsAppNumber"
            label="WhatsApp Number"
            value={formValues.whatsAppNumber}
            onChange={handleChange}
            placeholder="e.g. 250 788 123 456"
            error={!!formErrors.whatsAppNumber}
            helperText={formErrors.whatsAppNumber}
          />
          <Combobox
            id="genderId"
            label="Gender"
            value={formValues.genderId}
            onChange={handleComboboxChange("genderId")}
            options={genders.map(toOption)}
            required
            placeholder="Select Gender"
            error={formErrors.genderId}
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
          <Combobox
            id="cohortId"
            label="Cohort"
            value={formValues.cohortId}
            onChange={handleComboboxChange("cohortId")}
            options={cohorts.map(toOption)}
            placeholder="Select Cohort (Optional)"
            error={formErrors.cohortId}
          />
          <Combobox
            id="trackId"
            label="Track"
            value={formValues.trackId}
            onChange={handleComboboxChange("trackId")}
            options={tracks.map(toOption)}
            required
            placeholder="Select Track"
            error={formErrors.trackId}
          />
          <TailwindInput
            id="nearlestLandmark"
            label="Nearest Landmark"
            value={formValues.nearlestLandmark}
            onChange={handleChange}
            onBlur={handleBlur}
            placeholder="What's the popular place near you?"
            error={!!formErrors.nearlestLandmark}
            helperText={formErrors.nearlestLandmark}
          />
          <TailwindInput
            id="linkedin"
            label="LinkedIn Account (URL)"
            value={formValues.linkedin}
            onChange={handleChange}
            onBlur={handleBlur}
            placeholder="https://linkedin.com/in/..."
            error={!!formErrors.linkedin}
            helperText={formErrors.linkedin}
          />
          <TailwindInput
            id="twitter"
            label="X (Twitter) Account (URL)"
            value={formValues.twitter}
            onChange={handleChange}
            onBlur={handleBlur}
            placeholder="https://x.com/..."
            error={!!formErrors.twitter}
            helperText={formErrors.twitter}
          />
          <TailwindInput
            id="instagram"
            label="Instagram Account (URL)"
            value={formValues.instagram}
            onChange={handleChange}
            onBlur={handleBlur}
            placeholder="https://instagram.com/..."
            error={!!formErrors.instagram}
            helperText={formErrors.instagram}
          />
          <TailwindInput
            id="facebook"
            label="Facebook Account (URL)"
            value={formValues.facebook}
            onChange={handleChange}
            onBlur={handleBlur}
            placeholder="https://facebook.com/..."
            error={!!formErrors.facebook}
            helperText={formErrors.facebook}
          />
        </div>

        <div className="flex justify-end pt-4 border-t border-border">
          <Button type="submit" disabled={loading} className="w-full sm:w-auto">
            {loading ? "Submitting..." : "Submit Personal Data"}
          </Button>
        </div>
      </form>
    </div>
  );
}

export default AddPersonalInfo;
