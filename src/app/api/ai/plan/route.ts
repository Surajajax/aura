import { NextResponse } from "next/server";

import {
  PlannerRequestSchema,
} from "@/contracts/planner";

import {
  generateEditPlan,
} from "@/engines/ai/planner";

import {
  AIProviderError,
} from "@/engines/ai/gateway";
import { isDemoAuthorized } from "@/engines/security/demo-auth";
import { QuotaExceededError, QuotaUnavailableError } from "@/engines/security/daily-quota";

const MAX_REQUEST_BYTES = 128_000;

let activeRequest = false;

export async function POST(request: Request) {
  if (process.env.NODE_ENV === "production" && !isDemoAuthorized(request)) {
    return NextResponse.json(
      {
        error: "Planner is development-only",
      },
      { status: 403 }
    );
  }

  if (activeRequest) {
    return NextResponse.json(
      {
        error: "Another editing plan is in progress",
      },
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
        { error: "Planner request is too large" },
        { status: 413 }
      );
    }

    const body = await request.text();

    if (Buffer.byteLength(body, "utf8") > MAX_REQUEST_BYTES) {
      return NextResponse.json(
        { error: "Planner request is too large" },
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

    const parsed = PlannerRequestSchema.safeParse(json);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid planner request", details: parsed.error.issues },
        { status: 400 }
      );
    }

    const result = await generateEditPlan(parsed.data, request.signal);
    return NextResponse.json(result, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    if (request.signal.aborted) {
      return NextResponse.json(
        { error: "Editing planning cancelled" },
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
        { error: "Editing planner timed out" },
        { status: 504, headers: { "Cache-Control": "no-store" } }
      );
    }

    // Development diagnostics only.
    console.error(
      "AURA planner failed:",
      error instanceof Error
        ? error.name
        : "Unknown error"
    );

    return NextResponse.json(
      {
        error:
          "Unable to generate a valid editing plan",
      },
      { status: 502, headers: { "Cache-Control": "no-store" } }
    );
  } finally {
    activeRequest = false;
  }
}
