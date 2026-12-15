export function getMediaCapabilities() {
  return {
    secureContext: globalThis.isSecureContext === true,

    videoDecoder:
      typeof VideoDecoder !== "undefined",

    videoEncoder:
      typeof VideoEncoder !== "undefined",

    audioDecoder:
      typeof AudioDecoder !== "undefined",

    audioEncoder:
      typeof AudioEncoder !== "undefined",

    webGPU:
      typeof navigator !== "undefined" &&
      "gpu" in navigator,

    webWorkers:
      typeof Worker !== "undefined",

    offscreenCanvas:
      typeof OffscreenCanvas !== "undefined",

    opfs:
      typeof navigator !== "undefined" &&
      typeof navigator.storage?.getDirectory === "function",
  };
}

export function assertMediaSupport(): void {
  const capabilities = getMediaCapabilities();

  if (!capabilities.secureContext) {
    throw new Error("AURA requires HTTPS or localhost.");
  }

  if (!capabilities.videoDecoder) {
    throw new Error(
      "WebCodecs video decoding is unavailable. Use desktop Chrome."
    );
  }
}