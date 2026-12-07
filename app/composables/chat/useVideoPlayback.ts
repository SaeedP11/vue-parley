import { computed, ref, type Ref } from "vue";

export const PLAYBACK_RATES = [1, 1.25, 1.5, 2, 0.5] as const;

export interface UseVideoPlaybackOptions {
  video: Ref<HTMLVideoElement | null>;
  frame: Ref<HTMLElement | null>;
  duration: Ref<number>;
  isPlaying: Ref<boolean>;
  isEnded: Ref<boolean>;
  seek: (value: number) => void;
  resolveDuration: () => void;
  updateBuffered: (force?: boolean) => void;
  setUserPaused: (paused: boolean) => void;
  onSkipFeedback?: (direction: "skip-forward" | "skip-back") => void;
  onUserInteraction?: () => void;
  onEndedShowControls?: () => void;
}

/**
 * Manages video transport actions (play, pause, replay, skip, speed),
 * volume/mute state, Picture-in-Picture, and fullscreen toggling.
 */
export function useVideoPlayback(options: UseVideoPlaybackOptions) {
  const isMuted = ref(false);
  const volume = ref(1);
  const isFullscreen = ref(false);
  const supportsPiP = ref(false);
  const currentRateIndex = ref(0);
  const playbackRate = computed(() => PLAYBACK_RATES[currentRateIndex.value] ?? 1);

  const cycleSpeed = () => {
    currentRateIndex.value = (currentRateIndex.value + 1) % PLAYBACK_RATES.length;
    if (options.video.value) {
      options.video.value.playbackRate = playbackRate.value;
    }
    options.onUserInteraction?.();
  };

  const setVolume = (val: number) => {
    const clamped = Math.max(0, Math.min(1, val));
    volume.value = clamped;
    if (options.video.value) {
      options.video.value.volume = clamped;
      options.video.value.muted = clamped === 0;
    }
    isMuted.value = clamped === 0;
  };

  const toggleMute = () => {
    const el = options.video.value;
    if (!el) return;
    if (el.muted || volume.value === 0) {
      el.muted = false;
      if (volume.value === 0) setVolume(1);
      else isMuted.value = false;
    } else {
      el.muted = true;
      isMuted.value = true;
    }
    options.onUserInteraction?.();
  };

  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    const step = e.deltaY < 0 ? 0.05 : -0.05;
    setVolume(volume.value + step);
    options.onUserInteraction?.();
  };

  const togglePlay = () => {
    const el = options.video.value;
    if (!el) return;
    if (options.isEnded.value) {
      el.currentTime = 0;
      options.isEnded.value = false;
      el.play().catch(() => {});
      return;
    }
    if (el.paused || el.ended) {
      options.setUserPaused(false);
      el.play().catch(() => {});
    } else {
      options.setUserPaused(true);
      el.pause();
    }
  };

  const replay = () => {
    const el = options.video.value;
    if (!el) return;
    el.currentTime = 0;
    options.isEnded.value = false;
    el.play().catch(() => {});
    options.onUserInteraction?.();
  };

  const skip = (delta: number) => {
    const el = options.video.value;
    if (!el) return;
    const target = Math.max(0, Math.min(options.duration.value || 0, el.currentTime + delta));
    options.seek(target);
    options.onSkipFeedback?.(delta > 0 ? "skip-forward" : "skip-back");
    options.onUserInteraction?.();
  };

  const toggleFullscreen = () => {
    if (typeof document === "undefined") return;
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else options.frame.value?.requestFullscreen?.().catch(() => {});
  };

  const togglePiP = async () => {
    if (typeof document === "undefined") return;
    const el = options.video.value;
    if (!el) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else {
        await el.requestPictureInPicture();
      }
    } catch {
      // Best-effort PiP
    }
  };

  const onMetadata = () => {
    options.resolveDuration();
    options.updateBuffered(true);
    if (options.video.value) {
      options.video.value.playbackRate = playbackRate.value;
    }
  };

  const onEnded = () => {
    options.isPlaying.value = false;
    options.isEnded.value = true;
    options.onEndedShowControls?.();
    if (options.video.value && (!options.duration.value || !Number.isFinite(options.duration.value))) {
      options.duration.value = options.video.value.currentTime;
    }
  };

  const syncFullscreen = () => {
    if (typeof document === "undefined") return;
    isFullscreen.value =
      !!document.fullscreenElement && document.fullscreenElement === options.frame.value;
  };

  const initPiPSupport = () => {
    supportsPiP.value =
      typeof document !== "undefined" &&
      "pictureInPictureEnabled" in document &&
      !!document.pictureInPictureEnabled;
  };

  return {
    isMuted,
    volume,
    isFullscreen,
    supportsPiP,
    playbackRate,
    cycleSpeed,
    setVolume,
    toggleMute,
    onWheel,
    togglePlay,
    replay,
    skip,
    toggleFullscreen,
    togglePiP,
    onMetadata,
    onEnded,
    syncFullscreen,
    initPiPSupport,
  };
}
