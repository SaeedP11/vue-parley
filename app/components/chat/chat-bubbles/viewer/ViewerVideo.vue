<script setup lang="ts">
/**
 * A cinema-grade video player for the media viewer with PrimeVue & custom controls:
 * - Smart auto-hiding controls overlay with bottom gradient
 * - Full-width seek slider with buffered progress indicator and hover preview tooltip
 * - Center play/pause/skip feedback ripples & end-of-video replay button
 * - Double-click / double-tap to seek (±5s)
 * - Playback speed cycling (1x, 1.25x, 1.5x, 2x, 0.5x)
 * - Volume control with hover slider and mouse wheel adjustment
 * - Picture-in-Picture (PiP) support
 * - Time remaining / elapsed toggle
 * - Comprehensive keyboard shortcuts (Space, J/K/L, Arrows, M, F)
 */
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  useTemplateRef,
  watch,
} from "vue";
import Button from "primevue/button";
import Slider from "primevue/slider";
import ProgressSpinner from "primevue/progressspinner";
import { useEventListener, useSwipe } from "@vueuse/core";
import IconButton from "~/components/general/IconButton.vue";
import BIcon from "~/components/global/BIcon.vue";
import useLocalI18n from "~/composables/useLocalI18n";
import { formatDuration } from "~/utils/media";
import { useMediaStore } from "~/stores/mediaStore";
import { mediaViewer } from "@i18n/locales";

const props = withDefaults(
  defineProps<{
    src: string;
    hasMultipleItems?: boolean;
    showThumbnails?: boolean;
  }>(),
  {
    hasMultipleItems: false,
    showThumbnails: false,
  },
);

const emit = defineEmits<{
  swipe: [direction: "left" | "right"];
  download: [];
}>();

const { t } = useLocalI18n(mediaViewer);
const mediaStore = useMediaStore();

const frame = useTemplateRef<HTMLElement>("frame");
const video = useTemplateRef<HTMLVideoElement>("video");
const sliderContainer = useTemplateRef<HTMLElement>("sliderContainer");

const playbackSrc = ref(props.src);
let objectUrl: string | null = null;
let sourceGeneration = 0;
let isMounted = false;
let userPaused = false;

interface BufferedRange {
  startPct: number;
  widthPct: number;
}
const bufferedRanges = ref<BufferedRange[]>([]);

const isSeeking = ref(false);
const isPlaying = ref(false);
const isEnded = ref(false);
const isMuted = ref(false);
const volume = ref(1);
const isFullscreen = ref(false);
const isWaiting = ref(false);
const failed = ref(false);
const current = ref(0);
const duration = ref(0);
const scrubbing = ref(false);
const bufferedPercent = ref(0);
const showRemainingTime = ref(false);
const supportsPiP = ref(false);
const showVolumeSlider = ref(false);

const isTimeBuffered = (time: number): boolean => {
  const el = video.value;
  if (!el) return false;
  const buf = el.buffered;
  for (let i = 0; i < buf.length; i++) {
    if (buf.start(i) <= time && time <= buf.end(i)) {
      return true;
    }
  }
  return false;
};

const showLoading = computed(() => {
  if (failed.value || isEnded.value) return false;
  if (scrubbing.value) return false;
  // Only show spinner when actually buffering/waiting, not on instantaneous buffered seeks
  if (!isPlaying.value && !isWaiting.value) return false;
  return isWaiting.value;
});

// Controls visibility & auto-hiding
const showControls = ref(true);
let hideControlsTimer: ReturnType<typeof setTimeout> | null = null;

const resetControlsTimeout = () => {
  showControls.value = true;
  if (hideControlsTimer) clearTimeout(hideControlsTimer);
  if (isPlaying.value && !scrubbing.value && !showVolumeSlider.value) {
    hideControlsTimer = setTimeout(() => {
      showControls.value = false;
    }, 2800);
  }
};

const onMouseMove = () => {
  resetControlsTimeout();
};

const onMouseLeave = () => {
  if (isPlaying.value && !scrubbing.value && !showVolumeSlider.value) {
    if (hideControlsTimer) clearTimeout(hideControlsTimer);
    showControls.value = false;
  }
};

watch(isPlaying, (playing) => {
  if (!playing) {
    if (hideControlsTimer) clearTimeout(hideControlsTimer);
    showControls.value = true;
  } else {
    resetControlsTimeout();
  }
});

