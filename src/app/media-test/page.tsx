"use client";

import { useState } from "react";
import Image from "next/image";

import {
  importMedia,
  type ImportedMedia,
} from "@/engines/media/import";

import {
  getMediaCapabilities,
} from "@/engines/media/capabilities";

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);

    reader.readAsDataURL(blob);
  });
}

export default function MediaTestPage() {
  const [media, setMedia] =
    useState<ImportedMedia | null>(null);

  const [images, setImages] = useState<string[]>([]);

  const [capabilities, setCapabilities] =
    useState<ReturnType<typeof getMediaCapabilities> | null>(
      null
    );

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function handleImport(file: File) {
    setLoading(true);
    setError("");
    setMedia(null);
    setImages([]);

    try {
      const result = await importMedia(file);

      const urls = await Promise.all(
        result.frames.map((frame) =>
          blobToDataUrl(frame.image)
        )
      );

      setMedia(result);
      setImages(urls);

      console.log("AURA media import:", result);
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "Media import failed"
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="min-h-screen bg-neutral-950 p-8 text-white">
      <div className="mx-auto max-w-6xl space-y-6">

        <h1 className="text-3xl font-bold">
          AURA — Media Engine
        </h1>

        <p className="text-neutral-400">
          Local video processing workspace
        </p>

        <button
          className="rounded-lg border border-neutral-700 px-4 py-2"
          onClick={() =>
            setCapabilities(getMediaCapabilities())
          }
        >
          Check browser capabilities
        </button>

        {capabilities && (
          <pre className="rounded-lg bg-neutral-900 p-4 text-sm">
            {JSON.stringify(capabilities, null, 2)}
          </pre>
        )}

        <input
          type="file"
          accept="video/mp4,.mp4"
          disabled={loading}
          className="block w-full rounded-lg border border-neutral-700 p-4"
          onChange={(event) => {
            const file = event.target.files?.[0];

            if (file) {
              void handleImport(file);
            }

            event.target.value = "";
          }}
        />

        {loading && <p>Processing video locally...</p>}

        {error && (
          <p className="text-red-400">{error}</p>
        )}

        {media && (
          <>
            <h2 className="text-xl font-semibold">
              Media metadata
            </h2>

            <pre className="overflow-auto rounded-lg bg-neutral-900 p-4 text-sm">
              {JSON.stringify(media.asset, null, 2)}
            </pre>

            <p>
              Processing time: {media.processingTimeMs} ms
            </p>

            <p>
              Extracted frames: {media.frames.length}
            </p>

            <p>
              Total image payload:{" "}
              {(
                media.frames.reduce(
                  (total, frame) =>
                    total + frame.image.size,
                  0
                ) / 1024
              ).toFixed(2)} KB
            </p>

            <h2 className="text-xl font-semibold">
              Extracted video frames
            </h2>

            <div className="grid grid-cols-2 gap-4 md:grid-cols-3">
              {media.frames.map((frame, index) => (
                <div
                  key={index}
                  className="overflow-hidden rounded-lg bg-neutral-900"
                >
                  <Image
                    unoptimized
                    src={images[index]}
                    alt={`Extracted frame ${index + 1}`}
                    width={frame.width}
                    height={frame.height}
                    className="w-full"
                  />

                  <div className="space-y-1 p-3 text-sm">
                    <p>
                      Time:{" "}
                      {(frame.timestampUs / 1_000_000).toFixed(2)}s
                    </p>

                    <p>
                      {frame.width} × {frame.height}
                    </p>

                    <p>
                      {(frame.image.size / 1024).toFixed(2)} KB
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}

      </div>
    </main>
  );
}