import { CommandBatchSchema } from "../../contracts/commands";
import { ProjectSchema } from "../../contracts/project";

import type { Project } from "../../contracts/project";
import type { TimelineClip } from "../../contracts/timeline";

import { validateProject } from "./validate";

export function applyCommand(
  project: Project,
  input: unknown
): Project {
  const command = CommandBatchSchema.parse(input);

  validateProject(project);

  if (command.baseRevision !== project.revision) {
    throw new Error("Stale project revision");
  }

  // Original project must never be mutated.
  const next = structuredClone(project);
  const clips = next.timeline.clips;

  function findClip(id: string): TimelineClip {
    const clip = clips.find((item) => item.id === id);

    if (!clip) {
      throw new Error(`Clip not found: ${id}`);
    }

    return clip;
  }

  for (const operation of command.operations) {
    switch (operation.type) {
      case "trim": {
        const clip = findClip(operation.clipId);

        clip.sourceInUs = operation.sourceInUs;
        clip.sourceOutUs = operation.sourceOutUs;
        break;
      }

      case "insert": {
        if (operation.index > clips.length) {
          throw new Error("Invalid insertion index");
        }

        const asset = next.assets.find(
          (item) => item.id === operation.clip.assetId
        );

        if (!asset || asset.status !== "ready") {
          throw new Error("Asset unavailable for insertion");
        }

        clips.splice(operation.index, 0, {
          ...operation.clip,
          timelineStartUs: 0,
        });

        break;
      }

      case "remove": {
        const index = clips.findIndex(
          (clip) => clip.id === operation.clipId
        );

        if (index === -1) {
          throw new Error("Clip not found");
        }

        clips.splice(index, 1);
        break;
      }

      case "move": {
        const clip = findClip(operation.clipId);
        const index = clips.indexOf(clip);

        if (operation.toIndex >= clips.length) {
          throw new Error("Invalid move index");
        }

        clips.splice(index, 1);
        clips.splice(operation.toIndex, 0, clip);
        break;
      }

      case "setEffect": {
        const clip = findClip(operation.clipId);

        clip.effects[operation.effect] = operation.value;
        break;
      }

      case "setAudioGain": {
        const clip = findClip(operation.clipId);

        clip.audioGain = operation.value;
        break;
      }
    }
  }

  // Recalculate timeline positions (ripple editing).
  let positionUs = 0;

  for (const clip of clips) {
    clip.timelineStartUs = positionUs;

    positionUs += clip.sourceOutUs - clip.sourceInUs;
  }

  next.timeline.durationUs = positionUs;
  next.revision += 1;

  // Reject the entire batch if the final state is invalid.
  const validated = ProjectSchema.parse(next);

  validateProject(validated);

  return validated;
}