watch(scrubbing, (isScrubbing) => {
  if (isScrubbing) {
    if (hideControlsTimer) clearTimeout(hideControlsTimer);
    showControls.value = true;
  } else {
    resetControlsTimeout();
  }
});

// Center feedback ripples (seek only — play/pause already animate the center play button)
type FeedbackType = "skip-forward" | "skip-back";
const feedbackState = ref<{ type: FeedbackType; id: number } | null>(null);
let feedbackTimer: ReturnType<typeof setTimeout> | null = null;

const showFeedback = (type: FeedbackType) => {
  if (feedbackTimer) clearTimeout(feedbackTimer);
  feedbackState.value = { type, id: Date.now() };
  feedbackTimer = setTimeout(() => {
    feedbackState.value = null;
  }, 650);
};

// Playback Speed
const playbackRates = [1, 1.25, 1.5, 2, 0.5];
const currentRateIndex = ref(0);
const playbackRate = computed(() => playbackRates[currentRateIndex.value] ?? 1);

const cycleSpeed = () => {
  currentRateIndex.value = (currentRateIndex.value + 1) % playbackRates.length;
  if (video.value) {
    video.value.playbackRate = playbackRate.value;
  }
  resetControlsTimeout();
};

// Hover preview tooltip on timeline with cached geometry to avoid layout thrashing
const hoverPercent = ref<number | null>(null);
const hoverTime = ref<number | null>(null);
let cachedSliderRect: DOMRect | null = null;

const onSliderMouseEnter = () => {
  if (sliderContainer.value) {
    cachedSliderRect = sliderContainer.value.getBoundingClientRect();
  }
};

const onSliderMouseMove = (e: MouseEvent) => {
  if (!sliderContainer.value || !duration.value || duration.value <= 0) {
    hoverTime.value = null;
    hoverPercent.value = null;
    return;
  }
  if (!cachedSliderRect) {
    cachedSliderRect = sliderContainer.value.getBoundingClientRect();
  }
  const rect = cachedSliderRect;
  const offsetX = Math.max(0, Math.min(e.clientX - rect.left, rect.width));
  const percent = (offsetX / rect.width) * 100;
  hoverPercent.value = percent;
  hoverTime.value = (percent / 100) * duration.value;
};

const onSliderMouseLeave = () => {
  cachedSliderRect = null;
  hoverTime.value = null;
  hoverPercent.value = null;
};

const tooltipTime = computed(() => {
  if (hoverTime.value !== null) return hoverTime.value;
  if (scrubbing.value) return current.value;
  return null;
});

const clampedTooltipPercent = computed(() => {
  const raw =
    hoverPercent.value !== null
      ? hoverPercent.value
      : duration.value > 0
        ? (current.value / duration.value) * 100
        : 0;
  return Math.max(5, Math.min(95, raw));
});

// Buffered range calculation with throttling
let lastBufferedUpdate = 0;

const updateBuffered = (force = false) => {
  const el = video.value;
  if (!el || !duration.value || duration.value <= 0) {
    if (bufferedRanges.value.length > 0) {
      bufferedRanges.value = [];
      bufferedPercent.value = 0;
    }
    return;
  }
  if (playbackSrc.value.startsWith("blob:") || playbackSrc.value.startsWith("data:")) {
    if (bufferedPercent.value !== 100) {
      bufferedRanges.value = [{ startPct: 0, widthPct: 100 }];
      bufferedPercent.value = 100;
    }
    return;
  }

  const now = performance.now();
  if (!force && now - lastBufferedUpdate < 500) {
    return;
  }
  lastBufferedUpdate = now;

  const buf = el.buffered;
  if (!buf || buf.length === 0) {
    if (bufferedRanges.value.length > 0) {
      bufferedRanges.value = [];
      bufferedPercent.value = 0;
    }
    return;
  }
  const d = duration.value;
  const ranges: BufferedRange[] = [];
  let maxEnd = 0;
  for (let i = 0; i < buf.length; i++) {
    const s = Math.max(0, buf.start(i));
    const e = Math.min(d, buf.end(i));
    if (e > s) {
      ranges.push({
        startPct: (s / d) * 100,
        widthPct: ((e - s) / d) * 100,
      });
      if (e > maxEnd) {
        maxEnd = e;
      }
    }
  }
  bufferedRanges.value = ranges;
  bufferedPercent.value = Math.min(100, (maxEnd / d) * 100);
};

