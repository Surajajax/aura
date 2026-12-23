import { NextResponse } from "next/server";
import { z } from "zod";
import { constantTimeSecretMatch, createDemoToken, DEMO_COOKIE, DEMO_SESSION_SECONDS } from "@/engines/security/demo-auth";
import { consumeLoginAttempt, LoginThrottledError, QuotaUnavailableError } from "@/engines/security/daily-quota";

const LoginSchema = z.object({ secret: z.string().min(1).max(512) }).strict();
export async function POST(request: Request) {
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  try {
    await consumeLoginAttempt(ip);
  } catch (error) {
    if (error instanceof LoginThrottledError) return NextResponse.json({ error: "Too many login attempts" }, { status: 429 });
    if (error instanceof QuotaUnavailableError) return NextResponse.json({ error: "Login protection unavailable" }, { status: 503 });
    return NextResponse.json({ error: "Login unavailable" }, { status: 503 });
  }

  const expected = process.env.DEMO_ACCESS_SECRET;
  if (!expected || expected.length < 32) return NextResponse.json({ error: "Demo access is not configured" }, { status: 503 });
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Invalid request" }, { status: 400 }); }
  const parsed = LoginSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  if (!constantTimeSecretMatch(parsed.data.secret, expected)) return NextResponse.json({ error: "Invalid access code" }, { status: 401 });

  const response = NextResponse.json({ ok: true });
  response.cookies.set(DEMO_COOKIE, createDemoToken(), {
    httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: DEMO_SESSION_SECONDS,
  });
  return response;
}
