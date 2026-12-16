import { describe, expect, it } from "vitest";

import {
  matchVisualStyle,
} from "../src/engines/style/matcher";

describe("Reference Style Matching", () => {
  const source = {
    brightness: 0.4,
    contrast: 0.1,
    chroma: 0.1,
    sampleCount: 6,
  };

  it("preserves identical visual styles", () => {
    const effects = matchVisualStyle(
      source,
      source
    );

    expect(effects).toEqual({
      brightness: 0,
      contrast: 1,
      saturation: 1,
    });
  });

  it("matches source-relative visual statistics", () => {
    const effects = matchVisualStyle(source, {
      brightness: 0.5,
      contrast: 0.15,
      chroma: 0.18,
      sampleCount: 6,
    });

    expect(effects.brightness).toBeCloseTo(0.15);

    expect(effects.contrast).toBeCloseTo(1.5);

    expect(effects.saturation).toBeCloseTo(1.2);
  });

  it("supports grayscale reference styles", () => {
    const effects = matchVisualStyle(source, {
      ...source,
      chroma: 0,
    });

    expect(effects.saturation).toBe(0);
  });

  it("handles nearly uniform source footage", () => {
    const effects = matchVisualStyle(
      {
        brightness: 0,
        contrast: 0,
        chroma: 0,
        sampleCount: 6,
      },
      source
    );

    expect(effects.contrast).toBe(1);

    expect(effects.saturation).toBe(1);

    expect(
      Number.isFinite(effects.brightness)
    ).toBe(true);
  });

  it("limits extreme colour corrections", () => {
    const effects = matchVisualStyle(source, {
      brightness: 1,
      contrast: 0.5,
      chroma: 0.5,
      sampleCount: 6,
    });

    expect(effects.brightness).toBeLessThanOrEqual(0.25);

    expect(effects.contrast).toBeLessThanOrEqual(1.8);

    expect(effects.saturation).toBeLessThanOrEqual(2);
  });
});