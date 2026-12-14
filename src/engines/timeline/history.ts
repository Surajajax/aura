import { CommandBatchSchema } from "../../contracts/commands";
import type { Project } from "../../contracts/project";
import type { Timeline } from "../../contracts/timeline";

import { applyCommand } from "./reducer";
import { validateProject } from "./validate";

const MAX_HISTORY = 50;

export interface EditorHistory {
  project: Project;
  past: Timeline[];
  future: Timeline[];
}

export function createHistory(
  project: Project
): EditorHistory {
  validateProject(project);

  return {
    project: structuredClone(project),
    past: [],
    future: [],
  };
}

export function previewCommand(
  history: EditorHistory,
  input: unknown
) {
  const command = CommandBatchSchema.parse(input);

  return {
    command,
    proposedProject: applyCommand(
      history.project,
      command
    ),
  };
}

export function commitCommand(
  history: EditorHistory,
  input: unknown
): EditorHistory {
  const nextProject = applyCommand(
    history.project,
    input
  );

  return {
    project: nextProject,
    past: [
      ...history.past,
      structuredClone(history.project.timeline),
    ].slice(-MAX_HISTORY),
    future: [],
  };
}

function restoreTimeline(
  project: Project,
  timeline: Timeline
): Project {
  const next: Project = {
    ...project,
    timeline: structuredClone(timeline),
    revision: project.revision + 1,
  };

  validateProject(next);

  return next;
}

export function undo(
  history: EditorHistory
): EditorHistory {
  if (history.past.length === 0) {
    return history;
  }

  const previous =
    history.past[history.past.length - 1];

  return {
    project: restoreTimeline(
      history.project,
      previous
    ),
    past: history.past.slice(0, -1),
    future: [
      ...history.future,
      structuredClone(history.project.timeline),
    ],
  };
}

export function redo(
  history: EditorHistory
): EditorHistory {
  if (history.future.length === 0) {
    return history;
  }

  const next =
    history.future[history.future.length - 1];

  return {
    project: restoreTimeline(
      history.project,
      next
    ),
    past: [
      ...history.past,
      structuredClone(history.project.timeline),
    ].slice(-MAX_HISTORY),
    future: history.future.slice(0, -1),
  };
}

export function canUndo(
  history: EditorHistory
): boolean {
  return history.past.length > 0;
}

export function canRedo(
  history: EditorHistory
): boolean {
  return history.future.length > 0;
}