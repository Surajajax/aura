import { afterEach, describe, expect, it, vi } from "vitest";
import { setTimeout as sleep } from "node:timers/promises";
import { requestGemini } from "../src/engines/ai/gateway";

vi.mock("node:timers/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:timers/promises")>();
  return { ...actual, setTimeout: vi.fn(actual.setTimeout) };
});

const options = {
  apiKey: "test-key",
  primaryModel: "test-primary",
  payload: { contents: [] },
  timeoutMs: 5000,
  retryBaseMs: 0,
};

function response(status: number, headers?: Record<string, string>) {
  return new Response(JSON.stringify({ test: true }), { status, headers });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.mocked(sleep).mockReset();
});

describe("AI provider gateway", () => {
  it("retries a temporary 503 and succeeds", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response(503))
      .mockResolvedValueOnce(response(200));
    vi.stubGlobal("fetch", fetchMock);
    const result = await requestGemini(options);
    expect(result.attempts).toBe(2);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("uses a configured fallback on the third attempt", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response(503))
      .mockResolvedValueOnce(response(503))
      .mockResolvedValueOnce(response(200));
    vi.stubGlobal("fetch", fetchMock);
    const result = await requestGemini({ ...options, fallbackModel: "test-fallback" });
    expect(result.model).toBe("test-fallback");
    expect(fetchMock.mock.calls[2][0]).toContain("/test-fallback:generateContent");
  });

  it.each([502, 503, 504])("stops after three temporary %i failures", async (status) => {
    const fetchMock = vi.fn().mockImplementation(() => response(status));
    vi.stubGlobal("fetch", fetchMock);

    await expect(requestGemini(options)).rejects.toMatchObject({
      status, upstreamStatus: status, attempts: 3,
    });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(sleep).toHaveBeenCalledTimes(2);
    for (const [url] of fetchMock.mock.calls) {
      expect(url).toContain("/test-primary:generateContent");
    }
  });

  it("does not retry quota failures or switch to the fallback", async () => {
    const fetchMock = vi.fn().mockResolvedValue(response(429, { "Retry-After": "30" }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(requestGemini({ ...options, fallbackModel: "test-fallback" }))
      .rejects.toMatchObject({ status: 429, retryAfterSeconds: 30, attempts: 1 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it.each([400, 401, 403, 404, 500])("does not retry non-allowlisted HTTP %i", async (status) => {
    const fetchMock = vi.fn().mockResolvedValue(response(status));
    vi.stubGlobal("fetch", fetchMock);

    await expect(requestGemini(options)).rejects.toMatchObject({
      status: 502, upstreamStatus: status, attempts: 1,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("sanitizes connection errors without repeating potentially billable requests", async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error("sensitive upstream details"));
    vi.stubGlobal("fetch", fetchMock);

    await expect(requestGemini(options)).rejects.toMatchObject({
      message: "AI provider connection failed", status: 502, attempts: 1,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("does not retry malformed response JSON", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("not JSON"));
    vi.stubGlobal("fetch", fetchMock);

    await expect(requestGemini(options)).rejects.toMatchObject({
      message: "AI provider returned invalid JSON", attempts: 1,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("uses exponential backoff with jitter and one deadline across attempts", async () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    const timeout = vi.spyOn(AbortSignal, "timeout");
    vi.mocked(sleep).mockResolvedValue(undefined);
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response(503))
      .mockResolvedValueOnce(response(502))
      .mockResolvedValueOnce(response(200));
    vi.stubGlobal("fetch", fetchMock);

    await requestGemini({ ...options, retryBaseMs: 1000 });

    expect(vi.mocked(sleep).mock.calls.map(([delay]) => delay)).toEqual([1125, 2250]);
    expect(timeout).toHaveBeenCalledExactlyOnceWith(options.timeoutMs);
    expect(fetchMock.mock.calls[0][1].signal).toBe(fetchMock.mock.calls[2][1].signal);
  });

  it.each(["2", "Wed, 01 Jan 2031 00:00:02 GMT"])("honors Retry-After %s", async (header) => {
    vi.spyOn(Date, "now").mockReturnValue(Date.parse("2031-01-01T00:00:00Z"));
    vi.mocked(sleep).mockResolvedValue(undefined);
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response(503, { "Retry-After": header }))
      .mockResolvedValueOnce(response(200));
    vi.stubGlobal("fetch", fetchMock);

    await requestGemini(options);
    expect(sleep).toHaveBeenCalledWith(2000, undefined, { signal: expect.any(AbortSignal) });
  });

  it.each(["invalid-date", "999999999999999999999999", "Wed, 01 Jan 2020 00:00:00 GMT"])(
    "ignores invalid or past retry delays: %s", async (header) => {
      vi.spyOn(Math, "random").mockReturnValue(0);
      vi.mocked(sleep).mockResolvedValue(undefined);
      const fetchMock = vi.fn()
        .mockResolvedValueOnce(response(503, { "Retry-After": header }))
        .mockResolvedValueOnce(response(200));
      vi.stubGlobal("fetch", fetchMock);

      await requestGemini({ ...options, retryBaseMs: 100 });
      expect(sleep).toHaveBeenCalledWith(100, undefined, { signal: expect.any(AbortSignal) });
    }
  );

  it("returns the provider error when Retry-After exceeds the remaining budget", async () => {
    const fetchMock = vi.fn().mockResolvedValue(response(503, { "Retry-After": "60" }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(requestGemini(options)).rejects.toMatchObject({
      status: 503, retryAfterSeconds: 60, attempts: 1,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it("accounts for elapsed request time before scheduling a retry", async () => {
    vi.spyOn(performance, "now").mockReturnValueOnce(0).mockReturnValue(4600);
    const fetchMock = vi.fn().mockResolvedValue(response(503));
    vi.stubGlobal("fetch", fetchMock);

    await expect(requestGemini(options)).rejects.toMatchObject({ attempts: 1 });
    expect(sleep).not.toHaveBeenCalled();
  });

  it("cancels before making a request", async () => {
    const controller = new AbortController();
    controller.abort();
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(requestGemini({ ...options, signal: controller.signal }))
      .rejects.toBe(controller.signal.reason);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("cancels an in-flight request with the original reason", async () => {
    const controller = new AbortController();
    const cancellationReason = new Error("User cancelled");
    const fetchMock = vi.fn((_url, init: RequestInit) => {
      const pending = waitForAbort(init.signal!);
      controller.abort(cancellationReason);
      return pending;
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(requestGemini({ ...options, signal: controller.signal }))
      .rejects.toBe(cancellationReason);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("cancels during backoff without making another request", async () => {
    const controller = new AbortController();
    vi.stubGlobal("fetch", vi.fn().mockImplementation(() => response(503)));
    const pending = requestGemini({ ...options, retryBaseMs: 1000, signal: controller.signal });
    const assertion = expect(pending).rejects.toMatchObject({ name: "AbortError" });
    await vi.waitFor(() => expect(sleep).toHaveBeenCalledTimes(1));
    controller.abort();
    await assertion;
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it.each(["fetch", "body"])("enforces the overall timeout while waiting for %s", async (stage) => {
    vi.stubGlobal("fetch", vi.fn((_url, init: RequestInit) => {
      if (stage === "fetch") return waitForAbort(init.signal!);
      return { ok: true, status: 200, json: () => waitForAbort(init.signal!) };
    }));

    await expect(requestGemini({ ...options, timeoutMs: 40 }))
      .rejects.toMatchObject({ name: "TimeoutError" });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("preserves a timeout during backoff as TimeoutError", async () => {
    const deadline = new AbortController();
    vi.spyOn(AbortSignal, "timeout").mockReturnValue(deadline.signal);
    vi.stubGlobal("fetch", vi.fn().mockImplementation(() => response(503)));
    const pending = requestGemini({ ...options, retryBaseMs: 1000 });
    const assertion = expect(pending).rejects.toMatchObject({ name: "TimeoutError" });
    await vi.waitFor(() => expect(sleep).toHaveBeenCalledTimes(1));
    deadline.abort(new DOMException("Deadline exceeded", "TimeoutError"));
    await assertion;
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("releases failed response bodies before retrying", async () => {
    const cancel = vi.fn();
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(new Response(new ReadableStream({ cancel }), { status: 503 }))
      .mockResolvedValueOnce(response(200)));

    await requestGemini(options);
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it.each([
    { apiKey: "" }, { primaryModel: "../invalid" }, { fallbackModel: "invalid/model" },
    { timeoutMs: 0 }, { timeoutMs: -1 }, { timeoutMs: 1.5 }, { timeoutMs: 2 ** 31 },
    { retryBaseMs: -1 }, { retryBaseMs: Infinity },
  ])("rejects invalid gateway configuration %j", async (override) => {
    vi.stubGlobal("fetch", vi.fn());
    await expect(requestGemini({ ...options, ...override }))
      .rejects.toMatchObject({ name: "AIProviderError" });
    expect(fetch).not.toHaveBeenCalled();
  });
});

function waitForAbort(signal: AbortSignal): Promise<never> {
  return new Promise((_, reject) => {
    if (signal.aborted) reject(signal.reason);
    else signal.addEventListener("abort", () => reject(signal.reason), { once: true });
  });
}
