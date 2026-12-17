"use client";

import { useState } from "react";

import {
  DEFAULT_EFFECTS,
  type TimelineClip,
} from "@/contracts/timeline";

import type {
  ClipSettings,
} from "@/engines/editor/actions";

interface ClipInspectorProps {
  clip: TimelineClip;
  assetDurationUs: number;
  disabled?: boolean;
  onApply: (settings: ClipSettings) => boolean;
}

export default function ClipInspector({
  clip,
  assetDurationUs,
  disabled,
  onApply,
}: ClipInspectorProps) {
  const [start, setStart] = useState(
    String(clip.sourceInUs / 1_000_000)
  );

  const [end, setEnd] = useState(
    String(clip.sourceOutUs / 1_000_000)
  );

  const [effects, setEffects] = useState({
    ...clip.effects,
  });

  const [audioGain, setAudioGain] = useState(
    clip.audioGain
  );

  const [error, setError] = useState("");

  const controls = [
    { key: "brightness", min: -1, max: 1 },
    { key: "contrast", min: 0, max: 2 },
    { key: "saturation", min: 0, max: 2 },
  ] as const;

  function reset() {
    setStart(
      String(clip.sourceInUs / 1_000_000)
    );

    setEnd(
      String(clip.sourceOutUs / 1_000_000)
    );

    setEffects({ ...clip.effects });
    setAudioGain(clip.audioGain);
    setError("");
  }

  function apply() {
    if (disabled) return;

    const sourceInUs = Math.round(
      Number(start) * 1_000_000
    );

    const sourceOutUs = Math.round(
      Number(end) * 1_000_000
    );

    if (
      !start.trim() ||
      !end.trim() ||
      !Number.isSafeInteger(sourceInUs) ||
      !Number.isSafeInteger(sourceOutUs) ||
      sourceInUs < 0 ||
      sourceOutUs > assetDurationUs ||
      sourceOutUs - sourceInUs < 33_334
    ) {
      setError(
        "Enter a valid source range of at least one 30 FPS frame, within the source duration."
      );

      return;
    }

    setError("");

    if (
      !onApply({
        sourceInUs,
        sourceOutUs,
        effects,
        audioGain,
      })
    ) {
      setError(
        "Changes were not applied. See the editor error for details."
      );
    }
  }

  return (
    <div className="space-y-4 rounded-lg border border-neutral-700 bg-neutral-950 p-4">
      <h3 className="font-semibold">
        Clip Properties
      </h3>

      <p className="text-xs text-neutral-400">
        Source duration:{" "}
        {(assetDurationUs / 1_000_000).toFixed(3)}s.
        Changes take effect when you apply them.
      </p>

      <div className="grid grid-cols-2 gap-3">
        <label className="space-y-2 text-sm">
          <span>Source start (seconds)</span>

          <input
            type="number"
            min={0}
            max={assetDurationUs / 1_000_000}
            step="any"
            value={start}
            disabled={disabled}
            onChange={(event) =>
              setStart(event.target.value)
            }
            className="w-full rounded border border-neutral-700 bg-neutral-900 p-2"
          />
        </label>

        <label className="space-y-2 text-sm">
          <span>Source end (seconds)</span>

          <input
            type="number"
            min={0}
            max={assetDurationUs / 1_000_000}
            step="any"
            value={end}
            disabled={disabled}
            onChange={(event) =>
              setEnd(event.target.value)
            }
            className="w-full rounded border border-neutral-700 bg-neutral-900 p-2"
          />
        </label>
      </div>

      {controls.map((control) => (
        <label
          key={control.key}
          className="block space-y-2"
        >
          <div className="flex justify-between text-sm">
            <span className="capitalize">
              {control.key}
            </span>

            <span>
              {effects[control.key].toFixed(2)}
            </span>
          </div>

          <input
            type="range"
            min={control.min}
            max={control.max}
            step={0.01}
            value={effects[control.key]}
            disabled={disabled}
            onChange={(event) =>
              setEffects((previous) => ({
                ...previous,
                [control.key]: Number(
                  event.target.value
                ),
              }))
            }
            className="w-full accent-white"
          />
        </label>
      ))}

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={disabled}
          onClick={() =>
            setEffects({ ...DEFAULT_EFFECTS })
          }
          className="rounded border border-neutral-700 px-3 py-2 text-xs disabled:opacity-40"
        >
          Neutral
        </button>

        <button
          type="button"
          disabled={disabled}
          onClick={() =>
            setEffects({
              brightness: 0,
              contrast: 1.2,
              saturation: 0,
            })
          }
          className="rounded border border-neutral-700 px-3 py-2 text-xs disabled:opacity-40"
        >
          Black & White
        </button>
      </div>

      <label className="block space-y-2">
        <div className="flex justify-between text-sm">
          <span>Audio volume</span>

          <span>
            {Math.round(audioGain * 100)}%
          </span>
        </div>

        <input
          type="range"
          min={0}
          max={2}
          step={0.01}
          value={audioGain}
          disabled={disabled}
          onChange={(event) =>
            setAudioGain(
              Number(event.target.value)
            )
          }
          className="w-full accent-white"
        />
      </label>

      <button
        type="button"
        disabled={disabled}
        onClick={() => setAudioGain(0)}
        className="rounded border border-neutral-700 px-3 py-2 text-xs disabled:opacity-40"
      >
        Mute
      </button>

      {error && (
        <p
          role="alert"
          className="text-sm text-red-400"
        >
          {error}
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={disabled}
          onClick={apply}
          className="rounded-lg bg-white px-4 py-2 text-sm text-black disabled:opacity-40"
        >
          Apply Changes
        </button>

        <button
          type="button"
          disabled={disabled}
          onClick={reset}
          className="rounded-lg border border-neutral-700 px-4 py-2 text-sm disabled:opacity-40"
        >
          Reset Draft
        </button>
      </div>
    </div>
  );
}