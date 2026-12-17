import { afterEach, describe, expect, it, vi } from "vitest";
import { TimelinePlayback } from "../src/engines/playback/timeline-playback";
import type { TimelineClip } from "../src/contracts/timeline";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function fixture() {
  vi.stubGlobal("document", new EventTarget());
  vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:test");
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
  const video = Object.assign(new EventTarget(), {
    currentTime: 0, duration: 10, readyState: 2, seeking: false, error: null,
    volume: 1, src: "", pause: vi.fn(), load: vi.fn(), removeAttribute: vi.fn(),
  });
  const clips: TimelineClip[] = [
    { id: "a", assetId: "asset", sourceInUs: 1_000_000, sourceOutUs: 2_000_000,
      timelineStartUs: 0, audioGain: 0.5, effects: { brightness: 0.2, contrast: 1.3, saturation: 0.7 } },
    { id: "b", assetId: "asset", sourceInUs: 5_000_000, sourceOutUs: 7_000_000,
      timelineStartUs: 1_000_000, audioGain: 0.8, effects: { brightness: 0, contrast: 1, saturation: 0 } },
  ];
  const files = new Map([["asset", new File(["synthetic"], "test.mp4")]]);
  const engine = new TimelinePlayback(video as unknown as HTMLVideoElement, clips, files, vi.fn());
  return { engine, video, clips, files };
}

describe("playback clip selection for colour preview", () => {
  it("returns the seek target's current effects and preserves audio gain", () => {
    const f = fixture();
    expect(f.engine.getPreviewClip()).toBeNull();
    f.engine.seek(0);
    expect(f.engine.getPreviewClip()).toBe(f.clips[0]);
    expect(f.video.volume).toBe(0.5);
    f.engine.seek(1_000_000);
    expect(f.engine.getPreviewClip()).toBe(f.clips[1]);
    expect(f.video.currentTime).toBe(5);
    expect(f.video.volume).toBe(0.8);
    f.engine.seek(3_000_000);
    expect(f.engine.getPreviewClip()).toBe(f.clips[1]);
    f.engine.dispose();
    expect(f.engine.getPreviewClip()).toBeNull();
  });

  it("does not expose a previous clip while a seek is pending or cancelled", () => {
    const f = fixture();
    f.engine.seek(0);
    f.video.seeking = true;
    f.engine.seek(1_000_000);
    expect(f.engine.getPreviewClip()).toBeNull();
    f.engine.pause();
    expect(f.engine.getPreviewClip()).toBeNull();
    f.engine.dispose();
  });

  it("uses updated effects when a revision rebuilds playback", () => {
    const f = fixture();
    f.engine.seek(0);
    f.engine.dispose();
    const changed = { ...f.clips[0], effects: { brightness: -0.5, contrast: 2, saturation: 0 } };
    const engine = new TimelinePlayback(f.video as unknown as HTMLVideoElement,
      [changed, f.clips[1]], f.files, vi.fn());
    engine.seek(0);
    expect(engine.getPreviewClip()?.effects).toEqual(changed.effects);
    expect(f.clips[0].effects.brightness).toBe(0.2);
    engine.dispose();
  });
});
