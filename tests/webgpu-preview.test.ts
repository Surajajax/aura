import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_EFFECTS } from "../src/contracts/timeline";
import { COLOR_SHADER } from "../src/engines/render/shader";
import { createGPUPreviewRenderer, previewEffectParameters } from "../src/engines/render/webgpu-preview";

afterEach(() => vi.unstubAllGlobals());

function gpuFixture() {
  let lose!: () => void;
  const uniform = { destroy: vi.fn() };
  const context = {
    configure: vi.fn(), unconfigure: vi.fn(),
    getCurrentTexture: vi.fn(() => ({ createView: vi.fn(() => ({})) })),
  };
  const pipeline = { getBindGroupLayout: vi.fn(() => ({})) };
  const pass = { setPipeline: vi.fn(), setBindGroup: vi.fn(), draw: vi.fn(), end: vi.fn() };
  const device = Object.assign(new EventTarget(), {
    lost: new Promise<void>((resolve) => { lose = resolve; }),
    limits: { maxTextureDimension2D: 8192 },
    createShaderModule: vi.fn(() => ({})),
    createRenderPipelineAsync: vi.fn().mockResolvedValue(pipeline),
    createSampler: vi.fn(() => ({})), createBuffer: vi.fn(() => uniform),
    importExternalTexture: vi.fn(() => ({})), createBindGroup: vi.fn(() => ({})),
    createCommandEncoder: vi.fn(() => ({ beginRenderPass: () => pass, finish: () => ({}) })),
    queue: { writeBuffer: vi.fn(), submit: vi.fn() }, destroy: vi.fn(),
  });
  const adapter = { requestDevice: vi.fn().mockResolvedValue(device) };
  const gpu = { requestAdapter: vi.fn().mockResolvedValue(adapter), getPreferredCanvasFormat: () => "bgra8unorm" };
  vi.stubGlobal("navigator", { gpu });
  vi.stubGlobal("GPUBufferUsage", { UNIFORM: 64, COPY_DST: 8 });
  const canvas = { width: 300, height: 150, getContext: vi.fn(() => context) };
  const video = { readyState: 2, seeking: false, videoWidth: 1920, videoHeight: 1080 };
  const controller = new AbortController();
  const failure = vi.fn();
  return { device, context, canvas, video, controller, failure, gpu, adapter, uniform, pass, lose,
    create: () => createGPUPreviewRenderer(canvas as unknown as HTMLCanvasElement, controller.signal, failure),
  };
}

describe("preview effect validation", () => {
  it.each([
    [DEFAULT_EFFECTS, [0, 1, 1, 0]],
    [{ brightness: -1, contrast: 0, saturation: 0 }, [-1, 0, 0, 0]],
    [{ brightness: 1, contrast: 2, saturation: 2 }, [1, 2, 2, 0]],
  ])("packs validated effects into the shader's 16-byte layout", (effects, expected) => {
    const parameters = previewEffectParameters(effects);
    expect(parameters.byteLength).toBe(16);
    expect(Array.from(parameters)).toEqual(expected);
  });

  it.each([
    { brightness: -1.01 }, { brightness: 1.01 }, { brightness: NaN },
    { contrast: -0.01 }, { contrast: 2.01 }, { contrast: Infinity },
    { saturation: -0.01 }, { saturation: 2.01 }, { saturation: "1" },
    { saturation: undefined }, { unexpected: 1 },
  ])("rejects invalid effects %j", (override) => {
    expect(() => previewEffectParameters({ ...DEFAULT_EFFECTS, ...override })).toThrow();
  });
});

