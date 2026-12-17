import type { TimelineClip } from "@/contracts/timeline";

export type PlaybackSegment = {
  clip: TimelineClip;
  startUs: number;
  endUs: number;
};

export function buildSegments(
  clips: readonly TimelineClip[]
): PlaybackSegment[] {
  let cursor = 0;

  return clips.map((clip) => {
    const duration =
      clip.sourceOutUs - clip.sourceInUs;

    if (
      !Number.isSafeInteger(duration) ||
      duration <= 0
    ) {
      throw new Error("Invalid clip duration");
    }

    const segment = {
      clip,
      startUs: cursor,
      endUs: cursor + duration,
    };

    cursor = segment.endUs;

    return segment;
  });
}

export function locatePosition(
  segments: readonly PlaybackSegment[],
  requestedUs: number
) {
  if (!segments.length) return null;

  if (!Number.isFinite(requestedUs)) {
    throw new Error("Invalid seek position");
  }

  const durationUs =
    segments[segments.length - 1].endUs;

  const positionUs = Math.max(
    0,
    Math.min(
      durationUs,
      Math.round(requestedUs)
    )
  );

  const found = segments.findIndex(
    (segment) => positionUs < segment.endUs
  );

  const index =
    found === -1
      ? segments.length - 1
      : found;

  const segment = segments[index];

  return {
    index,
    segment,
    positionUs,

    sourceUs:
      segment.clip.sourceInUs +
      positionUs -
      segment.startUs,
  };
}

export type PlaybackSnapshot = {
  positionUs: number;
  durationUs: number;
  playing: boolean;
  loading: boolean;
  error: string;
  audioLimited: boolean;
};

function waitForMedia(
  video: HTMLVideoElement,
  event: string,
  signal: AbortSignal
) {
  return new Promise<void>((resolve, reject) => {
    function cleanup() {
      clearTimeout(timer);

      video.removeEventListener(event, ready);
      video.removeEventListener("error", failed);
      signal.removeEventListener("abort", cancelled);
    }

    function ready() {
      cleanup();
      resolve();
    }

    function failed() {
      cleanup();

      reject(
        new Error(
          video.error?.message ||
            "Unable to decode source video"
        )
      );
    }

    function cancelled() {
      cleanup();

      reject(
        new DOMException(
          "Seek cancelled",
          "AbortError"
        )
      );
    }

    const timer = setTimeout(() => {
      cleanup();

      reject(
        new Error("Video seek or load timed out")
      );
    }, 10_000);

    video.addEventListener(event, ready, {
      once: true,
    });

    video.addEventListener("error", failed, {
      once: true,
    });

    signal.addEventListener("abort", cancelled, {
      once: true,
    });

    if (signal.aborted) {
      cancelled();
    }
  });
}

export class TimelinePlayback {
  private video: HTMLVideoElement;

  private files: ReadonlyMap<string, File>;

  private emit: (
    snapshot: PlaybackSnapshot
  ) => void;

  private segments: PlaybackSegment[];

  readonly durationUs: number;

  private positionUs = 0;
  private activeIndex = -1;

  private source: File | null = null;
  private sourceUrl = "";

  private pending: AbortController | null =
    null;

  private raf = 0;
  private lastPublish = 0;

  private playing = false;
  private loading = false;
  private error = "";
  private disposed = false;
  private audioLimited = false;

  private audioContext: AudioContext | null =
    null;

  private audioSource:
    | MediaElementAudioSourceNode
    | null = null;

  private gain: GainNode | null = null;

  private audioUnavailable = false;

  constructor(
    video: HTMLVideoElement,
    clips: readonly TimelineClip[],
    files: ReadonlyMap<string, File>,
    emit: (snapshot: PlaybackSnapshot) => void
  ) {
    this.video = video;
    this.segments = buildSegments(clips);
    this.files = files;
    this.emit = emit;

    this.durationUs =
      this.segments.at(-1)?.endUs ?? 0;

    this.video.addEventListener(
      "ended",
      this.onEnded
    );

    this.video.addEventListener(
      "timeupdate",
      this.onTimeUpdate
    );

    this.video.addEventListener(
      "error",
      this.onVideoError
    );

    document.addEventListener(
      "visibilitychange",
      this.onVisibility
    );
  }

