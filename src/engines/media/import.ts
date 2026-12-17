import {
  Input,
  MP4,
  BlobSource,
  CanvasSink,
} from "mediabunny";

import {
  AssetSchema,
  type Asset,
} from "../../contracts/project";

import { assertMediaSupport } from "./capabilities";
import { fingerprintFile } from "../persistence/asset-relink";

const MAX_FILE_BYTES = 256 * 1024 * 1024;
const MAX_DURATION_US = 120_000_000;
const MAX_FRAME_SIZE = 512;
const MAX_SAMPLES = 8;

export interface FrameSample {
  timestampUs: number;
  width: number;
  height: number;
  image: Blob;
}

export interface ImportedMedia {
  asset: Asset;
  frames: FrameSample[];
  sourceStartUs: number;
  processingTimeMs: number;
}

async function canvasToBlob(
  canvas: HTMLCanvasElement | OffscreenCanvas
): Promise<Blob> {
  if (canvas instanceof HTMLCanvasElement) {
    return new Promise((resolve, reject) => {
      canvas.toBlob(
        (blob) => {
          if (blob) {
            resolve(blob);
          } else {
            reject(new Error("Frame compression failed"));
          }
        },
        "image/jpeg",
        0.75
      );
    });
  }

  return canvas.convertToBlob({
    type: "image/jpeg",
    quality: 0.75,
  });
}

export async function importMedia(
  file: File,
  sampleCount = 6
): Promise<ImportedMedia> {
  assertMediaSupport();

  if (!Number.isInteger(sampleCount) ||
      sampleCount < 1 ||
      sampleCount > MAX_SAMPLES) {
    throw new Error("Invalid frame sample count");
  }

  if (file.size === 0) {
    throw new Error("The selected file is empty");
  }

  if (file.size > MAX_FILE_BYTES) {
    throw new Error("P0 supports files up to 256 MiB");
  }

  const start = performance.now();

  const input = new Input({
    formats: [MP4],
    source: new BlobSource(file),
  });

  try {
    if (!(await input.canRead())) {
      throw new Error("Unsupported or corrupted MP4");
    }

    const videoTrack =
      await input.getPrimaryVideoTrack();

    if (!videoTrack) {
      throw new Error("No video track found");
    }

    const codec = await videoTrack.getCodec();

    if (codec !== "avc") {
      throw new Error(
        `Unsupported video codec: ${codec}. Use H.264 MP4.`
      );
    }

    if (!(await videoTrack.canDecode())) {
      throw new Error(
        "Your device cannot decode this video configuration"
      );
    }

    const audioTrack =
      await input.getPrimaryAudioTrack();

    if (audioTrack) {
      const audioCodec = await audioTrack.getCodec();

      if (audioCodec !== "aac") {
        throw new Error("Only AAC audio is supported in P0");
      }

      if (!(await audioTrack.canDecode())) {
        throw new Error("Audio decoding is unsupported");
      }

      const channels =
        await audioTrack.getNumberOfChannels();

      if (channels < 1 || channels > 2) {
        throw new Error("Only mono or stereo audio is supported");
      }
    }

    const width = await videoTrack.getDisplayWidth();
    const height = await videoTrack.getDisplayHeight();

    const sourceStart = Math.max(
      0,
      await videoTrack.getFirstTimestamp()
    );

    const sourceEnd =
      await videoTrack.computeDuration();

    const durationUs = Math.round(
      (sourceEnd - sourceStart) * 1_000_000
    );

    if (
      !Number.isSafeInteger(durationUs) ||
      durationUs <= 0 ||
      durationUs > MAX_DURATION_US
    ) {
      throw new Error(
        "Video must have a valid duration of up to 120 seconds"
      );
    }
    if (await videoTrack.hasHighDynamicRange()) {
        throw new Error("HDR is not supported in P0");
    }
    
    const asset = AssetSchema.parse({
      id: crypto.randomUUID(),
      name: file.name,
      mimeType: "video/mp4",
      sizeBytes: file.size,
      durationUs,
      width,
      height,
      hasAudio: audioTrack !== null,
      fingerprint: await fingerprintFile(file),
      status: "ready",
    });

    // Preserve aspect ratio while limiting image dimensions.
    const scale = Math.min(
      1,
      MAX_FRAME_SIZE / Math.max(width, height)
    );

    const sampleWidth = Math.max(
      1,
      Math.round(width * scale)
    );

    const sampleHeight = Math.max(
      1,
      Math.round(height * scale)
    );

    const sink = new CanvasSink(videoTrack, {
      width: sampleWidth,
      height: sampleHeight,
      fit: "contain",
    });

    const frames: FrameSample[] = [];

    // Sample uniformly across the source video.
    const durationSeconds = sourceEnd - sourceStart;

    for (let i = 0; i < sampleCount; i++) {
      const timestamp =
        sourceStart +
        durationSeconds * ((i + 0.5) / sampleCount);

      const result = await sink.getCanvas(timestamp);

      if (!result || result.timestamp < sourceStart) {
        continue;
      }

      const image = await canvasToBlob(result.canvas);

      frames.push({
        timestampUs: Math.round(
          (result.timestamp - sourceStart) * 1_000_000
        ),
        width: sampleWidth,
        height: sampleHeight,
        image,
      });
    }

    if (frames.length === 0) {
      throw new Error("Unable to extract video frames");
    }

    return {
      asset,
      frames,
      sourceStartUs: Math.round(sourceStart * 1_000_000),
      processingTimeMs: Math.round(
        performance.now() - start
      ),
    };
  } finally {
    // Always release input resources and decoders.
    input.dispose();
  }
}