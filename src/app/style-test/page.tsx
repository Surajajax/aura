"use client";

import { useEffect, useRef, useState } from "react";

import { importMedia } from "@/engines/media/import";

import {
  analyzeReferenceStyle,
} from "@/engines/style/analyze";

import { exportVideo } from "@/engines/export/exporter";

type StyleResult = Awaited<
  ReturnType<typeof analyzeReferenceStyle>
>;

export default function StyleTestPage() {
  const [source, setSource] =
    useState<File | null>(null);

  const [reference, setReference] =
    useState<File | null>(null);

  const [result, setResult] =
    useState<StyleResult | null>(null);

  const [durationUs, setDurationUs] = useState(0);

  const [loading, setLoading] = useState(false);

  const [status, setStatus] = useState("");

  const [error, setError] = useState("");

  const [progress, setProgress] = useState(0);

  const [url, setUrl] = useState("");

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

  function clearResults() {
    setResult(null);
    setUrl("");
    setError("");
    setStatus("");
    setProgress(0);
  }

  async function handleAnalyze() {
    if (!source || !reference || controller.current) {
      return;
    }

    const abortController = new AbortController();

    controller.current = abortController;

    const signal = abortController.signal;

    setLoading(true);
    clearResults();

    try {
      setStatus("Analyzing source footage...");

      const sourceMedia = await importMedia(source, 6);

      signal.throwIfAborted();

      setStatus("Analyzing reference footage...");

      const referenceMedia = await importMedia(
        reference,
        6
      );

      signal.throwIfAborted();

      setStatus("Matching visual characteristics...");

      const analysis = await analyzeReferenceStyle(
        sourceMedia,
        referenceMedia,
        signal
      );

      signal.throwIfAborted();

      setResult(analysis);

      setDurationUs(
        sourceMedia.asset.durationUs
      );

      setStatus("Reference style analysis completed");

      console.log("AURA Style Analysis:", analysis);
    } catch (error) {
      setStatus("");

      setError(
        signal.aborted
          ? "Analysis cancelled"
          : error instanceof Error
            ? error.message
            : "Style analysis failed"
      );
    } finally {
      controller.current = null;
      setLoading(false);
    }
  }

  async function handleExport() {
    if (!source || !result || controller.current) {
      return;
    }

    const abortController = new AbortController();

    controller.current = abortController;

    const signal = abortController.signal;

    setLoading(true);
    setError("");
    setUrl("");
    setProgress(0);

    try {
      setStatus("Applying reference style...");

      const exported = await exportVideo(source, {
        startUs: 0,

        endUs: Math.min(
          10_000_000,
          durationUs
        ),

        effects: result.effects,

        signal,

        onProgress: setProgress,
      });

      signal.throwIfAborted();

      setUrl(URL.createObjectURL(exported.blob));

      setStatus(
        `Export completed using ${exported.rendererMode}`
      );

      console.log("AURA Styled Export:", exported);
    } catch (error) {
      setStatus("");

      setError(
        signal.aborted
          ? "Export cancelled"
          : error instanceof Error
            ? error.message
            : "Styled export failed"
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
            AURA — Style Intelligence
          </h1>

          <p className="text-neutral-400">
            Reference-based visual style matching
          </p>
        </header>

        <div className="grid gap-4 md:grid-cols-2">

          <section className="space-y-4 rounded-xl border border-neutral-800 bg-neutral-900 p-5">

            <h2 className="text-lg font-semibold">
              Source Footage
            </h2>

            <input
              type="file"
              accept="video/mp4,.mp4"
              disabled={loading}
              onChange={(event) => {
                setSource(
                  event.target.files?.[0] ?? null
                );

                clearResults();
              }}
              className="block w-full rounded-lg border border-neutral-700 p-3"
            />

            {source && (
              <p className="text-sm text-neutral-400">
                {source.name}
              </p>
            )}

          </section>

          <section className="space-y-4 rounded-xl border border-neutral-800 bg-neutral-900 p-5">

            <h2 className="text-lg font-semibold">
              Reference Video
            </h2>

            <input
              type="file"
              accept="video/mp4,.mp4"
              disabled={loading}
              onChange={(event) => {
                setReference(
                  event.target.files?.[0] ?? null
                );

                clearResults();
              }}
              className="block w-full rounded-lg border border-neutral-700 p-3"
            />

            {reference && (
              <p className="text-sm text-neutral-400">
                {reference.name}
              </p>
            )}

          </section>

        </div>

        <p className="text-sm text-neutral-400">
          Colour analysis runs locally.
          No video frames are sent to an AI provider.
        </p>

        <div className="flex flex-wrap gap-3">

          <button
            disabled={!source || !reference || loading}
            onClick={() => void handleAnalyze()}
            className="rounded-lg bg-white px-5 py-3 font-medium text-black disabled:opacity-40"
          >
            Analyze Reference Style
          </button>

          {result && (
            <button
              disabled={loading}
              onClick={() => void handleExport()}
              className="rounded-lg border border-neutral-600 px-5 py-3 disabled:opacity-40"
            >
              Apply Style & Export
            </button>
          )}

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

        {status && (
          <p aria-live="polite" className="text-neutral-400">
            {status}
          </p>
        )}

        {loading && (
          <progress
            value={progress}
            max={1}
            className="w-full"
          />
        )}

        {error && (
          <p role="alert" className="text-red-400">
            {error}
          </p>
        )}

        {result && (
          <>

            <section className="space-y-4 rounded-xl border border-neutral-800 bg-neutral-900 p-5">

              <h2 className="text-xl font-semibold">
                Visual Statistics
              </h2>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">

                  <thead>
                    <tr className="text-neutral-400">
                      <th className="p-3">Metric</th>
                      <th className="p-3">Source</th>
                      <th className="p-3">Reference</th>
                    </tr>
                  </thead>

                  <tbody>
                    {(
                      [
                        "brightness",
                        "contrast",
                        "chroma",
                      ] as const
                    ).map((metric) => (
                      <tr
                        key={metric}
                        className="border-t border-neutral-800"
                      >
                        <td className="p-3 capitalize">
                          {metric}
                        </td>

                        <td className="p-3 font-mono">
                          {result.sourceStatistics[
                            metric
                          ].toFixed(3)}
                        </td>

                        <td className="p-3 font-mono">
                          {result.referenceStatistics[
                            metric
                          ].toFixed(3)}
                        </td>
                      </tr>
                    ))}
                  </tbody>

                </table>
              </div>

              <p className="text-sm text-neutral-400">
                Style processing time:{" "}
                {result.processingTimeMs} ms
              </p>

              <p className="text-sm text-neutral-400">
                AI tokens consumed: 0
              </p>

            </section>

            <section className="space-y-4 rounded-xl border border-neutral-800 bg-neutral-900 p-5">

              <h2 className="text-xl font-semibold">
                Generated Style Parameters
              </h2>

              <div className="grid grid-cols-3 gap-3">

                {Object.entries(result.effects).map(
                  ([key, value]) => (
                    <div
                      key={key}
                      className="rounded-lg bg-neutral-950 p-4"
                    >
                      <p className="text-xs capitalize text-neutral-400">
                        {key}
                      </p>

                      <p className="mt-2 text-xl font-semibold">
                        {value.toFixed(3)}
                      </p>
                    </div>
                  )
                )}

              </div>

              <pre className="overflow-auto rounded-lg bg-neutral-950 p-4 text-xs">
                {JSON.stringify(
                  result.profile,
                  null,
                  2
                )}
              </pre>

            </section>

          </>
        )}

        {url && (
          <section className="space-y-4 rounded-xl border border-neutral-800 bg-neutral-900 p-5">

            <h2 className="text-xl font-semibold">
              Styled Video
            </h2>

            <video
              src={url}
              controls
              playsInline
              className="w-full rounded-lg bg-black"
            />

            <a
              href={url}
              download="aura-reference-style.mp4"
              className="inline-block rounded-lg bg-white px-5 py-3 text-black"
            >
              Download Styled MP4
            </a>

          </section>
        )}

      </div>
    </main>
  );
}