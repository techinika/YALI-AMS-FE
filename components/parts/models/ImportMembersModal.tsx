"use client";

import React, { useRef, useState } from "react";
import { CloudUpload, X } from "lucide-react";
import { useModalAccessibility } from "@/lib/hooks/use-modal-a11y";
import { MemberImportWorkspace } from "./MemberImportWorkspace";

interface ImportUsersModalProps {
  closeModal: () => void;
}

const ImportUsersModal: React.FC<ImportUsersModalProps> = ({ closeModal }) => {
  const [isUploading, setIsUploading] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);

  useModalAccessibility(true, dialogRef, closeModal, isUploading);

  return (
    <div
      className="fixed inset-0 z-[110] flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4"
      aria-modal="true"
      aria-labelledby="import-members-title"
      role="dialog"
      onClick={() => !isUploading && closeModal()}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="relative flex max-h-[90dvh] w-full sm:max-w-4xl flex-col overflow-hidden rounded-t-2xl sm:rounded-2xl border border-border bg-card text-left shadow-xl focus:outline-none"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 justify-between items-center px-5 sm:px-6 py-4 border-b border-border">
          <h3 id="import-members-title" className="text-lg font-bold text-foreground flex items-center gap-2">
            <CloudUpload className="w-5 h-5 text-primary" aria-hidden="true" />
            Bulk Import Members
          </h3>
          <button
            type="button"
            onClick={closeModal}
            disabled={isUploading}
            aria-label="Close modal"
            className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 sm:p-6">
          <MemberImportWorkspace onClose={closeModal} onBusyChange={setIsUploading} />
        </div>
      </div>
    </div>
  );
};

export default ImportUsersModal;
