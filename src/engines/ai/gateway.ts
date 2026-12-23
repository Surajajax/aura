import { setTimeout as sleep } from "node:timers/promises";
import { consumeDailyAttempt } from "../security/daily-quota";

export class AIProviderError extends Error {
  readonly status: number;
  readonly upstreamStatus?: number;
  readonly retryAfterSeconds?: number;
  readonly attempts?: number;

  constructor(
    message: string,
    status: number,
    upstreamStatus?: number,
    retryAfterSeconds?: number,
    attempts?: number
  ) {
    super(message);

    this.name = "AIProviderError";
    this.status = status;
    this.upstreamStatus = upstreamStatus;
    this.retryAfterSeconds = retryAfterSeconds;
    this.attempts = attempts;
  }
}

interface GeminiRequest {
  apiKey: string;
  primaryModel: string;
  fallbackModel?: string;
  payload: unknown;
  signal?: AbortSignal;
  timeoutMs: number;
  retryBaseMs?: number;
}

interface GeminiResult {
  data: unknown;
  model: string;
  attempts: number;
}

const MAX_ATTEMPTS = 3;
const MAX_TIMEOUT_MS = 2_147_483_647;

const RETRYABLE = new Set([
  502,
  503,
  504,
]);

function readRetryAfter(
  value: string | null
): number | undefined {
  if (!value) return undefined;

  if (/^\d+$/.test(value.trim())) {
    const seconds = Number(value);

    return Number.isSafeInteger(seconds)
      ? seconds
      : undefined;
  }

  const date = Date.parse(value);

  return Number.isFinite(date)
    ? Math.max(
        0,
        Math.ceil(
          (date - Date.now()) / 1000
        )
      )
    : undefined;
}

function providerError(
  upstream: number,
  retryAfter: number | undefined,
  attempts: number
): AIProviderError {
  if (upstream === 429) {
    return new AIProviderError(
      "AI quota exceeded. Try again later.",
      429,
      upstream,
      retryAfter,
      attempts
    );
  }

  if (RETRYABLE.has(upstream)) {
    return new AIProviderError(
      `AI provider temporarily unavailable (${upstream}). Try again shortly.`,
      upstream,
      upstream,
      retryAfter ?? 5,
      attempts
    );
  }

  return new AIProviderError(
    `AI provider rejected the request (${upstream})`,
    502,
    upstream,
    undefined,
    attempts
  );
}

export async function requestGemini({
  apiKey,
  primaryModel,
  fallbackModel,
  payload,
  signal,
  timeoutMs,
  retryBaseMs = 1000,
}: GeminiRequest): Promise<GeminiResult> {
  const validModel = (model: string) =>
    /^[a-zA-Z0-9.-]+$/.test(model);

  if (
    !apiKey ||
    !validModel(primaryModel) ||
    (
      fallbackModel &&
      !validModel(fallbackModel)
    )
  ) {
    throw new AIProviderError(
      "Invalid AI provider configuration",
      503
    );
  }

  if (
    !Number.isSafeInteger(timeoutMs) ||
    timeoutMs <= 0 ||
    timeoutMs > MAX_TIMEOUT_MS ||
    !Number.isFinite(retryBaseMs) ||
    retryBaseMs < 0
  ) {
    throw new AIProviderError(
      "Invalid AI gateway timeout or retry configuration",
      500
    );
  }

  const startedAt = performance.now();

  const deadline = AbortSignal.timeout(
    timeoutMs
  );

  const combinedSignal = signal
    ? AbortSignal.any([
        signal,
        deadline,
      ])
    : deadline;

  const body = JSON.stringify(payload);

  let lastError: AIProviderError | undefined;

  try {
    for (
      let attempt = 1;
      attempt <= MAX_ATTEMPTS;
      attempt++
    ) {
      combinedSignal.throwIfAborted();

      // Use an optional fallback on the final attempt.

      const model =
        attempt === MAX_ATTEMPTS &&
        fallbackModel
          ? fallbackModel
          : primaryModel;

      let response: Response;

      // Reserve quota before every network attempt; Redis errors fail closed.
      // Keep quota errors outside the network catch so they retain their type.
      await consumeDailyAttempt();
      try {
        response = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
          {
            method: "POST",

            headers: {
              "Content-Type": "application/json",
              "x-goog-api-key": apiKey,
            },

            body,

            signal: combinedSignal,

            cache: "no-store",
          }
        );
      } catch {
        combinedSignal.throwIfAborted();

        // A lost connection may follow a completed, billable request.
        // Only explicit temporary HTTP failures are retried.
        throw new AIProviderError(
          "AI provider connection failed",
          502,
          undefined,
          undefined,
          attempt
        );
      }

      if (response.ok) {
        let data: unknown;

        try {
          data = await response.json();
        } catch {
          combinedSignal.throwIfAborted();

          throw new AIProviderError(
            "AI provider returned invalid JSON",
            502,
            response.status,
            undefined,
            attempt
          );
        }

        combinedSignal.throwIfAborted();

        return {
          data,
          model,
          attempts: attempt,
        };
      }

      const upstream = response.status;

      const retryAfter = readRetryAfter(
        response.headers.get("Retry-After")
      );

      lastError = providerError(
        upstream,
        retryAfter,
        attempt
      );

      if (response.body) {
        void response.body
          .cancel()
          .catch(() => {});
      }

      if (
        !RETRYABLE.has(upstream) ||
        attempt === MAX_ATTEMPTS
      ) {
        throw lastError;
      }

      const base =
        retryBaseMs * 2 ** (attempt - 1);

      const jitter = Math.round(
        base * Math.random() * 0.25
      );

      const delayMs = Math.max(
        base + jitter,
        (retryAfter ?? 0) * 1000
      );

      const remainingMs =
        timeoutMs -
        (performance.now() - startedAt);

      // Respect Retry-After without starting a retry that cannot fit
      // within the overall deadline. Reserve time for the request itself.
      if (delayMs + 500 >= remainingMs) {
        throw lastError;
      }

      if (
        process.env.NODE_ENV === "development"
      ) {
        console.warn(
          `[AURA AI] Provider ${upstream}; retry ${
            attempt + 1
          }/${MAX_ATTEMPTS} in ${Math.round(
            delayMs
          )}ms`
        );
      }

      await sleep(
        delayMs,
        undefined,
        { signal: combinedSignal }
      );
    }

    throw (
      lastError ??
      new AIProviderError(
        "AI provider unavailable",
        503
      )
    );
  } catch (error) {
    signal?.throwIfAborted();

    deadline.throwIfAborted();

    throw error;
  }
}
