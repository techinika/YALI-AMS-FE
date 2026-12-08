"use client";

import React, { useEffect } from "react";
import { AlertTriangle, Loader2, X } from "lucide-react";
import { createPortal } from "react-dom";
import { ModalButton } from "@/components/ui/modal-button";

interface ConfirmModalProps {
  closeModal: () => void;
  action: () => void;
  title: string;
  description: string;
  confirmText: string;
  cancelText: string;
  isLoading?: boolean;
}

function ConfirmModal({
  closeModal,
  action,
  title,
  description,
  confirmText,
  cancelText,
  isLoading = false,
}: ConfirmModalProps) {
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isLoading) closeModal();
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", handler);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handler);
    };
  }, [closeModal, isLoading]);

  if (typeof window === "undefined") return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[110] flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4"
      aria-labelledby="confirm-modal-title"
      role="dialog"
      aria-modal="true"
      onClick={() => !isLoading && closeModal()}
    >
      <div
        className="relative w-full sm:max-w-md max-h-[90dvh] overflow-y-auto rounded-t-2xl sm:rounded-2xl bg-card border border-border p-5 sm:p-6 text-left shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={closeModal}
          disabled={isLoading}
          className="absolute top-3 right-3 inline-flex h-11 w-11 items-center justify-center text-muted-foreground hover:text-foreground transition-colors rounded-lg hover:bg-accent"
          aria-label="Close modal"
        >
          <X className="w-5 h-5" aria-hidden="true" />
        </button>

        <div className="flex items-start gap-4 pr-8">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-red-100 border border-red-200">
            <AlertTriangle className="h-5 w-5 text-red-600" aria-hidden="true" />
          </div>

          <div className="min-w-0">
            <h3
              className="text-lg font-bold leading-6 text-foreground mb-1.5"
              id="confirm-modal-title"
            >
              {title}
            </h3>
            <p className="text-sm text-muted-foreground leading-relaxed">{description}</p>
          </div>
        </div>

        <div className="mt-6 flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5">
          <ModalButton
            onClick={closeModal}
            variant="cancel"
            disabled={isLoading}
          >
            {cancelText}
          </ModalButton>

          <ModalButton onClick={action} variant="confirm" disabled={isLoading}>
            {isLoading ? (
              <span className="inline-flex items-center gap-2">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                {confirmText.replace(/\.+$/, "")}...
              </span>
            ) : (
              confirmText
            )}
          </ModalButton>
        </div>
      </div>
    </div>,
    document.body
  );
}

export default ConfirmModal;
