"use client";

import { useEffect, useRef, useState } from "react";

import { exportVideo } from "@/engines/export/exporter";

import {
  DEFAULT_EFFECTS,
  type Effects,
} from "@/contracts/timeline";

type ExportResult = Awaited<ReturnType<typeof exportVideo>>;

export default function ExportTestPage() {
  const [file, setFile] = useState<File | null>(null);

  const [start, setStart] = useState(0);
  const [end, setEnd] = useState(10);

  const [effects, setEffects] = useState<Effects>({
    brightness: 0.03,
    contrast: 1.25,
    saturation: 0.65,
  });

  const [enableEffects, setEnableEffects] = useState(true);

  const [progress, setProgress] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [url, setUrl] = useState("");

  const [result, setResult] =
    useState<ExportResult | null>(null);

  const [outputMetadata, setOutputMetadata] = useState<{
    width: number;
    height: number;
    duration: number;
  } | null>(null);

  const controller = useRef<AbortController | null>(
    null
  );

  // Release previous video URLs.
  useEffect(() => {
    return () => {
      if (url) {
        URL.revokeObjectURL(url);
      }
    };
  }, [url]);

  // Cancel active export when the page unmounts.
  useEffect(() => {
    return () => controller.current?.abort();
  }, []);

  function updateEffect(
    effect: keyof Effects,
    value: number
  ) {
    setEffects((previous) => ({
      ...previous,
      [effect]: value,
    }));
  }

  function resetEffects() {
    setEffects({ ...DEFAULT_EFFECTS });
  }

  async function handleExport() {
    if (!file || controller.current) return;

    if (
      !Number.isFinite(start) ||
      !Number.isFinite(end) ||
      start < 0 ||
      end <= start ||
      end - start > 30
    ) {
      setError(
        "Select a valid export range of up to 30 seconds."
      );

      return;
    }

    const abortController = new AbortController();

    controller.current = abortController;

    setLoading(true);
    setProgress(0);
    setError("");
    setUrl("");
    setResult(null);
    setOutputMetadata(null);

    try {
      const exported = await exportVideo(file, {
        startUs: Math.round(start * 1_000_000),

        endUs: Math.round(end * 1_000_000),

        effects: enableEffects
          ? { ...effects }
          : undefined,

        signal: abortController.signal,

        onProgress: setProgress,
      });

      abortController.signal.throwIfAborted();

      setUrl(URL.createObjectURL(exported.blob));

      setResult(exported);

      console.log("AURA Export Results:", {
        renderer: exported.rendererMode,

        processingTimeMs:
          exported.processingTimeMs,

        sizeBytes: exported.sizeBytes,

        durationUs: exported.durationUs,

        effects: enableEffects ? effects : null,
      });
    } catch (error) {
      setError(
        abortController.signal.aborted
          ? "Export cancelled"
          : error instanceof Error
            ? error.message
            : "Export failed"
      );
    } finally {
      controller.current = null;
      setLoading(false);
    }
  }

  return (
    <main className="min-h-screen bg-neutral-950 p-8 text-white">
      <div className="mx-auto max-w-5xl space-y-8">

        {/* Header */}

        <header className="space-y-2">
          <h1 className="text-3xl font-bold">
            AURA — Export Engine
          </h1>

          <p className="text-neutral-400">
            Browser-native MP4 rendering with WebGPU
            colour grading
          </p>
        </header>

        {/* Media input */}

        <section className="space-y-4 rounded-xl border border-neutral-800 bg-neutral-900 p-5">
          <h2 className="text-lg font-semibold">
            Source Video
          </h2>

          <input
            type="file"
            accept="video/mp4,.mp4"
            disabled={loading}
            onChange={(event) => {
              setFile(
                event.target.files?.[0] ?? null
              );

              setError("");
              setResult(null);
              setUrl("");
              setProgress(0);
              setOutputMetadata(null);
            }}
            className="block w-full rounded-lg border border-neutral-700 p-4"
          />

          {file && (
            <div className="space-y-1 text-sm text-neutral-400">
              <p>File: {file.name}</p>

              <p>
                Size:{" "}
                {(file.size / 1048576).toFixed(2)} MiB
              </p>
            </div>
          )}
        </section>

        {/* Trim controls */}

        <section className="space-y-4 rounded-xl border border-neutral-800 bg-neutral-900 p-5">
          <h2 className="text-lg font-semibold">
            Export Range
          </h2>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="space-y-2">
              <span className="text-sm text-neutral-400">
                Start time (seconds)
              </span>

              <input
                type="number"
                min={0}
                step={0.1}
                value={start}
                disabled={loading}
                onChange={(event) =>
                  setStart(Number(event.target.value))
                }
                className="block w-full rounded-lg border border-neutral-700 bg-neutral-950 p-3"
              />
            </label>

            <label className="space-y-2">
              <span className="text-sm text-neutral-400">
                End time (seconds)
              </span>

              <input
                type="number"
                min={0}
                step={0.1}
                value={end}
                disabled={loading}
                onChange={(event) =>
                  setEnd(Number(event.target.value))
                }
                className="block w-full rounded-lg border border-neutral-700 bg-neutral-950 p-3"
              />
            </label>
          </div>

          <p className="text-sm text-neutral-400">
            Selected duration:{" "}
            {Math.max(0, end - start).toFixed(2)} seconds
          </p>
        </section>

        {/* Colour grading */}

        <section className="space-y-6 rounded-xl border border-neutral-800 bg-neutral-900 p-5">

          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold">
              Colour Grading
            </h2>

            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={enableEffects}
                disabled={loading}
                onChange={(event) =>
                  setEnableEffects(event.target.checked)
                }
              />

              Enable effects
            </label>
          </div>

          {/* Brightness */}

          <div className="space-y-2">
            <div className="flex justify-between">
              <label htmlFor="brightness">
                Brightness
              </label>

              <span className="font-mono text-sm text-neutral-400">
                {effects.brightness.toFixed(2)}
              </span>
            </div>

            <input
              id="brightness"
              type="range"
              min={-1}
              max={1}
              step={0.01}
              value={effects.brightness}
              disabled={loading || !enableEffects}
              onChange={(event) =>
                updateEffect(
                  "brightness",
                  Number(event.target.value)
                )
              }
              className="w-full accent-white"
            />

            <div className="flex justify-between text-xs text-neutral-500">
              <span>Dark</span>
              <span>Neutral</span>
              <span>Bright</span>
            </div>
          </div>

          {/* Contrast */}

          <div className="space-y-2">
            <div className="flex justify-between">
              <label htmlFor="contrast">
                Contrast
              </label>

              <span className="font-mono text-sm text-neutral-400">
                {effects.contrast.toFixed(2)}
              </span>
            </div>

            <input
              id="contrast"
              type="range"
              min={0}
              max={2}
              step={0.01}
              value={effects.contrast}
              disabled={loading || !enableEffects}
              onChange={(event) =>
                updateEffect(
                  "contrast",
                  Number(event.target.value)
                )
              }
              className="w-full accent-white"
            />

            <div className="flex justify-between text-xs text-neutral-500">
              <span>Low</span>
              <span>Neutral</span>
              <span>High</span>
            </div>
          </div>

          {/* Saturation */}

          <div className="space-y-2">
            <div className="flex justify-between">
              <label htmlFor="saturation">
                Saturation
              </label>

              <span className="font-mono text-sm text-neutral-400">
                {effects.saturation.toFixed(2)}
              </span>
            </div>

            <input
              id="saturation"
              type="range"
              min={0}
              max={2}
              step={0.01}
              value={effects.saturation}
              disabled={loading || !enableEffects}
              onChange={(event) =>
                updateEffect(
                  "saturation",
                  Number(event.target.value)
                )
              }
              className="w-full accent-white"
            />

            <div className="flex justify-between text-xs text-neutral-500">
              <span>Grayscale</span>
              <span>Original</span>
              <span>Vibrant</span>
            </div>
          </div>

          {/* Colour presets */}

          <div className="flex flex-wrap gap-2">
            <button
              disabled={loading || !enableEffects}
              onClick={resetEffects}
              className="rounded-lg border border-neutral-700 px-4 py-2 text-sm disabled:opacity-40"
            >
              Reset
            </button>

            <button
              disabled={loading || !enableEffects}
              onClick={() =>
                setEffects({
                  brightness: 0.03,
                  contrast: 1.25,
                  saturation: 0.65,
                })
              }
              className="rounded-lg border border-neutral-700 px-4 py-2 text-sm disabled:opacity-40"
            >
              Cinematic
            </button>

            <button
              disabled={loading || !enableEffects}
              onClick={() =>
                setEffects({
                  brightness: 0,
                  contrast: 1.2,
                  saturation: 0,
                })
              }
              className="rounded-lg border border-neutral-700 px-4 py-2 text-sm disabled:opacity-40"
            >
              Black & White
            </button>

            <button
              disabled={loading || !enableEffects}
              onClick={() =>
                setEffects({
                  brightness: 0.05,
                  contrast: 1.15,
                  saturation: 1.5,
                })
              }
              className="rounded-lg border border-neutral-700 px-4 py-2 text-sm disabled:opacity-40"
            >
              Vibrant
            </button>
          </div>
        </section>

        {/* Export settings */}

        <section className="space-y-4 rounded-xl border border-neutral-800 bg-neutral-900 p-5">
          <h2 className="text-lg font-semibold">
            Export Settings
          </h2>

          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
            {[
              ["Resolution", "1280 × 720"],
              ["Frame rate", "30 FPS"],
              ["Video codec", "H.264"],
              ["Audio codec", "AAC (if present)"],
              ["Video bitrate", "4 Mbps"],
              ["Container", "MP4"],
            ].map(([label, value]) => (
              <div
                key={label}
                className="rounded-lg bg-neutral-950 p-3"
              >
                <p className="text-xs text-neutral-500">
                  {label}
                </p>

                <p className="mt-1 font-medium">
                  {value}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* Export actions */}

        <div className="flex gap-3">
          <button
            disabled={!file || loading}
            onClick={() => void handleExport()}
            className="rounded-lg bg-white px-6 py-3 font-medium text-black disabled:cursor-not-allowed disabled:opacity-40"
          >
            {loading ? "Rendering..." : "Export MP4"}
          </button>

          {loading && (
            <button
              onClick={() =>
                controller.current?.abort()
              }
              className="rounded-lg border border-red-500 px-6 py-3 text-red-400"
            >
              Cancel
            </button>
          )}
        </div>

        {/* Progress */}

        {loading && (
          <section className="space-y-3 rounded-xl border border-neutral-800 bg-neutral-900 p-5">
            <div className="flex justify-between">
              <p>Rendering video...</p>

              <p className="font-mono">
                {Math.floor(progress * 100)}%
              </p>
            </div>

            <div
              role="progressbar"
              aria-label="Video rendering progress"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.floor(progress * 100)}
              className="h-2 overflow-hidden rounded-full bg-neutral-800"
            >
              <div
                className="h-full rounded-full bg-white transition-all"
                style={{
                  width: `${progress * 100}%`,
                }}
              />
            </div>

            <p className="text-sm text-neutral-500">
              Processing locally on your device.
            </p>
          </section>
        )}

        {/* Errors */}

        {error && (
          <div
            role="alert"
            className="rounded-lg border border-red-900 bg-red-950/30 p-4 text-red-400"
          >
            {error}
          </div>
        )}

        {/* Export results */}

        {result && url && (
          <section className="space-y-6 rounded-xl border border-neutral-800 bg-neutral-900 p-5">

            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-xl font-semibold">
                Export completed
              </h2>

              <span className="rounded-full bg-green-950 px-3 py-1 text-xs text-green-400">
                Success
              </span>
            </div>

            {/* Output preview */}

            <video
              src={url}
              controls
              playsInline
              className="w-full rounded-lg bg-black"
              onLoadedMetadata={(event) => {
                const video = event.currentTarget;

                setOutputMetadata({
                  width: video.videoWidth,
                  height: video.videoHeight,
                  duration: video.duration,
                });
              }}
            />

            {/* Performance metrics */}

            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">

              <div className="rounded-lg bg-neutral-950 p-4">
                <p className="text-xs text-neutral-500">
                  Renderer
                </p>

                <p className="mt-2 text-lg font-semibold">
                  {result.rendererMode === "webgpu"
                    ? "WebGPU"
                    : result.rendererMode === "canvas"
                      ? "Canvas"
                      : "No effects"}
                </p>
              </div>

              <div className="rounded-lg bg-neutral-950 p-4">
                <p className="text-xs text-neutral-500">
                  Processing time
                </p>

                <p className="mt-2 text-lg font-semibold">
                  {(result.processingTimeMs / 1000).toFixed(2)}s
                </p>
              </div>

              <div className="rounded-lg bg-neutral-950 p-4">
                <p className="text-xs text-neutral-500">
                  Output size
                </p>

                <p className="mt-2 text-lg font-semibold">
                  {(result.sizeBytes / 1048576).toFixed(2)} MiB
                </p>
              </div>

              <div className="rounded-lg bg-neutral-950 p-4">
                <p className="text-xs text-neutral-500">
                  Requested duration
                </p>

                <p className="mt-2 text-lg font-semibold">
                  {(result.durationUs / 1_000_000).toFixed(2)}s
                </p>
              </div>

              <div className="rounded-lg bg-neutral-950 p-4">
                <p className="text-xs text-neutral-500">
                  Rendering speed
                </p>

                <p className="mt-2 text-lg font-semibold">
                  {result.processingTimeMs > 0
                    ? (
                        (result.durationUs / 1000) /
                        result.processingTimeMs
                      ).toFixed(2) + "×"
                    : "N/A"}
                </p>
              </div>

              <div className="rounded-lg bg-neutral-950 p-4">
                <p className="text-xs text-neutral-500">
                  Actual resolution
                </p>

                <p className="mt-2 text-lg font-semibold">
                  {outputMetadata
                    ? `${outputMetadata.width} × ${outputMetadata.height}`
                    : "Reading..."}
                </p>
              </div>
            </div>

            {outputMetadata && (
              <p className="text-sm text-neutral-400">
                Actual video duration:{" "}
                {outputMetadata.duration.toFixed(3)} seconds
              </p>
            )}

            {/* Download */}

            <a
              href={url}
              download="aura-export.mp4"
              className="inline-block rounded-lg bg-white px-6 py-3 font-medium text-black"
            >
              Download MP4
            </a>
          </section>
        )}

        <footer className="border-t border-neutral-800 pt-5 text-sm text-neutral-600">
          AURA Media Engine — Local-first video processing
        </footer>

      </div>
    </main>
  );
}

