import { NextResponse } from "next/server";

import {
  AnalysisRequestSchema,
} from "@/contracts/analysis";

import {
  analyzeWithGemini,
  AIProviderError,
} from "@/engines/ai/gemini";
import { isDemoAuthorized } from "@/engines/security/demo-auth";
import { QuotaExceededError, QuotaUnavailableError } from "@/engines/security/daily-quota";

const MAX_REQUEST_BYTES = 2_100_000;

let activeRequest = false;

export async function POST(request: Request) {
  if (process.env.NODE_ENV === "production" && !isDemoAuthorized(request)) {
    return NextResponse.json(
      { error: "AI endpoint is development-only" },
      { status: 403 }
    );
  }

  if (activeRequest) {
    return NextResponse.json(
      { error: "Another analysis is in progress" },
      { status: 429 }
    );
  }

  activeRequest = true;

  try {
    const declaredSize = Number(
      request.headers.get("content-length") ?? 0
    );

    if (declaredSize > MAX_REQUEST_BYTES) {
      return NextResponse.json(
        { error: "Analysis request is too large" },
        { status: 413 }
      );
    }

    const body = await request.text();

    if (
      Buffer.byteLength(body, "utf8") >
      MAX_REQUEST_BYTES
    ) {
      return NextResponse.json(
        { error: "Analysis request is too large" },
        { status: 413 }
      );
    }

    let json: unknown;

    try {
      json = JSON.parse(body);
    } catch {
      return NextResponse.json(
        { error: "Invalid JSON request" },
        { status: 400 }
      );
    }

    const parsed =
      AnalysisRequestSchema.safeParse(json);

    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Invalid analysis request",
          details: parsed.error.issues,
        },
        { status: 400 }
      );
    }

    // Basic JPEG signature verification.
    for (const frame of parsed.data.frames) {
      const image = Buffer.from(
        frame.imageBase64,
        "base64"
      );

      if (
        image.length < 4 ||
        image[0] !== 0xff ||
        image[1] !== 0xd8 ||
        image[2] !== 0xff
      ) {
        return NextResponse.json(
          { error: "Invalid JPEG frame" },
          { status: 400 }
        );
      }
    }

    const result = await analyzeWithGemini(
      parsed.data,
      request.signal
    );

    return NextResponse.json(result, {
      headers: {
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    if (request.signal.aborted) {
      return NextResponse.json(
        { error: "AI analysis cancelled" },
        { status: 499, headers: { "Cache-Control": "no-store" } }
      );
    }

    if (error instanceof AIProviderError) {
      const headers = new Headers({ "Cache-Control": "no-store" });

      if (error.retryAfterSeconds !== undefined) {
        headers.set("Retry-After", String(error.retryAfterSeconds));
      }

      return NextResponse.json(
        {
          error: error.message,
          ...(error.upstreamStatus !== undefined
            ? { upstreamStatus: error.upstreamStatus } : {}),
          ...(error.attempts !== undefined
            ? { attempts: error.attempts } : {}),
        },
        { status: error.status, headers }
      );
    }

    if (error instanceof QuotaExceededError) {
      return NextResponse.json({ error: "Daily AI attempt limit reached" }, { status: 429, headers: { "Cache-Control": "no-store" } });
    }
    if (error instanceof QuotaUnavailableError) {
      return NextResponse.json({ error: "AI quota service unavailable" }, { status: 503, headers: { "Cache-Control": "no-store" } });
    }

    if (
      error instanceof Error &&
      error.name === "TimeoutError"
    ) {
      return NextResponse.json(
        { error: "AI analysis timed out" },
        { status: 504, headers: { "Cache-Control": "no-store" } }
      );
    }

    return NextResponse.json(
      { error: "AI analysis failed" },
      { status: 502, headers: { "Cache-Control": "no-store" } }
    );
  } finally {
    activeRequest = false;
  }
}
