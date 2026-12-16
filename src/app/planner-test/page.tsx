"use client";

import {
  useEffect,
  useRef,
  useState,
} from "react";

import type { Project } from "@/contracts/project";

import type {
  AssetAnalysis,
} from "@/contracts/analysis";

import {
  PlannerResponseSchema,
  type PlannerResponse,
} from "@/contracts/planner";

import { importMedia } from "@/engines/media/import";

import {
  analyzeMediaCached,
} from "@/engines/ai/cached-analysis";

import {
  createHistory,
  previewCommand,
  commitCommand,
} from "@/engines/timeline/history";

import {
  exportTimeline,
} from "@/engines/export/timeline-exporter";

type Session = {
  history: ReturnType<typeof createHistory>;
  files: Map<string, File>;
  response: PlannerResponse;
  proposedProject: Project | null;
  instruction: string;
  analysisTokens: number | null;
  cacheHits: number;
  approved: boolean;
};

export default function PlannerTestPage() {
  const [files, setFiles] = useState<File[]>([]);

  const [instruction, setInstruction] = useState(
    "Create an 8-second cinematic montage focusing on the police officers."
  );

  const [consent, setConsent] = useState(false);

  const [session, setSession] =
    useState<Session | null>(null);

  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [progress, setProgress] = useState(0);
  const [url, setUrl] = useState("");

  const controller =
    useRef<AbortController | null>(null);

  useEffect(() => {
    return () => controller.current?.abort();
  }, []);

  useEffect(() => {
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [url]);

  async function handlePlan() {
    if (
      files.length === 0 ||
      files.length > 5 ||
      !instruction.trim() ||
      !consent ||
      controller.current
    ) {
      return;
    }

    const abortController = new AbortController();

    controller.current = abortController;

    const signal = abortController.signal;

    setLoading(true);
    setSession(null);
    setUrl("");
    setError("");
    setProgress(0);

    try {
      const assets: Project["assets"] = [];

      const analyses: AssetAnalysis[] = [];

      const mediaFiles = new Map<string, File>();

      let analysisTokens: number | null = 0;

      let cacheHits = 0;

      let totalDurationUs = 0;

      const importedSources: Awaited<
        ReturnType<typeof importMedia>
      >[] = [];

      // Import and validate every source before
      // making external AI requests.
      for (let index = 0; index < files.length; index++) {
        signal.throwIfAborted();

        setStatus(
          `Importing source ${index + 1}/${files.length}...`
        );

        const imported = await importMedia(
          files[index],
          6
        );

        signal.throwIfAborted();

        totalDurationUs += imported.asset.durationUs;

        if (totalDurationUs > 120_000_000) {
          throw new Error(
            "Combined source duration exceeds 120 seconds"
          );
        }

        if (imported.asset.durationUs < 1_000_000) {
          throw new Error(
            "Each source must be at least one second long"
          );
        }

        assets.push(imported.asset);

        mediaFiles.set(
          imported.asset.id,
          files[index]
        );

        importedSources.push(imported);
      }

      // Analyze sources sequentially to avoid
      // excessive concurrent provider requests.
      for (
        let index = 0;
        index < importedSources.length;
        index++
      ) {
        signal.throwIfAborted();

        setStatus(
          `Understanding source ${index + 1}/${files.length}...`
        );

        const result = await analyzeMediaCached(
          importedSources[index],
          consent,
          signal
        );

        signal.throwIfAborted();

        analyses.push(result.analysis);

        if (result.cacheHit) {
          cacheHits++;
        }

        if (
          analysisTokens === null ||
          result.providerTokensThisCall === null
        ) {
          analysisTokens = null;
        } else {
          analysisTokens +=
            result.providerTokensThisCall;
        }
      }

      const project: Project = {
        id: crypto.randomUUID(),

        name: "AURA AI Montage",

        schemaVersion: 1,

        revision: 0,

        assets,

        referenceAssetId: null,

        styleProfile: null,

        timeline: {
          fps: 30,
          durationUs: 0,
          clips: [],
        },
      };

      setStatus("Generating AI editing plan...");

      const response = await fetch(
        "/api/ai/plan",
        {
          method: "POST",

          headers: {
            "Content-Type": "application/json",
          },

          body: JSON.stringify({
            project,
            analyses,
            instruction: instruction.trim(),
            consent: true,
          }),

          signal,
        }
      );

      const contentType =
        response.headers.get("content-type") ?? "";

      if (!contentType.includes("application/json")) {
        throw new Error(
          `Planner API returned HTTP ${response.status}. Check the server terminal.`
        );
      }

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          typeof data.error === "string"
            ? data.error
            : "Planner request failed"
        );
      }

      const planned =
        PlannerResponseSchema.parse(data);

      const history = createHistory(project);

      // Preview without mutating the project.
      const proposedProject = planned.command
        ? previewCommand(
            history,
            planned.command
          ).proposedProject
        : null;

      signal.throwIfAborted();

      setSession({
        history,

        files: mediaFiles,

        response: planned,

        proposedProject,

        instruction: instruction.trim(),

        analysisTokens,

        cacheHits,

        approved: false,
      });

      setStatus(
        proposedProject
          ? "Editing plan ready for your approval"
          : "No supported editing plan was generated"
      );

      console.log("AURA AI Plan:", planned);

      console.log(
        "AURA Proposed Project:",
        proposedProject
      );
    } catch (error) {
      setStatus("");

      setError(
        signal.aborted
          ? "Planning cancelled"
          : error instanceof Error
            ? error.message
            : "Planning failed"
      );
    } finally {
      controller.current = null;
      setLoading(false);
    }
  }

  function handleApprove() {
    if (
      !session ||
      session.approved ||
      !session.response.command ||
      loading
    ) {
      return;
    }

    try {
      const history = commitCommand(
        session.history,
        session.response.command
      );

      setSession({
        ...session,
        history,
        approved: true,
      });

      setError("");

      setStatus("AI editing commands approved and applied");

      console.log(
        "AURA Approved Project:",
        history.project
      );
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "Unable to apply editing commands"
      );
    }
  }

  async function handleExport() {
    if (
      !session?.approved ||
      controller.current
    ) {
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
      setStatus("Rendering approved AI timeline...");

      const result = await exportTimeline(
        session.history.project,
        session.files,
        {
          signal,
          onProgress: setProgress,
        }
      );

      signal.throwIfAborted();

      setUrl(
        URL.createObjectURL(result.blob)
      );

      setStatus(
        `Export completed — ${(
          result.processingTimeMs / 1000
        ).toFixed(2)}s processing time`
      );

      console.log("AURA AI Export:", result);
    } catch (error) {
      setStatus("");

      setError(
        signal.aborted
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

  const displayedProject = session?.approved
    ? session.history.project
    : session?.proposedProject;

  return (
    <main className="min-h-screen bg-neutral-950 p-8 text-white">

      <div className="mx-auto max-w-6xl space-y-6">

        <header className="space-y-2">
          <h1 className="text-3xl font-bold">
            AURA — AI Editing Planner
          </h1>

          <p className="text-neutral-400">
            Natural-language video editing with
            validated timeline commands
          </p>
        </header>

        <section className="space-y-4 rounded-xl border border-neutral-800 bg-neutral-900 p-5">

          <h2 className="font-semibold">
            Source Footage
          </h2>

          <input
            type="file"
            accept="video/mp4,.mp4"
            multiple
            disabled={loading}
            className="block w-full rounded-lg border border-neutral-700 p-4"
            onChange={(event) => {
              const selected = Array.from(
                event.target.files ?? []
              );

              setFiles(selected);
              setSession(null);
              setUrl("");
              setStatus("");
              setConsent(false);

              setError(
                selected.length > 5
                  ? "Select a maximum of five videos"
                  : ""
              );
            }}
          />

          {files.map((file, index) => (
            <div
              key={`${file.name}-${index}`}
              className="rounded-lg bg-neutral-950 p-3"
            >
              <p>{file.name}</p>

              <p className="text-xs text-neutral-400">
                {(file.size / 1048576).toFixed(2)} MiB
              </p>
            </div>
          ))}

          <label
            htmlFor="instruction"
            className="block font-medium"
          >
            Editing Instruction
          </label>

          <textarea
            id="instruction"
            value={instruction}
            maxLength={1000}
            rows={4}
            disabled={loading}
            onChange={(event) =>
              setInstruction(event.target.value)
            }
            className="w-full rounded-lg border border-neutral-700 bg-neutral-950 p-4"
          />

          <div className="flex flex-wrap gap-2">

            {[
              "Create a cinematic montage",
              "Focus on the police officers",
              "Show the chess scene in black and white",
              "Create a montage using close-up shots",
            ].map((example) => (
              <button
                key={example}
                disabled={loading}
                onClick={() =>
                  setInstruction(example)
                }
                className="rounded-lg border border-neutral-700 px-3 py-2 text-xs"
              >
                {example}
              </button>
            ))}

          </div>

          <div className="space-y-3 rounded-lg bg-neutral-950 p-4">

            <p className="text-sm text-neutral-400">
              Sampled images may be sent to Gemini
              on an analysis cache miss. Editing
              instructions and visual descriptions
              are sent for planning. Free-tier
              submissions may be used to improve
              Google products. Do not submit
              confidential footage.
            </p>

            <label className="flex items-start gap-3 text-sm">

              <input
                type="checkbox"
                checked={consent}
                disabled={loading}
                onChange={(event) =>
                  setConsent(event.target.checked)
                }
              />

              I authorize cloud AI analysis
              and editing planning.

            </label>

          </div>

          <div className="flex flex-wrap gap-3">

            <button
              disabled={
                loading ||
                !consent ||
                !instruction.trim() ||
                files.length === 0 ||
                files.length > 5
              }
              onClick={() => void handlePlan()}
              className="rounded-lg bg-white px-5 py-3 font-medium text-black disabled:opacity-40"
            >
              {loading
                ? "Processing..."
                : "Generate Editing Plan"}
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
            className="rounded-lg bg-neutral-900 p-4 text-sm text-neutral-300"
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

        {session && (
          <section className="space-y-4 rounded-xl border border-neutral-800 bg-neutral-900 p-5">

            <h2 className="text-xl font-semibold">
              AI Editing Plan
            </h2>

            <p className="text-sm text-neutral-400">
              Instruction: {session.instruction}
            </p>

            <p className="text-neutral-300">
              {session.response.plan.summary}
            </p>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">

              {[
                [
                  "Planning time",
                  `${(
                    session.response.processingTimeMs /
                    1000
                  ).toFixed(2)}s`,
                ],
                [
                  "Analysis cache hits",
                  session.cacheHits,
                ],
                [
                  "New visual analysis tokens",
                  session.analysisTokens ?? "Unavailable",
                ],
                [
                  "Planner input tokens",
                  session.response.usage?.inputTokens
                    ?? "Unavailable",
                ],
                [
                  "Planner output tokens",
                  session.response.usage?.outputTokens
                    ?? "Unavailable",
                ],
                [
                  "Total new provider tokens",
                  session.analysisTokens !== null &&
                  session.response.usage
                    ? session.analysisTokens +
                      session.response.usage.totalTokens
                    : "Unavailable",
                ],
              ].map(([label, value]) => (
                <div
                  key={label}
                  className="rounded-lg bg-neutral-950 p-4"
                >
                  <p className="text-xs text-neutral-400">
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

        {session && displayedProject && (
          <section className="space-y-5 rounded-xl border border-neutral-800 bg-neutral-900 p-5">

            <div className="flex flex-wrap items-center justify-between gap-3">

              <h2 className="text-xl font-semibold">
                {session.approved
                  ? "Approved Timeline"
                  : "Proposed Timeline"}
              </h2>

              <span className="text-sm text-neutral-400">
                Revision: {session.history.project.revision}
              </span>

            </div>

            <div className="flex h-24 gap-1 overflow-hidden rounded-lg">

              {displayedProject.timeline.clips.map(
                (clip, index) => (
                  <div
                    key={clip.id}
                    style={{
                      flex:
                        clip.sourceOutUs -
                        clip.sourceInUs,
                    }}
                    className="flex min-w-0 flex-col justify-center overflow-hidden rounded bg-blue-900 p-3"
                  >
                    <p className="font-medium">
                      Clip {index + 1}
                    </p>

                    <p className="text-xs">
                      {(
                        (
                          clip.sourceOutUs -
                          clip.sourceInUs
                        ) / 1_000_000
                      ).toFixed(2)}s
                    </p>
                  </div>
                )
              )}

            </div>

            <p>
              Total duration:{" "}
              {(
                displayedProject.timeline.durationUs /
                1_000_000
              ).toFixed(2)}s
            </p>

            {displayedProject.timeline.clips.map(
              (clip, index) => {
                const asset =
                  displayedProject.assets.find(
                    (item) => item.id === clip.assetId
                  );

                return (
                  <article
                    key={clip.id}
                    className="space-y-3 rounded-lg border border-neutral-700 bg-neutral-950 p-4"
                  >

                    <h3 className="font-semibold">
                      Clip {index + 1}
                    </h3>

                    <p className="text-sm text-neutral-400">
                      {asset?.name}
                    </p>

                    <p className="text-sm">
                      Source range:{" "}
                      {(
                        clip.sourceInUs /
                        1_000_000
                      ).toFixed(2)}s —{" "}
                      {(
                        clip.sourceOutUs /
                        1_000_000
                      ).toFixed(2)}s
                    </p>

                    <p className="text-sm text-neutral-300">
                      {session.response.plan.clips[index]
                        ?.reason}
                    </p>

                    <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">

                      <p>
                        Brightness: {clip.effects.brightness}
                      </p>

                      <p>
                        Contrast: {clip.effects.contrast}
                      </p>

                      <p>
                        Saturation: {clip.effects.saturation}
                      </p>

                      <p>
                        Audio gain: {clip.audioGain}
                      </p>

                    </div>

                  </article>
                );
              }
            )}

            <div className="flex flex-wrap gap-3">

              {!session.approved ? (
                <>

                  <button
                    disabled={loading}
                    onClick={handleApprove}
                    className="rounded-lg bg-white px-5 py-3 text-black"
                  >
                    Approve & Apply Edits
                  </button>

                  <button
                    disabled={loading}
                    onClick={() => {
                      setSession(null);
                      setStatus("Proposed plan discarded");
                      setError("");
                    }}
                    className="rounded-lg border border-neutral-700 px-5 py-3"
                  >
                    Discard Plan
                  </button>

                </>
              ) : (
                <button
                  disabled={loading}
                  onClick={() => void handleExport()}
                  className="rounded-lg bg-white px-5 py-3 text-black disabled:opacity-40"
                >
                  Export AI Edited Video
                </button>
              )}

            </div>

          </section>
        )}

        {session?.response.command && (
          <details className="rounded-xl border border-neutral-800 bg-neutral-900 p-5">

            <summary className="cursor-pointer font-semibold">
              Validated AI Commands
            </summary>

            <pre className="mt-4 max-h-96 overflow-auto rounded-lg bg-neutral-950 p-4 text-xs">
              {JSON.stringify(
                session.response.command,
                null,
                2
              )}
            </pre>

          </details>
        )}

        {loading && session?.approved && (
          <div className="space-y-2">

            <progress
              value={progress}
              max={1}
              className="w-full"
            />

            <p className="text-sm">
              Rendering: {Math.floor(progress * 100)}%
            </p>

          </div>
        )}

        {url && (
          <section className="space-y-4 rounded-xl border border-neutral-800 bg-neutral-900 p-5">

            <h2 className="text-xl font-semibold">
              AI Edited Video
            </h2>

            <video
              src={url}
              controls
              playsInline
              className="w-full rounded-lg bg-black"
            />

            <a
              href={url}
              download="aura-ai-edited.mp4"
              className="inline-block rounded-lg bg-white px-5 py-3 text-black"
            >
              Download AI Edited MP4
            </a>

          </section>
        )}

        <footer className="text-sm text-neutral-500">
          AURA — Intelligent video editing engine
        </footer>

      </div>

    </main>
  );
}