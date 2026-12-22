import { NextResponse } from "next/server";
import { createServer } from "@/lib/supabase/server";

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const next = searchParams.get("next");
  const safeNext = next && next.startsWith("/") && !next.startsWith("//") ? next : "/dashboard";

  if (code) {
    const supabase = await createServer();
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error && data.user) {
      const response = NextResponse.redirect(`${origin}${safeNext}`);
      if (safeNext.startsWith("/reset-password")) {
        response.cookies.set("yali_recovery_flow", data.user.id, {
          path: "/reset-password",
          maxAge: 900,
          sameSite: "lax",
          secure: origin.startsWith("https://"),
        });
      }
      return response;
    }
  }

  return NextResponse.redirect(`${origin}/?error=session_expired`);
}
