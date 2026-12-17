import {
  describe,
  expect,
  it,
} from "vitest";

import type {
  TimelineClip,
} from "../src/contracts/timeline";

import {
  buildSegments,
  locatePosition,
} from "../src/engines/playback/timeline-playback";

function clip(
  id: string,
  sourceInUs: number,
  sourceOutUs: number,
  timelineStartUs = 0
): TimelineClip {
  return {
    id,
    assetId: "asset",
    sourceInUs,
    sourceOutUs,
    timelineStartUs,

    effects: {
      brightness: 0,
      contrast: 1,
      saturation: 1,
    },

    audioGain: 1,
  };
}

const first = clip(
  "a",
  8_200_000,
  12_200_000,
  0
);

const second = clip(
  "b",
  12_300_000,
  16_300_000,
  4_000_000
);

describe("Timeline playback mapping", () => {
  it("maps source trims to contiguous timeline positions", () => {
    const segments = buildSegments([
      first,
      second,
    ]);

    expect(
      segments.map(
        ({ startUs, endUs }) => [
          startUs,
          endUs,
        ]
      )
    ).toEqual([
      [0, 4_000_000],
      [4_000_000, 8_000_000],
    ]);

    expect(
      locatePosition(
        segments,
        1_000_000
      )?.sourceUs
    ).toBe(9_200_000);
  });

  it("selects the next clip at a cut", () => {
    const target = locatePosition(
      buildSegments([first, second]),
      4_000_000
    );

    expect(target?.index).toBe(1);

    expect(target?.sourceUs).toBe(
      12_300_000
    );
  });

  it("clamps seeks to timeline bounds", () => {
    const segments = buildSegments([
      first,
      second,
    ]);

    expect(
      locatePosition(
        segments,
        -100
      )?.sourceUs
    ).toBe(8_200_000);

    expect(
      locatePosition(
        segments,
        10_000_000
      )?.sourceUs
    ).toBe(16_300_000);
  });

  it("respects reordered clips", () => {
    const segments = buildSegments([
      second,
      first,
    ]);

    expect(
      locatePosition(
        segments,
        0
      )?.sourceUs
    ).toBe(12_300_000);

    expect(
      locatePosition(
        segments,
        4_000_000
      )?.sourceUs
    ).toBe(8_200_000);
  });

  it("handles an empty timeline", () => {
    expect(
      locatePosition(
        buildSegments([]),
        0
      )
    ).toBeNull();
  });

  it("rejects invalid durations and seek positions", () => {
    expect(() =>
      buildSegments([
        clip("bad", 2, 1),
      ])
    ).toThrow();

    expect(() =>
      locatePosition(
        buildSegments([first]),
        NaN
      )
    ).toThrow();
  });
});