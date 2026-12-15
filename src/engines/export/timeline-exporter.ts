import {
  Input,
  MP4,
  BlobSource,
  Output,
  Mp4OutputFormat,
  BufferTarget,
  CanvasSink,
  CanvasSource,
  AudioBufferSink,
  AudioBufferSource,
  VideoSample,
  type InputAudioTrack,
} from "mediabunny";

import type { Project } from "../../contracts/project";
import { validateProject } from "../timeline/validate";
import { importMedia } from "../media/import";
import { createRenderer } from "../render/renderer";

const WIDTH = 1280;
const HEIGHT = 720;
const FPS = 30;
const SAMPLE_RATE = 48000;
const US = 1_000_000;

interface TimelineExportOptions {
  signal?: AbortSignal;
  onProgress?: (progress: number) => void;
}

// Render a clip's audio into a fixed-length stereo buffer.
// Missing audio and timestamp gaps become silence.
async function renderAudio(
  track: InputAudioTrack | null,
  start: number,
  end: number,
  frameCount: number,
  gain: number,
  signal?: AbortSignal
): Promise<AudioBuffer> {
  const length = frameCount * (SAMPLE_RATE / FPS);

  const context = new OfflineAudioContext(
    2,
    length,
    SAMPLE_RATE
  );

  if (track && gain > 0) {
    const sink = new AudioBufferSink(track);

    const gainNode = context.createGain();
    gainNode.gain.value = gain;
    gainNode.connect(context.destination);

    const limit = Math.min(
      end,
      start + frameCount / FPS
    );

    let coveredUntil = start;

    function schedule(
      buffer: AudioBuffer,
      timestamp: number
    ) {
      const from = Math.max(
        start,
        timestamp,
        coveredUntil
      );

      const to = Math.min(
        limit,
        timestamp + buffer.duration
      );

      if (to <= from) return;

      const source = context.createBufferSource();

      source.buffer = buffer;
      source.connect(gainNode);

      source.start(
        from - start,
        from - timestamp,
        to - from
      );

      coveredUntil = to;
    }

    // Preserve audio overlapping the initial cut.
    const first = await sink.getBuffer(start);

    if (first) {
      schedule(first.buffer, first.timestamp);
    }

    for await (const chunk of sink.buffers(start, limit)) {
      signal?.throwIfAborted();

      schedule(chunk.buffer, chunk.timestamp);
    }
  }

  signal?.throwIfAborted();

  const rendered = await context.startRendering();

  signal?.throwIfAborted();

  return rendered;
}

