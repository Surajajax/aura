import {
  StyleProfileSchema,
} from "../../contracts/project";

import type {
  ImportedMedia,
} from "../media/import";

import {
  extractVisualStatistics,
} from "./statistics";

import { matchVisualStyle } from "./matcher";

export async function analyzeReferenceStyle(
  source: ImportedMedia,
  reference: ImportedMedia,
  signal?: AbortSignal
) {
  const startedAt = performance.now();

  signal?.throwIfAborted();

  const sourceStatistics =
    await extractVisualStatistics(
      source.frames,
      signal
    );

  const referenceStatistics =
    await extractVisualStatistics(
      reference.frames,
      signal
    );

  const effects = matchVisualStyle(
    sourceStatistics,
    referenceStatistics
  );

  const description = [
    `Reference luminance: ${
      referenceStatistics.brightness.toFixed(3)
    }`,

    `Reference contrast: ${
      referenceStatistics.contrast.toFixed(3)
    }`,

    `Reference chroma: ${
      referenceStatistics.chroma.toFixed(3)
    }`,
  ].join(". ");

  const profile = StyleProfileSchema.parse({
    referenceAssetId: reference.asset.id,

    description,

    // Scene boundary detection is not implemented yet.
    averageShotDurationUs: null,

    brightness: effects.brightness,

    contrast: effects.contrast,

    saturation: effects.saturation,
  });

  return {
    profile,
    effects,
    sourceStatistics,
    referenceStatistics,

    processingTimeMs: Math.round(
      performance.now() - startedAt
    ),
  };
}