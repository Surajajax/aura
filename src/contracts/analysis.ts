import { z } from "zod";

export const FrameInputSchema = z.object({
  timestampUs: z.number().int().nonnegative(),

  imageBase64: z
    .string()
    .min(1)
    .max(250_000)
    .regex(/^[A-Za-z0-9+/]+={0,2}$/),
}).strict();

export const AnalysisRequestSchema = z.object({
  assetId: z.string().min(1).max(128),

  durationUs: z
    .number()
    .int()
    .positive()
    .max(120_000_000),

  consent: z.literal(true),

  frames: z.array(FrameInputSchema).min(1).max(8),
}).strict().superRefine((data, ctx) => {
  data.frames.forEach((frame, index) => {
    if (frame.timestampUs >= data.durationUs) {
      ctx.addIssue({
        code: "custom",
        path: ["frames", index, "timestampUs"],
        message: "Timestamp exceeds video duration",
      });
    }

    if (
      index > 0 &&
      frame.timestampUs <=
        data.frames[index - 1].timestampUs
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["frames", index, "timestampUs"],
        message: "Frames must be in timestamp order",
      });
    }
  });
});

export const FrameObservationSchema = z.object({
  frameIndex: z.number().int().min(0).max(7),

  description: z.string().min(1).max(400),

  subjects: z.array(
    z.string().max(80)
  ).max(8),

  setting: z.string().max(120),

  shotType: z.enum([
    "wide",
    "medium",
    "close-up",
    "screen-recording",
    "other",
    "unknown",
  ]),

  visualQuality: z.enum([
    "good",
    "fair",
    "poor",
    "unknown",
  ]),

  tags: z.array(
    z.string().max(50)
  ).max(10),
}).strict();

export const ModelAnalysisSchema = z.object({
  summary: z.string().min(1).max(800),

  category: z.enum([
    "screen-recording",
    "people",
    "nature",
    "product",
    "sports",
    "travel",
    "mixed",
    "other",
    "unknown",
  ]),

  observations: z.array(
    FrameObservationSchema
  ).min(1).max(8),
}).strict();

export const AssetAnalysisSchema = z.object({
  assetId: z.string(),

  durationUs: z.number().int().positive(),

  summary: z.string(),

  category: ModelAnalysisSchema.shape.category,

  observations: z.array(
    FrameObservationSchema.extend({
      timestampUs: z.number().int().nonnegative(),
    })
  ),

  model: z.string(),

  processingTimeMs: z.number().nonnegative(),

  usage: z.object({
    inputTokens: z.number().int().nonnegative(),
    outputTokens: z.number().int().nonnegative(),
    totalTokens: z.number().int().nonnegative(),
  }).nullable(),
}).strict();

export type AnalysisRequest = z.infer<
  typeof AnalysisRequestSchema
>;

export type AssetAnalysis = z.infer<
  typeof AssetAnalysisSchema
>;