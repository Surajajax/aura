"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";

export default function DemoAccessPage() {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const form = new FormData(event.currentTarget);
    try {
      const response = await fetch("/api/demo-access", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ secret: form.get("secret") }),
      });
      if (!response.ok) throw new Error("Access code was rejected");
      router.push("/editor");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to sign in");
    } finally { setBusy(false); }
  }
  return <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6">
    <h1 className="text-3xl font-semibold">Private demo access</h1>
    <p className="mt-2 text-sm text-neutral-500">Enter the access code to open AURA.</p>
    <form onSubmit={submit} className="mt-8 space-y-4">
      <label className="block text-sm">Access code<input autoComplete="current-password" required name="secret" type="password" className="mt-2 w-full rounded-lg border px-3 py-2" /></label>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <button disabled={busy} className="rounded-lg bg-black px-4 py-2 text-white disabled:opacity-50">{busy ? "Signing in..." : "Continue"}</button>
    </form>
  </main>;
}