  private publish() {
    if (this.disposed) return;

    this.lastPublish = performance.now();

    this.emit({
      positionUs: this.positionUs,
      durationUs: this.durationUs,
      playing: this.playing,
      loading: this.loading,
      error: this.error,
      audioLimited: this.audioLimited,
    });
  }

  private stopLoop() {
    if (this.raf) {
      cancelAnimationFrame(this.raf);
    }

    this.raf = 0;
  }

  private cancelPending() {
    this.pending?.abort();
    this.pending = null;
  }

  private releaseSource() {
    this.video.pause();
    this.video.removeAttribute("src");
    this.video.load();

    if (this.sourceUrl) {
      URL.revokeObjectURL(this.sourceUrl);
    }

    this.sourceUrl = "";
    this.source = null;
  }

  // Initialize Web Audio on a user play gesture.

  private async prepareAudio() {
    if (
      !this.audioContext &&
      !this.audioUnavailable
    ) {
      let context: AudioContext | null = null;

      try {
        context = new AudioContext();

        const gain = context.createGain();

        gain.connect(context.destination);

        const source =
          context.createMediaElementSource(
            this.video
          );

        source.connect(gain);

        this.audioContext = context;
        this.audioSource = source;
        this.gain = gain;
      } catch {
        this.audioUnavailable = true;

        if (context) {
          void context.close().catch(() => {});
        }
      }
    }

    if (
      this.audioContext?.state === "suspended"
    ) {
      await this.audioContext.resume();
    }

    if (
      this.audioContext &&
      this.audioContext.state !== "running"
    ) {
      throw new Error(
        "Audio playback is blocked. Press play again."
      );
    }
  }

  private applyGain(value: number) {
    const gain = Math.max(
      0,
      Math.min(2, value)
    );

    if (this.gain) {
      this.video.volume = 1;
      this.video.muted = false;
      this.gain.gain.value = gain;

      this.audioLimited = false;
    } else {
      this.video.volume = Math.min(1, gain);

      this.audioLimited = gain > 1;
    }
  }

  private async load(
    positionUs: number,
    autoplay: boolean,
    audioReady?: Promise<void>
  ) {
    if (
      this.disposed ||
      !this.segments.length
    ) {
      return;
    }

    this.cancelPending();
    this.stopLoop();
    this.video.pause();

    const controller = new AbortController();

    const signal = controller.signal;

    this.pending = controller;

    try {
      const target = locatePosition(
        this.segments,
        positionUs
      );

      if (!target) return;

      this.positionUs = target.positionUs;
      this.activeIndex = -1;
      this.playing = autoplay;
      this.loading = true;
      this.error = "";

      this.publish();

      if (audioReady) {
        await audioReady;
      }

      signal.throwIfAborted();

      const file = this.files.get(
        target.segment.clip.assetId
      );

      if (!file) {
        throw new Error(
          "Source footage is missing"
        );
      }

      // Reuse the video source whenever possible.

      if (
        this.source !== file ||
        this.video.error
      ) {
        this.releaseSource();

        this.source = file;

        this.sourceUrl =
          URL.createObjectURL(file);

        this.video.src = this.sourceUrl;
        this.video.load();
      }

      if (this.video.readyState < 1) {
        await waitForMedia(
          this.video,
          "loadedmetadata",
          signal
        );
      }

      signal.throwIfAborted();

      const sourceTime =
        target.sourceUs / 1_000_000;

      const videoDuration = this.video.duration;

      if (
        Number.isFinite(videoDuration) &&
        sourceTime > videoDuration + 0.05
      ) {
        throw new Error(
          "Clip timestamp exceeds browser media duration"
        );
      }

      this.video.currentTime =
        Number.isFinite(videoDuration)
          ? Math.min(
              sourceTime,
              videoDuration
            )
          : sourceTime;

      if (this.video.seeking) {
        await waitForMedia(
          this.video,
          "seeked",
          signal
        );
      }

      signal.throwIfAborted();

      this.activeIndex = target.index;

      this.applyGain(
        target.segment.clip.audioGain
      );

      if (
        autoplay &&
        this.positionUs < this.durationUs
      ) {
        await this.video.play();

        signal.throwIfAborted();
      } else {
        this.playing = false;
      }

      this.loading = false;

      this.publish();

      if (this.playing) {
        this.schedule();
      }
    } catch (error) {
      if (
        !signal.aborted &&
        !this.disposed
      ) {
        this.fail(error);
      }
    } finally {
      if (this.pending === controller) {
        this.pending = null;
      }
    }
  }

