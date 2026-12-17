"use client";

import { useEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import type { Project } from "@/contracts/project";
import type { PlannerResponse } from "@/contracts/planner";
import {
  canUndo,
  canRedo,
  undo,
  redo,
  type EditorHistory,
} from "@/engines/timeline/history";
import {
  updateClip,
  removeClip,
  moveClip,
} from "@/engines/editor/actions";
import ClipInspector from "./clip-inspector";
import TimelinePlayer, { type TimelinePlayerHandle } from "./timeline-player";

type Session = {
  history: EditorHistory;
  files: Map<string, File>;
  response: PlannerResponse;
  proposedProject: Project | null;
  instruction: string;
  analysisTokens: number | null;
  cacheHits: number;
  approved: boolean;
};

interface WorkspaceProps {
  files: File[];
  instruction: string;
  consent: boolean;
  session: Session | null;
  loading: boolean;
  rendering: boolean;
  status: string;
  error: string;
  progress: number;
  url: string;
  onFiles: (files: File[]) => void;
  onInstruction: (value: string) => void;
  onConsent: (value: boolean) => void;
  onPlan: () => void;
  onApprove: () => void;
  onDiscard: () => void;
  onCancel: () => void;
  onExport: () => void;
  onEdit: (action: (history: EditorHistory) => EditorHistory) => boolean;
}

const panel = "min-w-0 rounded-xl border border-[#282b32] bg-[#15171c] p-4";
const button = "rounded-md border border-[#363941] px-3 py-2 text-sm text-neutral-200 hover:bg-white/5 disabled:opacity-40";
const primary = "rounded-md bg-[#9b8cff] px-4 py-2 text-sm font-semibold text-[#151322] hover:bg-[#b0a4ff] disabled:opacity-40";

function seconds(us: number) {
  return (us / 1_000_000).toFixed(2) + "s";
}

function VideoPreview({
  file,
  url,
  videoRef,
}: {
  file: File | null;
  url: string;
  videoRef: RefObject<HTMLVideoElement | null>;
}) {
  const hasMedia = !!file || !!url;

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !hasMedia) return;

    const localUrl = !url && file ? URL.createObjectURL(file) : "";
    video.src = url || localUrl;

    return () => {
      video.pause();
      video.removeAttribute("src");
      video.load();
      if (localUrl) URL.revokeObjectURL(localUrl);
    };
  }, [file, url, videoRef, hasMedia]);

  return (
    <div className="flex aspect-video items-center justify-center overflow-hidden rounded-lg bg-black">
      {hasMedia ? (
        <video
          ref={videoRef}
          controls
          playsInline
          className="h-full w-full object-contain"
        />
      ) : (
        <p className="px-4 text-center text-sm text-neutral-500">
          No video to preview
        </p>
      )}
    </div>
  );
}

function Timeline({
  project,
  selectedId,
  onSelect,
  playheadUs,
  onSeek,
}: {
  project: Project | null;
  selectedId: string | undefined;
  onSelect: (id: string) => void;
  playheadUs?: number;
  onSeek?: (positionUs: number) => void;
}) {
  const clips = project?.timeline.clips ?? [];
  const duration = project?.timeline.durationUs ?? 0;
  const ticks = Array.from({ length: 5 }, (_, i) => duration * i / 4);

  return (
    <section className={panel + " space-y-4"}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Timeline</h2>
        <span className="text-xs text-neutral-400">
          {clips.length} clips · {seconds(duration)} · {project?.timeline.fps ?? 30} FPS
        </span>
      </div>
      {clips.length === 0 ? (
        <p className="rounded-lg border border-dashed border-[#363941] p-8 text-center text-sm text-neutral-400">
          Generate an AI plan to add clips.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <div className="min-w-[560px]">
            <div className="flex justify-between pb-2 text-xs text-neutral-500">
              {ticks.map((tick, i) => <span key={i}>{seconds(tick)}</span>)}
            </div>
            <div className="relative flex h-24 overflow-hidden rounded-md border border-[#363941]">
              {clips.map((clip, i) => (
                <button
                  key={clip.id}
                  type="button"
                  aria-pressed={clip.id === selectedId}
                  onClick={() => onSelect(clip.id)}
                  style={{ flex: `${clip.sourceOutUs - clip.sourceInUs} 1 0%` }}
                  className={
                    "min-w-0 overflow-hidden border-r border-[#101114] p-2 text-left text-sm " +
                    (clip.id === selectedId
                      ? "bg-[#554c91] ring-2 ring-inset ring-[#b7abff]"
                      : "bg-[#293b52] hover:bg-[#354b68]")
                  }
                  title={`Clip ${i + 1} · ${seconds(clip.sourceOutUs - clip.sourceInUs)}`}
                >
                  <span className="block truncate font-semibold">Clip {i + 1}</span>
                  <span className="block truncate text-xs text-neutral-300">
                    {seconds(clip.sourceOutUs - clip.sourceInUs)}
                  </span>
                </button>
              ))}
              {playheadUs !== undefined && duration > 0 && (
                <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 z-10 w-0.5 bg-white shadow"
                  style={{ left: `${Math.min(99.9, Math.max(0, playheadUs / duration * 100))}%` }} />
              )}
            </div>
            {onSeek && (
              <input aria-label="Scrub timeline" type="range" min={0} max={duration} step={1}
                value={Math.min(duration, playheadUs ?? 0)}
                onChange={(event) => onSeek(Number(event.target.value))}
                className="mt-2 w-full accent-[#9b8cff]" />
            )}
          </div>
        </div>
      )}
    </section>
  );
}

