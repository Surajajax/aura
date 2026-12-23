"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

import type { Project } from "@/contracts/project";
import type { AssetAnalysis } from "@/contracts/analysis";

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

const RECOVERY_KEY = "aura-recovery-project";
const LAST_PROJECT_KEY = "aura-last-project";

type Session = {
  history: EditorHistory;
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

  const [autosaveStatus, setAutosaveStatus] =
    useState("");

  const [recoveryId, setRecoveryId] =
    useState<string | null>(null);

  const controller =
    useRef<AbortController | null>(null);

  const autoOpened = useRef(false);

  const fingerprintCache = useRef(
    new WeakMap<File, Promise<string>>()
  );

  const saveQueue = useRef<Promise<void>>(
    Promise.resolve()
  );

  const autosaveProject = session?.approved
    ? session.history.project
    : null;

  const autosaveFiles = session?.files;

  // Release ongoing operations.
  useEffect(() => {
    return () => {
      controller.current?.abort();
    };
  }, []);

  // Release exported video URLs.
  useEffect(() => {
    return () => {
      if (url) {
        URL.revokeObjectURL(url);
      }
    };
  }, [url]);

  // Open a project selected from the dashboard.
  useEffect(() => {
    const id = new URLSearchParams(
      window.location.search
    ).get("project");

    if (!id || autoOpened.current) return;

    autoOpened.current = true;

    setLoading(true);

    loadProject(id)
      .then((project) => {
        if (!project) {
          setError("Project not found.");
          return;
        }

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

        setStatus(
          "Project opened. Relink source files."
        );
      })
      .catch((err: unknown) => {
        setError(
          err instanceof Error
            ? err.message
            : "Unable to open project"
        );
      })
      .finally(() => {
        setLoading(false);
      });
  }, []);

  // Detect a recoverable autosave.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const params = new URLSearchParams(
        window.location.search
      );

      if (params.has("project")) return;

      try {
        setRecoveryId(
          localStorage.getItem(RECOVERY_KEY)
        );
      } catch {
        setRecoveryId(null);
      }
    }, 0);

    return () => {
      window.clearTimeout(timer);
    };
  }, []);

  // Serialize manual saves and autosaves.
  const queueSave = useCallback(
    (
      project: Project,
      sourceFiles: Map<string, File>,
      isCurrent: () => boolean = () => true
    ): Promise<void> => {
      const task = saveQueue.current
        .catch(() => {})
        .then(async () => {
          if (!isCurrent()) return;

          const assets: Project["assets"] = [];

          for (const asset of project.assets) {
            const file = sourceFiles.get(asset.id);

            if (!file) {
              throw new Error(
                `Relink ${asset.name} before saving.`
              );
            }

            if (asset.fingerprint) {
              assets.push(asset);
              continue;
            }

            let hash =
              fingerprintCache.current.get(file);

            if (!hash) {
              hash = fingerprintFile(file);

              fingerprintCache.current.set(
                file,
                hash
              );
            }

            try {
              assets.push({
                ...asset,
                fingerprint: await hash,
              });
            } catch (err) {
              fingerprintCache.current.delete(file);
              throw err;
            }
          }

          if (!isCurrent()) return;

          await saveProject({
            ...project,
            assets,
          });
        });

      saveQueue.current = task;

      return task;
    },
    []
  );

  // Autosave after two seconds of inactivity.
  useEffect(() => {
    if (!autosaveProject || !autosaveFiles) {
      return;
    }

    const missingFiles =
      autosaveProject.assets.some(
        (asset) => !autosaveFiles.has(asset.id)
      );

    if (missingFiles) return;

    let cancelled = false;

    const timer = window.setTimeout(() => {
      setAutosaveStatus("Autosaving...");

      queueSave(
        autosaveProject,
        autosaveFiles,
        () => !cancelled
      )
        .then(() => {
          if (cancelled) return;

          try {
            localStorage.setItem(
              RECOVERY_KEY,
              autosaveProject.id
            );
          } catch {
            setAutosaveStatus(
              "Autosaved — recovery unavailable"
            );

            return;
          }

          setAutosaveStatus("Autosaved");
        })
        .catch(() => {
          if (cancelled) return;

          setAutosaveStatus(
            "Autosave failed — try Save Project"
          );
        });
    }, 2000);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    autosaveProject,
    autosaveFiles,
    queueSave,
  ]);

  // Generate a validated AI editing plan.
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
      !window.confirm(
        "Replace the current edited timeline with a new AI plan?"
      )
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

      // Validate all sources before cloud analysis.
      for (
        let index = 0;
        index < files.length;
        index++
      ) {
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

      // Analyze sources sequentially.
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

      setStatus(
        "Generating AI editing plan..."
      );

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

      const proposedProject = planned.command
        ? previewCommand(
            history,
            planned.command
          ).proposedProject
        : null;

      signal.throwIfAborted();

      if (!proposedProject && session?.approved) {
        setStatus(
          "No supported plan was generated. Your current timeline is unchanged."
        );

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
    } catch (err) {
      setStatus("");

      setError(
        signal.aborted
          ? "Planning cancelled"
          : err instanceof Error
            ? err.message
            : "Planning failed"
      );
    } finally {
      controller.current = null;
      setLoading(false);
    }
  }

  // Apply the approved AI command.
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

      setStatus(
        "AI editing commands approved and applied"
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to apply editing commands"
      );
    }
  }

  // Apply manual timeline edits.
  function handleManualEdit(
    action: (
      history: EditorHistory
    ) => EditorHistory
  ): boolean {
    if (
      !session?.approved ||
      loading ||
      controller.current
    ) {
      return false;
    }

    try {
      const history = action(session.history);

      if (history === session.history) {
        return false;
      }

      setSession({
        ...session,
        history,
      });

      setUrl("");
      setProgress(0);
      setError("");

      setStatus(
        `Timeline updated — revision ${history.project.revision}`
      );

      return true;
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to update timeline"
      );

      return false;
    }
  }

  // Export the approved timeline.
  async function handleExport() {
    if (
      !session?.approved ||
      controller.current ||
      session.history.project.timeline.clips.length === 0
    ) {
      return;
    }

    const missingFiles =
      session.history.project.assets.some(
        (asset) => !session.files.has(asset.id)
      );

    if (missingFiles) {
      setError(
        "Relink all source files before exporting."
      );

      return;
    }

    const abortController = new AbortController();

    controller.current = abortController;

    const signal = abortController.signal;

    setLoading(true);
    setRendering(true);
    setError("");
    setUrl("");
    setProgress(0);

    try {
      setStatus(
        "Rendering current timeline..."
      );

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
    } catch (err) {
      setStatus("");

      setError(
        signal.aborted
          ? "Export cancelled"
          : err instanceof Error
            ? err.message
            : "Export failed"
      );
    } finally {
      controller.current = null;
      setRendering(false);
      setLoading(false);
    }
  }

  // Verify and reconnect source footage.
  async function handleRelink(
    assetId: string,
    file: File
  ): Promise<boolean> {
    if (
      !session ||
      loading ||
      controller.current
    ) {
      return false;
    }

    const asset =
      session.history.project.assets.find(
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

      const linkedFiles = new Map(
        session.files
      );

      linkedFiles.set(assetId, file);

      setSession({
        ...session,
        files: linkedFiles,
      });

      setStatus(
        `Relinked ${asset.name}`
      );

      return true;
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Relinking failed"
      );

      return false;
    } finally {
      setLoading(false);
    }
  }

  // Replace source footage.
  function handleFiles(selected: File[]) {
    if (
      loading ||
      controller.current
    ) {
      return;
    }

    if (
      session?.approved &&
      !window.confirm(
        "Replace source footage and discard the current timeline?"
      )
    ) {
      return;
    }

    setFiles(selected);
    setSession(null);
    setUrl("");
    setStatus("");
    setProgress(0);
    setConsent(false);
    setAutosaveStatus("");

    setError(
      selected.length > 5
        ? "Select a maximum of five videos"
        : ""
    );
  }

  // Save immediately.
  async function handleSave() {
    if (
      !session?.approved ||
      loading ||
      controller.current
    ) {
      return;
    }

    setLoading(true);
    setError("");

    try {
      const project = session.history.project;

      await queueSave(
        project,
        session.files
      );

      localStorage.setItem(
        LAST_PROJECT_KEY,
        project.id
      );

      // A manual save resolves the recovery notice
      // for this project.
      if (
        localStorage.getItem(RECOVERY_KEY) ===
        project.id
      ) {
        localStorage.removeItem(RECOVERY_KEY);
        setRecoveryId(null);
      }

      setStatus("Project saved locally");
      setAutosaveStatus("Saved");
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Save failed"
      );
    } finally {
      setLoading(false);
    }
  }

  // Restore a saved or recovered project.
  async function handleRestore(
    recoverId?: string
  ) {
    if (
      loading ||
      controller.current
    ) {
      return;
    }

    setLoading(true);
    setError("");

    try {
      const id =
        recoverId ??
        localStorage.getItem(LAST_PROJECT_KEY);

      if (!id) {
        throw new Error(
          "No saved project found."
        );
      }

      const project = await loadProject(id);

      if (!project) {
        throw new Error(
          "Saved project not found."
        );
      }

      if (
        session &&
        !window.confirm(
          "Replace the current timeline?"
        )
      ) {
        return;
      }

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
      setAutosaveStatus("");

      if (recoverId) {
        setRecoveryId(null);

        try {
          localStorage.removeItem(RECOVERY_KEY);
        } catch {
          // Recovery succeeded even if clearing
          // the local marker failed.
        }

        setStatus(
          "Project recovered. Relink the source files."
        );
      } else {
        setStatus(
          "Project restored. Relink the source files."
        );
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Restore failed"
      );
    } finally {
      setLoading(false);
    }
  }

  // Dismiss recovery without deleting the project.
  function handleDismissRecovery() {
    try {
      localStorage.removeItem(RECOVERY_KEY);

      setRecoveryId(null);
      setStatus("Recovery dismissed");
    } catch {
      setError(
        "Unable to dismiss recovery."
      );
    }
  }

  return (
    <>
      {recoveryId && !session && (
        <section className="m-4 space-y-3 rounded-xl border border-purple-500 bg-purple-950 p-4 text-white">
          <h2 className="text-lg font-semibold">
            Recover your project
          </h2>

          <p className="text-sm text-neutral-300">
            A previously autosaved project is available.
            Recover it to continue editing.
          </p>

          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              disabled={loading}
              onClick={() =>
                void handleRestore(recoveryId)
              }
              className="rounded-lg bg-purple-400 px-4 py-2 text-black disabled:opacity-40"
            >
              Recover Project
            </button>

            <button
              type="button"
              disabled={loading}
              onClick={handleDismissRecovery}
              className="rounded-lg border border-neutral-500 px-4 py-2 disabled:opacity-40"
            >
              Dismiss
            </button>
          </div>
        </section>
      )}

      <div className="flex flex-wrap items-center gap-3 p-4">
        <button
          type="button"
          disabled={!session?.approved || loading}
          onClick={() => void handleSave()}
          className="rounded-lg bg-purple-400 px-4 py-2 text-black disabled:opacity-40"
        >
          Save Project
        </button>

        <button
          type="button"
          disabled={loading}
          onClick={() => void handleRestore()}
          className="rounded-lg border px-4 py-2 disabled:opacity-40"
        >
          Restore Project
        </button>

        <a
          href="/projects"
          className="rounded-lg border px-4 py-2"
        >
          Projects
        </a>

        {autosaveStatus && autosaveProject && (
          <span
            role="status"
            className="text-sm text-neutral-400"
          >
            {autosaveStatus}
          </span>
        )}
      </div>

      {session?.approved &&
        session.history.project.assets
          .filter(
            (asset) =>
              !session.files.has(asset.id)
          )
          .map((asset) => (
            <div
              key={asset.id}
              className="space-y-2 p-4"
            >
              <p>
                Relink {asset.name}
              </p>

              <input
                type="file"
                accept="video/mp4,.mp4"
                disabled={loading}
                onChange={async (event) => {
                  const file =
                    event.target.files?.[0];

                  event.target.value = "";

                  if (!file) return;

                  const linked =
                    await handleRelink(
                      asset.id,
                      file
                    );

                  if (linked) {
                    setFiles((previous) => [
                      ...previous,
                      file,
                    ]);
                  }
                }}
              />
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
          setAutosaveStatus("");
          setStatus("Proposed plan discarded");
          setError("");
        }}
        onCancel={() =>
          controller.current?.abort()
        }
        onExport={() =>
          void handleExport()
        }
        onEdit={handleManualEdit}
      />
    </>
  );
}