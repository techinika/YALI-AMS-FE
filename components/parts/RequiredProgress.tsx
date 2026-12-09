"use client";

import { CheckCircle2 } from "lucide-react";

interface RequiredProgressProps {
  label?: string;
  completed: number;
  total: number;
  missingLabels?: string[];
  className?: string;
}

export function RequiredProgress({
  label = "Required fields",
  completed,
  total,
  missingLabels = [],
  className = "",
}: RequiredProgressProps) {
  const safeTotal = Math.max(1, total);
  const clampedCompleted = Math.min(safeTotal, Math.max(0, completed));
  const percent = Math.round((clampedCompleted / safeTotal) * 100);
  const isComplete = clampedCompleted === safeTotal;

  return (
    <div className={className}>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="font-semibold text-foreground">{label}</span>
          <span className="text-muted-foreground" aria-hidden="true">
            ·
          </span>
          <span className="text-muted-foreground tabular-nums">
            {clampedCompleted} of {safeTotal} completed
          </span>
        </div>
        <span
          className={`inline-flex items-center gap-1 font-semibold tabular-nums ${
            isComplete ? "text-emerald-700" : "text-primary"
          }`}
        >
          {isComplete && <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
          {percent}%
        </span>
      </div>

      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        className="mt-2 h-2 w-full overflow-hidden rounded-full bg-muted"
      >
        <div
          className={`h-full rounded-full transition-all duration-200 ${
            isComplete ? "bg-emerald-600" : "bg-primary"
          }`}
          style={{ width: `${percent}%` }}
        />
      </div>

      {isComplete ? (
        <p className="mt-1.5 text-xs font-medium text-emerald-700">
          All required fields are filled.
        </p>
      ) : missingLabels.length > 0 ? (
        <p className="mt-1.5 text-xs text-muted-foreground">
          Remaining: {missingLabels.join(", ")}
        </p>
      ) : null}
    </div>
  );
}
