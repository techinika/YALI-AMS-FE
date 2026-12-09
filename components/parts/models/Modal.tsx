"use client";

import { X } from "lucide-react";
import { ReactNode, useRef } from "react";
import { useModalAccessibility } from "@/lib/hooks/use-modal-a11y";

interface ModalProps {
  children: ReactNode;
  onClose: () => void;
  title?: string;
  size?: "sm" | "md" | "lg";
}

export default function Modal({
  children,
  onClose,
  title,
  size = "md",
}: ModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  useModalAccessibility(true, dialogRef, onClose);

  const sizeClasses = {
    sm: "sm:max-w-sm",
    md: "sm:max-w-md",
    lg: "sm:max-w-lg",
  };

  return (
    <div
      className="fixed inset-0 z-[110] flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title || "Modal"}
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className={`relative w-full ${sizeClasses[size]} flex max-h-[90dvh] flex-col rounded-t-2xl sm:rounded-2xl bg-card border border-border shadow-xl focus:outline-none`}
        onClick={(e) => e.stopPropagation()}
      >
        {title && (
          <div className="flex shrink-0 items-center justify-between px-5 sm:px-6 py-4 border-b border-border">
            <h3 className="text-base font-bold text-foreground">{title}</h3>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close modal"
              className="inline-flex h-10 w-10 items-center justify-center rounded-lg hover:bg-accent text-muted-foreground transition-colors"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>
        )}

        <div className="flex-1 overflow-y-auto px-5 sm:px-6 py-5">{children}</div>
      </div>
    </div>
  );
}
