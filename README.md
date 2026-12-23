This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.

# AURA

A browser-native, local-first AI video editor that combines natural-language editing, multimodal video understanding, context-efficient AI planning and browser-based video rendering.

## Features

- Natural-language video editing
- Multimodal video understanding
- Reference-based visual style analysis
- Non-destructive timeline editing
- Manual trimming, reordering and colour grading
- Live timeline playback and scrubbing
- Undo and redo
- Browser-native MP4 export
- AI context optimization and analysis caching
- Resilient AI gateway with retries and cancellation

## Technology Stack

| Layer | Technology |
|---|---|
| Frontend | Next.js, React, TypeScript, Tailwind CSS |
| Media processing | Mediabunny, WebCodecs |
| Rendering | WebGPU |
| Audio | Web Audio API |
| AI | Google Gemini |
| Validation | Zod |
| Testing | Vitest |
| Package manager | pnpm |

## System Architecture

AURA follows a modular monolith architecture with isolated media, AI, timeline, playback and rendering engines.

The timeline is the authoritative project state. AI-generated edits and manual edits pass through validated commands with revision tracking and undo/redo support.

Video processing and exporting occur locally wherever possible. Only selected frames, editing instructions and structured visual observations are sent to the AI provider with user consent.

## Getting Started

Install dependencies:

```bash
pnpm install
```

Create a `.env.local` file (see `.env.example`):

```dotenv
GEMINI_API_KEY=your_api_key
DEMO_ACCESS_SECRET=use-a-random-secret-of-at-least-32-characters
UPSTASH_REDIS_REST_URL=https://your-database.upstash.io
UPSTASH_REDIS_REST_TOKEN=your_upstash_rest_token
AI_DAILY_ATTEMPT_LIMIT=50
```

Start the development server:

```bash
pnpm dev
```

Open http://localhost:3000/editor

## Vercel deployment preparation

Set `GEMINI_API_KEY`, `DEMO_ACCESS_SECRET` (at least 32 random characters), `UPSTASH_REDIS_REST_URL`, and `UPSTASH_REDIS_REST_TOKEN` in Vercel Project Settings → Environment Variables. `AI_DAILY_ATTEMPT_LIMIT` is optional and defaults to 50. Keep these values server-side and out of source control. Production visitors sign in at `/demo-access`; successful sessions use a signed, expiring HttpOnly cookie. Configure separate values for Preview and Production environments. The AI routes remain available without login during local development.

## Testing

```bash
pnpm exec eslint .
pnpm exec tsc --noEmit
pnpm exec vitest run
```

## Development Status

AURA is currently an actively developed P0 prototype.

The core media pipeline, AI planner, timeline editor, playback engine and export pipeline are implemented. Frame-accurate playback, full production deployment and scalability remain under development.

## Roadmap

- Professional drag-and-drop timeline controls
- Real-time WebGPU effects preview
- Local project persistence
- Performance and token-efficiency benchmarks
- Deployment and production hardening
