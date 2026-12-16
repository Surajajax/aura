"use client";

import { useEffect, useRef, useState } from "react";

import {
  importMedia,
  type ImportedMedia,
} from "@/engines/media/import";

import { analyzeMedia } from "@/engines/ai/analyze";

import type { AssetAnalysis } from "@/contracts/analysis";

export default function AITestPage() {
  const [file, setFile] = useState<File | null>(
    null
  );

  const [media, setMedia] =
    useState<ImportedMedia | null>(null);

  const [analysis, setAnalysis] =
    useState<AssetAnalysis | null>(null);

  const [consent, setConsent] = useState(false);

  const [loading, setLoading] = useState(false);

  const [status, setStatus] = useState("");

  const [error, setError] = useState("");

  const controller = useRef<AbortController | null>(
    null
  );

  useEffect(() => {
    return () => controller.current?.abort();
  }, []);

  async function handleAnalyze() {
    if (!file || !consent || controller.current) {
      return;
    }

    const abortController = new AbortController();

    controller.current = abortController;

    const signal = abortController.signal;

    setLoading(true);
    setError("");
    setAnalysis(null);
    setMedia(null);

    try {
      setStatus("Extracting video frames locally...");

      const imported = await importMedia(file, 6);

      signal.throwIfAborted();

      setMedia(imported);

      setStatus("Analyzing visual content with AI...");

      const result = await analyzeMedia(
        imported,
        consent,
        signal
      );

      signal.throwIfAborted();

      setAnalysis(result);

      setStatus("Analysis completed");

      console.log("AURA AI Analysis:", result);
    } catch (error) {
      setStatus("");

      setError(
        signal.aborted
          ? "Analysis cancelled"
          : error instanceof Error
            ? error.message
            : "Analysis failed"
      );
    } finally {
      controller.current = null;
      setLoading(false);
    }
  }

  return (
    <main className="min-h-screen bg-neutral-950 p-8 text-white">

      <div className="mx-auto max-w-5xl space-y-6">

        <header className="space-y-2">

          <h1 className="text-3xl font-bold">
            AURA — Visual Intelligence
          </h1>

          <p className="text-neutral-400">
            AI-powered understanding of video content
          </p>

        </header>

        <section className="space-y-4 rounded-xl border border-neutral-800 bg-neutral-900 p-5">

          <h2 className="text-lg font-semibold">
            Source Video
          </h2>

          <input
            type="file"
            accept="video/mp4,.mp4"
            disabled={loading}
            className="block w-full rounded-lg border border-neutral-700 p-4"
            onChange={(event) => {
              setFile(
                event.target.files?.[0] ?? null
              );

              setAnalysis(null);
              setMedia(null);
              setConsent(false);
              setError("");
              setStatus("");
            }}
          />

          {file && (
            <div className="text-sm text-neutral-400">
              <p>{file.name}</p>

              <p>
                {(file.size / 1048576).toFixed(2)} MiB
              </p>
            </div>
          )}

          <div className="rounded-lg border border-neutral-700 bg-neutral-950 p-4">

            <p className="text-sm text-neutral-400">
              AURA extracts up to six JPEG frames locally.
              Only the sampled images and their timing
              metadata are sent to Google Gemini.
              Free-tier submissions may be used by Google
              to improve its products. Do not submit
              private or confidential footage.
            </p>

            <label className="mt-4 flex items-start gap-3 text-sm">

              <input
                type="checkbox"
                checked={consent}
                disabled={loading}
                onChange={(event) =>
                  setConsent(event.target.checked)
                }
              />

              I authorize sending these video samples
              for cloud AI analysis.

            </label>

          </div>

          <div className="flex gap-3">

            <button
              disabled={!file || !consent || loading}
              onClick={() => void handleAnalyze()}
              className="rounded-lg bg-white px-5 py-3 font-medium text-black disabled:opacity-40"
            >
              {loading
                ? "Analyzing..."
                : "Analyze Video"}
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

        </section>

        {status && (
          <p
            aria-live="polite"
            className="text-sm text-neutral-400"
          >
            {status}
          </p>
        )}

        {error && (
          <p
            role="alert"
            className="rounded-lg bg-red-950/30 p-4 text-red-400"
          >
            {error}
          </p>
        )}

        {media && (
          <section className="space-y-3 rounded-xl border border-neutral-800 bg-neutral-900 p-5">

            <h2 className="text-lg font-semibold">
              Local Media Processing
            </h2>

            <div className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-3">

              <p>
                Frames: {media.frames.length}
              </p>

              <p>
                Extraction: {media.processingTimeMs} ms
              </p>

              <p>
                JPEG payload:{" "}
                {(
                  media.frames.reduce(
                    (total, frame) =>
                      total + frame.image.size,
                    0
                  ) / 1024
                ).toFixed(2)} KiB
              </p>

              <p>
                Duration:{" "}
                {(
                  media.asset.durationUs / 1_000_000
                ).toFixed(2)}s
              </p>

              <p>
                Resolution:{" "}
                {media.asset.width} ×{" "}
                {media.asset.height}
              </p>

            </div>

          </section>
        )}

        {analysis && (
          <>

            <section className="space-y-4 rounded-xl border border-neutral-800 bg-neutral-900 p-5">

              <h2 className="text-xl font-semibold">
                Video Understanding
              </h2>

              <p className="leading-relaxed text-neutral-300">
                {analysis.summary}
              </p>

              <p className="text-sm text-neutral-400">
                Category: {analysis.category}
              </p>

              <div className="grid grid-cols-2 gap-4 text-sm">

                <p>
                  Model: {analysis.model}
                </p>

                <p>
                  Analysis time:{" "}
                  {(
                    analysis.processingTimeMs / 1000
                  ).toFixed(2)}s
                </p>

                {analysis.usage && (
                  <>
                    <p>
                      Input tokens:{" "}
                      {analysis.usage.inputTokens}
                    </p>

                    <p>
                      Output tokens:{" "}
                      {analysis.usage.outputTokens}
                    </p>

                    <p>
                      Total tokens:{" "}
                      {analysis.usage.totalTokens}
                    </p>
                  </>
                )}

              </div>

            </section>

            <section className="space-y-4">

              <h2 className="text-xl font-semibold">
                Timestamped Visual Observations
              </h2>

              {analysis.observations.map(
                (observation) => (
                  <article
                    key={observation.frameIndex}
                    className="space-y-3 rounded-xl border border-neutral-800 bg-neutral-900 p-5"
                  >

                    <div className="flex flex-wrap justify-between gap-2">

                      <h3 className="font-semibold">
                        Frame{" "}
                        {observation.frameIndex + 1}
                      </h3>

                      <span className="font-mono text-sm text-neutral-400">
                        {(
                          observation.timestampUs /
                          1_000_000
                        ).toFixed(2)}s
                      </span>

                    </div>

                    <p className="text-neutral-300">
                      {observation.description}
                    </p>

                    <div className="space-y-1 text-sm text-neutral-400">

                      <p>
                        Setting: {observation.setting}
                      </p>

                      <p>
                        Subjects:{" "}
                        {observation.subjects.join(", ")}
                      </p>

                      <p>
                        Shot: {observation.shotType}
                      </p>

                      <p>
                        Visual quality:{" "}
                        {observation.visualQuality}
                      </p>

                    </div>

                    <div className="flex flex-wrap gap-2">

                      {observation.tags.map(
                        (tag, index) => (
                          <span
                            key={`${tag}-${index}`}
                            className="rounded-full bg-neutral-800 px-3 py-1 text-xs"
                          >
                            {tag}
                          </span>
                        )
                      )}

                    </div>

                  </article>
                )
              )}

            </section>

            <section className="space-y-3">

              <h2 className="text-xl font-semibold">
                Structured AI Context
              </h2>

              <pre className="overflow-auto rounded-xl bg-neutral-900 p-5 text-xs">
                {JSON.stringify(analysis, null, 2)}
              </pre>

            </section>

          </>
        )}

      </div>

    </main>
  );
}