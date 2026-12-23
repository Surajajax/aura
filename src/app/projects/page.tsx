"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

import {
  listProjects,
  renameProject,
  deleteProject,
  type ProjectSummary,
} from "@/engines/persistence/project-store";

export default function ProjectsPage() {
  const router = useRouter();

  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [name, setName] = useState("");

  useEffect(() => {
    let active = true;

    listProjects()
      .then((items) => {
        if (active) setProjects(items);
      })
      .catch((err: unknown) => {
        if (active) {
          setError(err instanceof Error ? err.message : "Load failed");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  async function refresh() {
    setProjects(await listProjects());
  }

  async function handleRename(id: string) {
    if (busy || !name.trim()) return;

    setBusy(true);
    setError("");

    try {
      await renameProject(id, name);
      setRenamingId(null);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Rename failed");
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(id: string) {
    if (
      busy ||
      !window.confirm("Permanently delete this saved project?")
    ) {
      return;
    }

    setBusy(true);
    setError("");

    try {
      await deleteProject(id);

      if (localStorage.getItem("aura-last-project") === id) {
        localStorage.removeItem("aura-last-project");
      }

      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Delete failed");
    } finally {
      setBusy(false);
    }
  }

  function handleOpen(id: string) {
    try {
        localStorage.setItem("aura-last-project", id);
        router.push(`/editor?project=${encodeURIComponent(id)}`);
    } catch {
        setError("Browser storage is unavailable.");
    }
  }

  function handleNew() {
    try {
      localStorage.removeItem("aura-last-project");
      router.push("/editor");
    } catch {
      setError("Browser storage is unavailable.");
    }
  }

  const button =
    "rounded-lg border border-neutral-700 px-3 py-2 text-sm hover:bg-neutral-800 disabled:opacity-40";

  return (
    <main className="min-h-screen bg-[#0d0f13] p-6 text-white">
      <div className="mx-auto max-w-6xl space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-sm font-semibold text-purple-400">
              AURA.
            </p>

            <h1 className="text-3xl font-bold">Projects</h1>

            <p className="mt-1 text-sm text-neutral-400">
              Your locally saved video projects
            </p>
          </div>

          <button
            type="button"
            disabled={busy}
            onClick={handleNew}
            className="rounded-lg bg-purple-400 px-5 py-3 font-semibold text-black disabled:opacity-40"
          >
            + New Project
          </button>
        </header>

        {error && (
          <p
            role="alert"
            className="rounded-lg bg-red-950 p-3 text-red-300"
          >
            {error}
          </p>
        )}

        {loading ? (
          <p className="text-neutral-400">Loading projects...</p>
        ) : projects.length === 0 ? (
          <section className="rounded-xl border border-dashed border-neutral-700 p-10 text-center">
            <h2 className="text-xl font-semibold">
              No saved projects
            </h2>

            <p className="mt-2 text-neutral-400">
              Create a project and save it from the editor.
            </p>
          </section>
        ) : (
          <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {projects.map((project) => (
              <article
                key={project.id}
                className="space-y-4 rounded-xl border border-neutral-800 bg-[#15171c] p-5"
              >
                <div className="flex aspect-video items-center justify-center rounded-lg bg-neutral-900 text-purple-400">
                  <span className="text-3xl font-bold">
                    AURA
                  </span>
                </div>

                {renamingId === project.id ? (
                  <form
                    className="flex flex-wrap gap-2"
                    onSubmit={(event) => {
                      event.preventDefault();
                      void handleRename(project.id);
                    }}
                  >
                    <input
                      aria-label="Project name"
                      value={name}
                      maxLength={120}
                      disabled={busy}
                      onChange={(event) =>
                        setName(event.target.value)
                      }
                      className="w-full rounded-md border border-neutral-700 bg-neutral-900 p-2"
                    />

                    <button
                      type="submit"
                      disabled={busy || !name.trim()}
                      className={button}
                    >
                      Save name
                    </button>

                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setRenamingId(null)}
                      className={button}
                    >
                      Cancel
                    </button>
                  </form>
                ) : (
                  <h2 className="break-words text-xl font-semibold">
                    {project.name}
                  </h2>
                )}

                <div className="space-y-1 text-sm text-neutral-400">
                  <p>
                    {project.clipCount} clips ·{" "}
                    {(project.durationUs / 1_000_000).toFixed(2)}s
                  </p>

                  <p>Revision {project.revision}</p>

                  <p>
                    Modified{" "}
                    {project.updatedAt === null
                      ? "Unknown"
                      : new Date(project.updatedAt).toLocaleString()}
                  </p>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleOpen(project.id)}
                    className="rounded-lg bg-purple-400 px-3 py-2 text-sm font-semibold text-black disabled:opacity-40"
                  >
                    Open
                  </button>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setRenamingId(project.id);
                      setName(project.name);
                    }}
                    className={button}
                  >
                    Rename
                  </button>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleDelete(project.id)}
                    className={button + " text-red-400"}
                  >
                    Delete
                  </button>
                </div>
              </article>
            ))}
          </section>
        )}
      </div>
    </main>
  );
}