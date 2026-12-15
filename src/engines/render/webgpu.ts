import type { VideoSample } from "mediabunny";
import type { Effects } from "../../contracts/timeline";

import { COLOR_SHADER } from "./shader";

export async function createGPURenderer(
  width: number,
  height: number,
  effects: Effects
) {
  if (!navigator.gpu) {
    throw new Error("WebGPU unavailable");
  }

  const adapter = await navigator.gpu.requestAdapter();

  if (!adapter) {
    throw new Error("No compatible GPU adapter");
  }

  const device = await adapter.requestDevice();

  try {
    const canvas = new OffscreenCanvas(width, height);

    const context = canvas.getContext("webgpu");

    if (!context) {
      throw new Error("Unable to initialize WebGPU");
    }

    const format =
      navigator.gpu.getPreferredCanvasFormat();

    context.configure({
      device,
      format,
      alphaMode: "opaque",
    });

    const shader = device.createShaderModule({
      code: COLOR_SHADER,
    });

    const pipeline =
      await device.createRenderPipelineAsync({
        layout: "auto",

        vertex: {
          module: shader,
          entryPoint: "vertexMain",
        },

        fragment: {
          module: shader,
          entryPoint: "fragmentMain",
          targets: [{ format }],
        },

        primitive: {
          topology: "triangle-list",
        },
      });

    const sampler = device.createSampler({
      minFilter: "linear",
      magFilter: "linear",
    });

    const uniformBuffer = device.createBuffer({
      size: 16,
      usage:
        GPUBufferUsage.UNIFORM |
        GPUBufferUsage.COPY_DST,
    });

    device.queue.writeBuffer(
      uniformBuffer,
      0,
      new Float32Array([
        effects.brightness,
        effects.contrast,
        effects.saturation,
        0,
      ])
    );

    let lost = false;

    void device.lost.then(() => {
      lost = true;
    });

    return {
      mode: "webgpu" as const,

      async render(sample: VideoSample) {
        if (lost) {
          throw new Error("GPU device lost");
        }

        const frame = sample.toVideoFrame();

        try {
          const texture =
            device.importExternalTexture({
              source: frame,
              colorSpace: "srgb",
            });

          const bindGroup =
            device.createBindGroup({
              layout: pipeline.getBindGroupLayout(0),

              entries: [
                {
                  binding: 0,
                  resource: texture,
                },
                {
                  binding: 1,
                  resource: sampler,
                },
                {
                  binding: 2,
                  resource: {
                    buffer: uniformBuffer,
                  },
                },
              ],
            });

          const encoder =
            device.createCommandEncoder();

          const pass = encoder.beginRenderPass({
            colorAttachments: [
              {
                view: context
                  .getCurrentTexture()
                  .createView(),

                clearValue: {
                  r: 0,
                  g: 0,
                  b: 0,
                  a: 1,
                },

                loadOp: "clear",
                storeOp: "store",
              },
            ],
          });

          pass.setPipeline(pipeline);
          pass.setBindGroup(0, bindGroup);
          pass.draw(3);
          pass.end();

          device.queue.submit([
            encoder.finish(),
          ]);

          await device.queue.onSubmittedWorkDone();

          if (lost) {
            throw new Error("GPU device lost");
          }

          return canvas;
        } finally {
          frame.close();
        }
      },

      dispose() {
        uniformBuffer.destroy();
        context.unconfigure();
        device.destroy();
      },
    };
  } catch (error) {
    device.destroy();
    throw error;
  }
}