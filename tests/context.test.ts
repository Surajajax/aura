import {
  describe,
  expect,
  it,
  vi,
} from "vitest";

import type {
  AssetAnalysis,
} from "../src/contracts/analysis";

import {
  AnalysisCache,
} from "../src/engines/context/cache";

import {
  buildPlannerContext,
} from "../src/engines/context/selector";

function createAnalysis(
  assetId = "asset_01"
): AssetAnalysis {
  return {
    assetId,
    durationUs: 15_000_000,
    summary: "People playing chess and police arriving.",
    category: "people",
    model: "test-model",
    processingTimeMs: 100,

    usage: {
      inputTokens: 1000,
      outputTokens: 200,
      totalTokens: 1200,
    },

    observations: [
      {
        frameIndex: 0,
        timestampUs: 2_000_000,
        description: "Two people playing chess.",
        subjects: ["man", "woman"],
        setting: "indoors",
        shotType: "wide",
        visualQuality: "good",
        tags: ["chess", "playing"],
      },
      {
        frameIndex: 1,
        timestampUs: 6_000_000,
        description: "Police officers walking indoors.",
        subjects: ["police officers"],
        setting: "indoors",
        shotType: "wide",
        visualQuality: "good",
        tags: ["police", "walking"],
      },
      {
        frameIndex: 2,
        timestampUs: 10_000_000,
        description: "Close-up of a man.",
        subjects: ["man"],
        setting: "indoors",
        shotType: "close-up",
        visualQuality: "good",
        tags: ["portrait"],
      },
    ],
  };
}

describe("Analysis Cache", () => {
  it("reuses an analysis with a new asset ID", () => {
    const cache = new AnalysisCache();

    cache.set("hash-01", createAnalysis());

    const result = cache.get(
      "hash-01",
      "asset_02"
    );

    expect(result?.assetId).toBe("asset_02");

    expect(result?.observations).toHaveLength(3);
  });

  it("returns undefined for unknown inputs", () => {
    const cache = new AnalysisCache();

    expect(
      cache.get("missing", "asset_01")
    ).toBeUndefined();
  });

  it("expires old analysis results", () => {
    vi.useFakeTimers();

    try {
      const cache = new AnalysisCache();

      cache.set("hash-01", createAnalysis());

      vi.advanceTimersByTime(
        16 * 60 * 1000
      );

      expect(
        cache.get("hash-01", "asset_01")
      ).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });

  it("limits the number of cached entries", () => {
    const cache = new AnalysisCache();

    for (let index = 0; index < 13; index++) {
      cache.set(
        `hash-${index}`,
        createAnalysis()
      );
    }

    expect(cache.size).toBe(12);

    expect(
      cache.get("hash-0", "asset_01")
    ).toBeUndefined();
  });
});

describe("Planner Context", () => {
  it("prioritizes relevant visual observations", () => {
    const result = buildPlannerContext(
      [createAnalysis()],
      "Show police officers walking",
      1
    );

    expect(
      result.context.assets[0].observations[0]
        .frameIndex
    ).toBe(1);

    expect(
      result.metrics.selectedObservations
    ).toBe(1);
  });

  it("preserves chronological order", () => {
    const result = buildPlannerContext(
      [createAnalysis()],
      "Show police and chess",
      3
    );

    const timestamps =
      result.context.assets[0].observations.map(
        (observation) => observation.timestampUs
      );

    expect(timestamps).toEqual([
      2_000_000,
      6_000_000,
      10_000_000,
    ]);
  });

  it("preserves coverage across source assets", () => {
    const result = buildPlannerContext(
      [
        createAnalysis("asset_01"),
        createAnalysis("asset_02"),
      ],
      "Show police officers",
      2
    );

    expect(result.context.assets).toHaveLength(2);

    for (const asset of result.context.assets) {
      expect(asset.observations).toHaveLength(1);
    }
  });

  it("rejects invalid observation budgets", () => {
    expect(() =>
      buildPlannerContext(
        [createAnalysis()],
        "Show chess",
        0
      )
    ).toThrow("Invalid context budget");
  });
});