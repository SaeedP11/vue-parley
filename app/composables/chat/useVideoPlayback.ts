import { ref, type Ref } from "vue";

export const PLAYBACK_RATES = [1, 1.25, 1.5, 2, 0.5] as const;
export const PLAYBACK_RATE_OPTIONS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2] as const;

const STORAGE_VOLUME_KEY = "vue-parley:video-volume";
const STORAGE_MUTED_KEY = "vue-parley:video-muted";
const STORAGE_RATE_KEY = "vue-parley:video-rate";

function readStorage(key: string): string | null {
  try {
    return typeof localStorage !== "undefined" ? localStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  try {
    if (typeof localStorage !== "undefined") localStorage.setItem(key, value);
  } catch {
    // Ignore storage quota / privacy-mode errors
  }
}

export interface UseVideoPlaybackOptions {
  video: Ref<HTMLVideoElement | null>;
  frame: Ref<HTMLElement | null>;
  duration: Ref<number>;
  isPlaying: Ref<boolean>;
  isEnded: Ref<boolean>;
  embedded?: () => boolean;
  persistPreferences?: () => boolean;
  initialMuted?: () => boolean | undefined;
  seek: (value: number) => void;
  resolveDuration: () => void;
  updateBuffered: (force?: boolean) => void;
  setUserPaused: (paused: boolean) => void;
  onSkipFeedback?: (direction: "skip-forward" | "skip-back") => void;
  onUserInteraction?: () => void;
  onEndedShowControls?: () => void;
  onRateChange?: (rate: number) => void;
}

/**
 * Manages video transport actions (play, pause, replay, skip, speed),
 * volume/mute state, captions, Picture-in-Picture, and fullscreen toggling.
 */
export function useVideoPlayback(options: UseVideoPlaybackOptions) {
  const shouldPersist = () => options.persistPreferences?.() ?? false;

  const savedVolume = shouldPersist() ? Number(readStorage(STORAGE_VOLUME_KEY)) : Number.NaN;
  const savedMuted = shouldPersist() ? readStorage(STORAGE_MUTED_KEY) : null;
  const savedRate = shouldPersist() ? Number(readStorage(STORAGE_RATE_KEY)) : Number.NaN;

  const initialVolume = Number.isFinite(savedVolume) && savedVolume >= 0 && savedVolume <= 1 ? savedVolume : 1;
  const initialMuted =
    options.initialMuted?.() ?? (savedMuted !== null ? savedMuted === "true" : false);
  const initialRate =
    Number.isFinite(savedRate) && savedRate > 0 ? savedRate : 1;

  const isMuted = ref(initialMuted);
  const volume = ref(initialVolume);
  const isFullscreen = ref(false);
  const supportsPiP = ref(false);
  const captionsEnabled = ref(false);
  const hasCaptions = ref(false);
  const playbackRate = ref(initialRate);
  const currentRateIndex = ref(
    Math.max(0, PLAYBACK_RATES.indexOf(initialRate as (typeof PLAYBACK_RATES)[number])),
  );

  const setPlaybackRate = (rate: number) => {
    const clamped = Math.max(0.25, Math.min(4, rate));
    playbackRate.value = clamped;
    const cycleIdx = PLAYBACK_RATES.indexOf(clamped as (typeof PLAYBACK_RATES)[number]);
    if (cycleIdx >= 0) currentRateIndex.value = cycleIdx;
    if (options.video.value) {
      options.video.value.playbackRate = clamped;
    }
    if (shouldPersist()) writeStorage(STORAGE_RATE_KEY, String(clamped));
    options.onRateChange?.(clamped);
    options.onUserInteraction?.();
  };

  const cycleSpeed = () => {
    currentRateIndex.value = (currentRateIndex.value + 1) % PLAYBACK_RATES.length;
    setPlaybackRate(PLAYBACK_RATES[currentRateIndex.value] ?? 1);
  };

  const stepPlaybackRate = (delta: 1 | -1) => {
    const idx = PLAYBACK_RATE_OPTIONS.findIndex((r) => r >= playbackRate.value);
    const currentIdx = idx === -1 ? PLAYBACK_RATE_OPTIONS.length - 1 : idx;
    const nextIdx = Math.max(0, Math.min(PLAYBACK_RATE_OPTIONS.length - 1, currentIdx + delta));
    setPlaybackRate(PLAYBACK_RATE_OPTIONS[nextIdx] ?? 1);
  };

  const setVolume = (val: number) => {
    const clamped = Math.max(0, Math.min(1, val));
    volume.value = clamped;
    if (options.video.value) {
      options.video.value.volume = clamped;
      options.video.value.muted = clamped === 0;
    }
    isMuted.value = clamped === 0;
    if (shouldPersist()) {
      writeStorage(STORAGE_VOLUME_KEY, String(clamped));
      writeStorage(STORAGE_MUTED_KEY, String(isMuted.value));
    }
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
    if (shouldPersist()) writeStorage(STORAGE_MUTED_KEY, String(isMuted.value));
    options.onUserInteraction?.();
  };

  const onWheel = (e: WheelEvent) => {
    if (options.embedded?.() && !isFullscreen.value) return;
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

  const syncCaptions = () => {
    const tracks = options.video.value?.textTracks;
    if (!tracks || tracks.length === 0) {
      hasCaptions.value = false;
      captionsEnabled.value = false;
      return;
    }
    hasCaptions.value = true;
    let anyShowing = false;
    for (let i = 0; i < tracks.length; i++) {
      if (tracks[i]!.mode === "showing") anyShowing = true;
    }
    captionsEnabled.value = anyShowing;
  };

  const toggleCaptions = () => {
    const tracks = options.video.value?.textTracks;
    if (!tracks || tracks.length === 0) return;
    const next = !captionsEnabled.value;
    for (let i = 0; i < tracks.length; i++) {
      tracks[i]!.mode = next && i === 0 ? "showing" : "hidden";
    }
    captionsEnabled.value = next;
    options.onUserInteraction?.();
  };

  const onMetadata = () => {
    options.resolveDuration();
    options.updateBuffered(true);
    const el = options.video.value;
    if (el) {
      el.playbackRate = playbackRate.value;
      el.volume = volume.value;
      el.muted = isMuted.value;
    }
    syncCaptions();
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
    captionsEnabled,
    hasCaptions,
    playbackRate,
    setPlaybackRate,
    stepPlaybackRate,
    cycleSpeed,
    setVolume,
    toggleMute,
    toggleCaptions,
    syncCaptions,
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