// Volume & Wheel handling
const setVolume = (val: number) => {
  const clamped = Math.max(0, Math.min(1, val));
  volume.value = clamped;
  if (video.value) {
    video.value.volume = clamped;
    video.value.muted = clamped === 0;
  }
  isMuted.value = clamped === 0;
};

const toggleMute = () => {
  if (!video.value) return;
  if (video.value.muted || volume.value === 0) {
    video.value.muted = false;
    if (volume.value === 0) setVolume(1);
    else isMuted.value = false;
  } else {
    video.value.muted = true;
    isMuted.value = true;
  }
  resetControlsTimeout();
};

const onWheel = (e: WheelEvent) => {
  e.preventDefault();
  const step = e.deltaY < 0 ? 0.05 : -0.05;
  setVolume(volume.value + step);
  resetControlsTimeout();
};

const onVolumeFocusOut = (e: FocusEvent) => {
  const container = e.currentTarget as HTMLElement | null;
  if (!container?.contains(e.relatedTarget as Node | null)) {
    showVolumeSlider.value = false;
  }
};

const retryPlayback = async () => {
  await setupSource(props.src);
  await nextTick();
  video.value?.load();
  attemptAutoplay();
};

// Source setup and playback initialization
const releaseObjectUrl = () => {
  if (objectUrl) {
    URL.revokeObjectURL(objectUrl);
    objectUrl = null;
  }
};

let isResolvingDuration = false;

const attemptAutoplay = () => {
  if (!isMounted || !playbackSrc.value) return;
  video.value?.play().catch(() => {
    isWaiting.value = false;
  });
};

const setupSource = async (url: string) => {
  const gen = ++sourceGeneration;
  releaseObjectUrl();
  isResolvingDuration = false;
  userPaused = false;
  isPlaying.value = false;
  isEnded.value = false;
  isSeeking.value = false;
  isWaiting.value = false;
  failed.value = false;
  current.value = 0;
  duration.value = 0;
  hoverTime.value = null;
  hoverPercent.value = null;

  if (!url) {
    playbackSrc.value = "";
    bufferedRanges.value = [];
    bufferedPercent.value = 0;
    return;
  }

  // Set src synchronously so onMounted can call play() within the user gesture
  playbackSrc.value = url;

  // Local blobs are seekable in memory immediately.
  if (url.startsWith("blob:") || url.startsWith("data:")) {
    bufferedRanges.value = [{ startPct: 0, widthPct: 100 }];
    bufferedPercent.value = 100;
    await nextTick();
    if (gen === sourceGeneration) attemptAutoplay();
    return;
  }

  // Check if already present in media cache.
  try {
    const cached = await mediaStore.getCachedBlob(url);
    if (gen !== sourceGeneration) return;
    if (cached) {
      const shouldResume = isPlaying.value || (!userPaused && !isEnded.value);
      objectUrl = URL.createObjectURL(cached);
      playbackSrc.value = objectUrl;
      bufferedRanges.value = [{ startPct: 0, widthPct: 100 }];
      bufferedPercent.value = 100;
      await nextTick();
      if (gen === sourceGeneration && shouldResume) attemptAutoplay();
      return;
    }
  } catch {
    if (gen !== sourceGeneration) return;
    // Best-effort cache check
  }
};

watch(() => props.src, setupSource, { immediate: true });

const togglePlay = () => {
  const el = video.value;
  if (!el) return;
  if (isEnded.value) {
    el.currentTime = 0;
    isEnded.value = false;
    el.play().catch(() => {});
    return;
  }
  if (el.paused || el.ended) {
    userPaused = false;
    el.play().catch(() => {});
  } else {
    userPaused = true;
    el.pause();
  }
};

const replay = () => {
  const el = video.value;
  if (!el) return;
  el.currentTime = 0;
  isEnded.value = false;
  el.play().catch(() => {});
  resetControlsTimeout();
};

const skip = (delta: number) => {
  const el = video.value;
  if (!el) return;
  const target = Math.max(0, Math.min(duration.value || 0, el.currentTime + delta));
  seek(target);
  showFeedback(delta > 0 ? "skip-forward" : "skip-back");
  resetControlsTimeout();
};

const toggleFullscreen = () => {
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  else frame.value?.requestFullscreen?.().catch(() => {});
};

