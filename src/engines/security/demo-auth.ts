import { createHmac, timingSafeEqual } from "node:crypto";

export const DEMO_COOKIE = "aura_demo_access";
export const DEMO_SESSION_SECONDS = 60 * 60 * 24 * 7;

function secret() {
  return process.env.DEMO_ACCESS_SECRET;
}

function signature(payload: string, key: string) {
  return createHmac("sha256", key).update(payload).digest("base64url");
}

export function createDemoToken(now = Date.now()) {
  const key = secret();
  if (!key || key.length < 32) throw new Error("DEMO_ACCESS_SECRET must be at least 32 characters");
  const payload = Buffer.from(String(Math.floor(now / 1000) + DEMO_SESSION_SECONDS)).toString("base64url");
  return `${payload}.${signature(payload, key)}`;
}

export function isValidDemoToken(token: string | undefined, now = Date.now()) {
  const key = secret();
  if (!key || key.length < 32 || !token) return false;
  const [payload, supplied, extra] = token.split(".");
  if (!payload || !supplied || extra) return false;
  const expected = signature(payload, key);
  const a = Buffer.from(supplied);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return false;
  try {
    const expires = Number(Buffer.from(payload, "base64url").toString());
    return Number.isSafeInteger(expires) && expires > Math.floor(now / 1000);
  } catch {
    return false;
  }
}

export function isDemoAuthorized(request: Request) {
  const token = request.headers.get("cookie")?.split(";").map((part) => part.trim())
    .find((part) => part.startsWith(`${DEMO_COOKIE}=`))?.slice(DEMO_COOKIE.length + 1);
  return isValidDemoToken(token);
}

export function constantTimeSecretMatch(input: string, expected: string) {
  const a = Buffer.from(input);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
