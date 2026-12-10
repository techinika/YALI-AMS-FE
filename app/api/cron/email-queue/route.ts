import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";

function safeTokenMatch(provided: string, expected: string): boolean {
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

async function handleCron(req: NextRequest) {
  const expected = process.env.CRON_SECRET?.trim();
  if (!expected) {
    return NextResponse.json(
      { error: "CRON_SECRET is not configured on the server." },
      { status: 500 }
    );
  }

  const authHeader = req.headers.get("authorization") ?? "";
  const token = authHeader.replace(/^Bearer\s+/i, "").trim();
  if (!token || !safeTokenMatch(token, expected)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  if (!supabaseUrl) {
    return NextResponse.json(
      { error: "NEXT_PUBLIC_SUPABASE_URL is not configured." },
      { status: 500 }
    );
  }

  let limit = 50;
  let runProfileReminderCron = true;
  if (req.method === "POST") {
    const body = (await req.json().catch(() => ({}))) as {
      limit?: unknown;
      runProfileReminderCron?: unknown;
    };
    if (typeof body.limit === "number" && Number.isFinite(body.limit)) {
      limit = Math.max(1, Math.min(100, Math.trunc(body.limit)));
    }
    if (typeof body.runProfileReminderCron === "boolean") {
      runProfileReminderCron = body.runProfileReminderCron;
    }
  }

  const fnUrl = `${supabaseUrl.replace(/\/+$/, "")}/functions/v1/admin-members`;
  const upstream = await fetch(fnUrl, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${expected}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      action: "dispatch-email-queue",
      limit,
      runProfileReminderCron,
    }),
    cache: "no-store",
  });

  const payload = await upstream.json().catch(() => ({}));
  return NextResponse.json(payload, { status: upstream.status });
}

export async function POST(req: NextRequest) {
  return handleCron(req);
}

export async function GET(req: NextRequest) {
  return handleCron(req);
}
