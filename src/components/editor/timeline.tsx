"use client";

import { useRef, useState } from "react";
import type { DragEvent } from "react";
import type { Project } from "../../contracts/project";
import { resolveTimelineDrop, timelineInsertionIndex, type TimelineDrag } from "./timeline-reorder";

const panel = "min-w-0 rounded-xl border border-[#282b32] bg-[#15171c] p-4";
const CLIP_DRAG_TYPE = "application/x-aura-timeline-clip";

function seconds(us: number) {
  return (us / 1_000_000).toFixed(2) + "s";
}

export default function Timeline({
  project,
  selectedId,
  onSelect,
  playheadUs,
  onSeek,
  canReorder,
  onReorder,
}: {
  project: Project | null;
  selectedId: string | undefined;
  onSelect: (id: string) => void;
  playheadUs?: number;
  onSeek?: (positionUs: number) => void;
  canReorder: boolean;
  onReorder: (drag: TimelineDrag, insertionIndex: number) => boolean;
}) {
  const clips = project?.timeline.clips ?? [];
  const duration = project?.timeline.durationUs ?? 0;
  const ticks = Array.from({ length: 5 }, (_, i) => duration * i / 4);
  // Keep the time ruler and playhead proportional while giving even the
  // shortest clip enough room for its source timestamps.
  const minimumTrackWidth = Math.max(560, ...clips.map((clip) =>
    144 * duration / (clip.sourceOutUs - clip.sourceInUs)
  ));
  const trackRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<TimelineDrag | null>(null);
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [insertion, setInsertion] = useState<{ index: number; left: number } | null>(null);
  const draggable = canReorder && clips.length > 1;

  function clearDrag() {
    dragRef.current = null;
    setDraggedId(null);
    setInsertion(null);
  }

  function dropTarget(event: DragEvent<HTMLDivElement>) {
    const track = trackRef.current;
    const drag = dragRef.current;
    if (!draggable || !project || !track || !drag ||
      !event.dataTransfer.types.includes(CLIP_DRAG_TYPE)) return null;

    const rect = track.getBoundingClientRect();
    if (event.clientY < rect.top || event.clientY > rect.bottom) return null;

    const bounds = Array.from(track.querySelectorAll<HTMLButtonElement>("[data-timeline-clip]"))
      .map((element) => element.getBoundingClientRect());
    const index = timelineInsertionIndex(event.clientX, bounds);
    if (index === null || resolveTimelineDrop(project, drag, index) === null) return null;

    const edge = index === bounds.length ? bounds[index - 1].right : bounds[index].left;
    return { index, left: Math.max(0, Math.min(track.clientWidth - 4, edge - rect.left - 2)) };
  }

  function dragOver(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    const scroll = scrollRef.current;
    if (draggable && dragRef.current && scroll) {
      const rect = scroll.getBoundingClientRect();
      if (event.clientX < rect.left + 32) scroll.scrollLeft -= 24;
      else if (event.clientX > rect.right - 32) scroll.scrollLeft += 24;
    }
    const target = dropTarget(event);
    event.dataTransfer.dropEffect = target ? "move" : "none";
    setInsertion(target);
  }

  function drop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    const drag = dragRef.current;
    // Recompute from the actual drop position, never a stale hover indicator.
    const target = dropTarget(event);
    const internal = drag && event.dataTransfer.getData(CLIP_DRAG_TYPE) === drag.clipId;
    clearDrag();
    if (internal && target) onReorder(drag, target.index);
  }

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
        <div ref={scrollRef} className="overflow-x-auto">
          <div style={{ minWidth: minimumTrackWidth + 2 }}>
            <div className="flex justify-between pb-2 text-xs text-neutral-500">
              {ticks.map((tick, i) => <span key={i}>{seconds(tick)}</span>)}
            </div>
            <div
              ref={trackRef}
              className="relative flex h-28 overflow-hidden rounded-md border border-[#363941]"
              onDragOver={dragOver}
              onDrop={drop}
              onDragLeave={(event) => {
                if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) {
                  setInsertion(null);
                }
              }}
            >
              {clips.map((clip, i) => (
                <button
                  key={clip.id}
                  type="button"
                  data-timeline-clip={clip.id}
                  draggable={draggable}
                  aria-pressed={clip.id === selectedId}
                  aria-label={`Clip ${i + 1}, source ${seconds(clip.sourceInUs)} to ${seconds(clip.sourceOutUs)}, duration ${seconds(clip.sourceOutUs - clip.sourceInUs)}`}
                  onClick={() => onSelect(clip.id)}
                  onDragStart={(event) => {
                    if (!draggable || !project) {
                      event.preventDefault();
                      return;
                    }
                    dragRef.current = { projectId: project.id, revision: project.revision, clipId: clip.id };
                    event.dataTransfer.effectAllowed = "move";
                    event.dataTransfer.setData(CLIP_DRAG_TYPE, clip.id);
                    setDraggedId(clip.id);
                    setInsertion(null);
                  }}
                  onDragEnd={clearDrag}
                  style={{ flex: `${clip.sourceOutUs - clip.sourceInUs} 1 0%` }}
                  className={
                    "min-w-[144px] overflow-hidden border-r border-[#101114] p-2 text-left text-sm " +
                    (draggable ? "cursor-grab active:cursor-grabbing " : "") +
                    (draggedId === clip.id ? "opacity-50 " : "") +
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
                  <span className="mt-1 block text-xs tabular-nums text-neutral-200">
                    Source {seconds(clip.sourceInUs)} – {seconds(clip.sourceOutUs)}
                  </span>
                </button>
              ))}
              {insertion && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 z-20 w-1 bg-[#c4b5fd] shadow-[0_0_8px_#c4b5fd]"
                  style={{ left: insertion.left }}
                >
                  <span className="absolute -left-1 top-0 h-3 w-3 rotate-45 bg-[#c4b5fd]" />
                </div>
              )}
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
      {draggable && <p className="text-xs text-neutral-400">Drag clips horizontally to reorder, or use Move left / Move right in the inspector.</p>}
    </section>
  );
}

