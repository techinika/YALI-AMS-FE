import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { z } from "npm:zod@4";

export const clean = (value: unknown) => typeof value === "string" && !/^(---|n\/?a|null|undefined|-)$/i.test(value.trim()) ? value.trim() || null : null;
type Fields = Record<string, unknown>;
const references = ["gender", "cohort", "country", "state", "district", "sector", "track"];
const numeric = new Set(["gender", "cohort"]);
const text = ["first_name", "last_name", "middle_name", "phone", "whatsapp", "bio", "linkedin", "instagram", "facebook", "twitter", "nearest_landmark"];
const memberId = z.string().uuid();

async function avatar(db: SupabaseClient, id: string, raw: unknown) {
  const { data, type } = z.object({ data: z.string().min(1).max(4194304), type: z.enum(["image/jpeg", "image/png", "image/webp", "image/gif"]) }).parse(raw);
  const bytes = Uint8Array.from(atob(data), ch => ch.charCodeAt(0));
  const bucket = db.storage.from("avatars");
  const path = `${id}/avatar-${crypto.randomUUID()}.${type.split("/")[1]}`;
  const { error } = await bucket.upload(path, bytes, { contentType: type });
  if (error) throw error;
  return bucket.getPublicUrl(path).data.publicUrl;
}

export async function updateMember(db: SupabaseClient, body: Fields, isAdmin: boolean) {
  const id = memberId.parse(body.userId);
  const fields = z.record(z.string(), z.unknown()).parse(body.fields);
  const patch: Fields = {};
  for (const key of text) if (key in fields) patch[key] = clean(fields[key]);
  if ("nearlestLandmark" in fields) patch.nearest_landmark = clean(fields.nearlestLandmark);
  for (const ref of references) {
    const key = `${ref}_id`;
    if (key in fields) patch[key] = numeric.has(ref) ? Number(fields[key]) || null : clean(fields[key]);
  }
  if (isAdmin && fields.status) {
    const status = z.enum(["active", "inactive", "deleted", "invited"]).parse(fields.status);
    const { data } = await db.from("profiles").select("status").eq("id", id).single().throwOnError();
    if (status !== data.status && (status === "invited" || data.status === "deleted" || (data.status === "invited" && status !== "deleted"))) {
      throw new Error("Use the invitation workflow for this status change.");
    }
    patch.status = status;
  }
  if (fields.avatar_path === null) patch.avatar_path = null;
  if (body.avatar) patch.avatar_path = await avatar(db, id, body.avatar);
  await db.from("profiles").update(patch).eq("id", id).select("id").single().throwOnError();
  return { user: { id } };
}

export function provisioner(db: SupabaseClient) {
  const cache = new Map<string, string | number | null>();
  async function lookup(ref: string, input: Fields) {
    const raw = input[`${ref}Id`];
    const id = numeric.has(ref) ? Number(raw) || null : clean(raw);
    const name = clean(input[`${ref}Name`]);
    if (id || !name) return id;
    const key = `${ref}:${name.toLowerCase()}`;
    if (!cache.has(key)) {
      const table = ref === "country" ? "countries" : `${ref}s`;
      const { data } = await db.from(table).select("id").ilike("name", name.replace(/[\\%_]/g, "\\$&")).limit(1).maybeSingle().throwOnError();
      cache.set(key, data?.id ?? null);
    }
    return cache.get(key);
  }
  return async (input: Fields, send: boolean) => {
    const email = z.email().parse(clean(input.email)?.toLowerCase());
    const first = z.string().min(1).max(120).parse(clean(input.firstName));
    const { data: existing } = await db.from("profiles").select("id,status").eq("email", email).maybeSingle().throwOnError();
    if (existing && existing.status !== "deleted") throw new Error("A member with this email already exists.");
    const patch: Fields = {
      first_name: first, middle_name: clean(input.middleName), last_name: clean(input.lastName) || "",
      phone: clean(input.phoneNumber), whatsapp: clean(input.whatsAppNumber), nearest_landmark: clean(input.nearestLandmark ?? input.nearlestLandmark),
      role: clean(input.role)?.toLowerCase() === "admin" ? "admin" : "user", status: "invited", welcome_requested: send,
    };
    for (const key of ["bio", "linkedin", "instagram", "twitter", "facebook"]) patch[key] = clean(input[key]);
    await Promise.all(references.map(async ref => { patch[`${ref}_id`] = await lookup(ref, input); }));
    let id: string;
    const password = crypto.randomUUID() + crypto.randomUUID();
    if (existing) {
      const { error } = await db.auth.admin.updateUserById(existing.id, { password, email_confirm: true });
      if (error) throw error;
      id = existing.id;
      await db.from("profiles").update({ welcome_requested: false }).eq("id", id).throwOnError();
    } else {
      const { data, error } = await db.auth.admin.createUser({ email, password, email_confirm: true,
        app_metadata: { ams_invited: true }, user_metadata: { first_name: first, last_name: patch.last_name } });
      if (error) throw error;
      id = data.user.id;
    }
    try {
      if (typeof input.avatarUrl === "string" && /^https?:\/\//i.test(input.avatarUrl)) patch.avatar_path = input.avatarUrl;
      if (input.avatar) patch.avatar_path = await avatar(db, id, input.avatar);
      for (const org of Array.isArray(input.organizations) ? input.organizations : []) {
        const name = clean(org?.name);
        if (!name) continue;
        const { data } = await db.from("organizations").select("id").ilike("name", name.replace(/[\\%_]/g,"\\$&")).limit(1).maybeSingle().throwOnError();
        const organization = data ?? (await db.from("organizations").insert({ name, added_by: id }).select("id").single().throwOnError()).data;
        const relation = /^(founded|founder|co-founder|owner)$/i.test(org.relation) ? "founded" : "employed";
        await db.from("user_organizations").upsert({ user_id: id, organization_id: organization.id, relation, position: clean(org.position) }, { onConflict: "user_id,organization_id" }).throwOnError();
      }
      await db.from("profiles").update(patch).eq("id", id).select("id").single().throwOnError();
      return { userId: id, email };
    } catch (error) {
      if (!existing) await db.auth.admin.deleteUser(id);
      throw error;
    }
  };
}
