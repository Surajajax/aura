import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Project } from "../src/contracts/project";
import { moveClip } from "../src/engines/editor/actions";
import { createHistory, undo, redo } from "../src/engines/timeline/history";
import { buildSegments, locatePosition } from "../src/engines/playback/timeline-playback";
import Timeline from "../src/components/editor/timeline";
import {
  resolveTimelineDrop, timelineInsertionIndex, type TimelineDrag,
} from "../src/components/editor/timeline-reorder";

function project(): Project {
  return {
    id: "project", name: "Reorder test", schemaVersion: 1, revision: 4,
    referenceAssetId: null, styleProfile: null,
    assets: [{
      id: "asset", name: "source.mp4", mimeType: "video/mp4", sizeBytes: 1000,
      durationUs: 20_000_000, width: 1920, height: 1080, hasAudio: true,
      fingerprint: null, status: "ready",
    }],
    timeline: {
      fps: 30, durationUs: 6_000_000,
      clips: [
        { id: "a", sourceInUs: 1_000_000, sourceOutUs: 2_000_000, timelineStartUs: 0 },
        { id: "b", sourceInUs: 4_000_000, sourceOutUs: 6_000_000, timelineStartUs: 1_000_000 },
        { id: "c", sourceInUs: 8_000_000, sourceOutUs: 11_000_000, timelineStartUs: 3_000_000 },
      ].map((clip, index) => ({
        ...clip, assetId: "asset", audioGain: index * 0.75,
        effects: { brightness: index * 0.1, contrast: 1.2, saturation: 0.8 },
      })),
    },
  };
}

function drag(clipId = "a"): TimelineDrag {
  return { projectId: "project", revision: 4, clipId };
}

describe("timeline insertion targets", () => {
  it.each([
    [100, 0], [149, 0], [150, 1], [220, 1], [300, 2], [500, 2], [550, 3], [700, 3],
  ])("uses clip midpoints at x=%i (including unequal widths)", (x, expected) => {
    expect(timelineInsertionIndex(x, [
      { left: 100, right: 200 }, { left: 200, right: 400 }, { left: 400, right: 700 },
    ])).toBe(expected);
  });

  it("handles a horizontally scrolled track", () => {
    expect(timelineInsertionIndex(50, [
      { left: -200, right: 0 }, { left: 0, right: 100 }, { left: 100, right: 300 },
    ])).toBe(2);
  });

  it.each([99, 701, NaN, Infinity])("rejects invalid or outside x=%s", (x) => {
    expect(timelineInsertionIndex(x, [{ left: 100, right: 700 }])).toBeNull();
  });

  it("rejects empty or unmeasurable tracks", () => {
    expect(timelineInsertionIndex(0, [])).toBeNull();
    expect(timelineInsertionIndex(0, [{ left: 0, right: 0 }])).toBeNull();
  });
});

describe("timeline drop validation", () => {
  it.each([
    ["a", 2, 1], ["a", 3, 2], ["b", 0, 0], ["b", 3, 2], ["c", 0, 0], ["c", 1, 1],
  ])("maps %s dropped in slot %i to final index %i", (id, slot, expected) => {
    expect(resolveTimelineDrop(project(), drag(id), slot)).toBe(expected);
  });

  it.each([
    ["a", 0], ["a", 1], ["b", 1], ["b", 2], ["c", 2], ["c", 3],
  ])("rejects unchanged position for %s in slot %i", (id, slot) => {
    expect(resolveTimelineDrop(project(), drag(id), slot)).toBeNull();
  });

  it.each([-1, 4, 0.5, NaN, Infinity])("rejects invalid insertion slot %s", (slot) => {
    expect(resolveTimelineDrop(project(), drag(), slot)).toBeNull();
  });

  it("rejects missing clips, stale revisions and foreign projects", () => {
    expect(resolveTimelineDrop(project(), drag("missing"), 3)).toBeNull();
    expect(resolveTimelineDrop(project(), { ...drag(), revision: 3 }, 3)).toBeNull();
    expect(resolveTimelineDrop(project(), { ...drag(), projectId: "other" }, 3)).toBeNull();
  });

  it("rejects empty and single-clip reorders", () => {
    const empty = project();
    empty.timeline.clips = [];
    expect(resolveTimelineDrop(empty, drag(), 0)).toBeNull();
    empty.timeline.clips = project().timeline.clips.slice(0, 1);
    expect(resolveTimelineDrop(empty, drag(), 0)).toBeNull();
    expect(resolveTimelineDrop(empty, drag(), 1)).toBeNull();
  });
});

