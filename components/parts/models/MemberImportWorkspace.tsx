"use client";

import { importMembers, type NewMemberInput } from "@/lib/data/members-admin";
import { toastError, toastSuccess } from "@/lib/toast";
import React, { useState, ChangeEvent, useMemo } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AlertCircle, CheckCircle2, Download, FileSpreadsheet, Loader2, Upload } from "lucide-react";
import {
  buildImportTemplateCsv,
  csvCell,
  mapImportRow,
  parseCSV,
} from "@/lib/utils/member-csv";

const CHUNK_SIZE = 25;

type ImportSummary = {
  created: number;
  emailsQueued: number;
  emailConfigured: boolean;
  failed: { row: number; email: string; error: string }[];
  emailFailures: { email: string; error: string }[];
};

interface MemberImportWorkspaceProps {
  onClose?: () => void;
  onComplete?: (summary: ImportSummary) => void;
  onBusyChange?: (busy: boolean) => void;
  showFooter?: boolean;
}

export function MemberImportWorkspace({
  onClose,
  onComplete,
  onBusyChange,
}: MemberImportWorkspaceProps) {
  const qc = useQueryClient();
  const [file, setFile] = useState<File | null>(null);
  const [previewData, setPreviewData] = useState<Record<string, string>[]>([]);
  const [isUploading, setIsUploading] = useState(false);
  const [sendEmails, setSendEmails] = useState(true);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ processed: number; total: number } | null>(null);
  const [importSummary, setImportSummary] = useState<ImportSummary | null>(null);

  const setUploading = (next: boolean) => {
    setIsUploading(next);
    onBusyChange?.(next);
  };

  const mappedPreview = useMemo(() => previewData.map(mapImportRow), [previewData]);
  const validationStats = useMemo(() => {
    let missingRequired = 0;
    for (const row of mappedPreview) {
      if (!row.firstName?.trim() || !row.email?.trim()) {
        missingRequired++;
      }
    }
    return {
      total: mappedPreview.length,
      missingRequired,
      ready: mappedPreview.length - missingRequired,
    };
  }, [mappedPreview]);

  const handleDownloadTemplate = () => {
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
  };

  const handlePreview = (selectedFile: File) => {
    const reader = new FileReader();

    reader.onload = async (e) => {
      const data = e.target?.result;
      if (!data) {
        setUploadError("Failed to read file data.");
        setPreviewData([]);
        return;
      }

      try {
        if (selectedFile.name.toLowerCase().endsWith(".csv")) {
          const text = new TextDecoder("utf-8").decode(data as ArrayBuffer);
          const rows = parseCSV(text);
          const headers: string[] = (rows[0] ?? []).map((h) => String(h ?? "").trim());
          if (headers[0]) headers[0] = headers[0].replace(/^\uFEFF/, "");

          if (headers.filter(Boolean).length === 0) {
            setUploadError("No valid headers found in file.");
            setPreviewData([]);
            return;
          }

          const parsedRows: Record<string, string>[] = [];

          rows.slice(1).forEach((row) => {
            const rowData: Record<string, string> = {};
            let hasValue = false;

            headers.forEach((header, index) => {
              if (!header) return;
              const value = String(row[index] ?? "").trim();
              if (value !== "") hasValue = true;
              rowData[header] = value;
            });

            if (hasValue) parsedRows.push(rowData);
          });

          if (parsedRows.length === 0) {
            setUploadError("No valid data rows found.");
            setPreviewData([]);
            return;
          }

          setPreviewData(parsedRows);
          setUploadError(null);
          return;
        }

        const ExcelJS = (await import("exceljs")).default;
        const workbook = new ExcelJS.Workbook();
        await workbook.xlsx.load(data as ArrayBuffer);

        const worksheet = workbook.worksheets[0];
        if (!worksheet) {
          setUploadError("No worksheet found in file.");
          setPreviewData([]);
          return;
        }

        const headerRow = worksheet.getRow(1);
        const headers: string[] = [];

        for (let col = 1; col <= headerRow.cellCount; col++) {
          const cell = headerRow.getCell(col);
          headers.push(String(cell?.value ?? "").trim());
        }

        if (headers.filter(Boolean).length === 0) {
          setUploadError("No valid headers found in file.");
          setPreviewData([]);
          return;
        }

        const parsedRows: Record<string, string>[] = [];

        worksheet.eachRow((row, rowNumber) => {
          if (rowNumber === 1) return;

          const rowData: Record<string, string> = {};
          let hasValue = false;

          for (let col = 1; col <= headers.length; col++) {
            const header = headers[col - 1];
            if (!header) continue;

            const cell = row.getCell(col);
            let rawValue: unknown = "";

            if (cell.value instanceof Date) {
              rawValue = cell.value.toISOString();
            } else if (typeof cell.value === "object" && cell.value !== null) {
              const obj = cell.value as { text?: string; result?: unknown };
              rawValue = obj.text ?? obj.result ?? "";
            } else {
              rawValue = cell.value ?? "";
            }

            const strValue = String(rawValue).trim();
            if (strValue !== "") hasValue = true;
            rowData[header] = strValue;
          }

          if (hasValue) {
            parsedRows.push(rowData);
          }
        });

        if (parsedRows.length === 0) {
          setUploadError("No valid data rows found.");
          setPreviewData([]);
          return;
        }

        setPreviewData(parsedRows);
        setUploadError(null);
      } catch {
        setUploadError("Failed to parse file. Please check its formatting.");
        setPreviewData([]);
      }
    };

    reader.onerror = () => {
      setUploadError("Failed to read the file.");
      setPreviewData([]);
    };

    reader.readAsArrayBuffer(selectedFile);
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const selectedFile = e.target.files?.[0];
    if (!selectedFile) return;
    const lower = selectedFile.name.toLowerCase();
    if (!lower.endsWith(".xlsx") && !lower.endsWith(".csv")) {
      setUploadError("Please upload a valid Excel (.xlsx) or CSV file.");
      setFile(null);
      setPreviewData([]);
      return;
    }
    setFile(selectedFile);
    setUploadError(null);
    setImportSummary(null);
    setProgress(null);
    handlePreview(selectedFile);
  };

  const handleConfirm = async () => {
    if (previewData.length === 0) return;

    setUploading(true);
    setUploadError(null);
    setImportSummary(null);

    try {
      if (previewData.length > 500) {
        toastError("Import is limited to 500 members per batch.");
        return;
      }
      const rows: NewMemberInput[] = mappedPreview;
      const total = rows.length;
      setProgress({ processed: 0, total });

      const aggregated: ImportSummary = {
        created: 0,
        emailsQueued: 0,
        emailConfigured: true,
        failed: [],
        emailFailures: [],
      };

      for (let start = 0; start < rows.length; start += CHUNK_SIZE) {
        const chunk = rows.slice(start, start + CHUNK_SIZE);
        const result = await importMembers(chunk, { sendEmails });
        aggregated.created += result.created;
        aggregated.emailsQueued += result.emailsQueued;
        aggregated.emailConfigured = aggregated.emailConfigured && result.emailConfigured;
        for (const failure of result.failed) {
          const absoluteRow = start + failure.row;
          const rawEmail = rows[absoluteRow - 1]?.email ?? "";
          aggregated.failed.push({
            row: absoluteRow,
            email: rawEmail,
            error: failure.error,
          });
        }
        aggregated.emailFailures.push(...result.emailFailures);
        setProgress({ processed: Math.min(start + chunk.length, total), total });
      }

      if (aggregated.created > 0) {
        await qc.invalidateQueries({ queryKey: ["profiles"] });
        await qc.invalidateQueries({ queryKey: ["organizations"] });
      }

      const summaryText = [
        `${aggregated.created} imported`,
        aggregated.emailsQueued > 0 ? `${aggregated.emailsQueued} invitations queued` : null,
        aggregated.failed.length > 0 ? `${aggregated.failed.length} rows failed` : null,
        aggregated.emailFailures.length > 0 ? `${aggregated.emailFailures.length} emails failed` : null,
      ]
        .filter(Boolean)
        .join(", ");

      if (aggregated.failed.length > 0 || aggregated.emailFailures.length > 0) {
        toastError(`${summaryText}. Review the report below.`);
        setImportSummary(aggregated);
        return;
      }

      if (sendEmails && !aggregated.emailConfigured) {
        toastSuccess(`${aggregated.created} members imported as invited. Invitation emails are not configured.`);
      } else if (aggregated.emailsQueued > 0) {
        toastSuccess(`${summaryText}.`);
      } else {
        toastSuccess(`${aggregated.created} members imported as invited. Send their set-password links from the Members page.`);
      }

      onComplete?.(aggregated);
      setFile(null);
      setPreviewData([]);
      if (onClose) {
        onClose();
      } else {
        setImportSummary(aggregated);
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Import failed. Please try again.";
      setUploadError(msg);
      toastError(msg);
    } finally {
      setUploading(false);
    }
  };

  const downloadErrorReport = () => {
    if (!importSummary) return;
    const header = ["Type", "Data Row", "Email", "Error"];
    const lines = [
      ...importSummary.failed.map((f) => ["Row Import", String(f.row), f.email, f.error]),
      ...importSummary.emailFailures.map((ef) => ["Invitation Email", "-", ef.email, ef.error]),
    ];
    const csv = [header, ...lines].map((line) => line.map(csvCell).join(",")).join("\n");
    const blob = new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `import-errors-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  };

  const headers = useMemo(() => {
    if (previewData.length > 0) {
      return Object.keys(previewData[0]);
    }
    return [];
  }, [previewData]);

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-lg border border-border bg-muted/40 p-4">
        <div className="space-y-1">
          <p className="text-sm font-semibold text-foreground flex items-center gap-2">
            <FileSpreadsheet className="h-4 w-4 text-primary" aria-hidden="true" />
            Uniform Export &amp; Import Format
          </p>
          <p className="text-xs text-muted-foreground">
            Upload a file exported from the Member Directory or start from our matching CSV template. Only <strong>First Name</strong> and <strong>Email</strong> are strictly required; all other columns (including Bio, Social links, Cohort, Track, and Organizations) map automatically.
          </p>
        </div>
        <button
          type="button"
          onClick={handleDownloadTemplate}
          className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-border bg-card px-3.5 py-2 text-xs font-semibold text-foreground transition hover:bg-accent"
        >
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
          Download CSV template
        </button>
      </div>

      <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
        Imported members are created as <strong>invited</strong> with no known password.
        {sendEmails
          ? " Each member will receive a set-password email once the import finishes."
          : " After importing, use the re-invite button on the Members page to copy each member's set-password link."}
      </div>

      <label className="flex items-start gap-3 rounded-lg border border-border bg-muted/40 px-4 py-3 text-sm text-foreground cursor-pointer">
        <input
          type="checkbox"
          checked={sendEmails}
          onChange={(event) => setSendEmails(event.target.checked)}
          disabled={isUploading}
          className="mt-1 h-4 w-4 rounded border-input text-primary focus:ring-primary"
        />
        <span>
          <span className="font-medium">Send invitation emails</span>
          <span className="block text-xs text-muted-foreground mt-0.5">
            Queue a password setup email per member. Uncheck for a silent import and invite later from Members.
          </span>
        </span>
      </label>

      <div className="border border-dashed border-border rounded-xl p-6 sm:p-8 text-center bg-muted/30 hover:bg-muted/50 transition-colors">
        <input
          id="member-import-file-upload"
          type="file"
          className="hidden"
          onChange={handleFileChange}
          accept=".xlsx, .csv"
        />
        <label htmlFor="member-import-file-upload" className="cursor-pointer block">
          <Upload className="w-8 h-8 mx-auto text-primary" aria-hidden="true" />
          <p className="mt-2 text-sm font-medium text-foreground">
            {file ? `File selected: ${file.name}` : "Tap to upload an Excel (.xlsx) or CSV file"}
          </p>
          <p className="text-xs text-muted-foreground mt-1">
            Supports full Member Directory exports and custom spreadsheets (max 500 rows per batch).
          </p>
        </label>
      </div>

      {uploadError && (
        <div className="p-3 bg-red-50 border border-red-200 text-red-700 rounded-lg text-sm flex items-center gap-2">
          <AlertCircle className="w-5 h-5 shrink-0" aria-hidden="true" />
          <span>{uploadError}</span>
        </div>
      )}

      {isUploading && progress && (
        <div className="rounded-xl border border-border bg-muted/40 p-4 space-y-2">
          <div className="flex items-center justify-between text-xs font-medium text-foreground tabular-nums">
            <span>Importing members...</span>
            <span>
              {progress.processed} / {progress.total} ({Math.round((progress.processed / progress.total) * 100)}%)
            </span>
          </div>
          <div
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={progress.total}
            aria-valuenow={progress.processed}
            className="h-2 w-full overflow-hidden rounded-full bg-muted"
          >
            <div
              className="h-full rounded-full bg-primary transition-all duration-300"
              style={{ width: `${Math.round((progress.processed / progress.total) * 100)}%` }}
            />
          </div>
        </div>
      )}

      {importSummary && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-foreground tabular-nums">
              <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" aria-hidden="true" />
              <span>
                {importSummary.created} created
                {importSummary.emailsQueued > 0 ? ` · ${importSummary.emailsQueued} invitations queued` : ""}
                {importSummary.failed.length > 0 ? ` · ${importSummary.failed.length} rows failed` : ""}
                {importSummary.emailFailures.length > 0 ? ` · ${importSummary.emailFailures.length} emails failed` : ""}
              </span>
            </div>
            {(importSummary.failed.length > 0 || importSummary.emailFailures.length > 0) && (
              <button
                type="button"
                onClick={downloadErrorReport}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-accent"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                Download error report (CSV)
              </button>
            )}
          </div>
          {(importSummary.failed.length > 0 || importSummary.emailFailures.length > 0) && (
            <div className="max-h-40 overflow-y-auto rounded-lg border border-border bg-card divide-y divide-border text-xs">
              {importSummary.failed.map((item, idx) => (
                <div key={`row-${idx}`} className="px-3 py-2 flex items-start justify-between gap-2">
                  <span className="font-medium text-foreground">
                    Row {item.row}{item.email ? ` (${item.email})` : ""}
                  </span>
                  <span className="text-red-700 text-right">{item.error}</span>
                </div>
              ))}
              {importSummary.emailFailures.map((item, idx) => (
                <div key={`email-${idx}`} className="px-3 py-2 flex items-start justify-between gap-2">
                  <span className="font-medium text-foreground">Email: {item.email}</span>
                  <span className="text-amber-800 text-right">{item.error}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {previewData.length > 0 && !importSummary && (
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-sm font-semibold text-foreground tabular-nums">
              Preview ({validationStats.ready} ready of {validationStats.total} rows)
            </h4>
            {validationStats.missingRequired > 0 && (
              <p className="text-xs font-medium text-amber-700 tabular-nums">
                {validationStats.missingRequired} row{validationStats.missingRequired === 1 ? "" : "s"} missing First Name or Email
              </p>
            )}
          </div>
          <div className="max-h-64 overflow-auto border border-border rounded-lg">
            <table className="min-w-full divide-y divide-border">
              <thead className="bg-muted/60 sticky top-0">
                <tr>
                  {headers.map((header) => (
                    <th
                      key={header}
                      className="px-4 py-2.5 text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider whitespace-nowrap"
                    >
                      {header}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="bg-card divide-y divide-border">
                {previewData.slice(0, 10).map((user, rowIndex) => (
                  <tr key={rowIndex} className="hover:bg-muted/30">
                    {headers.map((header) => (
                      <td
                        key={header}
                        className="px-4 py-2.5 whitespace-nowrap text-sm text-foreground max-w-xs truncate"
                      >
                        {user[header]}
                      </td>
                    ))}
                  </tr>
                ))}
                {previewData.length > 10 && (
                  <tr>
                    <td
                      colSpan={headers.length}
                      className="px-4 py-3 text-center text-xs text-muted-foreground italic"
                    >
                      ... showing first 10 rows of {previewData.length} total.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5 pt-2 border-t border-border">
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            disabled={isUploading}
            className="min-h-[44px] px-5 py-2 text-sm font-semibold text-foreground bg-card border border-border rounded-lg hover:bg-accent transition-colors"
          >
            {importSummary ? "Close" : "Cancel"}
          </button>
        )}
        {(!importSummary || !onClose) && (
          <button
            type="button"
            onClick={handleConfirm}
            disabled={previewData.length === 0 || isUploading}
            className="min-h-[44px] px-5 py-2 text-sm font-semibold text-primary-foreground bg-primary rounded-lg hover:bg-primary/90 transition-colors inline-flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed tabular-nums"
          >
            {isUploading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                Importing...
              </>
            ) : (
              `Import ${previewData.length} ${previewData.length === 1 ? "Member" : "Members"}`
            )}
          </button>
        )}
      </div>
    </div>
  );
}
