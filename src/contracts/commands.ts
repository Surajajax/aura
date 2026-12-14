import { z } from "zod";
import {
  IdSchema,
  TimestampSchema,
  TimelineClipSchema,
} from "./timeline";

export const EditOperationSchema = z.discriminatedUnion(
  "type",
  [
    z.strictObject({
      type: z.literal("trim"),
      clipId: IdSchema,
      sourceInUs: TimestampSchema,
      sourceOutUs: TimestampSchema,
    }),

    z.strictObject({
      type: z.literal("insert"),
      index: z.number().int().nonnegative(),
      clip: TimelineClipSchema.omit({
        timelineStartUs: true,
      }),
    }),

    z.strictObject({
      type: z.literal("remove"),
      clipId: IdSchema,
    }),

    z.strictObject({
      type: z.literal("move"),
      clipId: IdSchema,
      toIndex: z.number().int().nonnegative(),
    }),

    z.strictObject({
      type: z.literal("setEffect"),
      clipId: IdSchema,
      effect: z.enum([
        "brightness",
        "contrast",
        "saturation",
      ]),
      value: z.number().min(-1).max(2),
    }),

    z.strictObject({
      type: z.literal("setAudioGain"),
      clipId: IdSchema,
      value: z.number().min(0).max(2),
    }),
  ]
);

export const CommandBatchSchema = z.strictObject({
  commandId: IdSchema,
  baseRevision: z.number().int().nonnegative(),
  source: z.enum(["user", "ai"]),
  operations: z.array(EditOperationSchema).min(1).max(50),
});

export type EditOperation = z.infer<
  typeof EditOperationSchema
>;

export type CommandBatch = z.infer<
  typeof CommandBatchSchema
>;