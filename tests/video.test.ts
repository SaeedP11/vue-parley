import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { ref } from "vue";
import {
  clampTooltipPercent,
  computeBufferedRanges,
  computeSeekPosition,
  isTimeInBufferedRanges,
  resolveWebMDuration,
  type TimeRangesLike,
} from "../app/utils/video.ts";
import { useVideoSource } from "../app/composables/chat/useVideoSource.ts";
import { useVideoPlayback } from "../app/composables/chat/useVideoPlayback.ts";
import { useVideoOverlay } from "../app/composables/chat/useVideoOverlay.ts";

function makeRanges(pairs: Array<[number, number]>): TimeRangesLike {
  return {
    length: pairs.length,
    start: (i: number) => pairs[i]![0],
    end: (i: number) => pairs[i]![1],
  };
}

describe("video utils", () => {
  it("computes buffered percentage segments and maxPercent", () => {
    const { ranges, maxPercent } = computeBufferedRanges(
      makeRanges([
        [0, 10],
        [20, 50],
      ]),
      100,
    );
    assert.deepEqual(ranges, [
      { startPct: 0, widthPct: 10 },
      { startPct: 20, widthPct: 30 },
    ]);
    assert.equal(maxPercent, 50);
  });

  it("returns empty ranges for invalid or zero duration", () => {
    assert.deepEqual(computeBufferedRanges(makeRanges([[0, 5]]), 0), {
      ranges: [],
      maxPercent: 0,
    });
    assert.deepEqual(computeBufferedRanges(null, 60), {
      ranges: [],
      maxPercent: 0,
    });
  });

  it("checks whether a timestamp is within buffered ranges", () => {
    const ranges = makeRanges([
      [0, 5],
      [12, 20],
    ]);
    assert.equal(isTimeInBufferedRanges(ranges, 3), true);
    assert.equal(isTimeInBufferedRanges(ranges, 8), false);
    assert.equal(isTimeInBufferedRanges(ranges, 15), true);
    assert.equal(isTimeInBufferedRanges(null, 0), false);
  });

  it("clamps tooltip percentage between bounds", () => {
    assert.equal(clampTooltipPercent(0), 5);
    assert.equal(clampTooltipPercent(99), 95);
    assert.equal(clampTooltipPercent(42), 42);
    assert.equal(clampTooltipPercent(Number.NaN), 5);
  });

  it("resolves finite duration immediately without probing", () => {
    const el = {
      duration: 24.5,
      currentTime: 0,
      paused: true,
    } as unknown as HTMLVideoElement;

    let resolved = 0;
    const probed = resolveWebMDuration(el, (d) => {
      resolved = d;
    });
    assert.equal(probed, false);
    assert.equal(resolved, 24.5);
  });

  it("probes 1e101 for Infinity WebM duration, restores time, and resumes playback", () => {
    const listeners = new Map<string, () => void>();
    let playCalled = false;

    const el = {
      duration: Infinity,
      currentTime: 3,
      paused: false,
      addEventListener: (event: string, fn: () => void) => {
        listeners.set(event, fn);
      },
      removeEventListener: (event: string) => {
        listeners.delete(event);
      },
      play: () => {
        playCalled = true;
        return Promise.resolve();
      },
    } as unknown as HTMLVideoElement;

    let resolved = 0;
    let finished = false;
    const probed = resolveWebMDuration(
      el,
      (d) => {
        resolved = d;
      },
      {
        restoreTime: true,
        onFinish: () => {
          finished = true;
        },
      },
    );

    assert.equal(probed, true);
    assert.equal(el.currentTime, 1e101);

    // Simulate browser resolving duration on timeupdate
    (el as any).duration = 18.2;
    listeners.get("timeupdate")?.();

    assert.equal(resolved, 18.2);
    assert.equal(el.currentTime, 3);
    assert.equal(playCalled, true);
    assert.equal(finished, true);
  });
});

