import type { Project } from "../../contracts/project";

export interface TimelineDrag {
  projectId: string;
  revision: number;
  clipId: string;
}

export interface ClipBounds {
  left: number;
  right: number;
}

// Insertion slots are measured before removing the dragged clip.
export function resolveTimelineDrop(
  project: Project,
  drag: TimelineDrag,
  insertionIndex: number
): number | null {
  const clips = project.timeline.clips;
  if (
    drag.projectId !== project.id ||
    drag.revision !== project.revision ||
    !Number.isInteger(insertionIndex) ||
    insertionIndex < 0 || insertionIndex > clips.length
  ) return null;

  const fromIndex = clips.findIndex((clip) => clip.id === drag.clipId);
  if (fromIndex === -1) return null;

  const toIndex = insertionIndex > fromIndex ? insertionIndex - 1 : insertionIndex;
  return toIndex === fromIndex ? null : toIndex;
}

export function timelineInsertionIndex(
  clientX: number,
  bounds: readonly ClipBounds[]
): number | null {
  if (
    !Number.isFinite(clientX) || !bounds.length ||
    bounds.some(({ left, right }) => !Number.isFinite(left) || !Number.isFinite(right) || right <= left) ||
    clientX < bounds[0].left || clientX > bounds[bounds.length - 1].right
  ) return null;

  const index = bounds.findIndex(({ left, right }) => clientX < (left + right) / 2);
  return index === -1 ? bounds.length : index;
}
