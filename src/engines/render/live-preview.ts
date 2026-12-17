import type { TimelineClip } from "../../contracts/timeline";
import { createGPUPreviewRenderer, type GPUPreviewRenderer } from "./webgpu-preview";

export type PreviewRendererStatus = "webgpu" | "fallback";

// Owns only the display canvas. The playback engine retains exclusive control
// of the video source, currentTime, play/pause and audio.
export class LivePreview {
  private renderer: GPUPreviewRenderer | null = null;
  private lifetime = new AbortController();
  private frame: number | null = null;
  private animation: number | null = null;
  private failed = false;
  readonly ready: Promise<void>;

  constructor(
    private video: HTMLVideoElement,
    private canvas: HTMLCanvasElement,
    private getClip: () => TimelineClip | null,
    private onStatus: (status: PreviewRendererStatus) => void
  ) {
    canvas.hidden = true;
    for (const event of ["loadeddata", "seeked", "resize", "play", "pause"]) {
      video.addEventListener(event, this.wake);
    }
    for (const event of ["emptied", "seeking"]) video.addEventListener(event, this.hide);
    this.ready = this.initialize();
  }

  private async initialize() {
    try {
      const renderer = await createGPUPreviewRenderer(this.canvas, this.lifetime.signal, this.fallback);
      if (this.lifetime.signal.aborted || this.failed) {
        renderer.dispose();
        return;
      }
      this.renderer = renderer;
      this.onStatus("webgpu");
      this.wake();
    } catch {
      this.fallback();
    }
  }

  private hide = () => { this.canvas.hidden = true; };

  private stop() {
    if (this.frame !== null) this.video.cancelVideoFrameCallback(this.frame);
    if (this.animation !== null) cancelAnimationFrame(this.animation);
    this.frame = null;
    this.animation = null;
  }

  private fallback = () => {
    if (this.lifetime.signal.aborted || this.failed) return;
    this.failed = true;
    this.hide();
    this.stop();
    this.renderer?.dispose();
    this.renderer = null;
    this.onStatus("fallback");
  };

  // Playback state changes repaint paused seeks and cuts immediately without
  // relying on the throttled UI position or inspector selection.
  refresh() {
    if (this.lifetime.signal.aborted || !this.renderer || this.failed) return;
    try {
      const clip = this.getClip();
      this.canvas.hidden = !clip || !this.renderer.render(this.video, clip.effects);
    } catch {
      this.fallback();
    }
  }

  private wake = () => {
    this.refresh();
    this.schedule();
  };

  private schedule() {
    if (!this.renderer || this.failed || this.lifetime.signal.aborted ||
      this.frame !== null || this.animation !== null) return;

    if (typeof this.video.requestVideoFrameCallback === "function") {
      this.frame = this.video.requestVideoFrameCallback(() => {
        this.frame = null;
        this.wake();
      });
    } else if (!this.video.paused && !this.video.ended) {
      this.animation = requestAnimationFrame(() => {
        this.animation = null;
        this.wake();
      });
    }
  }

  dispose() {
    if (this.lifetime.signal.aborted) return;
    this.lifetime.abort();
    this.stop();
    this.hide();
    this.renderer?.dispose();
    this.renderer = null;
    for (const event of ["loadeddata", "seeked", "resize", "play", "pause"]) {
      this.video.removeEventListener(event, this.wake);
    }
    for (const event of ["emptied", "seeking"]) this.video.removeEventListener(event, this.hide);
  }
}
