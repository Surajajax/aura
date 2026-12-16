"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import {
  importMedia,
  type ImportedMedia,
} from "@/engines/media/import";

import {
  analyzeMediaCached,
} from "@/engines/ai/cached-analysis";

import {
  analysisCache,
} from "@/engines/context/cache";

import {
  buildPlannerContext,
} from "@/engines/context/selector";

import type {
  AssetAnalysis,
} from "@/contracts/analysis";

type CachedAnalysisResult = Awaited<
  ReturnType<typeof analyzeMediaCached>
>;

export default function AITestPage() {
  const [file, setFile] =
    useState<File | null>(null);

  const [media, setMedia] =
    useState<ImportedMedia | null>(null);

  const [analysis, setAnalysis] =
    useState<AssetAnalysis | null>(null);

  const [cacheResult, setCacheResult] =
    useState<CachedAnalysisResult | null>(null);

  const [cacheSize, setCacheSize] = useState(0);

  const [consent, setConsent] = useState(false);

  const [loading, setLoading] = useState(false);

  const [status, setStatus] = useState("");

  const [error, setError] = useState("");

  const [instruction, setInstruction] = useState(
    "Show the police officers walking"
  );

  const [observationBudget, setObservationBudget] =
    useState(3);

  const controller = useRef<AbortController | null>(
    null
  );

  // Cancel analysis when the page unmounts.
  useEffect(() => {
    return () => controller.current?.abort();
  }, []);

  // Build optimized context locally whenever
  // the instruction or observation budget changes.
  const plannerContext = useMemo(() => {
    if (!analysis || !instruction.trim()) {
      return null;
    }

    return buildPlannerContext(
      [analysis],
      instruction,
      observationBudget
    );
  }, [
    analysis,
    instruction,
    observationBudget,
  ]);

  function clearResults() {
    setAnalysis(null);
    setMedia(null);
    setCacheResult(null);
    setError("");
    setStatus("");
  }

  function clearCache() {
    analysisCache.clear();

    setCacheSize(0);

    setStatus(
      "Analysis cache cleared. The next analysis will contact Gemini."
    );
  }

  async function handleAnalyze() {
    if (!file || !consent || controller.current) {
      return;
    }

    const abortController = new AbortController();

    controller.current = abortController;

    const signal = abortController.signal;

    setLoading(true);

    clearResults();

    try {
      // Step 1: Extract frames locally.
      setStatus(
        "Extracting video frames locally..."
      );

      const imported = await importMedia(file, 6);

      signal.throwIfAborted();

      setMedia(imported);

      // Step 2: Check cache and contact Gemini
      // only when required.
      setStatus(
        "Checking analysis cache..."
      );

      const cachedResult = await analyzeMediaCached(
        imported,
        consent,
        signal
      );

      signal.throwIfAborted();

      // Step 3: Save analysis result.
      const result = cachedResult.analysis;

      setAnalysis(result);

      setCacheResult(cachedResult);

      setCacheSize(analysisCache.size);

      // Step 4: Report cache status.
      setStatus(
        cachedResult.cacheHit
          ? `Cache hit — reused analysis in ${cachedResult.processingTimeMs} ms. No new AI tokens consumed.`
          : "Analysis completed using Gemini"
      );

      // Step 5: Development diagnostics.
      console.log("AURA AI Analysis:", result);

      console.log("AURA Cache:", {
        cacheHit: cachedResult.cacheHit,

        providerTokensThisCall:
          cachedResult.providerTokensThisCall,

        processingTimeMs:
          cachedResult.processingTimeMs,

        cacheEntries: analysisCache.size,
      });

      if (instruction.trim()) {
        const context = buildPlannerContext(
          [result],
          instruction,
          observationBudget
        );

        console.log(
          "AURA Optimized Context:",
          context.context
        );

        console.table(context.metrics);
      }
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

  async function copyContext() {
    if (!plannerContext) return;

    try {
      await navigator.clipboard.writeText(
        JSON.stringify(
          plannerContext.context,
          null,
          2
        )
      );

      setError("");

      setStatus(
        "Optimized planner context copied to clipboard"
      );
    } catch {
      setError(
        "Unable to copy context to clipboard"
      );
    }
  }

  return (
    <main className="min-h-screen bg-neutral-950 p-8 text-white">

      <div className="mx-auto max-w-6xl space-y-6">

        {/* Header */}

        <header className="space-y-2">

          <h1 className="text-3xl font-bold">
            AURA — Visual Intelligence
          </h1>

          <p className="text-neutral-400">
            AI-powered video understanding, context
            engineering and token optimization
          </p>

        </header>

        {/* Source video */}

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

              setConsent(false);

              clearResults();
            }}
          />

          {file && (
            <div className="space-y-1 text-sm text-neutral-400">

              <p>{file.name}</p>

              <p>
                Size:{" "}
                {(file.size / 1048576).toFixed(2)} MiB
              </p>

            </div>
          )}

          {/* Privacy and consent */}

          <div className="rounded-lg border border-neutral-700 bg-neutral-950 p-4">

            <p className="text-sm leading-relaxed text-neutral-400">
              AURA extracts up to six JPEG frames
              locally. On a cache miss, sampled
              images and timing metadata are sent
              to Google Gemini.

              Free-tier submissions may be used
              by Google to improve its products.

              Do not submit private or
              confidential footage.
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

          {/* Actions */}

          <div className="flex flex-wrap gap-3">

            <button
              disabled={!file || !consent || loading}
              onClick={() => void handleAnalyze()}
              className="rounded-lg bg-white px-5 py-3 font-medium text-black disabled:opacity-40"
            >
              {loading
                ? "Analyzing..."
                : "Analyze Video"}
            </button>

            <button
              disabled={loading}
              onClick={clearCache}
              className="rounded-lg border border-neutral-700 px-5 py-3 text-sm disabled:opacity-40"
            >
              Clear Analysis Cache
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

        {/* Status and errors */}

        {status && (
          <div
            aria-live="polite"
            className="rounded-lg border border-neutral-800 bg-neutral-900 p-4 text-sm text-neutral-300"
          >
            {status}
          </div>
        )}

        {error && (
          <p
            role="alert"
            className="rounded-lg bg-red-950/30 p-4 text-red-400"
          >
            {error}
          </p>
        )}

        {/* Local media processing */}

        {media && (
          <section className="space-y-4 rounded-xl border border-neutral-800 bg-neutral-900 p-5">

            <h2 className="text-lg font-semibold">
              Local Media Processing
            </h2>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">

              {[
                [
                  "Extracted frames",
                  String(media.frames.length),
                ],

                [
                  "Extraction time",
                  `${media.processingTimeMs} ms`,
                ],

                [
                  "JPEG payload",
                  `${(
                    media.frames.reduce(
                      (total, frame) =>
                        total + frame.image.size,
                      0
                    ) / 1024
                  ).toFixed(2)} KiB`,
                ],

                [
                  "Video duration",
                  `${(
                    media.asset.durationUs /
                    1_000_000
                  ).toFixed(2)}s`,
                ],

                [
                  "Source resolution",
                  `${media.asset.width} × ${media.asset.height}`,
                ],

                [
                  "Original file size",
                  `${(
                    media.asset.sizeBytes / 1048576
                  ).toFixed(2)} MiB`,
                ],
              ].map(([label, value]) => (
                <div
                  key={label}
                  className="rounded-lg bg-neutral-950 p-4"
                >

                  <p className="text-xs text-neutral-500">
                    {label}
                  </p>

                  <p className="mt-2 text-lg font-semibold">
                    {value}
                  </p>

                </div>
              ))}

            </div>

          </section>
        )}

        {/* Cache performance */}

        {cacheResult && (
          <section className="space-y-4 rounded-xl border border-neutral-800 bg-neutral-900 p-5">

            <div className="flex flex-wrap items-center justify-between gap-3">

              <h2 className="text-xl font-semibold">
                Analysis Cache
              </h2>

              <span
                className={
                  cacheResult.cacheHit
                    ? "rounded-full bg-green-950 px-3 py-1 text-xs text-green-400"
                    : "rounded-full bg-neutral-800 px-3 py-1 text-xs text-neutral-300"
                }
              >
                {cacheResult.cacheHit
                  ? "CACHE HIT"
                  : "CACHE MISS"}
              </span>

            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">

              <div className="rounded-lg bg-neutral-950 p-4">

                <p className="text-xs text-neutral-500">
                  Analysis source
                </p>

                <p className="mt-2 text-lg font-semibold">
                  {cacheResult.cacheHit
                    ? "Local Cache"
                    : "Gemini"}
                </p>

              </div>

              <div className="rounded-lg bg-neutral-950 p-4">

                <p className="text-xs text-neutral-500">
                  Analysis request time
                </p>

                <p className="mt-2 text-lg font-semibold">
                  {cacheResult.processingTimeMs} ms
                </p>

              </div>

              <div className="rounded-lg bg-neutral-950 p-4">

                <p className="text-xs text-neutral-500">
                  New provider tokens
                </p>

                <p className="mt-2 text-lg font-semibold">
                  {cacheResult.providerTokensThisCall
                    ?? "Unavailable"}
                </p>

              </div>

              <div className="rounded-lg bg-neutral-950 p-4">

                <p className="text-xs text-neutral-500">
                  Estimated tokens avoided
                </p>

                <p className="mt-2 text-lg font-semibold">
                  {cacheResult.cacheHit
                    ? (
                        cacheResult.analysis.usage
                          ?.totalTokens ?? "Unavailable"
                      )
                    : 0}
                </p>

              </div>

              <div className="rounded-lg bg-neutral-950 p-4">

                <p className="text-xs text-neutral-500">
                  Cached entries
                </p>

                <p className="mt-2 text-lg font-semibold">
                  {cacheSize}/12
                </p>

              </div>

              <div className="rounded-lg bg-neutral-950 p-4">

                <p className="text-xs text-neutral-500">
                  Cache expiration
                </p>

                <p className="mt-2 text-lg font-semibold">
                  15 minutes
                </p>

              </div>

            </div>

            {cacheResult.cacheHit && (
              <div className="rounded-lg border border-green-900 bg-green-950/30 p-4 text-sm text-green-400">

                This analysis was retrieved locally.
                No new Gemini analysis request was made
                and no additional provider tokens
                were consumed.

              </div>
            )}

            <p className="text-xs text-neutral-500">

              Cache entries are stored in browser
              session memory. Reloading the page clears
              the cache.

              Request time excludes local frame
              extraction.

            </p>

          </section>
        )}

        {/* Video understanding */}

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

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">

                <div className="rounded-lg bg-neutral-950 p-4">

                  <p className="text-xs text-neutral-500">
                    Model
                  </p>

                  <p className="mt-2 break-all text-sm font-medium">
                    {analysis.model}
                  </p>

                </div>

                <div className="rounded-lg bg-neutral-950 p-4">

                  <p className="text-xs text-neutral-500">
                    Original analysis time
                  </p>

                  <p className="mt-2 text-lg font-semibold">
                    {(
                      analysis.processingTimeMs / 1000
                    ).toFixed(2)}s
                  </p>

                </div>

                {analysis.usage && (
                  <>

                    <div className="rounded-lg bg-neutral-950 p-4">

                      <p className="text-xs text-neutral-500">
                        Original input tokens
                      </p>

                      <p className="mt-2 text-lg font-semibold">
                        {analysis.usage.inputTokens}
                      </p>

                    </div>

                    <div className="rounded-lg bg-neutral-950 p-4">

                      <p className="text-xs text-neutral-500">
                        Original output tokens
                      </p>

                      <p className="mt-2 text-lg font-semibold">
                        {analysis.usage.outputTokens}
                      </p>

                    </div>

                    <div className="rounded-lg bg-neutral-950 p-4">

                      <p className="text-xs text-neutral-500">
                        Original total tokens
                      </p>

                      <p className="mt-2 text-lg font-semibold">
                        {analysis.usage.totalTokens}
                      </p>

                    </div>

                  </>
                )}

              </div>

              <p className="text-xs text-neutral-500">

                Original token counts describe the
                initial Gemini analysis, not additional
                tokens consumed on cache hits.

              </p>

            </section>

            {/* Context engineering */}

            <section className="space-y-5 rounded-xl border border-neutral-800 bg-neutral-900 p-5">

              <header className="space-y-2">

                <h2 className="text-xl font-semibold">
                  Context Engineering
                </h2>

                <p className="text-sm text-neutral-400">

                  Retrieve only visual observations
                  relevant to an editing instruction.

                  Context selection runs locally
                  without additional AI requests.

                </p>

              </header>

              <div className="space-y-2">

                <label
                  htmlFor="instruction"
                  className="text-sm font-medium"
                >
                  Editing Instruction
                </label>

                <textarea
                  id="instruction"
                  value={instruction}
                  maxLength={1000}
                  rows={3}
                  disabled={loading}
                  onChange={(event) =>
                    setInstruction(event.target.value)
                  }
                  placeholder="Describe how you want the video edited..."
                  className="block w-full resize-y rounded-lg border border-neutral-700 bg-neutral-950 p-4 text-sm"
                />

                <p className="text-right text-xs text-neutral-500">
                  {instruction.length}/1000
                </p>

              </div>

              {/* Example instructions */}

              <div className="flex flex-wrap gap-2">

                {[
                  "Show the police officers walking",
                  "Show people playing chess",
                  "Focus on close-up shots",
                  "Show the woman holding a document",
                  "Make a cinematic introduction",
                ].map((example) => (
                  <button
                    key={example}
                    disabled={loading}
                    onClick={() =>
                      setInstruction(example)
                    }
                    className="rounded-lg border border-neutral-700 px-3 py-2 text-xs text-neutral-300 hover:bg-neutral-800 disabled:opacity-40"
                  >
                    {example}
                  </button>
                ))}

              </div>

              {/* Context budget */}

              <div className="space-y-3">

                <div className="flex items-center justify-between">

                  <label
                    htmlFor="observation-budget"
                    className="text-sm font-medium"
                  >
                    Observation Budget
                  </label>

                  <span className="font-mono text-sm text-neutral-400">
                    {observationBudget} observations
                  </span>

                </div>

                <input
                  id="observation-budget"
                  type="range"
                  min={1}
                  max={Math.max(
                    1,
                    analysis.observations.length
                  )}
                  step={1}
                  value={Math.min(
                    observationBudget,
                    analysis.observations.length
                  )}
                  disabled={loading}
                  onChange={(event) =>
                    setObservationBudget(
                      Number(event.target.value)
                    )
                  }
                  className="w-full accent-white"
                />

                <div className="flex justify-between text-xs text-neutral-500">

                  <span>
                    Minimum context
                  </span>

                  <span>
                    Full context
                  </span>

                </div>

              </div>

              {/* Context optimization metrics */}

              {plannerContext && (
                <>

                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">

                    {[
                      [
                        "Available observations",
                        plannerContext.metrics
                          .totalObservations,
                      ],

                      [
                        "Selected observations",
                        plannerContext.metrics
                          .selectedObservations,
                      ],

                      [
                        "Original context",
                        `${(
                          plannerContext.metrics
                            .originalBytes / 1024
                        ).toFixed(2)} KiB`,
                      ],

                      [
                        "Optimized context",
                        `${(
                          plannerContext.metrics
                            .contextBytes / 1024
                        ).toFixed(2)} KiB`,
                      ],

                      [
                        "Payload reduction",
                        `${plannerContext.metrics.reductionPercent}%`,
                      ],

                      [
                        "New AI tokens",
                        0,
                      ],
                    ].map(([label, value]) => (
                      <div
                        key={label}
                        className="rounded-lg bg-neutral-950 p-4"
                      >

                        <p className="text-xs text-neutral-500">
                          {label}
                        </p>

                        <p className="mt-2 text-xl font-semibold">
                          {value}
                        </p>

                      </div>
                    ))}

                  </div>

                  {/* Payload comparison */}

                  <div className="space-y-4 rounded-lg bg-neutral-950 p-4">

                    <h3 className="text-sm font-medium">
                      Context Payload Comparison
                    </h3>

                    <div className="space-y-2">

                      <div className="flex justify-between text-xs text-neutral-400">

                        <span>Original context</span>

                        <span>
                          {plannerContext.metrics
                            .originalBytes} bytes
                        </span>

                      </div>

                      <div className="h-3 overflow-hidden rounded-full bg-neutral-800">

                        <div className="h-full w-full rounded-full bg-neutral-500" />

                      </div>

                    </div>

                    <div className="space-y-2">

                      <div className="flex justify-between text-xs text-neutral-400">

                        <span>Optimized context</span>

                        <span>
                          {plannerContext.metrics
                            .contextBytes} bytes
                        </span>

                      </div>

                      <div className="h-3 overflow-hidden rounded-full bg-neutral-800">

                        <div
                          className="h-full rounded-full bg-green-500 transition-all"
                          style={{
                            width: `${Math.min(
                              100,
                              (
                                plannerContext.metrics
                                  .contextBytes /
                                plannerContext.metrics
                                  .originalBytes
                              ) * 100
                            )}%`,
                          }}
                        />

                      </div>

                    </div>

                    <p className="text-xs text-neutral-500">

                      Payload reduction measures JSON
                      size, not actual model token
                      reduction.

                    </p>

                  </div>

                  {/* Selected context */}

                  <div className="space-y-3">

                    <h3 className="font-semibold">
                      Selected Visual Evidence
                    </h3>

                    {plannerContext.context.assets.flatMap(
                      (asset) =>
                        asset.observations.map(
                          (observation) => (
                            <article
                              key={`${asset.assetId}-${observation.frameIndex}`}
                              className="space-y-2 rounded-lg border border-neutral-700 bg-neutral-950 p-4"
                            >

                              <div className="flex flex-wrap items-center justify-between gap-2">

                                <h4 className="text-sm font-medium">

                                  Frame{" "}
                                  {observation.frameIndex + 1}

                                </h4>

                                <span className="font-mono text-xs text-neutral-400">

                                  {(
                                    observation.timestampUs /
                                    1_000_000
                                  ).toFixed(2)}s

                                </span>

                              </div>

                              <p className="text-sm text-neutral-300">
                                {observation.description}
                              </p>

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
                        )
                    )}

                  </div>

                  <div className="space-y-3">

                    <div className="flex flex-wrap items-center justify-between gap-3">

                      <h3 className="font-semibold">
                        Optimized Planner Context
                      </h3>

                      <button
                        onClick={() => void copyContext()}
                        className="rounded-lg border border-neutral-700 px-4 py-2 text-xs"
                      >
                        Copy Context
                      </button>

                    </div>

                    <pre className="max-h-96 overflow-auto rounded-lg bg-neutral-950 p-4 text-xs">

                      {JSON.stringify(
                        plannerContext.context,
                        null,
                        2
                      )}

                    </pre>

                  </div>

                </>
              )}

            </section>

            {/* All observations */}

            <section className="space-y-4">

              <h2 className="text-xl font-semibold">
                All Timestamped Visual Observations
              </h2>

              {analysis.observations.map(
                (observation) => {
                  const isSelected =
                    plannerContext?.context.assets.some(
                      (asset) =>
                        asset.assetId === analysis.assetId &&
                        asset.observations.some(
                          (selected) =>
                            selected.frameIndex ===
                            observation.frameIndex
                        )
                    ) ?? false;

                  return (
                    <article
                      key={observation.frameIndex}
                      className="space-y-3 rounded-xl border border-neutral-800 bg-neutral-900 p-5"
                    >

                      <div className="flex flex-wrap items-center justify-between gap-2">

                        <div className="flex items-center gap-3">

                          <h3 className="font-semibold">

                            Frame{" "}
                            {observation.frameIndex + 1}

                          </h3>

                          {isSelected && (
                            <span className="rounded-full bg-green-950 px-2 py-1 text-xs text-green-400">
                              Selected
                            </span>
                          )}

                        </div>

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
                  );
                }
              )}

            </section>

            {/* Complete structured analysis */}

            <details className="rounded-xl border border-neutral-800 bg-neutral-900 p-5">

              <summary className="cursor-pointer font-semibold">
                Complete Structured AI Analysis
              </summary>

              <pre className="mt-4 max-h-96 overflow-auto rounded-lg bg-neutral-950 p-4 text-xs">

                {JSON.stringify(
                  analysis,
                  null,
                  2
                )}

              </pre>

            </details>

          </>
        )}

        <footer className="border-t border-neutral-800 pt-5 text-sm text-neutral-600">

          AURA — Local-first video intelligence
          and context engineering

        </footer>

      </div>

    </main>
  );
}