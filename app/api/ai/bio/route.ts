import { NextResponse } from "next/server";
import { Type } from "@google/genai";
import { createServer } from "@/lib/supabase/server";
import { GeminiApiError, generateStructuredJson } from "@/lib/ai/gemini";
import { checkAiRateLimit, getRateLimitClientKey } from "@/lib/ai/rate-limit";

type BioRequestBody = {
  firstName?: string;
  lastName?: string;
  track?: string;
  cohort?: string;
  country?: string;
  district?: string;
  organizations?: Array<{ name?: string; position?: string; relation?: string }>;
  currentBio?: string;
  mode?: "draft" | "polish" | "shorten";
};

function clampBio(text: string, max = 500): string {
  const cleaned = text.replace(/\s+/g, " ").trim();
  if (cleaned.length <= max) return cleaned;
  const slice = cleaned.slice(0, max - 1);
  const lastPeriod = slice.lastIndexOf(".");
  if (lastPeriod >= Math.floor(max * 0.6)) {
    return slice.slice(0, lastPeriod + 1).trim();
  }
  const lastSpace = slice.lastIndexOf(" ");
  return (lastSpace > 0 ? slice.slice(0, lastSpace) : slice).trim();
}

export async function POST(req: Request) {
  try {
    const isSupabaseConfigured = Boolean(
      process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    );
    let userId: string | null = null;
    if (isSupabaseConfigured) {
      const supabase = await createServer();
      const {
        data: { user },
        error,
      } = await supabase.auth.getUser();
      if (error || !user) {
        return NextResponse.json({ error: "Unauthorized. Please sign in again." }, { status: 401 });
      }
      userId = user.id;
    }

    const rate = checkAiRateLimit("bio", getRateLimitClientKey(req, userId), {
      limit: 15,
      windowMs: 60_000,
    });
    if (!rate.allowed) {
      return NextResponse.json(
        { error: "Too many AI bio requests. Please wait a moment and try again." },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSec) } }
      );
    }

    const body = (await req.json().catch(() => ({}))) as BioRequestBody;
    const mode = body.mode ?? (body.currentBio?.trim() ? "polish" : "draft");
    const orgLines = (body.organizations ?? [])
      .map((o) => [o.position, o.relation, o.name].filter(Boolean).join(" at "))
      .filter(Boolean);

    const facts = [
      [body.firstName, body.lastName].filter(Boolean).join(" ")
        ? `Name: ${[body.firstName, body.lastName].filter(Boolean).join(" ")}`
        : "",
      body.track ? `YALI Track: ${body.track}` : "",
      body.cohort ? `Cohort: ${body.cohort}` : "",
      [body.district, body.country].filter(Boolean).join(", ")
        ? `Location: ${[body.district, body.country].filter(Boolean).join(", ")}`
        : "",
      orgLines.length ? `Organizations / Initiatives: ${orgLines.join("; ")}` : "",
      body.currentBio?.trim() ? `Current bio draft: ${body.currentBio.trim()}` : "",
    ]
      .filter(Boolean)
      .join("\n");

    if (!facts) {
      return NextResponse.json(
        { error: "Add your name, track, organization, or a few notes first so AI can draft your bio." },
        { status: 400 }
      );
    }

    const modeDirective =
      mode === "shorten"
        ? "Tighten the existing bio into a crisp, memorable version under 360 characters while preserving key facts."
        : mode === "polish"
          ? "Polish the existing bio for clarity, warmth, and professional impact without changing the member's voice or inventing facts."
          : "Draft a welcoming, confident first-person YALI alumni bio based solely on the member's profile details.";

    const result = await generateStructuredJson<{ bio: string }>({
      systemInstruction:
        "You help Young African Leaders Initiative (YALI) alumni write concise, authentic first-person biographies for their community directory profile. Use ONLY facts provided in the prompt—never fabricate roles, degrees, awards, or organizations. Keep the bio strictly under 480 characters, plain text (no hashtags, emojis, or markdown).",
      prompt: `Task: ${modeDirective}\n\nMember details:\n${facts}`,
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          bio: {
            type: Type.STRING,
            description: "First-person biography under 480 characters.",
          },
        },
        required: ["bio"],
      },
    });

    const bio = clampBio(result.bio ?? "", 500);
    if (!bio) {
      return NextResponse.json({ error: "Could not generate a bio from those details." }, { status: 502 });
    }

    return NextResponse.json({ bio });
  } catch (err) {
    if (err instanceof GeminiApiError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    const message = err instanceof Error ? err.message : "Could not generate bio.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
