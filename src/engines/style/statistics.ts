import type { FrameSample } from "../media/import";

export interface VisualStatistics {
  brightness: number;
  contrast: number;
  chroma: number;
  sampleCount: number;
}

export async function extractVisualStatistics(
  frames: FrameSample[],
  signal?: AbortSignal
): Promise<VisualStatistics> {
  if (frames.length === 0) {
    throw new Error("No frames available for style analysis");
  }

  const width = 96;
  const height = 96;

  const canvas = new OffscreenCanvas(width, height);

  const ctx = canvas.getContext("2d", {
    alpha: false,
    willReadFrequently: true,
  });

  if (!ctx) {
    throw new Error("Unable to initialize analysis canvas");
  }

  let luminanceSum = 0;
  let luminanceSquaredSum = 0;
  let chromaSquaredSum = 0;
  let pixelCount = 0;

  try {
    for (const frame of frames) {
      signal?.throwIfAborted();

      const bitmap = await createImageBitmap(frame.image);

      try {
        ctx.drawImage(
          bitmap,
          0,
          0,
          width,
          height
        );

        const pixels = ctx.getImageData(
          0,
          0,
          width,
          height
        ).data;

        for (let i = 0; i < pixels.length; i += 4) {
          const r = pixels[i] / 255;
          const g = pixels[i + 1] / 255;
          const b = pixels[i + 2] / 255;

          const luminance =
            0.2126 * r +
            0.7152 * g +
            0.0722 * b;

          luminanceSum += luminance;

          luminanceSquaredSum +=
            luminance * luminance;

          chromaSquaredSum +=
            (
              (r - luminance) ** 2 +
              (g - luminance) ** 2 +
              (b - luminance) ** 2
            ) / 3;

          pixelCount++;
        }
      } finally {
        bitmap.close();
      }
    }

    if (pixelCount === 0) {
      throw new Error("No visual pixels available");
    }

    const brightness =
      luminanceSum / pixelCount;

    const variance = Math.max(
      0,
      luminanceSquaredSum / pixelCount -
        brightness ** 2
    );

    return {
      brightness,

      contrast: Math.sqrt(variance),

      chroma: Math.sqrt(
        chromaSquaredSum / pixelCount
      ),

      sampleCount: frames.length,
    };
  } finally {
    canvas.width = 1;
    canvas.height = 1;
  }
}