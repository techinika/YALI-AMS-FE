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
import { toastError, toastSuccess } from "@/lib/toast";

function NewProfile() {
  const [mode, setMode] = useState<"single" | "bulk">("single");
  const [submissionStatus, setSubmissionStatus] = useState<"idle" | "success">("idle");
  const [inviteResult, setInviteResult] = useState<{
    inviteLink: string | null;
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
      inviteLink: string | null;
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
              ? <>An invitation email was sent to <strong>{inviteResult.email}</strong>.</>
              : inviteResult && !inviteResult.inviteLink
                ? "The new member has been created, but the set-password link could not be generated."
                : "The new member has been created. Send them the link below so they can set a password."}
          </p>
          {inviteResult && !inviteResult.emailSent && inviteResult.emailError && (
            <p className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-left text-sm text-amber-900">
              The email could not be sent: {inviteResult.emailError}
            </p>
          )}
          {inviteResult?.inviteLink && (
            <div className="mb-6 text-left">
              <label htmlFor="invite-link" className="mb-1.5 block text-sm font-medium text-emerald-900">
                Set-password link
              </label>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  id="invite-link"
                  readOnly
                  value={inviteResult.inviteLink}
                  onFocus={(event) => event.currentTarget.select()}
                  className="min-w-0 min-h-[44px] flex-1 rounded-lg border border-emerald-300 bg-white px-3 py-2 text-xs text-gray-700"
                />
                <button
                  type="button"
                  onClick={async () => {
                    const link = inviteResult?.inviteLink;
                    if (!link) return;
                    try {
                      await navigator.clipboard.writeText(link);
                      toastSuccess("Set-password link copied.");
                    } catch {
                      toastError("Could not copy the link. Select it and copy manually.");
                    }
                  }}
                  className="min-h-[44px] rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800"
                >
                  Copy
                </button>
              </div>
              <p className="mt-2 text-xs text-emerald-800">
                The member uses this link to choose a password. If it expires, use the re-invite button on the Members page.
              </p>
            </div>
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