const togglePiP = async () => {
  const el = video.value;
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

let lastSeekTimestamp = 0;
const THROTTLE_SEEK_MS = 100;

const applySeekTime = (time: number, isFast = false) => {
  const el = video.value;
  if (!el) return;
  if (!isTimeBuffered(time)) {
    isWaiting.value = true;
  }
  isSeeking.value = true;
  if (isFast && "fastSeek" in el && typeof (el as any).fastSeek === "function") {
    try {
      (el as any).fastSeek(time);
      return;
    } catch {
      // fallback to currentTime
    }
  }
  el.currentTime = time;
};

const seek = (value: number | number[]) => {
  const time = Array.isArray(value) ? value[0]! : value;
  current.value = time; // Instant reactive feedback for smooth UI slider handle

  if (!scrubbing.value) {
    applySeekTime(time, false);
    return;
  }

  // Throttle decoder seek calls while user is dragging
  const now = performance.now();
  if (now - lastSeekTimestamp >= THROTTLE_SEEK_MS) {
    lastSeekTimestamp = now;
    applySeekTime(time, true);
  }
};

const onSlideEnd = (event?: any) => {
  scrubbing.value = false;
  const rawValue = event && typeof event === "object" && "value" in event ? event.value : event;
  const time =
    typeof rawValue === "number"
      ? rawValue
      : Array.isArray(rawValue)
        ? rawValue[0]!
        : current.value;
  current.value = time;
  applySeekTime(time, false);
};

const onTimeUpdate = () => {
  if (isWaiting.value) {
    isWaiting.value = false;
  }
  if (!scrubbing.value && !isSeeking.value && video.value) {
    current.value = video.value.currentTime;
    if ((!duration.value || !Number.isFinite(duration.value)) && video.value.currentTime > 0) {
      duration.value = Math.max(duration.value || 0, video.value.currentTime);
    }
  }
  updateBuffered(false);
};

const resolveWebMDuration = () => {
  const el = video.value;
  if (!el || isResolvingDuration) return;
  const d = el.duration;
  if (Number.isFinite(d) && d > 0) {
    duration.value = d;
    return;
  }
  if ((d === Infinity || !Number.isFinite(d)) && (!duration.value || duration.value <= 0)) {
    isResolvingDuration = true;
    const initialTime = el.currentTime;
    const wasPaused = el.paused;
    const onTime = () => {
      el.removeEventListener("timeupdate", onTime);
      const resolved =
        Number.isFinite(el.duration) && el.duration > 0
          ? el.duration
          : el.currentTime;
      if (Number.isFinite(resolved) && resolved > 0) {
        duration.value = resolved;
      }
      el.currentTime = initialTime;
      if (!wasPaused) {
        el.play().catch(() => {});
      }
      isResolvingDuration = false;
    };
    el.addEventListener("timeupdate", onTime, { once: true });
    el.currentTime = 1e101;
  }
};

const onMetadata = () => {
  resolveWebMDuration();
  updateBuffered(true);
  if (video.value) {
    video.value.playbackRate = playbackRate.value;
  }
};

const onEnded = () => {
  isPlaying.value = false;
  isEnded.value = true;
  showControls.value = true;
  if (video.value && (!duration.value || !Number.isFinite(duration.value))) {
    duration.value = video.value.currentTime;
  }
};

// Double-click / single-click detection
let lastClickTime = 0;
let clickTimer: ReturnType<typeof setTimeout> | null = null;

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
      skip(-5);
    } else if (isRight) {
      skip(5);
    } else {
      toggleFullscreen();
    }
  } else {
    lastClickTime = now;
    clickTimer = setTimeout(() => {
      // If video is playing and controls are currently hidden, first click reveals controls without pausing
      if (isPlaying.value && !showControls.value) {
        resetControlsTimeout();
        return;
      }
      togglePlay();
      resetControlsTimeout();
    }, 220);
  }
};

useEventListener(document, "fullscreenchange", () => {
  isFullscreen.value = !!document.fullscreenElement && document.fullscreenElement === frame.value;
});

