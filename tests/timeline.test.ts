
import {
  createHistory,
  previewCommand,
  commitCommand,
  undo,
  redo,
  canUndo,
  canRedo,
} from "../src/engines/timeline/history";

import { describe, expect, it } from "vitest";

import { applyCommand } from "../src/engines/timeline/reducer";
import { DEFAULT_EFFECTS } from "../src/contracts/timeline";

import type { Project } from "../src/contracts/project";

function createProject(): Project {
  return {
    id: "project_01",
    name: "AURA Test",
    schemaVersion: 1,
    revision: 0,

    assets: [
      {
        id: "asset_01",
        name: "video.mp4",
        mimeType: "video/mp4",
        sizeBytes: 1000000,
        durationUs: 10000000,
        width: 1920,
        height: 1080,
        hasAudio: true,
        fingerprint: null,
        status: "ready",
      },
    ],

    referenceAssetId: null,
    styleProfile: null,

    timeline: {
      fps: 30,
      durationUs: 5000000,

      clips: [
        {
          id: "clip_01",
          assetId: "asset_01",
          sourceInUs: 0,
          sourceOutUs: 5000000,
          timelineStartUs: 0,
          effects: { ...DEFAULT_EFFECTS },
          audioGain: 1,
        },
      ],
    },
  };
}

describe("Timeline Engine", () => {
  it("trims a clip without mutating the original", () => {
    const project = createProject();

    const result = applyCommand(project, {
      commandId: "cmd_01",
      baseRevision: 0,
      source: "ai",
      operations: [
        {
          type: "trim",
          clipId: "clip_01",
          sourceInUs: 0,
          sourceOutUs: 3000000,
        },
      ],
    });

    expect(result.timeline.durationUs).toBe(3000000);
    expect(result.revision).toBe(1);

    expect(project.timeline.durationUs).toBe(5000000);
    expect(project.revision).toBe(0);
  });

  it("rejects stale commands", () => {
    expect(() =>
      applyCommand(createProject(), {
        commandId: "cmd_02",
        baseRevision: 5,
        source: "ai",
        operations: [
          {
            type: "remove",
            clipId: "clip_01",
          },
        ],
      })
    ).toThrow("Stale project revision");
  });

  it("rejects trimming beyond source duration", () => {
    expect(() =>
      applyCommand(createProject(), {
        commandId: "cmd_03",
        baseRevision: 0,
        source: "ai",
        operations: [
          {
            type: "trim",
            clipId: "clip_01",
            sourceInUs: 0,
            sourceOutUs: 20000000,
          },
        ],
      })
    ).toThrow();
  });

  it("rejects an invalid batch without mutation", () => {
    const project = createProject();
    const original = structuredClone(project);

    expect(() =>
      applyCommand(project, {
        commandId: "cmd_04",
        baseRevision: 0,
        source: "ai",
        operations: [
          {
            type: "setEffect",
            clipId: "clip_01",
            effect: "contrast",
            value: 1.5,
          },
          {
            type: "remove",
            clipId: "nonexistent_clip",
          },
        ],
      })
    ).toThrow();

    expect(project).toEqual(original);
  });
});
describe("Timeline History", () => {
  function trimCommand(
    revision: number,
    durationUs = 3_000_000
  ) {
    return {
      commandId: `cmd_${revision}`,
      baseRevision: revision,
      source: "ai",
      operations: [
        {
          type: "trim",
          clipId: "clip_01",
          sourceInUs: 0,
          sourceOutUs: durationUs,
        },
      ],
    };
  }

  it("previews an edit without committing it", () => {
    const history = createHistory(createProject());

    const preview = previewCommand(
      history,
      trimCommand(0)
    );

    expect(
      preview.proposedProject.timeline.durationUs
    ).toBe(3_000_000);

    expect(
      history.project.timeline.durationUs
    ).toBe(5_000_000);

    expect(history.past).toHaveLength(0);
  });

  it("commits an edit and records history", () => {
    const history = createHistory(createProject());

    const result = commitCommand(
      history,
      trimCommand(0)
    );

    expect(result.project.revision).toBe(1);
    expect(result.past).toHaveLength(1);
    expect(canUndo(result)).toBe(true);
  });

  it("undoes an editing command", () => {
    const history = commitCommand(
      createHistory(createProject()),
      trimCommand(0)
    );

    const result = undo(history);

    expect(
      result.project.timeline.durationUs
    ).toBe(5_000_000);

    expect(result.project.revision).toBe(2);
    expect(canRedo(result)).toBe(true);
  });

  it("redoes an editing command", () => {
    const history = commitCommand(
      createHistory(createProject()),
      trimCommand(0)
    );

    const result = redo(undo(history));

    expect(
      result.project.timeline.durationUs
    ).toBe(3_000_000);

    expect(result.project.revision).toBe(3);
  });

  it("clears redo history after a new edit", () => {
    const history = commitCommand(
      createHistory(createProject()),
      trimCommand(0)
    );

    const restored = undo(history);

    const result = commitCommand(
      restored,
      trimCommand(2, 4_000_000)
    );

    expect(canRedo(result)).toBe(false);
    expect(result.future).toHaveLength(0);
  });

  it("rejects a stale AI preview at commit time", () => {
    const history = createHistory(createProject());

    const preview = previewCommand(
      history,
      trimCommand(0)
    );

    const updated = commitCommand(
      history,
      trimCommand(0, 4_000_000)
    );

    expect(() =>
      commitCommand(updated, preview.command)
    ).toThrow("Stale project revision");
  });
});