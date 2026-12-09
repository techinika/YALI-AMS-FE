"use client";
import { inviteMember } from "@/lib/data/members-admin";
import { toastError, toastSuccess } from "@/lib/toast";
import React, { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Loader2, Mail, Send, User, X } from "lucide-react";
import { AutoSaveStatus } from "@/components/parts/AutoSaveStatus";
import { readStoredDraft, useFormAutoSave } from "@/lib/hooks/use-form-autosave";

interface InviteUserModalProps {
  isOpen: boolean;
  onClose: () => void;
  refetchUsers: () => void;
}

const INVITE_DRAFT_KEY = "yali.draft.invite-member";
const emptyInviteDraft = { name: "", email: "" };

const InviteUserModal: React.FC<InviteUserModalProps> = ({
  isOpen,
  onClose,
  refetchUsers,
}) => {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [hydratedOpen, setHydratedOpen] = useState(false);

  const draftValues = useMemo(() => ({ name, email }), [name, email]);
  const { lastSavedAt, hasDraft, restoredFromDraft, markRestored, clearDraft } = useFormAutoSave({
    storageKey: INVITE_DRAFT_KEY,
    values: draftValues,
    baseline: emptyInviteDraft,
    enabled: isOpen && hydratedOpen,
    hasContent: (v) => v.name.trim().length > 0 || v.email.trim().length > 0,
  });

  useEffect(() => {
    if (!isOpen) {
      setHydratedOpen(false);
      return;
    }
    const stored = readStoredDraft<{ name?: string; email?: string }>(INVITE_DRAFT_KEY);
    const nextName = typeof stored?.data?.name === "string" ? stored.data.name : "";
    const nextEmail = typeof stored?.data?.email === "string" ? stored.data.email : "";
    if (nextName.trim() || nextEmail.trim()) {
      setName(nextName);
      setEmail(nextEmail);
      markRestored(true);
    } else {
      markRestored(false);
    }
    setHydratedOpen(true);
  }, [isOpen, markRestored]);

  useEffect(() => {
    if (!isOpen) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isSubmitting) onClose();
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", handler);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handler);
    };
  }, [isOpen, isSubmitting, onClose]);

  if (!isOpen || typeof document === "undefined") {
    return null;
  }

  const validateEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    if (!name.trim() || !email.trim()) {
      setError("Name and email are required.");
      return;
    }
    if (!validateEmail(email)) {
      setError("Please enter a valid email address.");
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await inviteMember({ firstName: name.trim(), email: email.trim() });
      if (result.emailSent) {
        toastSuccess(`Invitation email sent to ${email.trim()}.`);
      } else {
        toastSuccess(
          `Invitation created for ${name.trim()}. Email was not sent; copy the link from the Members page.`
        );
      }
      clearDraft();
      setName("");
      setEmail("");
      refetchUsers();
      onClose();
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to send the invitation.";
      setError(message);
      toastError(message);
    } finally {
      setIsSubmitting(false);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[110] flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="invite-member-title"
      onClick={() => !isSubmitting && onClose()}
    >
      <div
        className="bg-card border border-border rounded-t-2xl sm:rounded-2xl shadow-xl w-full sm:max-w-md max-h-[90dvh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex justify-between items-center border-b border-border px-5 sm:px-6 py-4">
          <h2 id="invite-member-title" className="text-lg font-bold text-foreground">
            Invite New Member
          </h2>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground transition-colors"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="overflow-y-auto px-5 sm:px-6 py-5 space-y-4">
          <AutoSaveStatus
            lastSavedAt={lastSavedAt}
            hasDraft={hasDraft}
            restoredFromDraft={restoredFromDraft}
            compact
            className="border-b border-border pb-2.5"
            onDiscard={() => {
              clearDraft();
              setName("");
              setEmail("");
              setError("");
            }}
          />
          <p className="text-sm text-muted-foreground">
            Enter the first name and email of the member you wish to invite to the system.
          </p>

          <div>
            <label htmlFor="invite-name" className="block text-sm font-medium text-foreground mb-1.5">
              First Name
            </label>
            <div className="relative">
              <User className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" aria-hidden="true" />
              <input
                id="invite-name"
                type="text"
                placeholder="First or full name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full min-h-[44px] pl-10 pr-4 py-2 text-base md:text-sm border border-input bg-background rounded-lg focus:outline-none focus:ring-2 focus:ring-ring/30 focus:border-primary"
                disabled={isSubmitting}
              />
            </div>
          </div>

          <div>
            <label htmlFor="invite-email" className="block text-sm font-medium text-foreground mb-1.5">
              Email Address
            </label>
            <div className="relative">
              <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" aria-hidden="true" />
              <input
                id="invite-email"
                type="email"
                placeholder="member@example.org"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full min-h-[44px] pl-10 pr-4 py-2 text-base md:text-sm border border-input bg-background rounded-lg focus:outline-none focus:ring-2 focus:ring-ring/30 focus:border-primary"
                disabled={isSubmitting}
              />
            </div>
          </div>

          {error && (
            <p className="text-red-700 text-sm bg-red-50 p-3 rounded-lg border border-red-200">
              {error}
            </p>
          )}

          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="min-h-[44px] px-4 py-2 text-sm font-semibold rounded-lg border border-border bg-card text-foreground hover:bg-accent transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-2 min-h-[44px] bg-primary text-primary-foreground font-semibold py-2 px-5 rounded-lg hover:bg-primary/90 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              disabled={isSubmitting}
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  Sending...
                </>
              ) : (
                <>
                  <Send className="w-4 h-4" aria-hidden="true" />
                  Send Invitation
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
};

export default InviteUserModal;
