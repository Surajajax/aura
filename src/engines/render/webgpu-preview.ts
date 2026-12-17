import { EffectsSchema, type Effects } from "../../contracts/timeline";
import { COLOR_SHADER } from "./shader";

export function previewEffectParameters(input: unknown): Float32Array<ArrayBuffer> {
  const effects = EffectsSchema.parse(input);
  return new Float32Array([effects.brightness, effects.contrast, effects.saturation, 0]);
}

export interface GPUPreviewRenderer {
  render: (video: HTMLVideoElement, effects: Effects) => boolean;
  dispose: () => void;
}

// The export renderer stays independent. Only its colour shader is shared.
export async function createGPUPreviewRenderer(
  canvas: HTMLCanvasElement,
  signal: AbortSignal,
  onFailure: () => void
): Promise<GPUPreviewRenderer> {
  signal.throwIfAborted();
  if (!navigator.gpu) throw new Error("WebGPU unavailable");
  const adapter = await navigator.gpu.requestAdapter();
  signal.throwIfAborted();
  if (!adapter) throw new Error("No compatible GPU adapter");
  const device = await adapter.requestDevice();
  let context: GPUCanvasContext | null = null;
  let uniforms: GPUBuffer | undefined;
  let disposed = false;

  function dispose() {
    if (disposed) return;
    disposed = true;
    signal.removeEventListener("abort", dispose);
    device.removeEventListener("uncapturederror", fail);
    uniforms?.destroy();
    context?.unconfigure();
    device.destroy();
  }

  function fail() {
    if (disposed) return;
    dispose();
    onFailure();
  }

  try {
    signal.addEventListener("abort", dispose, { once: true });
    signal.throwIfAborted();
    device.addEventListener("uncapturederror", fail);
    void device.lost.then(fail);

    context = canvas.getContext("webgpu");
    if (!context) throw new Error("WebGPU canvas unavailable");
    const format = navigator.gpu.getPreferredCanvasFormat();
    context.configure({ device, format, alphaMode: "opaque" });
    const shader = device.createShaderModule({ code: COLOR_SHADER });
    const pipeline = await device.createRenderPipelineAsync({
      layout: "auto",
      vertex: { module: shader, entryPoint: "vertexMain" },
      fragment: { module: shader, entryPoint: "fragmentMain", targets: [{ format }] },
      primitive: { topology: "triangle-list" },
    });
    signal.throwIfAborted();
    if (disposed) throw new Error("GPU device unavailable");

    const sampler = device.createSampler({ minFilter: "linear", magFilter: "linear" });
    uniforms = device.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    const target = context;
    const parameters = uniforms;

    return {
      render(video, effects) {
        if (disposed) throw new Error("GPU preview disposed");
        const values = previewEffectParameters(effects);
        if (video.readyState < 2 || video.seeking || !video.videoWidth || !video.videoHeight) return false;

        // Bound preview work and preserve source aspect ratio, including portrait footage.
        const limit = device.limits.maxTextureDimension2D;
        const scale = Math.min(1, 1280 / video.videoWidth, 720 / video.videoHeight,
          limit / video.videoWidth, limit / video.videoHeight);
        const width = Math.max(1, Math.round(video.videoWidth * scale));
        const height = Math.max(1, Math.round(video.videoHeight * scale));
        if (canvas.width !== width) canvas.width = width;
        if (canvas.height !== height) canvas.height = height;

        device.queue.writeBuffer(parameters, 0, values);
        // Import and submit synchronously: a video's external texture expires
        // at the end of the current task. No frame readback or network transfer.
        const texture = device.importExternalTexture({ source: video, colorSpace: "srgb" });
        const bindGroup = device.createBindGroup({
          layout: pipeline.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: texture },
            { binding: 1, resource: sampler },
            { binding: 2, resource: { buffer: parameters } },
          ],
        });
        const encoder = device.createCommandEncoder();
        const pass = encoder.beginRenderPass({
          colorAttachments: [{
            view: target.getCurrentTexture().createView(),
            clearValue: { r: 0, g: 0, b: 0, a: 1 }, loadOp: "clear", storeOp: "store",
          }],
        });
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, bindGroup);
        pass.draw(3);
        pass.end();
        device.queue.submit([encoder.finish()]);
        return true;
      },
      dispose,
    };
  } catch (error) {
    dispose();
    throw error;
  }
}