describe("useVideoSource", () => {
  it("cancels stale getCachedBlob upgrades when src changes (sourceGeneration)", async () => {
    const originalCreate = URL.createObjectURL;
    const originalRevoke = URL.revokeObjectURL;
    let createdCount = 0;
    URL.createObjectURL = () => `blob:mock-${++createdCount}`;
    URL.revokeObjectURL = () => {};

    try {
      let resolveFirst!: (blob: Blob | null) => void;
      const src = ref("https://example.com/a.mp4");
      const video = ref<HTMLVideoElement | null>({
        play: () => Promise.resolve(),
        load: () => {},
      } as unknown as HTMLVideoElement);

      const { playbackSrc, cleanup } = useVideoSource({
        src: () => src.value,
        video,
        getCachedBlob: (url) => {
          if (url.endsWith("a.mp4")) {
            return new Promise<Blob | null>((r) => {
              resolveFirst = r;
            });
          }
          return Promise.resolve(null);
        },
        isMounted: ref(true),
        isPlaying: ref(false),
        isEnded: ref(false),
        isSeeking: ref(false),
        isWaiting: ref(false),
        failed: ref(false),
        onReset: () => {},
        setFullyBuffered: () => {},
        clearBuffered: () => {},
      });

      assert.equal(playbackSrc.value, "https://example.com/a.mp4");

      // Switch to b.mp4 before a.mp4's cache lookup resolves
      src.value = "https://example.com/b.mp4";
      await Promise.resolve();
      assert.equal(playbackSrc.value, "https://example.com/b.mp4");

      // Now resolve a.mp4's stale cache lookup — must NOT overwrite b.mp4
      resolveFirst(new Blob(["stale"]));
      await Promise.resolve();
      assert.equal(playbackSrc.value, "https://example.com/b.mp4");

      cleanup();
    } finally {
      URL.createObjectURL = originalCreate;
      URL.revokeObjectURL = originalRevoke;
    }
  });
});

describe("useVideoPlayback", () => {
  it("cycles playback rates and syncs video element", () => {
    const el = { playbackRate: 1, volume: 1, muted: false } as unknown as HTMLVideoElement;
    let interacted = 0;
    const { playbackRate, cycleSpeed } = useVideoPlayback({
      video: ref(el),
      frame: ref(null),
      duration: ref(60),
      isPlaying: ref(false),
      isEnded: ref(false),
      seek: () => {},
      resolveDuration: () => {},
      updateBuffered: () => {},
      setUserPaused: () => {},
      onUserInteraction: () => {
        interacted++;
      },
    });

    assert.equal(playbackRate.value, 1);
    cycleSpeed();
    assert.equal(playbackRate.value, 1.25);
    assert.equal(el.playbackRate, 1.25);
    cycleSpeed();
    cycleSpeed();
    cycleSpeed();
    assert.equal(playbackRate.value, 0.5);
    cycleSpeed();
    assert.equal(playbackRate.value, 1);
    assert.equal(interacted, 5);
  });

  it("clamps volume between 0 and 1 and updates mute state", () => {
    const el = { volume: 1, muted: false } as unknown as HTMLVideoElement;
    const { volume, isMuted, setVolume, toggleMute } = useVideoPlayback({
      video: ref(el),
      frame: ref(null),
      duration: ref(60),
      isPlaying: ref(false),
      isEnded: ref(false),
      seek: () => {},
      resolveDuration: () => {},
      updateBuffered: () => {},
      setUserPaused: () => {},
    });

    setVolume(1.5);
    assert.equal(volume.value, 1);
    assert.equal(isMuted.value, false);

    setVolume(-0.2);
    assert.equal(volume.value, 0);
    assert.equal(isMuted.value, true);
    assert.equal(el.muted, true);

    toggleMute();
    assert.equal(volume.value, 1);
    assert.equal(isMuted.value, false);
    assert.equal(el.muted, false);
  });

  it("ignores wheel volume adjustment in embedded mode unless fullscreen", () => {
    const el = { volume: 1, muted: false } as unknown as HTMLVideoElement;
    let prevented = false;
    const { volume, isFullscreen, onWheel } = useVideoPlayback({
      video: ref(el),
      frame: ref(null),
      duration: ref(60),
      isPlaying: ref(false),
      isEnded: ref(false),
      embedded: () => true,
      seek: () => {},
      resolveDuration: () => {},
      updateBuffered: () => {},
      setUserPaused: () => {},
    });

    onWheel({ deltaY: 100, preventDefault: () => { prevented = true; } } as unknown as WheelEvent);
    assert.equal(prevented, false);
    assert.equal(volume.value, 1);

    isFullscreen.value = true;
    onWheel({ deltaY: 100, preventDefault: () => { prevented = true; } } as unknown as WheelEvent);
    assert.equal(prevented, true);
    assert.equal(volume.value, 0.95);
  });

  it("steps playback rate through PLAYBACK_RATE_OPTIONS", () => {
    const el = { playbackRate: 1, volume: 1, muted: false } as unknown as HTMLVideoElement;
    const { playbackRate, stepPlaybackRate, setPlaybackRate } = useVideoPlayback({
      video: ref(el),
      frame: ref(null),
      duration: ref(60),
      isPlaying: ref(false),
      isEnded: ref(false),
      seek: () => {},
      resolveDuration: () => {},
      updateBuffered: () => {},
      setUserPaused: () => {},
    });

    assert.equal(playbackRate.value, 1);
    stepPlaybackRate(1);
    assert.equal(playbackRate.value, 1.25);
    stepPlaybackRate(-1);
    assert.equal(playbackRate.value, 1);
    setPlaybackRate(0.75);
    assert.equal(playbackRate.value, 0.75);
    assert.equal(el.playbackRate, 0.75);
  });
});

