import { z } from "zod";
import {
  IdSchema,
  TimestampSchema,
  TimelineSchema,
} from "./timeline";

export const SCHEMA_VERSION = 1;

export const AssetSchema = z.strictObject({
  id: IdSchema,
  name: z.string().min(1),
  mimeType: z.literal("video/mp4"),
  sizeBytes: z.number().int().positive(),

  durationUs: TimestampSchema.positive(),

  width: z.number().int().positive(),
  height: z.number().int().positive(),

  hasAudio: z.boolean(),
  fingerprint: z.string().nullable(),

  status: z.enum([
    "processing",
    "ready",
    "missing",
    "failed",
  ]),
});

export const StyleProfileSchema = z.strictObject({
  referenceAssetId: IdSchema,
  description: z.string().max(1000),
  averageShotDurationUs: TimestampSchema.positive().nullable(),
  contrast: z.number().min(0).max(2),
  saturation: z.number().min(0).max(2),
  brightness: z.number().min(-1).max(1),
});

export const ProjectSchema = z.strictObject({
  id: IdSchema,
  name: z.string().min(1).max(120),

  schemaVersion: z.literal(SCHEMA_VERSION),
  revision: z.number().int().nonnegative(),

  assets: z.array(AssetSchema).max(6),
  referenceAssetId: IdSchema.nullable(),

  timeline: TimelineSchema,
  styleProfile: StyleProfileSchema.nullable(),
});

export type Asset = z.infer<typeof AssetSchema>;

export type StyleProfile = z.infer<
  typeof StyleProfileSchema
>;

export type Project = z.infer<typeof ProjectSchema>;