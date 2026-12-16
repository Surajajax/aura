import type { ImportedMedia } from "../media/import";

import { analysisCache } from "../context/cache";

import { analyzeMedia } from "./analyze";

const CACHE_VERSION = "aura-visual-analysis-v1";

async function sha256(
  buffer: ArrayBuffer
): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    buffer
  );

  return Array.from(new Uint8Array(digest))
    .map((byte) =>
      byte.toString(16).padStart(2, "0")
    )
    .join("");
}

export async function createAnalysisKey(
  media: ImportedMedia,
  signal?: AbortSignal
): Promise<string> {
  const frames: {
    timestampUs: number;
    hash: string;
  }[] = [];

  for (const frame of media.frames) {
    signal?.throwIfAborted();

    const bytes = await frame.image.arrayBuffer();

    frames.push({
      timestampUs: frame.timestampUs,
      hash: await sha256(bytes),
    });
  }

  signal?.throwIfAborted();

  const identity = JSON.stringify({
    version: CACHE_VERSION,
    durationUs: media.asset.durationUs,
    frames,
  });

  return sha256(
    new TextEncoder().encode(identity).buffer
  );
}

export async function analyzeMediaCached(
  media: ImportedMedia,
  consent: boolean,
  signal?: AbortSignal
) {
  const startedAt = performance.now();

  if (!consent) {
    throw new Error(
      "Consent is required for AI analysis"
    );
  }

  signal?.throwIfAborted();

  const key = await createAnalysisKey(
    media,
    signal
  );

  signal?.throwIfAborted();

  const cached = analysisCache.get(
    key,
    media.asset.id
  );

  if (cached) {
    return {
      analysis: cached,
      cacheHit: true,
      providerTokensThisCall: 0,
      processingTimeMs: Math.round(
        performance.now() - startedAt
      ),
    };
  }

  const analysis = await analyzeMedia(
    media,
    consent,
    signal
  );

  signal?.throwIfAborted();

  analysisCache.set(key, analysis);

  return {
    analysis,
    cacheHit: false,

    providerTokensThisCall:
      analysis.usage?.totalTokens ?? null,

    processingTimeMs: Math.round(
      performance.now() - startedAt
    ),
  };
}