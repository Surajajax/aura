import type { VideoSample } from "mediabunny";
import type { Effects } from "../../contracts/timeline";

export function createCanvasRenderer(
  width: number,
  height: number,
  effects: Effects
) {
  const canvas = new OffscreenCanvas(width, height);

  const ctx = canvas.getContext("2d", {
    alpha: false,
    willReadFrequently: true,
  });

  if (!ctx) {
    throw new Error("Canvas rendering unavailable");
  }

  return {
    mode: "canvas" as const,

    render(sample: VideoSample) {
      sample.draw(ctx, 0, 0, width, height);

      const image = ctx.getImageData(
        0, 0, width, height
      );

      const pixels = image.data;

      for (let i = 0; i < pixels.length; i += 4) {
        const r = pixels[i] / 255;
        const g = pixels[i + 1] / 255;
        const b = pixels[i + 2] / 255;

        const luminance =
          r * 0.2126 +
          g * 0.7152 +
          b * 0.0722;

        const channels = [r, g, b];

        for (let c = 0; c < 3; c++) {
          let value =
            luminance +
            (channels[c] - luminance) *
              effects.saturation;

          value =
            (value - 0.5) *
              effects.contrast +
            0.5 +
            effects.brightness;

          pixels[i + c] = value * 255;
        }
      }

      ctx.putImageData(image, 0, 0);

      return canvas;
    },

    dispose() {
      canvas.width = 1;
      canvas.height = 1;
    },
  };
}