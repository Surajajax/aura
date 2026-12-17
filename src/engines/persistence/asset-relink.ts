import type { Asset } from "../../contracts/project";

export async function fingerprintFile(file: File): Promise<string> {
  const hash = await crypto.subtle.digest(
    "SHA-256",
    await file.arrayBuffer()
  );

  return Array.from(new Uint8Array(hash))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export async function verifyRelink(
  asset: Asset,
  file: File
): Promise<void> {
  if (file.size !== asset.sizeBytes) {
    throw new Error("File size does not match the saved asset");
  }

  if (!asset.fingerprint) {
    throw new Error("Saved asset has no fingerprint. Manual verification required.");
  }

  const fingerprint = await fingerprintFile(file);

  if (fingerprint !== asset.fingerprint) {
    throw new Error("Selected file does not match the saved asset");
  }
}