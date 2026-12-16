import {
  AnalysisRequestSchema,
  AssetAnalysisSchema,
  type AssetAnalysis,
} from "../../contracts/analysis";

import type { ImportedMedia } from "../media/import";

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = () => {
      const dataUrl = String(reader.result);

      const separator = dataUrl.indexOf(",");

      if (separator === -1) {
        reject(new Error("Invalid frame data"));
        return;
      }

      resolve(dataUrl.slice(separator + 1));
    };

    reader.onerror = () => {
      reject(new Error("Frame encoding failed"));
    };

    reader.readAsDataURL(blob);
  });
}

export async function analyzeMedia(
  media: ImportedMedia,
  consent: boolean,
  signal?: AbortSignal
): Promise<AssetAnalysis> {
  if (!consent) {
    throw new Error(
      "Consent is required for cloud AI analysis"
    );
  }

  signal?.throwIfAborted();

  const frames = await Promise.all(
    media.frames.map(async (frame) => ({
      timestampUs: frame.timestampUs,

      imageBase64: await blobToBase64(
        frame.image
      ),
    }))
  );

  // Remove repeated timestamps from duplicate samples.
  const uniqueFrames = [
    ...new Map(
      frames.map((frame) => [
        frame.timestampUs,
        frame,
      ])
    ).values(),
  ].sort(
    (a, b) => a.timestampUs - b.timestampUs
  );

  const request = AnalysisRequestSchema.parse({
    assetId: media.asset.id,

    durationUs: media.asset.durationUs,

    consent: true,

    frames: uniqueFrames,
  });

  signal?.throwIfAborted();

  const response = await fetch(
    "/api/ai/analyze",
    {
      method: "POST",

      headers: {
        "Content-Type": "application/json",
      },

      body: JSON.stringify(request),

      signal,
    }
  );

  const data = await response.json();

  if (!response.ok) {
    throw new Error(
      typeof data.error === "string"
        ? data.error
        : "AI analysis failed"
    );
  }

  return AssetAnalysisSchema.parse(data);
}