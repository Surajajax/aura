import {
  Input,
  MP4,
  BlobSource,
  Output,
  Mp4OutputFormat,
  BufferTarget,
  Conversion,
} from "mediabunny";

import { importMedia } from "../media/import";
import { createRenderer } from "../render/renderer";

import type { Effects } from "../../contracts/timeline";

export interface ExportOptions {
  startUs: number;
  endUs: number;
  signal?: AbortSignal;
  effects?: Effects;
  onProgress?: (progress: number) => void;
}

export async function exportVideo(
  file: File,
  options: ExportOptions
) {
  const startedAt = performance.now();

  const {
    startUs,
    endUs,
    signal,
    effects,
    onProgress,
  } = options;

  signal?.throwIfAborted();

  // Validate export time range.
  if (
    !Number.isSafeInteger(startUs) ||
    !Number.isSafeInteger(endUs) ||
    startUs < 0 ||
    endUs <= startUs ||
    endUs - startUs > 30_000_000
  ) {
    throw new Error("Invalid export time range");
  }

  // Validate source media.
  const imported = await importMedia(file, 1);

  signal?.throwIfAborted();

  if (endUs > imported.asset.durationUs) {
    throw new Error(
      "Export range exceeds source duration"
    );
  }

  // Initialize media input.
  const input = new Input({
    formats: [MP4],
    source: new BlobSource(file),
  });

  // Initialize MP4 output.
  const target = new BufferTarget();

  const output = new Output({
    format: new Mp4OutputFormat(),
    target,
  });

  let conversion: Conversion | undefined;

  let cancellation: Promise<void> | undefined;

  let renderer:
    | Awaited<ReturnType<typeof createRenderer>>
    | undefined;

  let completed = false;

  // Cancel active conversion.
  function cancel() {
    if (conversion && !cancellation && !completed) {
      cancellation = conversion.cancel();

      void cancellation.catch(() => {});
    }
  }

  try {
    // Retrieve source tracks.
    const videoTrack =
      await input.getPrimaryVideoTrack();

    const audioTrack =
      await input.getPrimaryAudioTrack();

    if (!videoTrack) {
      throw new Error("No video track available");
    }

    const offset = imported.sourceStartUs;

    // Initialize WebGPU or Canvas renderer.
    if (effects) {
      renderer = await createRenderer(
        1280,
        720,
        effects
      );
    }

    signal?.throwIfAborted();

    const activeRenderer = renderer;

    // Initialize media conversion.
    conversion = await Conversion.init({
      input,
      output,

      tracks: "primary",

      // Convert timeline-relative timestamps
      // into original media timestamps.
      trim: {
        start: (offset + startUs) / 1_000_000,
        end: (offset + endUs) / 1_000_000,
      },

      // Video encoding configuration.
      video: {
        codec: "avc",

        width: 1280,
        height: 720,

        fit: "contain",

        frameRate: 30,

        bitrate: 4_000_000,

        forceTranscode: true,

        // Apply colour grading to actual video frames.
        ...(activeRenderer
          ? {
              allowRotationMetadata: false,

              processedWidth: 1280,
              processedHeight: 720,

              process: (sample) => {
                signal?.throwIfAborted();

                return activeRenderer.render(sample);
              },
            }
          : {}),
      },

      // Audio encoding configuration.
      audio: {
        codec: "aac",

        sampleRate: 48000,

        numberOfChannels: 2,

        bitrate: 128_000,
      },

      // Do not copy original media tags.
      tags: {},
    });

    // Register cancellation listener.
    signal?.addEventListener("abort", cancel, {
      once: true,
    });

    signal?.throwIfAborted();

    // Ensure required source tracks are preserved.
    const requiredTrackDiscarded =
      conversion.discardedTracks.some(
        ({ track }) =>
          track === videoTrack ||
          track === audioTrack
      );

    if (!conversion.isValid || requiredTrackDiscarded) {
      const reasons = conversion.discardedTracks
        .map((item) => item.reason)
        .join(", ");

      throw new Error(
        `Export codec unsupported: ${reasons}`
      );
    }

    // Report rendering progress.
    conversion.onProgress = (progress) => {
      onProgress?.(
        Math.max(0, Math.min(progress, 0.99))
      );
    };

    onProgress?.(0);

    // Execute browser-native conversion.
    await conversion.execute();

    completed = true;

    signal?.throwIfAborted();

    // Validate output.
    if (!target.buffer || target.buffer.byteLength === 0) {
      throw new Error("Export produced no output");
    }

    // Create downloadable MP4.
    const blob = new Blob([target.buffer], {
      type: "video/mp4",
    });

    onProgress?.(1);

    // Return export result and performance metrics.
    return {
      blob,

      sizeBytes: blob.size,

      durationUs: endUs - startUs,

      rendererMode: renderer?.mode ?? "none",

      processingTimeMs: Math.round(
        performance.now() - startedAt
      ),
    };
  } catch (error) {
    // Cancel unfinished conversion on failure.
    cancel();

    await cancellation?.catch(() => {});

    throw error;
  } finally {
    // Remove event listeners.
    signal?.removeEventListener("abort", cancel);

    // Release rendering and decoding resources.
    try {
      renderer?.dispose();
    } finally {
      input.dispose();
    }
  }
}