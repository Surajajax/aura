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

export interface ExportOptions {
  startUs: number;
  endUs: number;
  signal?: AbortSignal;
  onProgress?: (progress: number) => void;
}

export async function exportVideo(
  file: File,
  options: ExportOptions
) {
  const startedAt = performance.now();

  const { startUs, endUs, signal, onProgress } =
    options;

  signal?.throwIfAborted();

  if (
    !Number.isSafeInteger(startUs) ||
    !Number.isSafeInteger(endUs) ||
    startUs < 0 ||
    endUs <= startUs ||
    endUs - startUs > 30_000_000
  ) {
    throw new Error("Invalid export time range");
  }

  // Reuse our existing media validation.
  const imported = await importMedia(file, 1);

  signal?.throwIfAborted();

  if (endUs > imported.asset.durationUs) {
    throw new Error(
      "Export range exceeds source duration"
    );
  }

  const input = new Input({
    formats: [MP4],
    source: new BlobSource(file),
  });

  const target = new BufferTarget();

  const output = new Output({
    format: new Mp4OutputFormat(),
    target,
  });

  let conversion: Conversion | undefined;
  let cancellation: Promise<void> | undefined;

  function cancel() {
    if (conversion && !cancellation) {
      cancellation = conversion.cancel();
      void cancellation.catch(() => {});
    }
  }

  try {
    const videoTrack =
      await input.getPrimaryVideoTrack();

    const audioTrack =
      await input.getPrimaryAudioTrack();

    if (!videoTrack) {
      throw new Error("No video track available");
    }

    const offset = imported.sourceStartUs;

    conversion = await Conversion.init({
      input,
      output,

      tracks: "primary",

      trim: {
        start: (offset + startUs) / 1_000_000,
        end: (offset + endUs) / 1_000_000,
      },

      video: {
        codec: "avc",
        width: 1280,
        height: 720,
        fit: "contain",
        frameRate: 30,
        bitrate: 4_000_000,
        forceTranscode: true,
      },

      audio: {
        codec: "aac",
        sampleRate: 48000,
        numberOfChannels: 2,
        bitrate: 128_000,
      },

      tags: {},
    });

    signal?.addEventListener("abort", cancel, {
      once: true,
    });

    signal?.throwIfAborted();

    const requiredTrackDiscarded =
      conversion.discardedTracks.some(
        ({ track }) =>
          track === videoTrack ||
          track === audioTrack
      );

    if (!conversion.isValid || requiredTrackDiscarded) {
      throw new Error(
        "Export codec unsupported: " +
          conversion.discardedTracks
            .map((item) => item.reason)
            .join(", ")
      );
    }

    conversion.onProgress = (progress) => {
      onProgress?.(Math.min(progress, 0.99));
    };

    await conversion.execute();

    signal?.throwIfAborted();

    if (!target.buffer) {
      throw new Error("Export produced no output");
    }

    const blob = new Blob([target.buffer], {
      type: "video/mp4",
    });

    onProgress?.(1);

    return {
      blob,
      sizeBytes: blob.size,
      durationUs: endUs - startUs,
      processingTimeMs: Math.round(
        performance.now() - startedAt
      ),
    };
  } catch (error) {
    cancel();

    await cancellation?.catch(() => {});

    throw error;
  } finally {
    signal?.removeEventListener("abort", cancel);
    input.dispose();
  }
}