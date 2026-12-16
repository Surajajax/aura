import type { Project } from "../../contracts/project";

import {
  ModelPlanSchema,
  type ModelPlan,
} from "../../contracts/planner";

import {
  CommandBatchSchema,
} from "../../contracts/commands";

import type {
  buildPlannerContext,
} from "../context/selector";

import { applyCommand } from "../timeline/reducer";

import {
  validateProject,
} from "../timeline/validate";

type PlannerContext = ReturnType<
  typeof buildPlannerContext
>["context"];

export function compilePlan(
  project: Project,
  context: PlannerContext,
  input: ModelPlan
) {
  validateProject(project);

  const plan = ModelPlanSchema.parse(input);

  if (project.timeline.clips.length !== 0) {
    throw new Error(
      "This planner requires an empty timeline"
    );
  }

  if (plan.clips.length === 0) {
    return null;
  }

  const usedFrames = new Set<string>();

  let totalDurationUs = 0;

  const operations = plan.clips.map(
    (planned, index) => {
      const asset = project.assets.find(
        (item) => item.id === planned.assetId
      );

      if (
        !asset ||
        asset.status !== "ready" ||
        asset.id === project.referenceAssetId
      ) {
        throw new Error(
          "Planner selected an unavailable source asset"
        );
      }

      const evidence = context.assets.find(
        (item) => item.assetId === planned.assetId
      );

      const observation = evidence?.observations.find(
        (item) =>
          item.frameIndex === planned.frameIndex
      );

      if (
        !evidence ||
        !observation ||
        evidence.durationUs !== asset.durationUs
      ) {
        throw new Error(
          "Planner selected an invalid frame reference"
        );
      }

      const frameKey =
        `${planned.assetId}:${planned.frameIndex}`;

      if (usedFrames.has(frameKey)) {
        throw new Error(
          "Planner selected a duplicate frame"
        );
      }

      usedFrames.add(frameKey);

      if (
        observation.timestampUs < 0 ||
        observation.timestampUs >= asset.durationUs
      ) {
        throw new Error(
          "Evidence timestamp is outside source duration"
        );
      }

      // Construct a bounded window around the
      // selected observation.
      const durationUs = Math.min(
        planned.durationUs,
        asset.durationUs
      );

      const sourceInUs = Math.max(
        0,

        Math.min(
          observation.timestampUs -
            Math.floor(durationUs / 2),

          asset.durationUs - durationUs
        )
      );

      const sourceOutUs =
        sourceInUs + durationUs;

      totalDurationUs += durationUs;

      if (totalDurationUs > 30_000_000) {
        throw new Error(
          "Proposed timeline exceeds 30 seconds"
        );
      }

      return {
        type: "insert" as const,

        index,

        clip: {
          id: crypto.randomUUID(),

          assetId: asset.id,

          sourceInUs,

          sourceOutUs,

          effects: planned.effects,

          audioGain: planned.audioGain,
        },
      };
    }
  );

  const command = CommandBatchSchema.parse({
    commandId: crypto.randomUUID(),

    baseRevision: project.revision,

    source: "ai",

    operations,
  });

  // Dry run the complete command batch.
  // The original project remains unchanged.
  const proposed = applyCommand(
    project,
    command
  );

  validateProject(proposed);

  return command;
}