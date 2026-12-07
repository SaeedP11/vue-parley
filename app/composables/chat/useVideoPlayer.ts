import {
  computed,
  inject,
  onBeforeUnmount,
  onMounted,
  provide,
  ref,
  watch,
  type InjectionKey,
  type Ref,
} from "vue";
import { useEventListener } from "@vueuse/core";
import { useMediaStore } from "~/stores/mediaStore";
import { formatDuration } from "~/utils/media";
import { useVideoOverlay } from "~/composables/chat/useVideoOverlay";
import { useVideoPlayback } from "~/composables/chat/useVideoPlayback";
import { useVideoSeek } from "~/composables/chat/useVideoSeek";
import { useVideoShortcuts } from "~/composables/chat/useVideoShortcuts";
import { useVideoSource } from "~/composables/chat/useVideoSource";

export interface ProvideVideoPlayerOptions {
  src: () => string;
  hasMultipleItems: () => boolean;
  autoplay?: () => boolean;
  embedded?: () => boolean;
  seekableFallback?: () => boolean;
  persistPreferences?: () => boolean;
  initialMuted?: () => boolean | undefined;
  onRateChange?: (rate: number) => void;
  frame: Ref<HTMLElement | null>;
  video: Ref<HTMLVideoElement | null>;
}

/**
 * Creates and provides the shared VideoPlayerContext for ViewerVideo and its
 * presentational subcomponents (ViewerVideoError, ViewerVideoOverlay,
 * ViewerVideoControls, ViewerVideoSeekbar).
 */
export function provideVideoPlayer(options: ProvideVideoPlayerOptions) {
  const mediaStore = useMediaStore();

  const sliderContainer = ref<HTMLElement | null>(null);
  const isMounted = ref(false);
  const isPlaying = ref(false);
  const isEnded = ref(false);
  const isWaiting = ref(false);
  const failed = ref(false);
  const playbackSrc = ref(options.src());

  const seekState = useVideoSeek({
    video: options.video,
    playbackSrc,
    sliderContainer,
    isWaiting,
  });

  const source = useVideoSource({
    src: options.src,
    autoplay: options.autoplay,
    seekableFallback: options.seekableFallback,
    video: options.video,
    getCachedBlob: (url) => mediaStore.getCachedBlob(url),
    isMounted,
    isPlaying,
    isEnded,
    isSeeking: seekState.isSeeking,
    isWaiting,
    failed,
    onReset: seekState.resetSeekState,
    setFullyBuffered: seekState.setFullyBuffered,
    clearBuffered: seekState.clearBuffered,
  });

  watch(
    source.playbackSrc,
    (val) => {
      playbackSrc.value = val;
    },
    { immediate: true },
  );

  // Lazy bridges break the mutual callback reference between playback & overlay
  let overlay!: ReturnType<typeof useVideoOverlay>;

  const playback = useVideoPlayback({
    video: options.video,
    frame: options.frame,
    duration: seekState.duration,
    isPlaying,
    isEnded,
    embedded: options.embedded,
    persistPreferences: options.persistPreferences,
    initialMuted: options.initialMuted,
    seek: seekState.seek,
    resolveDuration: seekState.resolveDuration,
    updateBuffered: seekState.updateBuffered,
    setUserPaused: source.setUserPaused,
    onSkipFeedback: (dir) => overlay.showFeedback(dir),
    onUserInteraction: () => overlay.resetControlsTimeout(),
    onEndedShowControls: () => {
      overlay.showControls.value = true;
    },
    onRateChange: options.onRateChange,
  });

  overlay = useVideoOverlay({
    isPlaying,
    isEnded,
    isWaiting,
    failed,
    scrubbing: seekState.scrubbing,
    onSkip: playback.skip,
    onTogglePlay: playback.togglePlay,
    onToggleFullscreen: playback.toggleFullscreen,
  });

  useVideoShortcuts({
    target: options.embedded?.() ? options.frame : undefined,
    hasMultipleItems: options.hasMultipleItems,
    isFullscreen: playback.isFullscreen,
    volume: playback.volume,
    duration: seekState.duration,
    seek: seekState.seek,
    togglePlay: playback.togglePlay,
    skip: playback.skip,
    setVolume: playback.setVolume,
    toggleMute: playback.toggleMute,
    toggleFullscreen: playback.toggleFullscreen,
    togglePiP: playback.togglePiP,
    toggleCaptions: playback.toggleCaptions,
    stepPlaybackRate: playback.stepPlaybackRate,
    resetControlsTimeout: overlay.resetControlsTimeout,
  });

  useEventListener(document, "fullscreenchange", () => {
    playback.syncFullscreen();
    seekState.invalidateSliderRect();
  });
  useEventListener(window, "resize", seekState.invalidateSliderRect);

  const displayedDuration = computed(() => {
    if (overlay.showRemainingTime.value) {
      const remaining = Math.max(0, (seekState.duration.value || 0) - seekState.current.value);
      return `-${formatDuration(remaining)}`;
    }
    return formatDuration(seekState.duration.value);
  });

  onMounted(() => {
    isMounted.value = true;
    playback.initPiPSupport();
    source.attemptAutoplay();
  });

  onBeforeUnmount(() => {
    isMounted.value = false;
    source.cleanup();
    overlay.cleanup();
    if (document.fullscreenElement === options.frame.value) {
      document.exitFullscreen().catch(() => {});
    }
  });

  const context = {
    sliderContainer,
    playbackSrc,
    isPlaying,
    isEnded,
    isWaiting,
    failed,
    displayedDuration,
    retryPlayback: source.retryPlayback,
    ...seekState,
    ...playback,
    ...overlay,
  };

  provide(videoPlayerKey, context);
  return context;
}

export type VideoPlayerContext = ReturnType<typeof provideVideoPlayer>;

export const videoPlayerKey: InjectionKey<VideoPlayerContext> = Symbol("vue-parley:video-player");

/**
 * Injects the VideoPlayerContext provided by ViewerVideo.
 */
export function useVideoPlayerContext(): VideoPlayerContext {
  const ctx = inject(videoPlayerKey);
  if (!ctx) {
    throw new Error("useVideoPlayerContext() must be used inside a <ViewerVideo> component");
  }
  return ctx;
}
