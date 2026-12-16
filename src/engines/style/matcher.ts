import {
  EffectsSchema,
  type Effects,
} from "../../contracts/timeline";

import type {
  VisualStatistics,
} from "./statistics";

function clamp(
  value: number,
  min: number,
  max: number
): number {
  return Math.min(max, Math.max(min, value));
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}

export function matchVisualStyle(
  source: VisualStatistics,
  reference: VisualStatistics
): Effects {
  const epsilon = 0.015;

  // Match the spread of luminance values.
  const contrast =
    source.contrast > epsilon
      ? clamp(
          reference.contrast / source.contrast,
          0.5,
          1.8
        )
      : 1;

  // Contrast also changes chroma intensity.
  // Compensate for that when matching saturation.
  const saturation =
    source.chroma > epsilon
      ? clamp(
          reference.chroma /
            (source.chroma * contrast),
          0,
          2
        )
      : 1;

  // Our renderer applies contrast around 0.5.
  const adjustedBrightness =
    (source.brightness - 0.5) *
      contrast +
    0.5;

  const brightness = clamp(
    reference.brightness - adjustedBrightness,
    -0.25,
    0.25
  );

  return EffectsSchema.parse({
    brightness: round(brightness),
    contrast: round(contrast),
    saturation: round(saturation),
  });
}