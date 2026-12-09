"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { Eye, EyeOff, KeyRound, LoaderCircle } from "lucide-react";
import { z } from "zod";
import { PageHeader } from "../parts/PageHeader";
import { getSupabaseBrowserClient } from "@/lib/data/client";
import { signOut } from "@/lib/data/auth";

const schema = z
  .object({
    currentPassword: z.string().min(1, "Your current password is required."),
    newPassword: z.string().min(8, "New password must be at least 8 characters."),
    confirmPassword: z.string().min(1, "Please confirm your new password."),
  })
  .refine((d) => d.newPassword === d.confirmPassword, {
    path: ["confirmPassword"],
    message: "Passwords do not match.",
  })
  .refine((d) => d.newPassword !== d.currentPassword, {
    path: ["newPassword"],
    message: "New password must be different from your current password.",
  });

type Errors = Partial<Record<keyof z.infer<typeof schema>, string>>;
type FormState = { currentPassword: string; newPassword: string; confirmPassword: string };

type PasswordFieldProps = {
  id: keyof FormState;
  label: string;
  autoComplete: string;
  value: string;
  error?: string;
  showPassword: boolean;
  loading: boolean;
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onToggleShow: () => void;
};

function PasswordField({
  id,
  label,
  autoComplete,
  value,
  error,
  showPassword,
  loading,
  onChange,
  onToggleShow,
}: PasswordFieldProps) {
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium text-foreground">{label}</label>
      <div className="relative">
        <input
          id={id}
          name={id}
          type={showPassword ? "text" : "password"}
          autoComplete={autoComplete}
          value={value}
          onChange={onChange}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${id}-error` : undefined}
          disabled={loading}
          className="block w-full rounded-xl border border-input bg-background px-4 py-3 pr-12 text-foreground shadow-sm placeholder:text-muted-foreground focus:border-ring focus:ring-2 focus:ring-ring/30 disabled:cursor-not-allowed disabled:opacity-60"
        />
        <button
          type="button"
          onClick={onToggleShow}
          className="absolute inset-y-0 right-0 flex min-w-[44px] items-center justify-center px-3 text-muted-foreground hover:text-foreground"
          aria-label={showPassword ? `Hide ${label}` : `Show ${label}`}
          aria-pressed={showPassword}
        >
          {showPassword ? <EyeOff className="h-5 w-5" aria-hidden="true" /> : <Eye className="h-5 w-5" aria-hidden="true" />}
        </button>
      </div>
      {error && <p id={`${id}-error`} className="mt-1.5 text-sm text-red-700" role="alert">{error}</p>}
    </div>
  );
}

export default function ChangePasswordPage() {
  const router = useRouter();
  const qc = useQueryClient();
  const [form, setForm] = useState<FormState>({ currentPassword: "", newPassword: "", confirmPassword: "" });
  const [errors, setErrors] = useState<Errors>({});
  const [message, setMessage] = useState("");
  const [generalError, setGeneralError] = useState("");
  const [loading, setLoading] = useState(false);
  const [show, setShow] = useState({ current: false, next: false, confirm: false });

  const onChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setForm((p) => ({ ...p, [name]: value }));
    setErrors((p) => ({ ...p, [name]: undefined }));
  };

  const handleSubmit = async () => {
    setGeneralError("");
    setMessage("");
    const parsed = schema.safeParse(form);
    if (!parsed.success) {
      const fe = parsed.error.flatten().fieldErrors;
      setErrors({
        currentPassword: fe.currentPassword?.[0],
        newPassword: fe.newPassword?.[0],
        confirmPassword: fe.confirmPassword?.[0],
      });
      return;
    }
    setLoading(true);
    try {
      const supabase = getSupabaseBrowserClient();
      const { data: { user } } = await supabase.auth.getUser();
      if (!user?.email) {
        setGeneralError("Your session is unavailable. Please sign in again.");
        return;
      }
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: user.email,
        password: parsed.data.currentPassword,
      });
      if (signInError) {
        setErrors({ currentPassword: "Current password is incorrect." });
        return;
      }
      const { error: updateError } = await supabase.auth.updateUser({ password: parsed.data.newPassword });
      if (updateError) {
        setGeneralError("Could not update password. Please try again.");
        return;
      }
      setMessage("Password updated successfully. Signing you out for security...");
      await signOut();
      qc.clear();
      router.push("/?reset=success");
      router.refresh();
    } catch {
      setGeneralError("An unexpected error occurred. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Change Password"
        description="Update your account password to keep your profile secure."
        actionTitle=""
        Icon={KeyRound}
        onAction={() => {}}
        loading={false}
        disabled={true}
      />
      <div className="w-full max-w-xl rounded-xl border border-border bg-card p-5 sm:p-6">
        <div aria-live="polite" aria-atomic="true" className="space-y-3 mb-5">
          {message && <div className="rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800" role="status">{message}</div>}
          {generalError && <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800" role="alert">{generalError}</div>}
        </div>
        <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); handleSubmit(); }} noValidate>
          <PasswordField
            id="currentPassword"
            label="Current password"
            autoComplete="current-password"
            value={form.currentPassword}
            error={errors.currentPassword}
            showPassword={show.current}
            loading={loading}
            onChange={onChange}
            onToggleShow={() => setShow((s) => ({ ...s, current: !s.current }))}
          />
          <PasswordField
            id="newPassword"
            label="New password (min 8 characters)"
            autoComplete="new-password"
            value={form.newPassword}
            error={errors.newPassword}
            showPassword={show.next}
            loading={loading}
            onChange={onChange}
            onToggleShow={() => setShow((s) => ({ ...s, next: !s.next }))}
          />
          <PasswordField
            id="confirmPassword"
            label="Confirm new password"
            autoComplete="new-password"
            value={form.confirmPassword}
            error={errors.confirmPassword}
            showPassword={show.confirm}
            loading={loading}
            onChange={onChange}
            onToggleShow={() => setShow((s) => ({ ...s, confirm: !s.confirm }))}
          />
          <button
            type="submit"
            disabled={loading}
            aria-busy={loading}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 py-3 text-base font-semibold text-primary-foreground shadow-sm transition-colors hover:bg-brand-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-70"
          >
            {loading ? <><LoaderCircle className="h-5 w-5 animate-spin" aria-hidden="true" />Updating...</> : "Update password"}
          </button>
        </form>
      </div>
    </div>
  );
}