// Keyboard shortcuts: Space/K (play/pause), J/L or Shift+Arrows (seek ±5s), Up/Down (volume ±10%), M (mute), F (fullscreen)
// In fullscreen mode or single-item viewer, plain ArrowLeft/ArrowRight also seek ±5s.
useEventListener(window, "keydown", (event: KeyboardEvent) => {
  if (event.defaultPrevented) return;
  const target = event.target as HTMLElement | null;
  if (target?.closest("input, textarea, [contenteditable='true'], [role='slider']")) return;

  const isFullscreenMode = isFullscreen.value;
  const canSeekWithArrows = !props.hasMultipleItems || isFullscreenMode;

  switch (event.key) {
    case " ":
    case "k":
    case "K":
      event.preventDefault();
      togglePlay();
      resetControlsTimeout();
      break;
    case "j":
    case "J":
      event.preventDefault();
      skip(-5);
      break;
    case "l":
    case "L":
      event.preventDefault();
      skip(5);
      break;
    case "ArrowLeft":
      if (event.shiftKey || canSeekWithArrows) {
        event.preventDefault();
        skip(-5);
      }
      break;
    case "ArrowRight":
      if (event.shiftKey || canSeekWithArrows) {
        event.preventDefault();
        skip(5);
      }
      break;
    case "ArrowUp":
      event.preventDefault();
      setVolume(volume.value + 0.1);
      resetControlsTimeout();
      break;
    case "ArrowDown":
      event.preventDefault();
      setVolume(volume.value - 0.1);
      resetControlsTimeout();
      break;
    case "m":
    case "M":
      event.preventDefault();
      toggleMute();
      break;
    case "f":
    case "F":
      event.preventDefault();
      toggleFullscreen();
      break;
  }
});

useSwipe(video, {
  onSwipeEnd: (_, direction) => {
    if (direction === "left" || direction === "right") emit("swipe", direction);
  },
});

const displayedDuration = computed(() => {
  if (showRemainingTime.value) {
    const remaining = Math.max(0, (duration.value || 0) - current.value);
    return `-${formatDuration(remaining)}`;
  }
  return formatDuration(duration.value);
});

onMounted(() => {
  isMounted = true;
  supportsPiP.value =
    typeof document !== "undefined" &&
    "pictureInPictureEnabled" in document &&
    !!document.pictureInPictureEnabled;
  attemptAutoplay();
});

onBeforeUnmount(() => {
  isMounted = false;
  sourceGeneration++;
  if (clickTimer) clearTimeout(clickTimer);
  if (feedbackTimer) clearTimeout(feedbackTimer);
  if (hideControlsTimer) clearTimeout(hideControlsTimer);
  releaseObjectUrl();
  if (document.fullscreenElement === frame.value) document.exitFullscreen().catch(() => {});
});
</script>

