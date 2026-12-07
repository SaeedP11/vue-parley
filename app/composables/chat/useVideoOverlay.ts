import { computed, ref, watch, type Ref } from "vue";

export type FeedbackType = "skip-forward" | "skip-back";

export interface UseVideoOverlayOptions {
  isPlaying: Ref<boolean>;
  isEnded: Ref<boolean>;
  isWaiting: Ref<boolean>;
  failed: Ref<boolean>;
  scrubbing: Ref<boolean>;
  onSkip: (delta: number) => void;
  onTogglePlay: () => void;
  onToggleFullscreen: () => void;
  controlsHideDelayMs?: number;
  feedbackDurationMs?: number;
}

/**
 * Manages video player overlay UI state: auto-hiding controls bar,
 * center loading/skip-feedback state, volume slider visibility,
 * remaining-time toggle, and single/double-click zone detection.
 */
export function useVideoOverlay(options: UseVideoOverlayOptions) {
  const hideDelay = options.controlsHideDelayMs ?? 2800;
  const feedbackDuration = options.feedbackDurationMs ?? 650;

  const showControls = ref(true);
  const showRemainingTime = ref(false);
  const showVolumeSlider = ref(false);
  const feedbackState = ref<{ type: FeedbackType; id: number } | null>(null);

  let hideControlsTimer: ReturnType<typeof setTimeout> | null = null;
  let feedbackTimer: ReturnType<typeof setTimeout> | null = null;
  let lastClickTime = 0;
  let clickTimer: ReturnType<typeof setTimeout> | null = null;

  const showLoading = computed(() => {
    if (options.failed.value || options.isEnded.value) return false;
    if (options.scrubbing.value) return false;
    if (!options.isPlaying.value && !options.isWaiting.value) return false;
    return options.isWaiting.value;
  });

  const clearHideTimer = () => {
    if (hideControlsTimer) {
      clearTimeout(hideControlsTimer);
      hideControlsTimer = null;
    }
  };

  const resetControlsTimeout = () => {
    showControls.value = true;
    clearHideTimer();
    if (options.isPlaying.value && !options.scrubbing.value && !showVolumeSlider.value) {
      hideControlsTimer = setTimeout(() => {
        showControls.value = false;
      }, hideDelay);
    }
  };

  const onMouseMove = () => {
    resetControlsTimeout();
  };

  const onMouseLeave = () => {
    if (options.isPlaying.value && !options.scrubbing.value && !showVolumeSlider.value) {
      clearHideTimer();
      showControls.value = false;
    }
  };

  const onVolumeFocusOut = (e: FocusEvent) => {
    const container = e.currentTarget as HTMLElement | null;
    if (!container?.contains(e.relatedTarget as Node | null)) {
      showVolumeSlider.value = false;
    }
  };

  const showFeedback = (type: FeedbackType) => {
    if (feedbackTimer) clearTimeout(feedbackTimer);
    feedbackState.value = { type, id: Date.now() };
    feedbackTimer = setTimeout(() => {
      feedbackState.value = null;
      feedbackTimer = null;
    }, feedbackDuration);
  };

  const onVideoClick = (e: MouseEvent) => {
    const now = Date.now();
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const clickX = e.clientX - rect.left;
    const width = rect.width;
    const isLeft = clickX < width * 0.35;
    const isRight = clickX > width * 0.65;

    if (now - lastClickTime < 280) {
      if (clickTimer) clearTimeout(clickTimer);
      lastClickTime = 0;
      if (isLeft) {
        options.onSkip(-5);
      } else if (isRight) {
        options.onSkip(5);
      } else {
        options.onToggleFullscreen();
      }
    } else {
      lastClickTime = now;
      clickTimer = setTimeout(() => {
        if (options.isPlaying.value && !showControls.value) {
          resetControlsTimeout();
          return;
        }
        options.onTogglePlay();
        resetControlsTimeout();
      }, 220);
    }
  };

  watch(options.isPlaying, (playing) => {
    if (!playing) {
      clearHideTimer();
      showControls.value = true;
    } else {
      resetControlsTimeout();
    }
  });

  watch(options.scrubbing, (isScrubbing) => {
    if (isScrubbing) {
      clearHideTimer();
      showControls.value = true;
    } else {
      resetControlsTimeout();
    }
  });

  const cleanup = () => {
    clearHideTimer();
    if (clickTimer) {
      clearTimeout(clickTimer);
      clickTimer = null;
    }
    if (feedbackTimer) {
      clearTimeout(feedbackTimer);
      feedbackTimer = null;
    }
  };

  return {
    showControls,
    showRemainingTime,
    showVolumeSlider,
    feedbackState,
    showLoading,
    resetControlsTimeout,
    onMouseMove,
    onMouseLeave,
    onVolumeFocusOut,
    showFeedback,
    onVideoClick,
    cleanup,
  };
}
