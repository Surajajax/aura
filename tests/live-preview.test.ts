import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TimelineClip } from "../src/contracts/timeline";
import { LivePreview } from "../src/engines/render/live-preview";
import { createGPUPreviewRenderer } from "../src/engines/render/webgpu-preview";

vi.mock("../src/engines/render/webgpu-preview", () => ({ createGPUPreviewRenderer: vi.fn() }));
const createRenderer = vi.mocked(createGPUPreviewRenderer);
const clip: TimelineClip = {
  id: "a", assetId: "asset", sourceInUs: 0, sourceOutUs: 1_000_000, timelineStartUs: 0,
  effects: { brightness: 0.2, contrast: 1.3, saturation: 0.7 }, audioGain: 0.5,
};

function fixture() {
  const video = Object.assign(new EventTarget(), {
    paused: true, ended: false, currentTime: 0.25, volume: 0.5, muted: false, src: "blob:local",
    play: vi.fn(), pause: vi.fn(), load: vi.fn(),
    requestVideoFrameCallback: vi.fn<(callback: VideoFrameRequestCallback) => number>(() => 7),
    cancelVideoFrameCallback: vi.fn(),
  });
  const canvas = { hidden: false };
  const renderer = { render: vi.fn(() => true), dispose: vi.fn() };
  createRenderer.mockResolvedValue(renderer);
  const getClip = vi.fn<() => TimelineClip | null>(() => clip);
  const status = vi.fn();
  const preview = new LivePreview(video as unknown as HTMLVideoElement,
    canvas as HTMLCanvasElement, getClip, status);
  return { preview, video, canvas, renderer, getClip, status };
}

beforeEach(() => { createRenderer.mockReset(); });
afterEach(() => vi.unstubAllGlobals());

describe("live preview lifecycle and fallback", () => {
  it("renders current clip effects and switches at a cut without touching transport or audio", async () => {
    const f = fixture();
    await f.preview.ready;
    expect(f.status).toHaveBeenLastCalledWith("webgpu");
    expect(f.canvas.hidden).toBe(false);
    expect(f.renderer.render).toHaveBeenLastCalledWith(f.video, clip.effects);

    f.getClip.mockReturnValue(null); // Loading the next clip.
    f.preview.refresh();
    expect(f.canvas.hidden).toBe(true);
    const next = { ...clip, id: "b", effects: { brightness: -0.3, contrast: 1, saturation: 0 } };
    f.getClip.mockReturnValue(next);
    f.preview.refresh();
    expect(f.canvas.hidden).toBe(false);
    expect(f.renderer.render).toHaveBeenLastCalledWith(f.video, next.effects);
    f.preview.dispose();
    expect(f.video.play).not.toHaveBeenCalled();
    expect(f.video.pause).not.toHaveBeenCalled();
    expect(f.video.load).not.toHaveBeenCalled();
    expect(f.video).toMatchObject({ currentTime: 0.25, volume: 0.5, muted: false, src: "blob:local" });
  });

  it("redraws paused seeks and hides stale frames as soon as seeking begins", async () => {
    const f = fixture();
    await f.preview.ready;
    f.video.dispatchEvent(new Event("seeking"));
    expect(f.canvas.hidden).toBe(true);
    f.video.dispatchEvent(new Event("seeked"));
    expect(f.canvas.hidden).toBe(false);
    expect(f.renderer.render).toHaveBeenCalledTimes(2);
    f.video.dispatchEvent(new Event("emptied"));
    expect(f.canvas.hidden).toBe(true);
    f.preview.dispose();
  });

  it("draws on video frame callbacks and cancels the callback on cleanup", async () => {
    const f = fixture();
    await f.preview.ready;
    f.video.requestVideoFrameCallback.mock.calls[0][0](0, {} as VideoFrameCallbackMetadata);
    expect(f.renderer.render).toHaveBeenCalledTimes(2);
    expect(f.video.requestVideoFrameCallback).toHaveBeenCalledTimes(2);
    f.preview.dispose();
    f.preview.dispose();
    expect(f.video.cancelVideoFrameCallback).toHaveBeenCalledWith(7);
    expect(f.renderer.dispose).toHaveBeenCalledTimes(1);
    f.video.dispatchEvent(new Event("seeked"));
    expect(f.renderer.render).toHaveBeenCalledTimes(2);
  });

  it("uses animation frames when video frame callbacks are unavailable", async () => {
    vi.stubGlobal("requestAnimationFrame", vi.fn(() => 8));
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    const f = fixture();
    Object.defineProperty(f.video, "requestVideoFrameCallback", { value: undefined });
    await f.preview.ready;
    expect(requestAnimationFrame).not.toHaveBeenCalled(); // Paused frames render only on events.
    f.video.paused = false;
    f.video.dispatchEvent(new Event("play"));
    expect(requestAnimationFrame).toHaveBeenCalledTimes(1);
    f.preview.dispose();
    expect(cancelAnimationFrame).toHaveBeenCalledWith(8);
  });

  it("falls back to native video if GPU setup fails", async () => {
    const f = fixture();
    f.preview.dispose();
    await f.preview.ready;
    createRenderer.mockImplementation(async () => { throw new Error("WebGPU unavailable"); });
    const preview = new LivePreview(f.video as unknown as HTMLVideoElement,
      f.canvas as HTMLCanvasElement, f.getClip, f.status);
    await preview.ready;
    expect(f.status).toHaveBeenLastCalledWith("fallback");
    expect(f.canvas.hidden).toBe(true);
    expect(f.video.pause).not.toHaveBeenCalled();
    expect(f.video.load).not.toHaveBeenCalled();
    expect(f.video.requestVideoFrameCallback).not.toHaveBeenCalled();
    preview.dispose();
  });

  it.each(["render", "device"])("falls back after a runtime %s failure", async (failure) => {
    const f = fixture();
    await f.preview.ready;
    if (failure === "render") {
      f.renderer.render.mockImplementation(() => { throw new Error("GPU failed"); });
      f.preview.refresh();
    } else createRenderer.mock.calls[0][2]();
    expect(f.canvas.hidden).toBe(true);
    expect(f.status.mock.calls.map(([mode]) => mode)).toEqual(["webgpu", "fallback"]);
    expect(f.renderer.dispose).toHaveBeenCalledTimes(1);
    expect(f.video.cancelVideoFrameCallback).toHaveBeenCalledWith(7);
    expect(f.video.pause).not.toHaveBeenCalled();
    f.preview.dispose();
  });

  it("keeps native video visible until a decoded frame is available", async () => {
    const f = fixture();
    f.renderer.render.mockReturnValue(false);
    await f.preview.ready;
    expect(f.canvas.hidden).toBe(true);
    f.renderer.render.mockReturnValue(true);
    f.video.dispatchEvent(new Event("loadeddata"));
    expect(f.canvas.hidden).toBe(false);
    f.preview.dispose();
  });

  it("disposes late initialization results without publishing after unmount", async () => {
    const f = fixture();
    f.preview.dispose();
    await f.preview.ready;
    expect(createRenderer.mock.calls[0][1].aborted).toBe(true);
    expect(f.renderer.dispose).toHaveBeenCalledTimes(1);
    expect(f.status).not.toHaveBeenCalled();
    expect(f.canvas.hidden).toBe(true);
    expect(f.video.requestVideoFrameCallback).not.toHaveBeenCalled();
  });
});
