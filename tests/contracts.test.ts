import { describe, expect, it } from "vitest";

import {
  EffectsSchema,
  TimestampSchema,
} from "../src/contracts/timeline";

import {
  EditOperationSchema,
} from "../src/contracts/commands";

describe("AURA contracts", () => {
  it("accepts valid timestamps", () => {
    expect(
      TimestampSchema.safeParse(1_000_000).success
    ).toBe(true);
  });

  it("rejects negative timestamps", () => {
    expect(
      TimestampSchema.safeParse(-100).success
    ).toBe(false);
  });

  it("rejects invalid effects", () => {
    expect(
      EffectsSchema.safeParse({
        brightness: 10,
        contrast: 1,
        saturation: 1,
      }).success
    ).toBe(false);
  });

  it("rejects unsupported AI operations", () => {
    expect(
      EditOperationSchema.safeParse({
        type: "executeCode",
        code: "invalid",
      }).success
    ).toBe(false);
  });

  it("accepts supported editing operations", () => {
    expect(
      EditOperationSchema.safeParse({
        type: "trim",
        clipId: "clip_01",
        sourceInUs: 0,
        sourceOutUs: 5_000_000,
      }).success
    ).toBe(true);
  });
});