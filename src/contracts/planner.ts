import { z } from "zod";

import { ProjectSchema } from "./project";
import { AssetAnalysisSchema } from "./analysis";
import { EffectsSchema } from "./timeline";
import { CommandBatchSchema } from "./commands";

export const PlannerRequestSchema = z.object({
  project: ProjectSchema,

  analyses: z.array(
    AssetAnalysisSchema
  ).min(1).max(5),

  instruction: z.string().trim().min(1).max(1000),

  consent: z.literal(true),
}).strict();

export const PlannedClipSchema = z.object({
  assetId: z.string().min(1).max(128),

  frameIndex: z.number().int().min(0).max(7),

  durationUs: z
    .number()
    .int()
    .min(1_000_000)
    .max(6_000_000),

  effects: EffectsSchema,

  audioGain: z.number().min(0).max(2),

  reason: z.string().min(1).max(240),
}).strict();

export const ModelPlanSchema = z.object({
  summary: z.string().min(1).max(800),

  clips: z.array(
    PlannedClipSchema
  ).max(10),
}).strict();

export const PlannerResponseSchema = z.object({
  plan: ModelPlanSchema,

  command: CommandBatchSchema.nullable(),

  model: z.string(),

  processingTimeMs: z.number().nonnegative(),

  usage: z.object({
    inputTokens: z.number().int().nonnegative(),
    outputTokens: z.number().int().nonnegative(),
    totalTokens: z.number().int().nonnegative(),
  }).nullable(),
}).strict();

export type PlannerRequest = z.infer<
  typeof PlannerRequestSchema
>;

export type ModelPlan = z.infer<
  typeof ModelPlanSchema
>;

export type PlannerResponse = z.infer<
  typeof PlannerResponseSchema
>;