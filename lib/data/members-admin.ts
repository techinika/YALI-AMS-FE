import { getSupabaseBrowserClient } from "./client";

export type MemberAvatar = { name: string; type: string; data: string };

export type MemberOrganizationInput = {
  name: string;
  relation?: "founded" | "employed";
  position?: string;
};

export type NewMemberInput = {
  firstName: string;
  middleName?: string;
  lastName?: string;
  email: string;
  bio?: string;
  linkedin?: string;
  instagram?: string;
  twitter?: string;
  facebook?: string;
  genderId?: string | number | null;
  genderName?: string | null;
  phoneNumber?: string;
  whatsAppNumber?: string;
  countryId?: string;
  countryName?: string | null;
  stateId?: string;
  stateName?: string | null;
  districtId?: string;
  districtName?: string | null;
  sectorId?: string;
  sectorName?: string | null;
  nearestLandmark?: string;
  nearlestLandmark?: string;
  cohortId?: string | number | null;
  cohortName?: string | null;
  trackId?: string;
  trackName?: string | null;
  avatar?: MemberAvatar;
  avatarUrl?: string | null;
  role?: "admin" | "user";
  organizations?: MemberOrganizationInput[];
};

export type AdminExportMemberRow = {
  id: string;
  first_name: string;
  middle_name: string | null;
  last_name: string;
  email: string;
  phone: string | null;
  whatsapp: string | null;
  bio: string | null;
  linkedin: string | null;
  instagram: string | null;
  facebook: string | null;
  twitter: string | null;
  avatar_path: string | null;
  gender_name: string | null;
  country_name: string | null;
  state_name: string | null;
  district_name: string | null;
  sector_name: string | null;
  cohort_name: string | null;
  track_name: string | null;
  nearest_landmark: string | null;
  organization_names: string;
  organization_relations: string;
  organization_positions: string;
  role: "admin" | "user";
  status: string;
  created_at: string;
  updated_at: string;
};

type FunctionResult<T> = T & { error?: string };

export type InvitationResult = {
  user: { id: string; email: string };
  inviteLink: string | null;
  emailSent: boolean;
  emailError: string | null;
};

export type ReinviteResult = {
  inviteLink: string | null;
  emailSent: boolean;
  emailError: string | null;
};

export type ImportResult = {
  created: number;
  failed: { row: number; error: string }[];
  results: { row: number; userId: string; email: string }[];
  emailsRequested: boolean;
  emailsSent: number;
  emailFailures: { email: string; error: string }[];
  emailConfigured: boolean;
};

async function invoke<T>(body: Record<string, unknown>): Promise<FunctionResult<T>> {
  const supabase = getSupabaseBrowserClient();
  const { data, error } = await supabase.functions.invoke("admin-members", { body });

  if (error) {
    let message = error.message;
    const context = (error as { context?: { json?: () => Promise<unknown> } }).context;
    if (context?.json) {
      try {
        const payload = (await context.json()) as { error?: string };
        if (payload?.error) message = payload.error;
      } catch {
        // keep the original message
      }
    }
    throw new Error(message);
  }

  const result = data as FunctionResult<T> | null;
  if (!result) throw new Error("The server returned an empty response.");
  if (result.error) throw new Error(result.error);
  return result;
}

export async function inviteMember(input: { firstName: string; email: string }) {
  return invoke<InvitationResult>({
    action: "invite",
    ...input,
  });
}

export async function createMember(input: NewMemberInput) {
  return invoke<InvitationResult>({
    action: "create",
    ...input,
  });
}

export type MemberUpdateFields = {
  first_name?: string;
  middle_name?: string;
  last_name?: string;
  phone?: string;
  whatsapp?: string;
  bio?: string;
  linkedin?: string;
  instagram?: string;
  twitter?: string;
  facebook?: string;
  gender_id?: number | null;
  cohort_id?: number | null;
  track_id?: string | null;
  country_id?: string | null;
  state_id?: string | null;
  district_id?: string | null;
  sector_id?: string | null;
  nearest_landmark?: string | null;
  avatar_path?: string | null;
  status?: "invited" | "active" | "inactive" | "deleted";
};

export async function updateMember(userId: string, fields: MemberUpdateFields, avatar?: MemberAvatar) {
  return invoke<{ user: { id: string } }>({ action: "update", userId, fields, avatar });
}

export async function setMemberRole(userId: string, role: "admin" | "user") {
  return invoke<{ user: { id: string; role: string } }>({ action: "set-role", userId, role });
}

export async function reinviteMember(userId: string) {
  return invoke<ReinviteResult>({ action: "reinvite", userId });
}

export async function deleteMember(userId: string) {
  return invoke<{ user: { id: string } }>({ action: "delete", userId });
}

export async function importMembers(rows: NewMemberInput[], options?: { sendEmails?: boolean }) {
  return invoke<ImportResult>({
    action: "import",
    rows,
    sendEmails: options?.sendEmails ?? true,
  });
}

export async function sendTemplateTestEmail(input: {
  usage: string;
  message: string;
  link?: string | null;
  email?: string;
}) {
  return invoke<{ sent: boolean; to: string; id: string | null }>({
    action: "send-template-email",
    ...input,
  });
}

export async function exportMembers() {
  const supabase = getSupabaseBrowserClient();
  const { data, error } = await supabase.rpc("admin_export_members");
  if (error) throw error;
  return (data ?? []) as AdminExportMemberRow[];
}

export async function fileToAvatar(file: File): Promise<MemberAvatar> {
  const data = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(new Error("Could not read the selected image."));
    reader.readAsDataURL(file);
  });
  return { name: file.name, type: file.type || "image/jpeg", data };
}