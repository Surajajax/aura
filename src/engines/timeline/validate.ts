import { ProjectSchema } from "../../contracts/project";
import type { Project } from "../../contracts/project";
import { MAX_OUTPUT_DURATION_US } from "../../contracts/timeline";

export function validateProject(project: Project): void {
  ProjectSchema.parse(project);

  const assets = new Map(
    project.assets.map((asset) => [asset.id, asset])
  );

  if (assets.size !== project.assets.length) {
    throw new Error("Duplicate asset IDs");
  }

  const clipIds = new Set<string>();

  let expectedStartUs = 0;

  for (const clip of project.timeline.clips) {
    const asset = assets.get(clip.assetId);

    if (!asset) {
      throw new Error(`Missing asset: ${clip.assetId}`);
    }

    if (clipIds.has(clip.id)) {
      throw new Error(`Duplicate clip: ${clip.id}`);
    }

    clipIds.add(clip.id);

    if (clip.sourceOutUs <= clip.sourceInUs) {
      throw new Error("Invalid clip duration");
    }

    if (clip.sourceOutUs > asset.durationUs) {
      throw new Error("Clip exceeds source duration");
    }

    if (clip.timelineStartUs !== expectedStartUs) {
      throw new Error("Timeline gap or overlap detected");
    }

    expectedStartUs +=
      clip.sourceOutUs - clip.sourceInUs;

    if (expectedStartUs > MAX_OUTPUT_DURATION_US) {
      throw new Error("Maximum output duration exceeded");
    }
  }

  if (project.timeline.durationUs !== expectedStartUs) {
    throw new Error("Incorrect timeline duration");
  }
}