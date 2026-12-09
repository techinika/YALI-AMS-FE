"use client";

import dayjs from "dayjs";
import { Check, RotateCcw } from "lucide-react";

interface AutoSaveStatusProps {
  lastSavedAt: number | null;
  hasDraft: boolean;
  restoredFromDraft?: boolean;
  onDiscard?: () => void;
  compact?: boolean;
  className?: string;
}

export function AutoSaveStatus({
  lastSavedAt,
  hasDraft,
  restoredFromDraft = false,
  onDiscard,
  compact = false,
  className = "",
}: AutoSaveStatusProps) {
  if (!hasDraft && !restoredFromDraft) return null;

  const formattedTime = lastSavedAt ? dayjs(lastSavedAt).format("h:mm A") : null;
  const label = restoredFromDraft
    ? formattedTime
      ? `Draft restored · Saved locally at ${formattedTime}`
      : "Draft restored from local storage"
    : formattedTime
      ? `Draft auto-saved locally at ${formattedTime}`
      : "Draft saved locally";

  return (
    <div
      role="status"
      aria-live="polite"
      className={`flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs text-muted-foreground ${
        compact ? "py-1" : "border-b border-border/70 pb-3"
      } ${className}`}
    >
      <span className="inline-flex items-center gap-1.5 tabular-nums">
        <Check className="h-3.5 w-3.5 shrink-0 text-emerald-600" aria-hidden="true" />
        <span>{label}</span>
      </span>
      {onDiscard && (
        <button
          type="button"
          onClick={onDiscard}
          className="inline-flex min-h-[32px] items-center gap-1 text-xs font-medium text-muted-foreground underline-offset-2 transition hover:text-red-600 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <RotateCcw className="h-3 w-3 shrink-0" aria-hidden="true" />
          Discard draft
        </button>
      )}
    </div>
  );
}
