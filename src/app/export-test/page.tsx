"use client";

import { useEffect, useRef, useState } from "react";
import { exportVideo } from "@/engines/export/exporter";

export default function ExportTestPage() {
  const [file, setFile] = useState<File | null>(null);
  const [start, setStart] = useState(0);
  const [end, setEnd] = useState(10);

  const [progress, setProgress] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [url, setUrl] = useState("");

  const [result, setResult] = useState<{
    sizeBytes: number;
    processingTimeMs: number;
    durationUs: number;
  } | null>(null);

  const controller = useRef<AbortController | null>(
    null
  );

  useEffect(() => {
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [url]);

  useEffect(() => {
    return () => controller.current?.abort();
  }, []);

  async function handleExport() {
    if (!file || controller.current) return;

    const abortController = new AbortController();
    controller.current = abortController;

    setLoading(true);
    setProgress(0);
    setError("");
    setUrl("");
    setResult(null);

    try {
      const exported = await exportVideo(file, {
        startUs: Math.round(start * 1_000_000),
        endUs: Math.round(end * 1_000_000),

        signal: abortController.signal,
        onProgress: setProgress,
      });

      abortController.signal.throwIfAborted();

      setUrl(URL.createObjectURL(exported.blob));
      setResult(exported);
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
      <div className="mx-auto max-w-4xl space-y-6">
        <h1 className="text-3xl font-bold">
          AURA — Export Engine
        </h1>

        <p className="text-neutral-400">
          Browser-native MP4 rendering
        </p>

        <input
          type="file"
          accept="video/mp4,.mp4"
          disabled={loading}
          onChange={(event) =>
            setFile(event.target.files?.[0] ?? null)
          }
          className="block w-full rounded-lg border p-4"
        />

        <div className="flex gap-4">
          <label>
            Start time (seconds)
            <input
              type="number"
              min={0}
              step={0.1}
              value={start}
              disabled={loading}
              onChange={(e) =>
                setStart(Number(e.target.value))
              }
              className="block rounded border bg-neutral-900 p-2"
            />
          </label>

          <label>
            End time (seconds)
            <input
              type="number"
              min={0}
              step={0.1}
              value={end}
              disabled={loading}
              onChange={(e) =>
                setEnd(Number(e.target.value))
              }
              className="block rounded border bg-neutral-900 p-2"
            />
          </label>
        </div>

        <div className="flex gap-3">
          <button
            disabled={!file || loading}
            onClick={() => void handleExport()}
            className="rounded-lg bg-white px-5 py-3 text-black disabled:opacity-40"
          >
            Export MP4
          </button>

          {loading && (
            <button
              onClick={() =>
                controller.current?.abort()
              }
              className="rounded-lg border px-5 py-3"
            >
              Cancel
            </button>
          )}
        </div>

        {loading && (
          <div>
            <progress
              value={progress}
              max={1}
              className="w-full"
            />

            <p>
              Rendering: {Math.floor(progress * 100)}%
            </p>
          </div>
        )}

        {error && (
          <p className="text-red-400">{error}</p>
        )}

        {result && url && (
          <div className="space-y-4">
            <h2 className="text-xl font-semibold">
              Export completed
            </h2>

            <video
              src={url}
              controls
              className="w-full rounded-lg"
            />

            <p>
              Processing time: {result.processingTimeMs} ms
            </p>

            <p>
              Requested duration:{" "}
              {result.durationUs / 1_000_000}s
            </p>

            <p>
              Output size:{" "}
              {(result.sizeBytes / 1048576).toFixed(2)} MiB
            </p>

            <a
              href={url}
              download="aura-export.mp4"
              className="inline-block rounded-lg bg-white px-5 py-3 text-black"
            >
              Download MP4
            </a>
          </div>
        )}
      </div>
    </main>
  );
}