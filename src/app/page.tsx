import Link from "next/link";

const features = [
  {
    number: "01",
    title: "AI Video Planning",
    description:
      "Turn natural-language instructions into editable video montages using visual context.",
    icon: "✦",
  },
  {
    number: "02",
    title: "Style Intelligence",
    description:
      "Match visual references with locally generated colour adjustments.",
    icon: "◈",
  },
  {
    number: "03",
    title: "Browser Rendering",
    description:
      "Preview colour grades with WebGPU and export MP4 files directly from your browser.",
    icon: "▣",
  },
  {
    number: "04",
    title: "Timeline Editing",
    description:
      "Trim, reorder and refine clips with manual controls, undo and redo.",
    icon: "▤",
  },
  {
    number: "05",
    title: "Local Projects",
    description:
      "Save projects in your browser with autosave, recovery and a project dashboard.",
    icon: "▧",
  },
  {
    number: "06",
    title: "Local Media Processing",
    description:
      "Process source videos on your device. Cloud AI analysis requires consent.",
    icon: "◎",
  },
];

export default function HomePage() {
  return (
    <main className="min-h-screen bg-[#0b0b10] text-white">
      <header className="border-b border-white/10">
        <nav className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-5 py-5 md:px-10">
          <Link href="/" className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-violet-400 text-xl font-black text-[#171020]">
              A
            </span>

            <span className="text-2xl font-bold tracking-tight">
              AURA.
            </span>
          </Link>

          <div className="flex items-center gap-3">
            <Link
              href="/projects"
              className="rounded-lg px-3 py-2 text-sm text-neutral-300 hover:bg-white/5"
            >
              My Projects
            </Link>

            <Link
              href="/editor"
              className="rounded-lg bg-violet-400 px-4 py-2 text-sm font-semibold text-[#171020] hover:bg-violet-300"
            >
              Open Editor
            </Link>
          </div>
        </nav>
      </header>

      <section className="relative overflow-hidden">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_50%_0%,#30204c_0%,transparent_65%)]"
        />

        <div className="relative mx-auto max-w-7xl px-5 pb-16 pt-20 md:px-10 md:pt-28">
          <div className="mx-auto max-w-4xl text-center">
            <span className="inline-flex items-center gap-2 rounded-full border border-violet-400/25 bg-violet-400/10 px-4 py-2 text-xs font-medium tracking-wide text-violet-300">
              <span className="h-2 w-2 rounded-full bg-violet-400" />
              AI VIDEO EDITOR
            </span>

            <h1 className="mt-7 text-5xl font-bold leading-[1.05] tracking-tight sm:text-6xl md:text-8xl">
              Video editing,
              <span className="block bg-gradient-to-r from-violet-300 via-purple-400 to-pink-300 bg-clip-text text-transparent">
                with intelligence.
              </span>
            </h1>

            <p className="mx-auto mt-6 max-w-2xl text-base leading-relaxed text-neutral-400 md:text-xl">
              Create cinematic montages with AI planning,
              reference-based colour matching and a
              browser-native editing timeline.
            </p>

            <div className="mt-8 flex flex-wrap justify-center gap-4">
              <Link
                href="/editor"
                className="rounded-xl bg-violet-400 px-7 py-4 font-semibold text-[#171020] transition hover:bg-violet-300"
              >
                Open Editor →
              </Link>

              <Link
                href="/projects"
                className="rounded-xl border border-white/15 bg-white/5 px-7 py-4 font-semibold hover:bg-white/10"
              >
                My Projects
              </Link>
            </div>

            <p className="mt-5 text-sm text-neutral-500">
              Local-first · Browser-based · MP4 export
            </p>
          </div>

          <div
            aria-label="Illustration of the AURA editing workspace"
            className="mx-auto mt-16 max-w-5xl rounded-2xl border border-white/15 bg-[#14141d] p-3 shadow-[0_0_80px_rgba(139,92,246,0.15)] md:p-5"
          >
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div className="flex items-center gap-2">
                <span className="h-3 w-3 rounded-full bg-red-400/80" />
                <span className="h-3 w-3 rounded-full bg-yellow-400/80" />
                <span className="h-3 w-3 rounded-full bg-green-400/80" />
              </div>

              <span className="text-xs text-neutral-400">
                AURA Workspace · Preview
              </span>
            </div>

            <div className="mt-4 grid gap-3 md:grid-cols-[1fr_220px]">
              <div className="relative flex aspect-video items-center justify-center overflow-hidden rounded-xl border border-white/10 bg-gradient-to-br from-[#312249] via-[#191424] to-[#423059]">
                <div
                  aria-hidden="true"
                  className="absolute h-44 w-44 rotate-45 rounded-3xl border border-violet-300/25 bg-violet-400/10 shadow-[0_0_70px_rgba(167,139,250,0.25)] md:h-64 md:w-64"
                />

                <span className="relative rounded-full border border-white/20 bg-black/30 px-4 py-2 text-sm text-violet-100">
                  Video Preview
                </span>
              </div>

              <aside className="rounded-xl border border-white/10 bg-[#1b1b26] p-4">
                <p className="text-sm font-semibold">
                  AI Inspector
                </p>

                <div className="mt-4 space-y-3">
                  {[
                    ["Brightness", "35%"],
                    ["Contrast", "70%"],
                    ["Saturation", "55%"],
                  ].map(([label, width]) => (
                    <div key={label}>
                      <p className="text-xs text-neutral-400">
                        {label}
                      </p>

                      <div className="mt-2 h-2 rounded-full bg-neutral-700">
                        <div
                          className="h-full rounded-full bg-violet-400"
                          style={{ width }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </aside>
            </div>

            <div className="mt-4 rounded-xl border border-white/10 bg-[#1b1b26] p-4">
              <div className="mb-3 flex justify-between text-xs text-neutral-400">
                <span>Timeline</span>
                <span>00:08</span>
              </div>

              <div className="flex gap-1">
                <div className="flex h-12 w-[38%] items-center rounded-md bg-violet-600/70 px-3 text-xs">
                  Clip 1
                </div>

                <div className="flex h-12 w-[34%] items-center rounded-md bg-purple-600/70 px-3 text-xs">
                  Clip 2
                </div>

                <div className="flex h-12 flex-1 items-center rounded-md bg-pink-600/60 px-3 text-xs">
                  Clip 3
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section
        id="features"
        className="mx-auto max-w-7xl px-5 py-16 md:px-10"
      >
        <div className="mb-10">
          <p className="text-sm font-semibold text-violet-400">
            FEATURES
          </p>

          <h2 className="mt-2 text-3xl font-bold md:text-5xl">
            Inside AURA
          </h2>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {features.map((feature) => (
            <article
              key={feature.number}
              className="rounded-2xl border border-white/10 bg-[#15151e] p-6 transition hover:border-violet-400/40"
            >
              <div className="flex items-center justify-between">
                <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-violet-400/15 text-2xl text-violet-300">
                  {feature.icon}
                </span>

                <span className="text-xs text-neutral-500">
                  {feature.number}
                </span>
              </div>

              <h3 className="mt-5 text-xl font-semibold">
                {feature.title}
              </h3>

              <p className="mt-2 text-sm leading-relaxed text-neutral-400">
                {feature.description}
              </p>
            </article>
          ))}
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-5 pb-16 md:px-10">
        <div className="rounded-2xl border border-violet-400/20 bg-gradient-to-r from-[#231635] to-[#161421] p-8 text-center md:p-12">
          <h2 className="text-3xl font-bold md:text-4xl">
            Start editing
          </h2>

          <p className="mt-3 text-neutral-400">
            Open the workspace and create your first
            AI-assisted montage.
          </p>

          <Link
            href="/editor"
            className="mt-6 inline-block rounded-xl bg-violet-400 px-6 py-3 font-semibold text-[#171020] hover:bg-violet-300"
          >
            Launch Workspace <span aria-hidden="true">arrow</span>
          </Link>
        </div>
      </section>

      <footer className="border-t border-white/10">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-5 py-6 text-sm text-neutral-500 md:px-10">
          <span className="font-semibold text-neutral-300">
            AURA.
          </span>

          <span>AI Video Editing Workspace</span>

          <Link href="/projects" className="hover:text-white">
            Projects
          </Link>
        </div>
      </footer>
    </main>
  );
}