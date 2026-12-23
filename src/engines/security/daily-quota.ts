function configuredLimit() {
  return Number.parseInt(process.env.AI_DAILY_ATTEMPT_LIMIT ?? "50", 10);
}

export class QuotaExceededError extends Error {}
export class QuotaUnavailableError extends Error {}

export class LoginThrottledError extends Error {}

export async function consumeLoginAttempt(identity: string, now = new Date()) {
  if (process.env.NODE_ENV !== "production") return;
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) throw new QuotaUnavailableError();
  const bucket = Math.floor(now.getTime() / (15 * 60_000));
  const key = `aura:demo-login:${bucket}:${encodeURIComponent(identity).slice(0, 180)}`;
  try {
    const response = await fetch(`${url.replace(/\/$/, "")}/pipeline`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify([["INCR", key], ["EXPIRE", key, 16 * 60]]),
      cache: "no-store",
    });
    if (!response.ok) throw new Error("Redis unavailable");
    const result: unknown = await response.json();
    if (!Array.isArray(result) || typeof result[0]?.result !== "number") throw new Error("Invalid Redis response");
    if (result[0].result > 5) throw new LoginThrottledError();
  } catch (error) {
    if (error instanceof LoginThrottledError) throw error;
    throw new QuotaUnavailableError();
  }
}

export async function consumeDailyAttempt(now = new Date()) {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  const limit = configuredLimit();
  if (process.env.NODE_ENV !== "production") return;
  if (!url || !token || !Number.isSafeInteger(limit) || limit < 1) throw new QuotaUnavailableError();
  const day = now.toISOString().slice(0, 10);
  const key = `aura:gemini:attempts:${day}`;
  try {
    const response = await fetch(`${url.replace(/\/$/, "")}/pipeline`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify([
        ["INCR", key],
        ["EXPIRE", key, 172800],
      ]),
      cache: "no-store",
    });
    if (!response.ok) throw new Error("Redis unavailable");
    const result: unknown = await response.json();
    if (!Array.isArray(result) || result.length < 1 || typeof result[0]?.result !== "number") throw new Error("Invalid Redis response");
    if (result[0].result > limit) throw new QuotaExceededError();
  } catch (error) {
    if (error instanceof QuotaExceededError) throw error;
    throw new QuotaUnavailableError();
  }
}