describe("atomic moveClip commands", () => {
  it.each([
    ["a", 3, ["b", "c", "a"]], ["c", 0, ["c", "a", "b"]],
    ["a", 2, ["b", "a", "c"]], ["c", 1, ["a", "c", "b"]],
  ])("moves %s into slot %i in a single history entry", (id, slot, expected) => {
    const original = project();
    const history = createHistory(original);
    const index = resolveTimelineDrop(history.project, drag(id), slot);
    expect(index).not.toBeNull();
    const result = moveClip(history, id, index!);
    expect(result.project.timeline.clips.map((clip) => clip.id)).toEqual(expected);
    expect(result.project.revision).toBe(5);
    expect(result.past).toHaveLength(1);
    expect(result.future).toEqual([]);
    expect(history.project).toEqual(original);
    expect(result.project.timeline.durationUs).toBe(original.timeline.durationUs);
    let start = 0;
    for (const clip of result.project.timeline.clips) {
      expect(clip).toEqual({
        ...original.timeline.clips.find((item) => item.id === clip.id), timelineStartUs: start,
      });
      start += clip.sourceOutUs - clip.sourceInUs;
    }
  });

  it("undoes and redoes the entire reorder with monotonically increasing revisions", () => {
    const history = createHistory(project());
    const moved = moveClip(history, "a", 2);
    const undone = undo(moved);
    const redone = redo(undone);
    expect(undone.project.timeline).toEqual(history.project.timeline);
    expect(redone.project.timeline).toEqual(moved.project.timeline);
    expect([moved.project.revision, undone.project.revision, redone.project.revision]).toEqual([5, 6, 7]);
    expect(resolveTimelineDrop(undone.project, drag(), 3)).toBeNull();
  });

  it("does not create a command or discard redo for an unchanged index", () => {
    const history = undo(moveClip(createHistory(project()), "a", 2));
    expect(moveClip(history, "a", 0)).toBe(history);
    expect(history.future).toHaveLength(1);
  });

  it.each([-1, 3, 0.5, NaN, Infinity])("rejects invalid final index %s atomically", (index) => {
    const history = createHistory(project());
    const before = structuredClone(history);
    expect(() => moveClip(history, "a", index)).toThrow();
    expect(history).toEqual(before);
  });

  it("rejects a missing clip atomically", () => {
    const history = createHistory(project());
    expect(() => moveClip(history, "missing", 0)).toThrow();
    expect(history.project).toEqual(project());
    expect(history.past).toEqual([]);
  });

  it("maps live playback to the committed order after move, undo and redo", () => {
    const history = createHistory(project());
    const moved = moveClip(history, "c", 0);
    for (const [state, firstId, sourceUs] of [
      [moved, "c", 8_000_000], [undo(moved), "a", 1_000_000], [redo(undo(moved)), "c", 8_000_000],
    ] as const) {
      const segments = buildSegments(state.project.timeline.clips);
      const position = locatePosition(segments, 0);
      expect(position?.segment.clip.id).toBe(firstId);
      expect(position?.sourceUs).toBe(sourceUs);
      expect(segments[segments.length - 1].endUs).toBe(6_000_000);
      expect(locatePosition(segments, segments[0].endUs)?.segment.clip.id)
        .toBe(state.project.timeline.clips[1].id);
    }
  });
});

describe("timeline presentation", () => {
  it.each([true, false])("shows source timestamps with reorder enabled=%s", (canReorder) => {
    const html = renderToStaticMarkup(createElement(Timeline, {
      project: project(), selectedId: "a", onSelect: () => {}, canReorder,
      onReorder: () => false,
    }));
    expect(html).toContain(`draggable="${canReorder}"`);
    expect(html).toContain("source 1.00s to 2.00s");
    expect(html).toContain("source 8.00s to 11.00s");
    expect(html).toContain("Source ");
    expect(html).toContain("min-width:866px");
  });
});