<template>
  <div
    ref="frame"
    class="relative flex size-full max-w-dvw flex-col items-center justify-center overflow-hidden select-none md:max-w-[calc(100dvw-9rem)]"
    :class="[
      showThumbnails ? 'max-h-[calc(100dvh-10rem)]' : 'max-h-[calc(100dvh-4.5rem)]',
      isFullscreen && 'max-h-none! max-w-none! bg-black',
      !showControls && isPlaying && 'cursor-none',
    ]"
    data-testid="viewer-video"
    :data-playing="String(isPlaying)"
    @mousemove="onMouseMove"
    @mouseleave="onMouseLeave"
    @wheel="onWheel"
  >
    <div
      v-if="failed"
      class="flex max-w-88 flex-col items-center gap-y-4 rounded-2xl bg-white/5 p-6 text-center text-white/90 backdrop-blur-md ring-1 ring-white/15 shadow-2xl"
    >
      <div class="flex size-12 items-center justify-center rounded-full bg-white/10 text-white">
        <BIcon icon="PhWarningCircle" class="size-7" />
      </div>
      <p class="text-body-md text-white/85">{{ t("cantPlay") }}</p>
      <div class="flex flex-wrap items-center justify-center gap-2 pt-1">
        <Button
          size="small"
          severity="secondary"
          rounded
          class="bg-white/15! border-white/20! text-white! hover:bg-white/25!"
          @click="retryPlayback"
        >
          <BIcon icon="PhArrowsClockwise" class="size-4 me-1.5" />
          <span>{{ t("actions.retry") }}</span>
        </Button>
        <Button
          size="small"
          severity="secondary"
          variant="text"
          rounded
          class="text-white/85! hover:bg-white/15! hover:text-white!"
          @click="emit('download')"
        >
          <BIcon icon="PhDownloadSimple" class="size-4 me-1.5" />
          <span>{{ t("actions.download") }}</span>
        </Button>
      </div>
    </div>

    <template v-else>
      <video
        ref="video"
        :src="playbackSrc"
        playsinline
        preload="auto"
        class="size-full touch-pan-y object-contain cursor-pointer"
        @click="onVideoClick"
        @play="isPlaying = true; isEnded = false"
        @playing="isWaiting = false; isSeeking = false; isPlaying = true; isEnded = false"
        @pause="isPlaying = false; isWaiting = false"
        @ended="onEnded"
        @loadstart="isWaiting = isPlaying"
        @loadeddata="isWaiting = false"
        @canplay="isWaiting = false; isSeeking = false"
        @canplaythrough="isWaiting = false; isSeeking = false"
        @seeking="isSeeking = true"
        @seeked="isSeeking = false; isWaiting = false"
        @waiting="isWaiting = true"
        @loadedmetadata="onMetadata"
        @durationchange="onMetadata"
        @timeupdate="onTimeUpdate"
        @progress="() => updateBuffered(true)"
        @volumechange="isMuted = !!video?.muted; volume = video?.volume ?? 1"
        @error="failed = true; isWaiting = false"
      />

      <!-- Buffering & Loading Overlay -->
      <Transition name="loading-fade">
        <div
          v-if="showLoading"
          class="pointer-events-none absolute top-1/2 left-1/2 -translate-1/2 z-30 flex flex-col items-center justify-center gap-y-2 rounded-2xl bg-black/55 p-4 text-white backdrop-blur-md ring-1 ring-white/15 shadow-2xl transition-all duration-200"
        >
          <ProgressSpinner
            stroke-width="3"
            class="size-10! [&_circle]:stroke-white!"
          />
        </div>
      </Transition>

      <!-- Center Play Button Overlay when Paused -->
      <Transition name="feedback-fade">
        <button
          v-if="!isPlaying && !showLoading && !isEnded && !feedbackState"
          type="button"
          class="absolute top-1/2 left-1/2 -translate-1/2 z-30 flex size-16 sm:size-18 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur-md ring-1 ring-white/20 shadow-2xl transition-all duration-200 hover:scale-105 hover:bg-black/75 active:scale-95 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          :aria-label="t('actions.play')"
          @click.stop="togglePlay"
        >
          <BIcon icon="PhPlay" weight="fill" class="size-8 translate-x-0.5" />
        </button>
      </Transition>

      <!-- Replay Button Overlay on Ended -->
      <button
        v-if="isEnded && !showLoading"
        type="button"
        class="absolute top-1/2 left-1/2 -translate-1/2 z-30 flex size-16 sm:size-18 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur-md ring-1 ring-white/20 shadow-2xl transition-all duration-200 hover:scale-105 hover:bg-black/75 active:scale-95 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        :aria-label="t('actions.replay')"
        @click.stop="replay"
      >
        <BIcon icon="PhArrowsClockwise" weight="bold" class="size-8" />
      </button>

      <!-- Center Action Feedback Ripple -->
      <Transition name="feedback-fade">
        <div
          v-if="feedbackState && !isEnded && !showLoading"
          class="pointer-events-none absolute top-1/2 left-1/2 -translate-1/2 z-30 flex items-center justify-center rounded-full bg-black/60 p-4 text-white backdrop-blur-md ring-1 ring-white/15 shadow-2xl"
        >
          <div
            v-if="feedbackState.type === 'skip-forward'"
            dir="ltr"
            class="flex items-center gap-1.5 px-2 text-label-md font-semibold tabular-nums"
          >
            <span>+5s</span>
            <BIcon icon="PhArrowRight" weight="bold" class="size-5" />
          </div>
          <div
            v-else-if="feedbackState.type === 'skip-back'"
            dir="ltr"
            class="flex items-center gap-1.5 px-2 text-label-md font-semibold tabular-nums"
          >
            <BIcon icon="PhArrowLeft" weight="bold" class="size-5" />
            <span>-5s</span>
          </div>
        </div>
      </Transition>

      <!-- Bottom Controls Overlay -->
      <div
        dir="ltr"
        class="absolute inset-x-0 bottom-0 z-20 flex flex-col justify-end bg-linear-to-t from-black/90 via-black/50 to-transparent px-3 pt-12 pb-[max(0.75rem,env(safe-area-inset-bottom))] text-white transition-opacity duration-300 md:px-5"
        :class="showControls ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'"
        @mouseenter="showControls = true"
      >
        <!-- Timeline Seek Bar with Buffered Range & Hover Tooltip -->
        <div
          ref="sliderContainer"
          class="group/slider relative flex min-h-9 w-full items-center py-3 cursor-pointer"
          @mouseenter="onSliderMouseEnter"
          @mousemove="onSliderMouseMove"
          @mouseleave="onSliderMouseLeave"
        >
          <!-- Hover / Scrubbing Timestamp Tooltip -->
          <div
            v-if="tooltipTime !== null && duration > 0"
            class="pointer-events-none absolute -top-7 -translate-x-1/2 rounded-md bg-black/85 px-2 py-0.5 text-xs font-medium text-white backdrop-blur-md ring-1 ring-white/15 shadow-md tabular-nums"
            :style="{ left: `${clampedTooltipPercent}%` }"
          >
            {{ formatDuration(tooltipTime) }}
          </div>

          <!-- Track Background, Hover Preview & Buffered Progress Bar -->
          <div
            class="pointer-events-none absolute inset-x-0 overflow-hidden rounded-full bg-white/25 transition-[height] duration-150 group-hover/slider:h-1.5"
            :class="scrubbing ? 'h-1.5' : 'h-1'"
          >
            <!-- Hover Ghost Preview -->
            <div
              v-if="hoverPercent !== null && duration > 0"
              class="absolute inset-y-0 left-0 bg-white/30"
              :style="{ width: `${hoverPercent}%` }"
            />
            <!-- HTML5 Video Buffered Ranges -->
            <div
              v-for="(range, idx) in bufferedRanges"
              :key="idx"
              class="absolute top-0 h-full bg-white/50"
              :style="{ left: `${range.startPct}%`, width: `${range.widthPct}%` }"
            />
          </div>

          <!-- Seek Slider -->
          <Slider
            :model-value="current"
            :min="0"
            :max="duration || 1"
            :step="0.1"
            :disabled="!duration"
            :aria-label="t('actions.seek')"
            class="relative z-10 w-full"
            :pt="{
              root: {
                class: `bg-transparent! transition-[height] duration-150 group-hover/slider:h-1.5! ${scrubbing ? 'h-1.5!' : 'h-1!'}`,
              },
              range: { class: 'bg-white! h-full!' },
              handle: {
                class:
                  'bg-white! before:bg-white! size-3.5! shadow-md transition-transform group-hover/slider:scale-125 focus-visible:outline-2 focus-visible:outline-white',
              },
            }"
            :dt="{ track: { background: 'transparent' } }"
            @update:model-value="seek"
            @slidestart="scrubbing = true"
            @slideend="onSlideEnd"
          />
        </div>

        <!-- Controls Row -->
        <div class="flex w-full items-center justify-between gap-x-2 pt-0.5">
          <!-- Left Controls: Play/Pause, Skip buttons, Time Display -->
          <div class="flex items-center gap-x-0.5 sm:gap-x-1.5">
            <IconButton
              :icon="isPlaying ? 'PhPause' : 'PhPlay'"
              :label="isPlaying ? t('actions.pause') : t('actions.play')"
              :title="`${isPlaying ? t('actions.pause') : t('actions.play')} (Space)`"
              weight="fill"
              class="size-9! sm:size-10! text-white! hover:bg-white/15! focus-visible:outline-2! focus-visible:outline-white!"
              data-testid="viewer-play"
              @click="togglePlay"
            />
            <IconButton
              icon="PhArrowUUpLeft"
              :label="t('actions.rewind')"
              :title="`${t('actions.rewind')} (J)`"
              class="hidden! sm:inline-flex! size-9! sm:size-10! text-white/85! hover:bg-white/15! hover:text-white! focus-visible:outline-2! focus-visible:outline-white!"
              @click="skip(-5)"
            />
            <IconButton
              icon="PhArrowUUpRight"
              :label="t('actions.forward')"
              :title="`${t('actions.forward')} (L)`"
              class="hidden! sm:inline-flex! size-9! sm:size-10! text-white/85! hover:bg-white/15! hover:text-white! focus-visible:outline-2! focus-visible:outline-white!"
              @click="skip(5)"
            />

            <!-- Time Display -->
            <div
              dir="ltr"
              class="flex items-center gap-x-1 ps-1 text-label-sm tabular-nums text-white/90"
            >
              <span>{{ formatDuration(current) }}</span>
              <span class="text-white/50">/</span>
              <button
                type="button"
                class="cursor-pointer rounded px-1 py-0.5 text-white/75 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-white"
                :title="t('actions.remainingTime')"
                :aria-label="t('actions.remainingTime')"
                :aria-pressed="showRemainingTime"
                @click="showRemainingTime = !showRemainingTime"
              >
                {{ displayedDuration }}
              </button>
            </div>
          </div>

          <!-- Right Controls: Speed, Volume, PiP, Fullscreen -->
          <div class="flex items-center gap-x-0.5 sm:gap-x-1.5">
            <!-- Playback Speed Badge -->
            <button
              type="button"
              class="flex h-9 min-w-10 items-center justify-center rounded-lg px-2 text-label-sm font-semibold tabular-nums text-white/85 transition hover:bg-white/15 hover:text-white cursor-pointer focus-visible:outline-2 focus-visible:outline-white"
              :title="t('actions.speed')"
              :aria-label="`${t('actions.speed')}: ${playbackRate}x`"
              @click="cycleSpeed"
            >
              {{ playbackRate }}x
            </button>

            <!-- Volume Control with Hover & Focus Slider -->
            <div
              class="relative flex items-center group/volume"
              @mouseenter="showVolumeSlider = true"
              @mouseleave="showVolumeSlider = false"
              @focusin="showVolumeSlider = true"
              @focusout="onVolumeFocusOut"
            >
              <IconButton
                :icon="isMuted || volume === 0 ? 'PhSpeakerSlash' : 'PhSpeakerHigh'"
                :label="isMuted ? t('actions.unmute') : t('actions.mute')"
                :title="`${isMuted ? t('actions.unmute') : t('actions.mute')} (M)`"
                class="size-9! sm:size-10! text-white! hover:bg-white/15! focus-visible:outline-2! focus-visible:outline-white!"
                @click="toggleMute"
              />
              <div
                class="hidden sm:flex items-center overflow-hidden transition-all duration-200"
                :class="
                  showVolumeSlider
                    ? 'w-20 px-1.5 opacity-100'
                    : 'w-0 px-0 opacity-0 pointer-events-none'
                "
              >
                <Slider
                  :model-value="isMuted ? 0 : volume"
                  :min="0"
                  :max="1"
                  :step="0.05"
                  :aria-label="t('actions.volume')"
                  class="w-full"
                  :pt="{
                    root: { class: 'bg-white/25! h-1! rounded-full!' },
                    range: { class: 'bg-white! h-full! rounded-full!' },
                    handle: { class: 'bg-white! before:bg-white! size-3! shadow-sm' },
                  }"
                  @update:model-value="(val) => setVolume(Array.isArray(val) ? val[0]! : val)"
                />
              </div>
            </div>

            <!-- Picture-in-Picture -->
            <IconButton
              v-if="supportsPiP"
              icon="PhMonitorArrowUp"
              :label="t('actions.pip')"
              :title="t('actions.pip')"
              class="hidden! size-9! sm:inline-flex! sm:size-10! text-white/85! hover:bg-white/15! hover:text-white! focus-visible:outline-2! focus-visible:outline-white!"
              @click="togglePiP"
            />

            <!-- Fullscreen -->
            <IconButton
              :icon="isFullscreen ? 'PhCornersIn' : 'PhFrameCorners'"
              :label="isFullscreen ? t('actions.exitFullscreen') : t('actions.fullscreen')"
              :title="`${isFullscreen ? t('actions.exitFullscreen') : t('actions.fullscreen')} (F)`"
              class="size-9! sm:size-10! text-white! hover:bg-white/15! focus-visible:outline-2! focus-visible:outline-white!"
              @click="toggleFullscreen"
            />
          </div>
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped>
.loading-fade-enter-active,
.loading-fade-leave-active {
  transition: opacity 0.2s ease, transform 0.2s ease;
}
.loading-fade-enter-from,
.loading-fade-leave-to {
  opacity: 0;
  transform: scale(0.85);
}
.loading-fade-enter-to,
.loading-fade-leave-from {
  opacity: 1;
  transform: scale(1);
}

.feedback-fade-enter-active,
.feedback-fade-leave-active {
  transition: opacity 0.25s ease, transform 0.25s ease;
}
.feedback-fade-enter-from,
.feedback-fade-leave-to {
  opacity: 0;
  transform: scale(0.75);
}
.feedback-fade-enter-to,
.feedback-fade-leave-from {
  opacity: 1;
  transform: scale(1);
}
</style>
