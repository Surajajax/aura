"use client";

import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";

import type { Project } from "@/contracts/project";
import { LivePreview, type PreviewRendererStatus } from "@/engines/render/live-preview";

import {
  TimelinePlayback,
  type PlaybackSnapshot,
} from "@/engines/playback/timeline-playback";

export interface TimelinePlayerHandle {
  seek: (positionUs: number) => void;
  toggle: () => void;
}

interface TimelinePlayerProps {
  project: Project;
  files: ReadonlyMap<string, File>;
  disabled: boolean;
  onPosition: (positionUs: number) => void;
}

const TimelinePlayer = forwardRef<
  TimelinePlayerHandle,
  TimelinePlayerProps
>(function TimelinePlayer(
  {
    project,
    files,
    disabled,
    onPosition,
  },
  ref
) {
  const videoRef =
    useRef<HTMLVideoElement>(null);

  const engineRef =
    useRef<TimelinePlayback | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [rendererStatus, setRendererStatus] = useState<PreviewRendererStatus>("fallback");

  const [snapshot, setSnapshot] =
    useState<PlaybackSnapshot>({
      positionUs: 0,
      durationUs: project.timeline.durationUs,
      playing: false,
      loading: false,
      error: "",
      audioLimited: false,
    });

  useEffect(() => {
    const video = videoRef.current;
    const canvas = canvasRef.current;

    if (!video || !canvas) return;

    const engine = new TimelinePlayback(
      video,
      project.timeline.clips,
      files,
      (state) => {
        setSnapshot(state);

        onPosition(state.positionUs);
        preview?.refresh();
      }
    );

    engineRef.current = engine;
    const preview = new LivePreview(video, canvas, () => engine.getPreviewClip(), setRendererStatus);

    engine.seek(0);

    return () => {
      preview?.dispose();
      engine.dispose();

      engineRef.current = null;
    };
  }, [
    project,
    files,
    onPosition,
  ]);

  useEffect(() => {
    if (disabled) {
      engineRef.current?.pause();
    }
  }, [disabled]);

  useImperativeHandle(
    ref,
    () => ({
      seek: (positionUs) => {
        if (!disabled) {
          engineRef.current?.seek(positionUs);
        }
      },

      toggle: () => {
        if (!disabled) {
          engineRef.current?.toggle();
        }
      },
    }),
    [disabled]
  );

  return (
    <div className="space-y-3">

      {/* VIDEO FRAME */}

      <div className="relative aspect-video overflow-hidden rounded-lg bg-black">

        <video
          ref={videoRef}
          playsInline
          preload="auto"
          className="h-full w-full object-contain"
        />

        <canvas
          ref={canvasRef}
          hidden
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full bg-black object-contain"
        />

        {snapshot.loading && (
          <div className="pointer-events-none absolute inset-0 grid place-items-center bg-black/30 text-sm text-white">
            Seeking…
          </div>
        )}

      </div>

      {/* TRANSPORT CONTROLS */}

      <div className="flex flex-wrap items-center gap-3">

        <button
          type="button"
          disabled={
            disabled ||
            !snapshot.durationUs
          }
          onClick={() =>
            engineRef.current?.toggle()
          }
          className="rounded-md bg-[#9b8cff] px-4 py-2 text-sm font-semibold text-[#151322] disabled:opacity-40"
        >
          {snapshot.playing
            ? "Pause"
            : "Play"}
        </button>

        <button
          type="button"
          disabled={
            disabled ||
            !snapshot.durationUs
          }
          onClick={() =>
            engineRef.current?.seek(0)
          }
          className="rounded-md border border-[#363941] px-3 py-2 text-sm disabled:opacity-40"
        >
          Restart
        </button>

        <span className="font-mono text-sm tabular-nums text-neutral-300">
          {(
            snapshot.positionUs /
            1_000_000
          ).toFixed(2)}s /{" "}
          {(
            snapshot.durationUs /
            1_000_000
          ).toFixed(2)}s
        </span>

      </div>

      {/* SCRUBBING */}

      <input
        aria-label="Seek timeline"
        type="range"
        min={0}
        max={snapshot.durationUs || 1}
        step={1}
        value={snapshot.positionUs}
        disabled={
          disabled ||
          !snapshot.durationUs
        }
        onChange={(event) =>
          engineRef.current?.seek(
            Number(event.target.value)
          )
        }
        className="w-full accent-[#9b8cff]"
      />

      <p role="status" className="text-xs text-neutral-400">
        Renderer: {rendererStatus === "webgpu" ? "WebGPU" : "fallback"}
        {rendererStatus === "webgpu"
          ? " · Live colour grading uses each clip's applied effects."
          : " · Native video preview; colour grading is unavailable here. Effects still apply to export."}
        {" Trim and audio gain applied."}
      </p>

      {snapshot.audioLimited && (
        <p className="text-xs text-amber-400">
          Audio amplification above 100% is
          unavailable in this preview.
        </p>
      )}

      {snapshot.error && (
        <p
          role="alert"
          className="text-sm text-red-400"
        >
          {snapshot.error}
        </p>
      )}

    </div>
  );
});

export default TimelinePlayer;
