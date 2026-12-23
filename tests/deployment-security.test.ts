import { afterEach, describe, expect, it, vi } from "vitest";
import { createDemoToken, isValidDemoToken } from "../src/engines/security/demo-auth";
import { consumeDailyAttempt, consumeLoginAttempt, LoginThrottledError, QuotaExceededError, QuotaUnavailableError } from "../src/engines/security/daily-quota";

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("demo access tokens", () => {
  it("accepts a signed token and rejects expired or tampered tokens", () => {
    vi.stubEnv("DEMO_ACCESS_SECRET", "test-secret-with-at-least-32-characters");
    const token = createDemoToken(1_000_000);
    expect(isValidDemoToken(token, 1_000_001)).toBe(true);
    expect(isValidDemoToken(token, 1_000_000 + 8 * 24 * 60 * 60_000)).toBe(false);
    expect(isValidDemoToken(`${token}x`, 1_000_001)).toBe(false);
  });
});

describe("daily Gemini quota", () => {
  it("uses the shared Redis count and rejects attempts over the limit", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://redis.example");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "test-token");
    vi.stubEnv("AI_DAILY_ATTEMPT_LIMIT", "1");
    const fetchMock = vi.fn().mockResolvedValueOnce(Response.json([{ result: 1 }, { result: 1 }]))
      .mockResolvedValueOnce(Response.json([{ result: 2 }, { result: 1 }]));
    vi.stubGlobal("fetch", fetchMock);
    await consumeDailyAttempt();
    await expect(consumeDailyAttempt()).rejects.toBeInstanceOf(QuotaExceededError);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("fails closed when Redis is missing or unavailable", async () => {
    vi.stubEnv("NODE_ENV", "production");
    await expect(consumeDailyAttempt()).rejects.toBeInstanceOf(QuotaUnavailableError);
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://redis.example");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "test-token");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    await expect(consumeDailyAttempt()).rejects.toBeInstanceOf(QuotaUnavailableError);
  });
});

describe("shared login throttling", () => {
  it("allows five attempts and throttles the sixth using the shared Redis counter", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://redis.example");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "test-token");
    let count = 0;
    const fetchMock = vi.fn(async () => Response.json([{ result: ++count }, { result: 1 }]));
    vi.stubGlobal("fetch", fetchMock);
    for (let i = 1; i <= 5; i++) await consumeLoginAttempt("192.0.2.1", new Date(2026, 1, 1));
    await expect(consumeLoginAttempt("192.0.2.1", new Date(2026, 1, 1))).rejects.toBeInstanceOf(LoginThrottledError);
    expect(fetchMock).toHaveBeenCalledTimes(6);
  });

  it("fails closed in production when Redis is unavailable", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://redis.example");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "test-token");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    await expect(consumeLoginAttempt("192.0.2.1")).rejects.toBeInstanceOf(QuotaUnavailableError);
  });
});