export default function EditorWorkspace(props: WorkspaceProps) {
  const {
    files, instruction, consent, session, loading, rendering,
    status, error, progress, url, onFiles, onInstruction,
    onConsent, onPlan, onApprove, onDiscard, onCancel, onExport, onEdit,
  } = props;

  const [selectedId, setSelectedId] = useState<string>();
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [view, setView] = useState<"source" | "live" | "timeline">("source");
  const liveRef = useRef<TimelinePlayerHandle>(null);
  const [livePositionUs, setLivePositionUs] = useState(0);
  const videoRef = useRef<HTMLVideoElement>(null);

  const project = session?.approved
    ? session.history.project
    : session?.proposedProject ?? null;

  const clips = project?.timeline.clips ?? [];
  const clip = clips.find((item) => item.id === selectedId) ?? clips[0];
  const asset = project?.assets.find((item) => item.id === clip?.assetId);
  const index = clip ? clips.findIndex((item) => item.id === clip.id) : -1;
  const sourceFile = selectedFile && files.includes(selectedFile)
    ? selectedFile
    : (clip ? session?.files.get(clip.assetId) : undefined) ?? files[0] ?? null;

  const approved = session?.approved === true;
  const exportReady = approved && clips.length > 0 && !loading;
  const undoReady = !!session && approved && !loading && canUndo(session.history);
  const redoReady = !!session && approved && !loading && canRedo(session.history);

  useEffect(() => {
    function keydown(event: KeyboardEvent) {
      const target = event.target;
      if (
        loading ||
        event.repeat ||
        (target instanceof HTMLElement &&
          (target.isContentEditable || target.closest("input, textarea, select")))
      ) return;

      const modifier = event.ctrlKey || event.metaKey;
      const key = event.key.toLowerCase();

      if (modifier && key === "z" && !event.shiftKey && undoReady) {
        event.preventDefault();
        onEdit(undo);
      } else if (modifier && (key === "y" || (key === "z" && event.shiftKey)) && redoReady) {
        event.preventDefault();
        onEdit(redo);
      } else if (
        event.code === "Space" &&
        !modifier &&
        !(target instanceof HTMLElement && target.closest("button, a, video")) &&
        (view === "live" ? liveRef.current : videoRef.current)
      ) {
        event.preventDefault();
        if (view === "live") {
          liveRef.current?.toggle();
          return;
        }
        const video = videoRef.current;
        if (!video) return;
        if (video.paused) void video.play().catch(() => {});
        else video.pause();
      }
    }

    window.addEventListener("keydown", keydown);
    return () => window.removeEventListener("keydown", keydown);
  }, [loading, undoReady, redoReady, onEdit, view]);

  function selectClip(id: string) {
    setSelectedId(id);

    const selected = clips.find((item) => item.id === id);
    const file = selected ? session?.files.get(selected.assetId) : undefined;

    if (file) setSelectedFile(file);
    if (view === "live" && approved && selected) {
      const clipIndex = clips.findIndex((item) => item.id === selected.id);
      const startUs = clips.slice(0, clipIndex).reduce(
        (total, item) => total + item.sourceOutUs - item.sourceInUs, 0,
      );
      liveRef.current?.seek(startUs);
    } else if (file) {
      setView("source");
    }
  }

  function exportCurrent() {
    setView("timeline");
    onExport();
  }

  return (
    <main className="min-h-screen bg-[#0d0f13] text-neutral-100">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[#282b32] px-5 py-4">
        <div className="flex items-center gap-4">
          <h1 className="text-xl font-bold tracking-widest">AURA<span className="text-[#9b8cff]">.</span></h1>
          <span className="hidden text-xs text-neutral-500 sm:block">
            {project?.name ?? "New project"}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={button} disabled={!undoReady} onClick={() => onEdit(undo)} title="Ctrl/Cmd+Z">Undo</button>
          <button type="button" className={button} disabled={!redoReady} onClick={() => onEdit(redo)} title="Ctrl/Cmd+Shift+Z">Redo</button>
          {loading && <button type="button" className={button} onClick={onCancel}>Cancel</button>}
          <button type="button" className={primary} disabled={!exportReady} onClick={exportCurrent}>Export MP4</button>
        </div>
      </header>

      <div className="mx-auto max-w-[1800px] space-y-4 p-4">
        {(status || error || rendering) && (
          <div className={panel + " space-y-2 text-sm"}>
            {status && <p aria-live="polite">{status}</p>}
            {error && <p role="alert" className="text-red-400">{error}</p>}
            {rendering && <progress className="block w-full" max={1} value={progress}>{Math.floor(progress * 100)}%</progress>}
          </div>
        )}
        <div className="grid items-start gap-4 lg:grid-cols-[230px_minmax(0,1fr)_300px]">
          {/* Media library and AI requests */}
          <div className="min-w-0 space-y-4">
            <section className={panel + " space-y-3"}>
              <h2 className="font-semibold">Media library</h2>
              <input
                aria-label="Replace source footage"
                type="file"
                multiple
                accept="video/mp4,.mp4"
                disabled={loading}
                className="block w-full text-xs file:mr-2 file:rounded file:border-0 file:bg-[#292c36] file:px-2 file:py-2 file:text-neutral-200"
                onChange={(event) => {
                  const selected = Array.from(event.target.files ?? []);
                  event.target.value = "";
                  if (selected.length) onFiles(selected);
                }}
              />
              <p className="text-xs text-neutral-500">Up to 5 MP4 files · replaces existing sources</p>
              {files.map((file, i) => (
                <button
                  key={i}
                  type="button"
                  aria-pressed={sourceFile === file}
                  className={"block w-full rounded-lg border p-3 text-left " + (sourceFile === file ? "border-[#9b8cff] bg-[#24213a]" : "border-[#282b32] bg-[#101217]")}
                  onClick={() => { setSelectedFile(file); setView("source"); }}
                >
                  <span className="block truncate text-sm" title={file.name}>{file.name}</span>
                  <span className="text-xs text-neutral-400">{(file.size / 1048576).toFixed(2)} MiB</span>
                </button>
              ))}
            </section>

            <section className={panel + " space-y-3"}>
              <h2 className="font-semibold">AI editor</h2>
              <label htmlFor="aura-instruction" className="text-xs text-neutral-400">Editing instruction</label>
              <textarea
                id="aura-instruction"
                rows={5}
                maxLength={1000}
                value={instruction}
                disabled={loading}
                onChange={(event) => onInstruction(event.target.value)}
                className="w-full resize-y rounded-lg border border-[#363941] bg-[#0d0f13] p-3 text-sm"
                placeholder="Describe your edit..."
              />
              <label className="flex items-start gap-2 text-xs text-neutral-300">
                <input type="checkbox" checked={consent} disabled={loading} onChange={(event) => onConsent(event.target.checked)} className="mt-1" />
                <span>I authorize cloud AI analysis and planning. Samples and instructions may be sent to Gemini and free-tier submissions may be used to improve Google products. Do not submit confidential footage.</span>
              </label>
              <button
                type="button"
                className={primary + " w-full"}
                disabled={loading || !consent || !instruction.trim() || !files.length || files.length > 5}
                onClick={onPlan}
              >{loading && !rendering ? "Processing..." : "Generate plan"}</button>
            </section>
          </div>

          {/* Preview */}
          <div className="min-w-0 space-y-4">
            <section className={panel + " space-y-3"}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-semibold">Preview</h2>
                <div className="flex gap-1">
                  <button type="button" aria-pressed={view === "source"} className={button + (view === "source" ? " bg-[#292c36]" : "")} onClick={() => setView("source")}>Source</button>
                  <button type="button" aria-pressed={view === "timeline"} className={button + (view === "timeline" ? " bg-[#292c36]" : "")} onClick={() => setView("timeline")}>Rendered</button>
                  <button type="button" disabled={!approved || !clips.length} aria-pressed={view === "live"} className={button + (view === "live" ? " bg-[#292c36]" : "")} onClick={() => setView("live")}>Live</button>
                </div>
              </div>
              {view === "live" ? (
                approved && project && session && clips.length > 0 ? (
                  <TimelinePlayer
                    key={`${project.id}-${project.revision}`}
                    ref={liveRef}
                    project={project}
                    files={session.files}
                    disabled={loading}
                    onPosition={setLivePositionUs}
                  />
                ) : (
                  <p className="rounded-lg bg-black p-8 text-center text-sm text-neutral-400">
                    Approve an AI plan with at least one clip to play the timeline.
                  </p>
                )
              ) : (
                <>
                  <VideoPreview
                    file={view === "source" ? sourceFile : null}
                    url={view === "timeline" ? url : ""}
                    videoRef={videoRef}
                  />
                  <p className="text-xs text-neutral-400">
                    {view === "source"
                      ? `${sourceFile?.name ?? "No source selected"} — original footage, effects not applied.`
                      : url ? "Rendered timeline — current revision." : "Export the current timeline to generate a preview."}
                  </p>
                </>
              )}
              {url && <a className={primary + " inline-block"} href={url} download="aura-edited.mp4">Download MP4</a>}
            </section>

            {session && (
              <section className={panel + " space-y-3"}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-semibold">AI plan</h2>
                  <span className="text-xs text-neutral-400">{approved ? "Applied" : "Awaiting approval"}</span>
                </div>
                <p className="text-xs text-neutral-400">{session.instruction}</p>
                <p className="text-sm">{session.response.plan.summary}</p>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {[
                    ["Planning", (session.response.processingTimeMs / 1000).toFixed(2) + "s"],
                    ["Cache hits", session.cacheHits],
                    ["Analysis tokens", session.analysisTokens ?? "Unavailable"],
                    ["Planner input", session.response.usage?.inputTokens ?? "Unavailable"],
                    ["Planner output", session.response.usage?.outputTokens ?? "Unavailable"],
                    ["Total new tokens", session.analysisTokens !== null && session.response.usage ? session.analysisTokens + session.response.usage.totalTokens : "Unavailable"],
                  ].map(([label, value]) => (
                    <div key={label} className="rounded-lg bg-[#0d0f13] p-3">
                      <p className="text-xs text-neutral-400">{label}</p>
                      <p className="font-semibold">{value}</p>
                    </div>
                  ))}
                </div>
                {!approved && (
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className={primary} disabled={loading || !session.proposedProject || !session.response.command} onClick={onApprove}>Approve & apply</button>
                    <button type="button" className={button} disabled={loading} onClick={onDiscard}>Discard</button>
                  </div>
                )}
                {session.response.command && (
                  <details className="text-xs text-neutral-400">
                    <summary className="cursor-pointer">Original AI command batch</summary>
                    <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap break-all rounded bg-[#0d0f13] p-3">{JSON.stringify(session.response.command, null, 2)}</pre>
                  </details>
                )}
              </section>
            )}
          </div>

          {/* Selected clip inspector */}
          <section className={panel + " space-y-3"}>
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-semibold">Inspector</h2>
              <span className="text-xs text-neutral-500">Rev {session?.history.project.revision ?? 0}</span>
            </div>
            {clip && asset && session ? (
              <>
                <p className="text-sm font-semibold">Clip {index + 1}</p>
                <p className="break-all text-xs text-neutral-400">{asset.name}</p>
                <p className="text-xs text-neutral-400">{seconds(clip.sourceInUs)} — {seconds(clip.sourceOutUs)}</p>
                {approved ? (
                  <>
                    <ClipInspector
                      key={`${clip.id}-${session.history.project.revision}`}
                      clip={clip}
                      assetDurationUs={asset.durationUs}
                      disabled={loading}
                      onApply={(settings) => onEdit((history) => updateClip(history, clip.id, settings))}
                    />
                    <div className="flex flex-wrap gap-2">
                      <button type="button" className={button} disabled={loading || index === 0} onClick={() => onEdit((history) => moveClip(history, clip.id, index - 1))}>Move left</button>
                      <button type="button" className={button} disabled={loading || index === clips.length - 1} onClick={() => onEdit((history) => moveClip(history, clip.id, index + 1))}>Move right</button>
                      <button type="button" className={button + " text-red-400"} disabled={loading} onClick={() => onEdit((history) => removeClip(history, clip.id))}>Remove</button>
                    </div>
                  </>
                ) : (
                  <p className="text-sm text-neutral-300">{session.response.plan.clips[index]?.reason ?? "Approve the plan to edit this clip."}</p>
                )}
              </>
            ) : (
              <p className="text-sm text-neutral-500">Select a timeline clip to inspect it.</p>
            )}
          </section>
        </div>

        <Timeline
          project={project}
          selectedId={clip?.id}
          onSelect={selectClip}
          playheadUs={view === "live" && approved ? livePositionUs : undefined}
          onSeek={view === "live" && approved && !loading
            ? (positionUs) => liveRef.current?.seek(positionUs)
            : undefined}
        />
        <p className="text-xs text-neutral-500">Space: play/pause · Ctrl/Cmd+Z: undo · Ctrl/Cmd+Shift+Z: redo</p>
      </div>
    </main>
  );
}