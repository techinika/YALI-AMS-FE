"use client";

import { useCallback, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, Download, FileSpreadsheet, UserPlus } from "lucide-react";
import { PageHeader } from "../parts/PageHeader";
import SectionWrapper from "../parts/SessionWrapper";
import AddPersonalInfo from "../parts/insertUser/AddPersonalInfo";
import { MemberImportWorkspace } from "../parts/models/MemberImportWorkspace";
import { listCountries, listDistricts } from "@/lib/data/reference";
import { buildImportTemplateCsv } from "@/lib/utils/member-csv";
import { toastSuccess } from "@/lib/toast";

function NewProfile() {
  const [mode, setMode] = useState<"single" | "bulk">("single");
  const [submissionStatus, setSubmissionStatus] = useState<"idle" | "success">("idle");
  const [inviteResult, setInviteResult] = useState<{
    emailSent: boolean;
    emailError: string | null;
    email: string;
  } | null>(null);
  const [, setUserId] = useState("");

  const { data: countries = [] } = useQuery({
    queryKey: ["ref", "countries"],
    queryFn: async () => (await listCountries()).data ?? [],
  });
  const { data: districts = [] } = useQuery({
    queryKey: ["ref", "districts"],
    queryFn: async () => (await listDistricts()).data ?? [],
  });

  const handleResetProfile = useCallback(() => {
    setSubmissionStatus("idle");
    setInviteResult(null);
  }, []);

  const handleSectionSuccess = useCallback(
    (result?: {
      emailSent: boolean;
      emailError: string | null;
      email: string;
    }) => {
      if (result) setInviteResult(result);
      setSubmissionStatus("success");
    },
    []
  );

  const handleDownloadTemplate = useCallback(() => {
    const csv = buildImportTemplateCsv();
    const blob = new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "yali-members-import-template.csv";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
    toastSuccess("CSV import template downloaded.");
  }, []);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Add & import members"
        description="Onboard alumni individually or import spreadsheets using the exact Member Directory export schema."
        actionTitle="Download CSV template"
        Icon={Download}
        onAction={handleDownloadTemplate}
        second={mode === "single"}
        actionTitle2="Switch to bulk import"
        Icon2={FileSpreadsheet}
        onAction2={() => {
          setMode("bulk");
          setSubmissionStatus("idle");
        }}
      />

      <div
        role="tablist"
        aria-label="Member onboarding mode"
        className="inline-flex rounded-xl border border-border bg-card p-1 gap-1"
      >
        <button
          type="button"
          role="tab"
          aria-selected={mode === "single"}
          onClick={() => setMode("single")}
          className={`inline-flex min-h-[40px] items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition ${
            mode === "single"
              ? "bg-primary text-primary-foreground"
              : "text-muted-foreground hover:bg-accent hover:text-foreground"
          }`}
        >
          <UserPlus className="h-4 w-4" aria-hidden="true" />
          Single member
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === "bulk"}
          onClick={() => {
            setMode("bulk");
            setSubmissionStatus("idle");
          }}
          className={`inline-flex min-h-[40px] items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition ${
            mode === "bulk"
              ? "bg-primary text-primary-foreground"
              : "text-muted-foreground hover:bg-accent hover:text-foreground"
          }`}
        >
          <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
          Bulk import (CSV / Excel)
        </button>
      </div>

      {mode === "bulk" ? (
        <div className="rounded-xl border border-border bg-card p-5 sm:p-6">
          <MemberImportWorkspace />
        </div>
      ) : submissionStatus === "success" ? (
        <div className="max-w-xl rounded-xl border border-emerald-200 bg-emerald-50 p-5 sm:p-6 text-center">
          <Check className="mx-auto mb-3 h-11 w-11 text-emerald-600" aria-hidden="true" />
          <p className="mb-2 text-xl font-bold text-emerald-800">Member profile saved</p>
          <p className="mb-4 text-sm text-emerald-800">
            {inviteResult?.emailSent
              ? <>Invitation accepted for delivery to <strong>{inviteResult.email}</strong>.</>
              : "Invitation recorded. Check the email queue for delivery status."}
          </p>
          {inviteResult && !inviteResult.emailSent && inviteResult.emailError && (
            <p className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-left text-sm text-amber-900">
              {inviteResult.emailError}
            </p>
          )}
          <button
            type="button"
            onClick={handleResetProfile}
            className="min-h-[44px] w-full sm:w-auto rounded-lg bg-primary px-6 py-2.5 text-sm font-semibold text-primary-foreground transition hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            Add another member
          </button>
        </div>
      ) : (
        <SectionWrapper id={1} title="Member Profile & Onboarding" mandatory>
          <AddPersonalInfo
            countries={countries}
            districts={districts}
            onSuccess={(result) => handleSectionSuccess(result)}
            onError={() => undefined}
            setUserId={setUserId}
          />
        </SectionWrapper>
      )}
    </div>
  );
}

export default NewProfile;
