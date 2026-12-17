# AURA progress

## Phase 12C.3 — Drag-and-drop timeline reordering

Implemented on 2026-12-17.

- Native horizontal clip dragging with a visible insertion marker and edge scrolling; no added dependencies.
- Each clip displays source in/out timestamps and duration, with a descriptive accessible label.
- Drops resolve the target clip's left/right half into an insertion slot, then into the final index expected by the existing `moveClip` action.
- A successful drop commits one validated command and one undo entry. Clip IDs, source ranges, effects, audio gain and total duration are preserved; timeline starts are recalculated by the existing reducer.
- The moved clip remains selected. Move left / Move right buttons and existing undo/redo shortcuts remain available.
- Reordering is enabled only for approved timelines while editing is available. External, outside-track, missing-clip, stale-project/revision and unchanged-position drops are ignored. Drag state resets when the project revision or editing availability changes.
- An unchanged `moveClip` returns the original history without creating a command, increasing the revision or clearing redo. The page also skips preview invalidation for unchanged history.
- Live playback retains the existing revision-based rebuild: a reorder, undo or redo disposes the old playback instance, pauses playback and seeks to the start of the updated sequence. Existing exports are invalidated through the normal manual-edit path.

### Validation

- Added 48 targeted tests covering insertion geometry, forward/backward moves, invalid/stale/no-op drops, atomic history updates, preserved clip data, undo/redo, playback mapping and rendered source timestamps.
- Targeted reorder tests and lint passed.
- Browser layout inspection confirmed source timestamps and retained inspector controls using synthetic data. Native drag automation was interrupted by user-input detection; end-to-end browser dragging remains a manual smoke check.
- Final full validation passed: `pnpm exec eslint .`, `pnpm exec tsc --noEmit`, and `pnpm exec vitest run` (8 test files, 133 tests).

### Next phases

1. Real-time WebGPU effects preview.
2. Local project persistence.
3. Performance benchmarking and deployment hardening.
