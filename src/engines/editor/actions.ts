import { CommandBatchSchema } from "../../contracts/commands";
import type { Effects } from "../../contracts/timeline";
import {
  commitCommand,
  type EditorHistory,
} from "../timeline/history";

type Operation = ReturnType<
  typeof CommandBatchSchema.parse
>["operations"][number];

export interface ClipSettings {
  sourceInUs: number;
  sourceOutUs: number;
  effects: Effects;
  audioGain: number;
}

function applyOperations(
  history: EditorHistory,
  operations: Operation[]
): EditorHistory {
  const command = CommandBatchSchema.parse({
    commandId: crypto.randomUUID(),
    baseRevision: history.project.revision,
    source: "user",
    operations,
  });

  return commitCommand(history, command);
}

export function trimClip(
  history: EditorHistory,
  clipId: string,
  sourceInUs: number,
  sourceOutUs: number
): EditorHistory {
  return applyOperations(history, [
    {
      type: "trim",
      clipId,
      sourceInUs,
      sourceOutUs,
    },
  ]);
}

export function removeClip(
  history: EditorHistory,
  clipId: string
): EditorHistory {
  return applyOperations(history, [
    {
      type: "remove",
      clipId,
    },
  ]);
}

export function moveClip(
  history: EditorHistory,
  clipId: string,
  toIndex: number
): EditorHistory {
  const fromIndex = history.project.timeline.clips.findIndex((clip) => clip.id === clipId);
  if (fromIndex !== -1 && fromIndex === toIndex) return history;

  return applyOperations(history, [
    {
      type: "move",
      clipId,
      toIndex,
    },
  ]);
}

function effectOperations(
  clipId: string,
  effects: Effects
): Operation[] {
  return [
    {
      type: "setEffect",
      clipId,
      effect: "brightness",
      value: effects.brightness,
    },
    {
      type: "setEffect",
      clipId,
      effect: "contrast",
      value: effects.contrast,
    },
    {
      type: "setEffect",
      clipId,
      effect: "saturation",
      value: effects.saturation,
    },
  ];
}

export function updateClipEffects(
  history: EditorHistory,
  clipId: string,
  effects: Effects
): EditorHistory {
  return applyOperations(
    history,
    effectOperations(clipId, effects)
  );
}

export function updateAudioGain(
  history: EditorHistory,
  clipId: string,
  value: number
): EditorHistory {
  return applyOperations(history, [
    {
      type: "setAudioGain",
      clipId,
      value,
    },
  ]);
}

export function updateClip(
  history: EditorHistory,
  clipId: string,
  settings: ClipSettings
): EditorHistory {
  return applyOperations(history, [
    {
      type: "trim",
      clipId,
      sourceInUs: settings.sourceInUs,
      sourceOutUs: settings.sourceOutUs,
    },

    ...effectOperations(
      clipId,
      settings.effects
    ),

    {
      type: "setAudioGain",
      clipId,
      value: settings.audioGain,
    },
  ]);
}
