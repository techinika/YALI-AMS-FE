import { z } from "zod";
import { aiRoute } from "@/lib/ai/server";
import { generate, redact } from "@/lib/ai/providers";

const field = z.string().max(200).nullish();
export const POST = aiRoute("bio", 15, z.object({
  track: field, cohort: field, currentBio: z.string().max(2000).nullish(),
  organizations: z.array(z.object({ position: field, relation: field })).max(12).optional(),
  mode: z.enum(["draft", "polish", "shorten"]).default("draft"),
}).refine(b => !!(b.currentBio?.trim() || b.track || b.cohort || b.organizations?.some(o => o.position))), async (body, { reserve }) => {
  const max = body.mode === "shorten" ? 360 : 480;
  const facts = [body.track, body.cohort, body.currentBio, ...body.organizations?.map(o => o.position) ?? []]
    .map(s => redact(s || "")).filter(Boolean);
  return generate(z.object({ bio: z.string().trim().min(1).max(max) }),
    `${body.mode} a first-person YALI alumni biography in plain text, maximum ${max} characters.`, facts, reserve);
});