export async function exportTimeline(
  project: Project,
  files: ReadonlyMap<string, File>,
  options: TimelineExportOptions = {}
) {
  const startedAt = performance.now();

  const { signal, onProgress } = options;

  signal?.throwIfAborted();

  // Work against an immutable project snapshot.
  const snapshot = structuredClone(project);

  validateProject(snapshot);

  const { timeline } = snapshot;

  if (timeline.clips.length === 0) {
    throw new Error("Timeline is empty");
  }

  // Quantize clip boundaries onto the 30 FPS frame grid.
  const plan = timeline.clips.map((clip) => {
    const durationUs =
      clip.sourceOutUs - clip.sourceInUs;

    const firstFrame = Math.round(
      (clip.timelineStartUs * FPS) / US
    );

    const lastFrame = Math.round(
      ((clip.timelineStartUs + durationUs) * FPS) / US
    );

    if (lastFrame <= firstFrame) {
      throw new Error(
        `Clip ${clip.id} is too short to export`
      );
    }

    return {
      clip,
      firstFrame,
      lastFrame,
      frameCount: lastFrame - firstFrame,
    };
  });

  const totalFrames = Math.round(
    (timeline.durationUs * FPS) / US
  );

  if (totalFrames <= 0 || totalFrames > 900) {
    throw new Error("Invalid output duration");
  }

  // Validate every unique source file.
  const sources = new Map<
    string,
    {
      file: File;
      durationUs: number;
      sourceStartUs: number;
    }
  >();

  let hasAudio = false;

  for (const { clip } of plan) {
    signal?.throwIfAborted();

    if (sources.has(clip.assetId)) continue;

    const asset = snapshot.assets.find(
      (item) => item.id === clip.assetId
    );

    const file = files.get(clip.assetId);

    if (!asset || asset.status !== "ready" || !file) {
      throw new Error(
        `Source media unavailable: ${clip.assetId}`
      );
    }

    if (file.size !== asset.sizeBytes) {
      throw new Error(
        `Source file has changed: ${asset.name}`
      );
    }

    const imported = await importMedia(file, 1);

    sources.set(clip.assetId, {
      file,
      durationUs: imported.asset.durationUs,
      sourceStartUs: imported.sourceStartUs,
    });

    hasAudio ||= imported.asset.hasAudio;
  }

  signal?.throwIfAborted();

  // A single canvas feeds the output encoder.
  const canvas = new OffscreenCanvas(WIDTH, HEIGHT);

  const ctx = canvas.getContext("2d", {
    alpha: false,
  });

  if (!ctx) {
    throw new Error("Unable to initialize output canvas");
  }

  const target = new BufferTarget();

  const output = new Output({
    format: new Mp4OutputFormat(),
    target,
  });

  const videoSource = new CanvasSource(canvas, {
    codec: "avc",
    bitrate: 4_000_000,
  });

  output.addVideoTrack(videoSource, {
    frameRate: FPS,
  });

  const audioSource = hasAudio
    ? new AudioBufferSource({
        codec: "aac",
        bitrate: 128_000,
      })
    : null;

  if (audioSource) {
    output.addAudioTrack(audioSource);
  }

  let cancellation: Promise<void> | undefined;

  function cancel() {
    if (
      !cancellation &&
      output.state === "started"
    ) {
      cancellation = output.cancel();

      void cancellation.catch(() => {});
    }
  }

  signal?.addEventListener("abort", cancel, {
    once: true,
  });

  const rendererModes = new Set<string>();

  let framesRendered = 0;

  try {
    await output.start();

    signal?.throwIfAborted();

    onProgress?.(0);

    // Process clips in timeline order.
    for (const entry of plan) {
      signal?.throwIfAborted();

      const {
        clip,
        firstFrame,
        frameCount,
      } = entry;

      const source = sources.get(clip.assetId);

      if (!source) {
        throw new Error("Missing clip source");
      }

      if (clip.sourceOutUs > source.durationUs) {
        throw new Error(
          "Clip exceeds actual source duration"
        );
      }

      const input = new Input({
        formats: [MP4],
        source: new BlobSource(source.file),
      });

      let renderer:
        | Awaited<ReturnType<typeof createRenderer>>
        | undefined;

      try {
        const videoTrack =
          await input.getPrimaryVideoTrack();

        const audioTrack =
          await input.getPrimaryAudioTrack();

        if (!videoTrack) {
          throw new Error("Missing video track");
        }

        const sourceStart =
          (source.sourceStartUs + clip.sourceInUs) / US;

        const sourceEnd =
          (source.sourceStartUs + clip.sourceOutUs) / US;

        // Encode audio for this clip, including silence
        // where source audio is unavailable.
        if (audioSource) {
          const audioBuffer = await renderAudio(
            audioTrack,
            sourceStart,
            sourceEnd,
            frameCount,
            clip.audioGain,
            signal
          );

          await audioSource.add(audioBuffer);
        }

        renderer = await createRenderer(
          WIDTH,
          HEIGHT,
          clip.effects
        );

        rendererModes.add(renderer.mode);

        const sink = new CanvasSink(videoTrack, {
          width: WIDTH,
          height: HEIGHT,
          fit: "contain",
          poolSize: 2,
        });

        // Map output frames to source timestamps.
        const timestamps = Array.from(
          { length: frameCount },
          (_, index) =>
            Math.min(
              sourceStart + index / FPS,
              sourceEnd - 0.000001
            )
        );

        let index = 0;

        for await (
          const frame of sink.canvasesAtTimestamps(timestamps)
        ) {
          signal?.throwIfAborted();

          if (!frame) {
            throw new Error(
              "Unable to decode source frame"
            );
          }

          const timestamp =
            (firstFrame + index) / FPS;

          const sample = new VideoSample(
            frame.canvas,
            {
              timestamp,
              duration: 1 / FPS,
            }
          );

          try {
            const graded = await renderer.render(sample);

            ctx.drawImage(
              graded,
              0,
              0,
              WIDTH,
              HEIGHT
            );

            await videoSource.add(
              timestamp,
              1 / FPS,
              { keyFrame: index === 0 }
            );
          } finally {
            sample.close();
          }

          index++;
          framesRendered++;

          onProgress?.(
            Math.min(
              framesRendered / totalFrames,
              0.99
            )
          );
        }

        if (index !== frameCount) {
          throw new Error(
            "Incorrect number of decoded frames"
          );
        }
      } finally {
        try {
          renderer?.dispose();
        } finally {
          input.dispose();
        }
      }
    }

    signal?.throwIfAborted();

    if (framesRendered !== totalFrames) {
      throw new Error("Output frame count mismatch");
    }

    await output.finalize();

    signal?.throwIfAborted();

    if (!target.buffer?.byteLength) {
      throw new Error("No output generated");
    }

    const blob = new Blob([target.buffer], {
      type: "video/mp4",
    });

    onProgress?.(1);

    return {
      blob,
      sizeBytes: blob.size,
      durationUs: Math.round(
        (totalFrames / FPS) * US
      ),
      frameCount: framesRendered,
      clipCount: plan.length,
      rendererModes: [...rendererModes],
      hasAudio,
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

    canvas.width = 1;
    canvas.height = 1;
  }
}