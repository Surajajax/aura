<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
# AURA — Engineering Instructions

## Product

AURA is a browser-native, local-first AI video editor.

Core stack:
- Next.js, React, TypeScript, Tailwind CSS
- WebCodecs, WebGPU, Mediabunny, Web Audio API
- Gemini API, Zod, Vitest, pnpm

## Architecture

- Preserve the modular monolith architecture.
- Keep UI, engines and shared contracts separated.
- Timeline state is the source of truth.
- All timeline mutations must use validated commands.
- Preserve revision tracking and undo/redo.
- Process media locally whenever possible.
- Minimize AI context size and provider token usage.
- Reuse existing engines before creating new ones.

## Development Rules

- Inspect relevant code and Git status before editing.
- Make minimal, focused changes.
- Do not rewrite unrelated working functionality.
- Avoid unnecessary dependencies and upgrades.
- Preserve backward compatibility where practical.
- Keep API keys and credentials server-side.
- Never print secrets or confidential user media.
- Mock AI provider requests in automated tests.
- Ask before major architectural changes.

## Validation

Use targeted tests during development.

Before completing an implementation, run:

pnpm exec eslint .
pnpm exec tsc --noEmit
pnpm exec vitest run

Never claim a test passed without running it.

## Efficient Agent Workflow

- Read only relevant files.
- Do not repeatedly scan the entire repository.
- Do not repeat project architecture in every response.
- Edit files directly instead of outputting complete files in chat.
- Keep explanations concise.
- Report changed files, validation results and remaining issues.
- Do not commit or push without permission.