describe("useVideoOverlay", () => {
  it("auto-hides controls after delay while playing and resets on mouse move", async () => {
    const isPlaying = ref(true);
    const { showControls, resetControlsTimeout, cleanup } = useVideoOverlay({
      isPlaying,
      isEnded: ref(false),
      isWaiting: ref(false),
      failed: ref(false),
      scrubbing: ref(false),
      onSkip: () => {},
      onTogglePlay: () => {},
      onToggleFullscreen: () => {},
      controlsHideDelayMs: 25,
    });

    resetControlsTimeout();
    assert.equal(showControls.value, true);
    await new Promise((r) => setTimeout(r, 45));
    assert.equal(showControls.value, false);
    cleanup();
  });

  it("shows and clears skip feedback state after duration", async () => {
    const { feedbackState, showFeedback, cleanup } = useVideoOverlay({
      isPlaying: ref(false),
      isEnded: ref(false),
      isWaiting: ref(false),
      failed: ref(false),
      scrubbing: ref(false),
      onSkip: () => {},
      onTogglePlay: () => {},
      onToggleFullscreen: () => {},
      feedbackDurationMs: 25,
    });

    showFeedback("skip-forward");
    assert.equal(feedbackState.value?.type, "skip-forward");
    await new Promise((r) => setTimeout(r, 45));
    assert.equal(feedbackState.value, null);
    cleanup();
  });
});

describe("computeSeekPosition", () => {
  it("computes clamped percent and time from pointer clientX", () => {
    assert.deepEqual(computeSeekPosition(150, { left: 100, width: 200 }, 100), {
      percent: 25,
      time: 25,
    });
    assert.deepEqual(computeSeekPosition(50, { left: 100, width: 200 }, 100), {
      percent: 0,
      time: 0,
    });
    assert.deepEqual(computeSeekPosition(400, { left: 100, width: 200 }, 100), {
      percent: 100,
      time: 100,
    });
    assert.equal(computeSeekPosition(150, { left: 100, width: 0 }, 100), null);
    assert.equal(computeSeekPosition(150, { left: 100, width: 200 }, 0), null);
  });
});
