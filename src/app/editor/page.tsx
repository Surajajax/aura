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
  type EditorHistory,
} from "@/engines/timeline/history";

import EditorWorkspace from "@/components/editor/editor-workspace";

import {
  exportTimeline,
} from "@/engines/export/timeline-exporter";

import {
  saveProject,
  loadProject,
} from "@/engines/persistence/project-store";

import {
  fingerprintFile,
  verifyRelink,
} from "@/engines/persistence/asset-relink";

type Session = {
  history: ReturnType<typeof createHistory>;
  files: Map<string, File>;
  response: PlannerResponse | null;
  proposedProject: Project | null;
  instruction: string;
  analysisTokens: number | null;
  cacheHits: number;
  approved: boolean;
};

export default function EditorPage() {
  const [files, setFiles] = useState<File[]>([]);

  const [instruction, setInstruction] = useState(
    "Create an 8-second cinematic montage focusing on the police officers."
  );

  const [consent, setConsent] = useState(false);

  const [session, setSession] =
    useState<Session | null>(null);

  const [loading, setLoading] = useState(false);
  const [rendering, setRendering] = useState(false);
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

    if (
      session?.approved &&
      !window.confirm("Replace the current edited timeline with a new AI plan?")
    ) {
      controller.current = null;
      return;
    }

    setLoading(true);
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

      if (!proposedProject && session?.approved) {
        setStatus("No supported plan was generated. Your current timeline is unchanged.");
        return;
      }

      setUrl("");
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
      !session.response?.command ||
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


    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "Unable to apply editing commands"
      );
    }
  }

  function handleManualEdit(
    action: (history: EditorHistory) => EditorHistory
  ): boolean {
    if (!session?.approved || loading || controller.current) {
      return false;
    }

    try {
      const history = action(session.history);
      if (history === session.history) return false;

      setSession({ ...session, history });
      // An exported preview belongs to the previous revision.
      setUrl("");
      setProgress(0);
      setError("");
      setStatus(`Timeline updated — revision ${history.project.revision}`);
      return true;
    } catch (error) {
      setError(error instanceof Error ? error.message : "Unable to update timeline");
      return false;
    }
  }

  async function handleExport() {
    if (
      !session?.approved ||
      controller.current ||
      session.history.project.timeline.clips.length === 0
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
      setRendering(true);
      setStatus("Rendering current timeline...");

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
      setRendering(false);
      setLoading(false);
    }
  }
  async function handleRelink(assetId: string, file: File) {
  if (!session || loading || controller.current) return false;

  const asset = session.history.project.assets.find(
    (item) => item.id === assetId
  );

  if (!asset) {
    setError("Asset not found.");
    return false;
  }

  setLoading(true);
  setError("");

  try {
    await verifyRelink(asset, file);

    const files = new Map(session.files);
    files.set(assetId, file);

    setSession({ ...session, files });
    setStatus(`Relinked ${asset.name}`);
    return true;
    } catch (error) {
    setError(error instanceof Error ? error.message : "Relinking failed");
    return false;
    } finally {
    setLoading(false);
    }
  }
  function handleFiles(selected: File[]) {
    if (loading || controller.current) return;

    if (
      session?.approved &&
      !window.confirm("Replace source footage and discard current timeline?")
    ) return;

    setFiles(selected);
    setSession(null);
    setUrl("");
    setStatus("");
    setProgress(0);
    setConsent(false);
    setError(selected.length > 5 ? "Select a maximum of five videos" : "");
  }

  async function handleSave() {
    if (!session?.approved || loading || controller.current) return;
    setLoading(true);
    setError("");
    try {
      const project = session.history.project;
      const assets: Project["assets"] = [];
      for (const asset of project.assets) {
        const file = session.files.get(asset.id);
        if (!file) throw new Error(`Relink ${asset.name} before saving.`);
        assets.push({
          ...asset,
          fingerprint: asset.fingerprint ?? await fingerprintFile(file),
        });
      }
      const savedProject: Project = { ...project, assets };
      await saveProject(savedProject);
      localStorage.setItem("aura-last-project", savedProject.id);
      setStatus("Project saved locally");
    } catch (error) {
      setError(error instanceof Error ? error.message : "Save failed");
    } finally {
      setLoading(false);
    }
  }

  async function handleRestore() {
    if (loading || controller.current) return;
    setLoading(true);
    setError("");
    try {
      const id = localStorage.getItem("aura-last-project");
      if (!id) throw new Error("No saved project found.");
      const project = await loadProject(id);
      if (!project) throw new Error("Saved project not found.");
      if (session && !window.confirm("Replace the current timeline?")) return;
      setSession({
        history: createHistory(project),
        files: new Map(),
        response: null,
        proposedProject: null,
        instruction: "",
        analysisTokens: null,
        cacheHits: 0,
        approved: true,
      });
      setFiles([]);
      setUrl("");
      setProgress(0);
      setConsent(false);
      setStatus("Project restored. Relink the source files.");
    } catch (error) {
      setError(error instanceof Error ? error.message : "Restore failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <div className="flex gap-3 p-4">
        <button type="button" disabled={!session?.approved || loading}
          onClick={() => void handleSave()}
          className="rounded bg-purple-400 px-4 py-2 text-black disabled:opacity-40">
          Save Project
        </button>
        <button type="button" disabled={loading}
          onClick={() => void handleRestore()}
          className="rounded border px-4 py-2 disabled:opacity-40">
          Restore Project
        </button>
      </div>
      {session?.approved && session.history.project.assets
        .filter((asset) => !session.files.has(asset.id))
        .map((asset) => (
          <div key={asset.id} className="p-4">
            <p>Relink {asset.name}</p>
            <input type="file" accept="video/mp4,.mp4" disabled={loading}
              onChange={async (event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (!file) return;
                const linked = await handleRelink(asset.id, file);
                if (linked) setFiles((previous) => [...previous, file]);
              }} />
          </div>
        ))}

      <EditorWorkspace
      files={files}
      instruction={instruction}
      consent={consent}
      session={session}
      loading={loading}
      rendering={rendering}
      status={status}
      error={error}
      progress={progress}
      url={url}
      onFiles={handleFiles}
      onInstruction={setInstruction}
      onConsent={setConsent}
      onPlan={() => void handlePlan()}
      onApprove={handleApprove}
      onDiscard={() => {
        setSession(null);
        setStatus("Proposed plan discarded");
        setError("");
      }}
      onCancel={() => controller.current?.abort()}
      onExport={() => void handleExport()}
      onEdit={handleManualEdit}
      />
    </>
  );
}