describe("WebGPU preview resources", () => {
  it("reuses the export shader and updates uniforms for every clip", async () => {
    const f = gpuFixture();
    const renderer = await f.create();
    const video = f.video as HTMLVideoElement;
    expect(renderer.render(video, DEFAULT_EFFECTS)).toBe(true);
    expect(renderer.render(video, { brightness: 0.5, contrast: 1.5, saturation: 0 })).toBe(true);
    expect(f.device.createShaderModule).toHaveBeenCalledWith({ code: COLOR_SHADER });
    expect(f.device.queue.writeBuffer.mock.calls.map((call) => Array.from(call[2]))).toEqual([
      [0, 1, 1, 0], [0.5, 1.5, 0, 0],
    ]);
    expect(f.device.importExternalTexture).toHaveBeenLastCalledWith({ source: video, colorSpace: "srgb" });
    expect(f.device.queue.submit).toHaveBeenCalledTimes(2);
    expect([f.canvas.width, f.canvas.height]).toEqual([1280, 720]);
    renderer.dispose();
    renderer.dispose();
    expect(f.uniform.destroy).toHaveBeenCalledTimes(1);
    expect(f.device.destroy).toHaveBeenCalledTimes(1);
    expect(f.context.unconfigure).toHaveBeenCalledTimes(1);
  });

  it("preserves portrait aspect ratio and skips unavailable or seeking frames", async () => {
    const f = gpuFixture();
    const renderer = await f.create();
    f.video.videoWidth = 1080;
    f.video.videoHeight = 1920;
    renderer.render(f.video as HTMLVideoElement, DEFAULT_EFFECTS);
    expect([f.canvas.width, f.canvas.height]).toEqual([405, 720]);
    f.video.seeking = true;
    expect(renderer.render(f.video as HTMLVideoElement, DEFAULT_EFFECTS)).toBe(false);
    f.video.seeking = false;
    f.video.readyState = 1;
    expect(renderer.render(f.video as HTMLVideoElement, DEFAULT_EFFECTS)).toBe(false);
    expect(f.device.queue.submit).toHaveBeenCalledTimes(1);
    renderer.dispose();
  });

  it("rejects invalid effects before submitting GPU work", async () => {
    const f = gpuFixture();
    const renderer = await f.create();
    expect(() => renderer.render(f.video as HTMLVideoElement, { ...DEFAULT_EFFECTS, contrast: NaN })).toThrow();
    expect(f.device.queue.submit).not.toHaveBeenCalled();
    renderer.dispose();
  });

  it.each(["api", "adapter", "device", "context", "pipeline"])("reports unavailable %s for native fallback", async (stage) => {
    const f = gpuFixture();
    if (stage === "api") vi.stubGlobal("navigator", {});
    if (stage === "adapter") f.gpu.requestAdapter.mockResolvedValue(null);
    if (stage === "device") f.adapter.requestDevice.mockRejectedValue(new Error("unavailable"));
    if (stage === "context") f.canvas.getContext.mockReturnValue(null!);
    if (stage === "pipeline") f.device.createRenderPipelineAsync.mockRejectedValue(new Error("invalid shader"));
    await expect(f.create()).rejects.toBeInstanceOf(Error);
    if (stage === "context" || stage === "pipeline") expect(f.device.destroy).toHaveBeenCalledTimes(1);
  });

  it.each(["lost", "validation"])("cleans up and reports GPU %s failures", async (reason) => {
    const f = gpuFixture();
    const renderer = await f.create();
    if (reason === "lost") { f.lose(); await Promise.resolve(); }
    else f.device.dispatchEvent(new Event("uncapturederror"));
    expect(f.failure).toHaveBeenCalledTimes(1);
    expect(f.device.destroy).toHaveBeenCalledTimes(1);
    expect(() => renderer.render(f.video as HTMLVideoElement, DEFAULT_EFFECTS)).toThrow();
    renderer.dispose();
    expect(f.failure).toHaveBeenCalledTimes(1);
  });

  it("releases a device that arrives after unmount", async () => {
    const f = gpuFixture();
    f.adapter.requestDevice.mockImplementation(async () => {
      f.controller.abort();
      return f.device;
    });
    await expect(f.create()).rejects.toMatchObject({ name: "AbortError" });
    expect(f.device.destroy).toHaveBeenCalledTimes(1);
    expect(f.canvas.getContext).not.toHaveBeenCalled();
    expect(f.failure).not.toHaveBeenCalled();
  });

  it("releases resources if initialization is aborted during pipeline creation", async () => {
    const f = gpuFixture();
    f.device.createRenderPipelineAsync.mockImplementation(async () => {
      f.controller.abort();
      return {};
    });
    await expect(f.create()).rejects.toMatchObject({ name: "AbortError" });
    expect(f.device.destroy).toHaveBeenCalledTimes(1);
    expect(f.context.unconfigure).toHaveBeenCalledTimes(1);
    expect(f.device.createBuffer).not.toHaveBeenCalled();
    expect(f.failure).not.toHaveBeenCalled();
  });
});