  private updateFromClock() {
    const segment =
      this.segments[this.activeIndex];

    if (!segment) return;

    const elapsedUs =
      Math.round(
        this.video.currentTime * 1_000_000
      ) - segment.clip.sourceInUs;

    this.positionUs = Math.max(
      segment.startUs,
      Math.min(
        segment.endUs,
        segment.startUs + elapsedUs
      )
    );
  }

  private tick = () => {
    if (
      this.disposed ||
      !this.playing ||
      this.loading
    ) {
      return;
    }

    this.updateFromClock();

    const segment =
      this.segments[this.activeIndex];

    if (!segment) return;

    if (this.positionUs >= segment.endUs) {
      this.advance();
    } else if (
      performance.now() -
        this.lastPublish >=
      100
    ) {
      this.publish();
    }
  };

  private schedule() {
    if (
      this.raf ||
      !this.playing ||
      this.loading ||
      this.disposed
    ) {
      return;
    }

    this.raf = requestAnimationFrame(() => {
      this.raf = 0;

      this.tick();
      this.schedule();
    });
  }

  private advance() {
    if (
      !this.playing ||
      this.loading
    ) {
      return;
    }

    const next =
      this.segments[this.activeIndex + 1];

    if (next) {
      void this.load(next.startUs, true);
    } else {
      this.cancelPending();
      this.stopLoop();

      this.video.pause();

      this.positionUs = this.durationUs;
      this.playing = false;
      this.loading = false;

      this.publish();
    }
  }

  private onTimeUpdate = () => {
    this.tick();
  };

  private onEnded = () => {
    if (
      !this.loading &&
      this.playing
    ) {
      this.advance();
    }
  };

  private onVideoError = () => {
    if (
      !this.loading &&
      this.playing
    ) {
      this.fail(
        new Error(
          this.video.error?.message ||
            "Video playback failed"
        )
      );
    }
  };

  private onVisibility = () => {
    if (
      document.hidden &&
      this.playing
    ) {
      this.pause();
    }
  };

  private fail(error: unknown) {
    this.cancelPending();
    this.stopLoop();

    this.video.pause();

    this.playing = false;
    this.loading = false;

    this.error =
      error instanceof Error
        ? error.message
        : "Playback failed";

    this.publish();
  }

  getPreviewClip(): TimelineClip | null {
    if (this.disposed || this.loading || this.error) return null;
    return this.segments[this.activeIndex]?.clip ?? null;
  }

  seek(positionUs: number) {
    // Scrubbing pauses the timeline.

    void this.load(positionUs, false);
  }

  play() {
    if (
      this.disposed ||
      this.playing ||
      !this.durationUs
    ) {
      return;
    }

    const position =
      this.positionUs >= this.durationUs
        ? 0
        : this.positionUs;

    void this.load(
      position,
      true,
      this.prepareAudio()
    );
  }

  pause() {
    if (this.disposed) return;

    if (
      this.playing &&
      !this.loading
    ) {
      this.updateFromClock();
    }

    this.cancelPending();
    this.stopLoop();

    this.video.pause();

    this.playing = false;
    this.loading = false;

    this.publish();
  }

  toggle() {
    if (this.playing) {
      this.pause();
    } else {
      this.play();
    }
  }

  dispose() {
    if (this.disposed) return;

    this.disposed = true;

    this.cancelPending();
    this.stopLoop();

    this.video.removeEventListener(
      "ended",
      this.onEnded
    );

    this.video.removeEventListener(
      "timeupdate",
      this.onTimeUpdate
    );

    this.video.removeEventListener(
      "error",
      this.onVideoError
    );

    document.removeEventListener(
      "visibilitychange",
      this.onVisibility
    );

    this.releaseSource();

    this.audioSource?.disconnect();
    this.gain?.disconnect();

    if (this.audioContext) {
      void this.audioContext
        .close()
        .catch(() => {});
    }
  }
}
