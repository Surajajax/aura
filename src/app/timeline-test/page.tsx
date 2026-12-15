"use client";

import { useEffect, useRef, useState } from "react";

import { importMedia } from "@/engines/media/import";
import { exportTimeline } from "@/engines/export/timeline-exporter";

import type { Project } from "@/contracts/project";

import {
  DEFAULT_EFFECTS,
  type TimelineClip,
} from "@/contracts/timeline";

type ExportResult = Awaited<
  ReturnType<typeof exportTimeline>
>;

export default function TimelineTestPage() {
  const [files, setFiles] = useState<File[]>([]);
  const [progress, setProgress] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [url, setUrl] = useState("");

  const [result, setResult] =
    useState<ExportResult | null>(null);

  const [project, setProject] =
    useState<Project | null>(null);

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
    if (
      files.length < 2 ||
      files.length > 5 ||
      controller.current
    ) {
      return;
    }

    const abortController = new AbortController();

    controller.current = abortController;

    const signal = abortController.signal;

    setLoading(true);
    setProgress(0);
    setError("");
    setResult(null);
    setUrl("");
    setProject(null);

    try {
      const assets: Project["assets"] = [];

      const clips: TimelineClip[] = [];

      const mediaFiles = new Map<string, File>();

      let timelineStartUs = 0;

      let totalSourceDurationUs = 0;

      for (let index = 0; index < files.length; index++) {
        signal.throwIfAborted();

        const file = files[index];

        const imported = await importMedia(file, 1);

        signal.throwIfAborted();

        const asset = imported.asset;

        assets.push(asset);

        mediaFiles.set(asset.id, file);

        totalSourceDurationUs += asset.durationUs;

        if (totalSourceDurationUs > 120_000_000) {
          throw new Error(
            "Combined source duration exceeds 120 seconds"
          );
        }

        // Use up to five seconds from each source.
        const durationUs = Math.min(
          5_000_000,
          asset.durationUs
        );

        const effects =
          index % 3 === 0
            ? { ...DEFAULT_EFFECTS }
            : index % 3 === 1
              ? {
                  brightness: 0,
                  contrast: 1.2,
                  saturation: 0,
                }
              : {
                  brightness: 0.03,
                  contrast: 1.25,
                  saturation: 0.65,
                };

        clips.push({
          id: crypto.randomUUID(),
          assetId: asset.id,
          sourceInUs: 0,
          sourceOutUs: durationUs,
          timelineStartUs,
          effects,
          audioGain: 1,
        });

        timelineStartUs += durationUs;
      }

      const nextProject: Project = {
        id: crypto.randomUUID(),
        name: "AURA Timeline Test",
        schemaVersion: 1,
        revision: 0,
        assets,
        referenceAssetId: null,
        styleProfile: null,

        timeline: {
          fps: 30,
          durationUs: timelineStartUs,
          clips,
        },
      };

      setProject(nextProject);

      const exported = await exportTimeline(
        nextProject,
        mediaFiles,
        {
          signal,
          onProgress: setProgress,
        }
      );

      signal.throwIfAborted();

      setResult(exported);

      setUrl(URL.createObjectURL(exported.blob));

      console.log("AURA Timeline Export:", exported);
    } catch (error) {
      setError(
        signal.aborted
          ? "Export cancelled"
          : error instanceof Error
            ? error.message
            : "Timeline export failed"
      );
    } finally {
      controller.current = null;
      setLoading(false);
    }
  }

  return (
    <main className="min-h-screen bg-neutral-950 p-8 text-white">
      <div className="mx-auto max-w-5xl space-y-6">

        <h1 className="text-3xl font-bold">
          AURA — Timeline Engine
        </h1>

        <p className="text-neutral-400">
          Multi-clip video rendering and audio synchronization
        </p>

        <section className="space-y-4 rounded-xl border border-neutral-800 bg-neutral-900 p-5">
          <h2 className="text-lg font-semibold">
            Source Videos
          </h2>

          <input
            type="file"
            accept="video/mp4,.mp4"
            multiple
            disabled={loading}
            onChange={(event) => {
              const selected = Array.from(
                event.target.files ?? []
              );

              setFiles(selected);
              setProject(null);
              setResult(null);
              setUrl("");

              setError(
                selected.length < 2 ||
                selected.length > 5
                  ? "Select two to five MP4 videos"
                  : ""
              );
            }}
            className="block w-full rounded-lg border border-neutral-700 p-4"
          />

          {files.map((file, index) => (
            <div
              key={`${file.name}-${index}`}
              className="rounded-lg bg-neutral-950 p-3"
            >
              <p>
                Clip {index + 1}: {file.name}
              </p>

              <p className="text-sm text-neutral-400">
                {(file.size / 1048576).toFixed(2)} MiB
              </p>
            </div>
          ))}

          <button
            disabled={loading || files.length < 2}
            onClick={() => {
              setFiles((previous) =>
                [...previous].reverse()
              );

              setProject(null);
              setResult(null);
              setUrl("");
            }}
            className="rounded-lg border border-neutral-700 px-4 py-2 disabled:opacity-40"
          >
            Reverse clip order
          </button>
        </section>

        {project && (
          <section className="space-y-4 rounded-xl border border-neutral-800 bg-neutral-900 p-5">
            <h2 className="text-lg font-semibold">
              Timeline
            </h2>

            <div className="flex h-24 gap-1 overflow-hidden rounded-lg">
              {project.timeline.clips.map(
                (clip, index) => (
                  <div
                    key={clip.id}
                    className="flex flex-col justify-center overflow-hidden rounded bg-blue-900 p-3"
                    style={{
                      flex:
                        clip.sourceOutUs -
                        clip.sourceInUs,
                    }}
                  >
                    <p className="font-medium">
                      Clip {index + 1}
                    </p>

                    <p className="text-xs">
                      {[
                        "Original",
                        "Black & White",
                        "Cinematic",
                      ][index % 3]}
                    </p>
                  </div>
                )
              )}
            </div>

            <p>
              Duration:{" "}
              {(
                project.timeline.durationUs / 1_000_000
              ).toFixed(2)}s
            </p>
          </section>
        )}

        <div className="flex gap-3">
          <button
            disabled={
              loading ||
              files.length < 2 ||
              files.length > 5
            }
            onClick={() => void handleExport()}
            className="rounded-lg bg-white px-5 py-3 font-medium text-black disabled:opacity-40"
          >
            {loading
              ? "Processing..."
              : "Export Timeline"}
          </button>

          {loading && (
            <button
              onClick={() =>
                controller.current?.abort()
              }
              className="rounded-lg border border-red-500 px-5 py-3 text-red-400"
            >
              Cancel
            </button>
          )}
        </div>

        {loading && (
          <div className="space-y-2">
            <progress
              value={progress}
              max={1}
              className="w-full"
            />

            <p>
              Rendering:{" "}
              {Math.floor(progress * 100)}%
            </p>
          </div>
        )}

        {error && (
          <p role="alert" className="text-red-400">
            {error}
          </p>
        )}

        {result && url && (
          <section className="space-y-4 rounded-xl border border-neutral-800 bg-neutral-900 p-5">

            <h2 className="text-xl font-semibold">
              Timeline Export Completed
            </h2>

            <video
              src={url}
              controls
              playsInline
              className="w-full rounded-lg bg-black"
              onLoadedMetadata={(event) => {
                const video = event.currentTarget;

                console.log("Actual output:", {
                  width: video.videoWidth,
                  height: video.videoHeight,
                  duration: video.duration,
                });
              }}
            />

            <div className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-3">
              <p>Clips: {result.clipCount}</p>

              <p>Frames: {result.frameCount}</p>

              <p>
                Duration:{" "}
                {result.durationUs / 1_000_000}s
              </p>

              <p>
                Renderers:{" "}
                {result.rendererModes.join(", ")}
              </p>

              <p>
                Processing:{" "}
                {(result.processingTimeMs / 1000).toFixed(2)}s
              </p>

              <p>
                Size:{" "}
                {(result.sizeBytes / 1048576).toFixed(2)} MiB
              </p>

              <p>
                Audio track:{" "}
                {result.hasAudio ? "Yes" : "No"}
              </p>
            </div>

            <a
              href={url}
              download="aura-timeline.mp4"
              className="inline-block rounded-lg bg-white px-5 py-3 text-black"
            >
              Download MP4
            </a>
          </section>
        )}

      </div>
    </main>
  );
}