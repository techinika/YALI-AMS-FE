"use client";

import React, { useEffect, useRef, useState } from "react";
import { Lock, Download, Trash2, ShieldCheck, KeyRound, LogOut, Mail, RefreshCw } from "lucide-react";
import { TailwindInput } from "../ui/TailInput";
import { PageHeader } from "../parts/PageHeader";
import { Button } from "../ui/Button";
import { getSupabaseBrowserClient } from "@/lib/data/client";
import { signOut } from "@/lib/data/auth";
import { useCurrentUser } from "@/lib/data/use-current-user";
import { PROFILE_LIST_SELECT } from "@/lib/data/profiles";
import { listUserOrganizations } from "@/lib/data/organizations";
import { listProfileActivity } from "@/lib/data/activity";
import {
  getMyEmailPreferences,
  updateMyEmailPreferences,
  type EmailPreferences,
} from "@/lib/data/campaigns-health";
import { useModalAccessibility } from "@/lib/hooks/use-modal-a11y";
import { toastSuccess, toastError } from "@/lib/toast";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

const AccountSecurity = () => {
  const { user, role } = useCurrentUser();
  const router = useRouter();
  const qc = useQueryClient();
  const [signingOut, setSigningOut] = useState(false);

  const handleSignOut = async () => {
    setSigningOut(true);
    try {
      await signOut();
      qc.clear();
      router.push("/");
      router.refresh();
    } catch {
      toastError("Failed to sign out. Please try again.");
      setSigningOut(false);
    }
  };

  return (
    <div className="space-y-6">
      <section className="space-y-4">
        <h2 className="text-lg sm:text-xl font-semibold text-foreground flex items-center gap-2">
          <Lock className="w-5 h-5 text-primary" aria-hidden="true" />
          Account &amp; Session
        </h2>
        <div className="rounded-xl border border-border bg-muted/30 p-4 space-y-3">
          <div className="flex items-start gap-3">
            <Mail className="w-4 h-4 text-primary mt-0.5 shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <p className="text-xs font-medium text-muted-foreground">Signed-in email</p>
              <p className="text-sm font-semibold text-foreground truncate">{user?.email || "Unavailable"}</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
            <div>
              <p className="text-sm font-medium text-foreground">Role: <span className="capitalize">{role || "member"}</span></p>
              <p className="text-xs text-muted-foreground">Update your password regularly or sign out on shared devices.</p>
            </div>
            <div className="flex flex-wrap gap-2 w-full sm:w-auto">
              <Link
                href="/dashboard/change-password"
                className="inline-flex min-h-[40px] flex-1 sm:flex-initial items-center justify-center rounded-lg border border-border bg-card px-3.5 py-2 text-xs font-semibold text-foreground hover:bg-accent"
              >
                Change password
              </Link>
              <Button
                size="md"
                variant="outline"
                icon={LogOut}
                onClick={handleSignOut}
                disabled={signingOut}
                className="flex-1 sm:flex-initial"
              >
                {signingOut ? "Signing out..." : "Sign out"}
              </Button>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};

const DeleteAccountModal = ({
  onClose,
}: {
  onClose: () => void;
}) => {
  const [confirmEmail, setConfirmEmail] = useState("");
  const [confirmToken, setConfirmToken] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [expectedFirstName, setExpectedFirstName] = useState<string | null>(null);
  const [profileChecked, setProfileChecked] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const router = useRouter();
  const qc = useQueryClient();

  useModalAccessibility(true, dialogRef, onClose, isLoading);

  useEffect(() => {
    let active = true;
    const loadProfileFirstName = async () => {
      try {
        const supabase = getSupabaseBrowserClient();
        const { data } = await supabase.auth.getUser();
        const userId = data.user?.id;
        let firstName = (data.user?.user_metadata?.first_name as string | undefined)?.trim() || "";
        if (userId) {
          const { data: profileRow } = await supabase
            .from("profiles")
            .select("first_name")
            .eq("id", userId)
            .maybeSingle();
          if (profileRow?.first_name) {
            firstName = String(profileRow.first_name).trim();
          }
        }
        if (active) {
          setExpectedFirstName(firstName || null);
          setProfileChecked(true);
        }
      } catch {
        if (active) {
          setExpectedFirstName(null);
          setProfileChecked(true);
        }
      }
    };
    loadProfileFirstName();
    return () => {
      active = false;
    };
  }, []);

  const requiresFirstName = !profileChecked || Boolean(expectedFirstName);

  const handleDelete = async () => {
    if (!confirmEmail.trim() || !confirmToken.trim()) return;
    setIsLoading(true);
    try {
      const supabase = getSupabaseBrowserClient();
      const { data } = await supabase.auth.getUser();
      const userId = data.user?.id;
      const email = data.user?.email?.toLowerCase();
      let profileFirstName = (data.user?.user_metadata?.first_name as string | undefined)?.trim() || "";

      if (userId) {
        const { data: profileRow } = await supabase
          .from("profiles")
          .select("first_name")
          .eq("id", userId)
          .maybeSingle();
        if (profileRow?.first_name) {
          profileFirstName = String(profileRow.first_name).trim();
        }
      }

      const emailMatches = Boolean(email) && email === confirmEmail.trim().toLowerCase();
      const secondFactorMatches = profileFirstName
        ? profileFirstName.toLowerCase() === confirmToken.trim().toLowerCase()
        : confirmToken.trim().toUpperCase() === "DELETE";

      if (!emailMatches || !secondFactorMatches) {
        toastError("Confirmation details do not match your account.");
        return;
      }
      const { error } = await supabase.rpc("delete_own_account");
      if (error) throw error;
      await signOut();
      qc.clear();
      toastSuccess("Your account has been deleted.");
      onClose();
      router.push("/");
      router.refresh();
    } catch {
      toastError("Failed to process request. Please try again.");
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[110] flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="delete-account-title"
      onClick={() => !isLoading && onClose()}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="relative w-full sm:max-w-lg max-h-[90dvh] overflow-y-auto rounded-t-2xl sm:rounded-2xl border border-border bg-card p-5 sm:p-6 shadow-xl outline-none"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 id="delete-account-title" className="flex items-center gap-2 text-lg font-bold text-red-700">
          <Trash2 className="w-5 h-5" aria-hidden="true" />
          Delete account &amp; all data
        </h3>
        <p className="mt-2 text-sm text-muted-foreground">
          {requiresFirstName ? (
            <>
              Type your <strong className="text-foreground">email address</strong> and{" "}
              <strong className="text-foreground">first name</strong> to confirm.
            </>
          ) : (
            <>
              Type your <strong className="text-foreground">email address</strong> and the word{" "}
              <strong className="text-foreground">DELETE</strong> to confirm.
            </>
          )}
        </p>
        <div className="mt-4 space-y-3">
          <TailwindInput
            label="Your email address"
            type="email"
            value={confirmEmail}
            onChange={(e) => setConfirmEmail(e.target.value)}
            placeholder="Email address"
          />
          <TailwindInput
            label={requiresFirstName ? "Your first name" : "Type DELETE to confirm"}
            type="text"
            value={confirmToken}
            onChange={(e) => setConfirmToken(e.target.value)}
            placeholder={requiresFirstName ? "First name" : "DELETE"}
          />
        </div>
        <div className="mt-6 flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5">
          <Button variant="outline" size="md" onClick={onClose} disabled={isLoading}>Cancel</Button>
          <Button
            size="md"
            variant="danger"
            onClick={handleDelete}
            disabled={isLoading || !confirmEmail.trim() || !confirmToken.trim()}
          >
            {isLoading ? "Processing..." : "Confirm"}
          </Button>
        </div>
      </div>
    </div>
  );
};

const DataPrivacy = () => {
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [exporting, setExporting] = useState(false);

  const handleExport = async () => {
    setExporting(true);
    try {
      const supabase = getSupabaseBrowserClient();
      const { data } = await supabase.auth.getUser();
      const userId = data.user?.id;

      let profile = null;
      let organizations: unknown[] = [];
      let notifications: unknown[] = [];
      let contact: unknown = null;
      let activity: unknown[] = [];

      if (userId) {
        const [profileRes, orgsRes, notificationsRes, contactRes, activityRes] = await Promise.all([
          supabase.from("profiles").select(PROFILE_LIST_SELECT).eq("id", userId).maybeSingle(),
          listUserOrganizations(userId),
          supabase
            .from("notifications")
            .select("id, title, message, link, opened, created_at")
            .eq("receiver_id", userId)
            .order("created_at", { ascending: false }),
          supabase.rpc("get_profile_contact", { p_user_id: userId }),
          listProfileActivity({ userId, limit: 100, offset: 0 }).catch(() => []),
        ]);
        if (profileRes.error) throw profileRes.error;
        if (orgsRes.error) throw orgsRes.error;
        if (notificationsRes.error) throw notificationsRes.error;
        if (contactRes.error) throw contactRes.error;

        profile = profileRes.data ?? null;
        organizations = orgsRes.data ?? [];
        notifications = notificationsRes.data ?? [];
        contact = contactRes.data?.[0] ?? null;
        activity = activityRes ?? [];
      }

      const blob = new Blob(
        [
          JSON.stringify(
            {
              exportedAt: new Date().toISOString(),
              auth: data.user ? { id: data.user.id, email: data.user.email } : null,
              profile,
              contact,
              organizations,
              notifications,
              activity,
            },
            null,
            2
          ),
        ],
        { type: "application/json" }
      );
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `yali-ams-my-data-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      toastSuccess("Your data has been downloaded.");
    } catch {
      toastError("Failed to export your data. Please try again.");
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-6">
      <section className="space-y-4">
        <h2 className="text-lg sm:text-xl font-semibold text-foreground flex items-center gap-2">
          <ShieldCheck className="w-5 h-5 text-primary" aria-hidden="true" />
          Data Management
        </h2>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-card p-4 rounded-xl border border-border">
          <div>
            <p className="font-medium text-sm text-foreground">Download my data</p>
            <p className="text-xs text-muted-foreground mt-0.5">Export available account data as JSON.</p>
          </div>
          <Button size="md" onClick={handleExport} disabled={exporting} icon={Download} className="w-full sm:w-auto shrink-0">
            {exporting ? "Preparing..." : "Export"}
          </Button>
        </div>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-red-50 p-4 rounded-xl border border-red-200">
          <div>
            <p className="font-medium text-sm text-red-800">Delete account &amp; all data</p>
            <p className="text-xs text-red-700 mt-0.5">This action is permanent and irreversible.</p>
          </div>
          <Button size="md" variant="danger" onClick={() => setShowDeleteModal(true)} className="w-full sm:w-auto shrink-0">
            Delete
          </Button>
        </div>
      </section>
      {showDeleteModal && <DeleteAccountModal onClose={() => setShowDeleteModal(false)} />}
    </div>
  );
};

const PasswordTab = () => (
  <div className="space-y-4">
    <h2 className="text-lg sm:text-xl font-semibold text-foreground flex items-center gap-2">
      <KeyRound className="w-5 h-5 text-primary" aria-hidden="true" />
      Password
    </h2>
    <p className="text-sm text-muted-foreground">Password changes are handled securely by your account authentication provider.</p>
    <Link
      href="/dashboard/change-password"
      className="inline-flex min-h-[44px] items-center justify-center rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground transition hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
    >
      Change password
    </Link>
  </div>
);

const EmailPreferencesTab = () => {
  const qc = useQueryClient();
  const {
    data: prefs,
    isLoading,
    isError,
    refetch,
  } = useQuery({
    queryKey: ["settings", "email-preferences"],
    queryFn: getMyEmailPreferences,
  });

  const updatePref = useMutation({
    mutationFn: (patch: Partial<EmailPreferences>) => updateMyEmailPreferences(patch),
    onSuccess: (next) => {
      qc.setQueryData(["settings", "email-preferences"], next);
      toastSuccess("Preferences saved.");
    },
    onError: (err: Error) => {
      toastError(err.message || "Could not update email preferences.");
    },
  });

  const renderToggle = ({
    id,
    title,
    description,
    checked,
    onToggle,
  }: {
    id: string;
    title: string;
    description: string;
    checked: boolean;
    onToggle: () => void;
  }) => (
    <div className="flex items-start justify-between gap-4 rounded-xl border border-border bg-card p-4">
      <div className="space-y-1">
        <label htmlFor={id} className="block text-sm font-semibold text-foreground cursor-pointer">
          {title}
        </label>
        <p className="text-xs text-muted-foreground leading-relaxed">{description}</p>
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={updatePref.isPending}
        onClick={onToggle}
        className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:opacity-60 ${
          checked ? "border-primary bg-primary" : "border-border bg-muted"
        }`}
      >
        <span className="sr-only">{title}</span>
        <span
          aria-hidden="true"
          className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-sm transition-transform ${
            checked ? "translate-x-6" : "translate-x-1"
          }`}
        />
      </button>
    </div>
  );

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg sm:text-xl font-semibold text-foreground flex items-center gap-2">
          <Mail className="w-5 h-5 text-primary" aria-hidden="true" />
          Email & matching preferences
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Choose which automated emails you want to receive. In-app notifications in your AMS inbox remain available at all times.
        </p>
      </div>

      {isLoading ? (
        <div className="space-y-3" aria-busy="true">
          <div className="h-20 animate-pulse rounded-xl bg-muted" />
          <div className="h-20 animate-pulse rounded-xl bg-muted" />
        </div>
      ) : isError || !prefs ? (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 p-4">
          <p className="text-sm text-red-700">Could not load your email notification preferences.</p>
          <button
            type="button"
            onClick={() => refetch()}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 text-xs font-semibold text-red-700 hover:bg-red-100"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Retry
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {renderToggle({
            id: "pref-email-reminders",
            title: "Profile & account reminders",
            description:
              "Receive reminders after six months without a profile change and occasional completion requests.",
            checked: prefs.email_reminders_enabled,
            onToggle: () =>
              updatePref.mutate({ email_reminders_enabled: !prefs.email_reminders_enabled }),
          })}
          {renderToggle({
            id: "account-notices", title: "Account notices", description: "Welcome and profile-change emails.",
            checked: prefs.email_account_enabled, onToggle: () => updatePref.mutate({ email_account_enabled: !prefs.email_account_enabled }),
          })}
          {renderToggle({
            id: "pref-email-announcements",
            title: "Chapter announcements & campaigns",
            description:
              "Receive chapter-wide broadcast announcements, event invitations, and community dispatches from YALI Rwanda administrators.",
            checked: prefs.email_announcements_enabled,
            onToggle: () =>
              updatePref.mutate({ email_announcements_enabled: !prefs.email_announcements_enabled }),
          })}
          {renderToggle({
            id: "matching", title: "Appear in interest matching", description: "Allow members to find your professional interests in local searches.",
            checked: prefs.matching_enabled, onToggle: () => updatePref.mutate({ matching_enabled: !prefs.matching_enabled, ai_topics_enabled: false }),
          })}
          {prefs.matching_enabled && renderToggle({
            id: "matching-ai", title: "AI topic matching", description: "Share selected professional keywords with Amazon Bedrock and Google Gemini for semantic matching. Turn off to remove your topic vectors.",
            checked: prefs.ai_topics_enabled, onToggle: () => updatePref.mutate({ ai_topics_enabled: !prefs.ai_topics_enabled }),
          })}
        </div>
      )}

      <p className="text-xs text-muted-foreground border-t border-border pt-3">
        Security-critical messages such as password setup invitations and password resets are always delivered regardless of these preferences.
      </p>
    </div>
  );
};

const settingsTabs = [
  { id: "account", name: "Account & Security", icon: Lock, component: AccountSecurity },
  { id: "notifications", name: "Email & Matching", icon: Mail, component: EmailPreferencesTab },
  { id: "data", name: "Data & Privacy", icon: ShieldCheck, component: DataPrivacy },
  { id: "password", name: "Password", icon: KeyRound, component: PasswordTab },
];

export default function SettingsPage() {
  const [activeTab, setActiveTab] = useState(settingsTabs[0].id);
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("tab") === "notifications") setActiveTab("notifications");
  }, []);
  const ActiveComponent = settingsTabs.find((tab) => tab.id === activeTab)?.component || AccountSecurity;
  return (
    <div className="space-y-6">
      <PageHeader
        title="Settings"
        description="Manage your account preferences and privacy."
        actionTitle=""
        Icon={ShieldCheck}
        loading={false}
        disabled={true}
      />
      <div className="bg-card border border-border rounded-xl overflow-hidden flex flex-col md:flex-row min-h-[480px] md:min-h-[65vh]">
        <nav aria-label="Settings sections" className="md:w-64 p-3 sm:p-4 border-b md:border-b-0 md:border-r border-border bg-muted/30 shrink-0">
          <div className="flex md:flex-col gap-1.5 overflow-x-auto md:overflow-x-visible" role="tablist">
            {settingsTabs.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setActiveTab(tab.id)}
                  className={`min-h-[44px] shrink-0 md:w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    isActive ? "bg-primary text-primary-foreground" : "text-foreground hover:bg-accent"
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{tab.name}</span>
                </button>
              );
            })}
          </div>
        </nav>
        <section aria-label="Settings content" role="tabpanel" className="flex-1 p-5 sm:p-6 overflow-y-auto">
          <ActiveComponent />
        </section>
      </div>
    </div>
  );
}
