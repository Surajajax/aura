import { z } from "zod";

export const MAX_OUTPUT_DURATION_US = 30_000_000;

export const IdSchema = z.string().min(1).max(128);

export const TimestampSchema = z
  .number()
  .int()
  .nonnegative()
  .max(Number.MAX_SAFE_INTEGER);

export const EffectsSchema = z.strictObject({
  brightness: z.number().min(-1).max(1),
  contrast: z.number().min(0).max(2),
  saturation: z.number().min(0).max(2),
});

export const DEFAULT_EFFECTS = {
  brightness: 0,
  contrast: 1,
  saturation: 1,
};

export const TimelineClipSchema = z.strictObject({
  id: IdSchema,
  assetId: IdSchema,

  sourceInUs: TimestampSchema,
  sourceOutUs: TimestampSchema,
  timelineStartUs: TimestampSchema,

  effects: EffectsSchema,
  audioGain: z.number().min(0).max(2),
});

export const TimelineSchema = z.strictObject({
  fps: z.literal(30),

  durationUs: TimestampSchema.max(
    MAX_OUTPUT_DURATION_US
  ),

  clips: z.array(TimelineClipSchema).max(100),
});

export type Effects = z.infer<typeof EffectsSchema>;

export type TimelineClip = z.infer<
  typeof TimelineClipSchema
>;

export type Timeline = z.infer<typeof TimelineSchema>;