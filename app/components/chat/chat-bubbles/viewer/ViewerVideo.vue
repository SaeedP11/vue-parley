<script setup lang="ts">
/**
 * Cinema-grade video player orchestrator for MediaViewer.
 *
 * Uses a Divide-and-Conquer architecture via `provideVideoPlayer()`:
 * - Logic composables: useVideoSource, useVideoSeek, useVideoPlayback,
 *   useVideoOverlay, useVideoShortcuts
 * - Presentational islands: ViewerVideoError, ViewerVideoOverlay,
 *   ViewerVideoControls -> ViewerVideoSeekbar
 */
import { useTemplateRef, watch } from "vue";
import { useSwipe } from "@vueuse/core";
import ViewerVideoControls from "./ViewerVideoControls.vue";
import ViewerVideoError from "./ViewerVideoError.vue";
import ViewerVideoOverlay from "./ViewerVideoOverlay.vue";
import { provideVideoPlayer } from "~/composables/chat/useVideoPlayer";

export interface VideoTrack {
  src: string;
  srclang: string;
  label: string;
  default?: boolean;
}

const props = withDefaults(
  defineProps<{
    src: string;
    poster?: string;
    startTime?: number;
    startPercent?: number;
    muted?: boolean;
    loop?: boolean;
    tracks?: VideoTrack[];
    hasMultipleItems?: boolean;
    showThumbnails?: boolean;
    autoplay?: boolean;
    embedded?: boolean;
    persistPreferences?: boolean;
    seekableFallback?: boolean;
  }>(),
  {
    poster: undefined,
    startTime: undefined,
    startPercent: undefined,
    muted: undefined,
    loop: false,
    tracks: undefined,
    hasMultipleItems: false,
    showThumbnails: false,
    autoplay: true,
    embedded: false,
    persistPreferences: true,
    seekableFallback: true,
  },
);

const emit = defineEmits<{
  swipe: [direction: "left" | "right"];
  download: [];
  play: [];
  pause: [];
  ended: [];
  error: [];
  timeupdate: [payload: { currentTime: number; duration: number }];
  loadedmetadata: [duration: number];
  ratechange: [rate: number];
}>();

const frame = useTemplateRef<HTMLElement>("frame");
const video = useTemplateRef<HTMLVideoElement>("video");

let startTimeApplied = false;
watch(
  () => props.src,
  () => {
    startTimeApplied = false;
  },
);

const {
  playbackSrc,
  duration,
  isPlaying,
  isEnded,
  isSeeking,
  isWaiting,
  failed,
  isMuted,
  volume,
  isFullscreen,
  showControls,
  onTimeUpdate: handleTimeUpdate,
  updateBuffered,
  onMetadata: handleMetadata,
  onEnded,
  onVideoClick,
  onMouseMove,
  onMouseLeave,
  onWheel,
} = provideVideoPlayer({
  src: () => props.src,
  hasMultipleItems: () => props.hasMultipleItems,
  autoplay: () => props.autoplay,
  embedded: () => props.embedded,
  seekableFallback: () => props.seekableFallback,
  persistPreferences: () => props.persistPreferences,
  initialMuted: () => props.muted,
  onRateChange: (rate) => emit("ratechange", rate),
  frame,
  video,
});

const onMetadata = () => {
  handleMetadata();
  const el = video.value;
  if (!el) return;
  if (!startTimeApplied && Number.isFinite(el.duration) && el.duration > 0) {
    if (props.startTime && props.startTime > 0 && props.startTime < el.duration) {
      el.currentTime = props.startTime;
      startTimeApplied = true;
    } else if (props.startPercent && props.startPercent > 0 && props.startPercent < 98) {
      el.currentTime = (props.startPercent / 100) * el.duration;
      startTimeApplied = true;
    }
  }
  emit("loadedmetadata", duration.value || el.duration || 0);
};

const onTimeUpdate = () => {
  handleTimeUpdate();
  const el = video.value;
  if (el) {
    emit("timeupdate", {
      currentTime: el.currentTime,
      duration: duration.value || el.duration || 0,
    });
  }
};

const onPointerDown = () => {
  if (props.embedded) {
    frame.value?.focus({ preventScroll: true });
  }
};

useSwipe(video, {
  onSwipeEnd: (_, direction) => {
    if (!props.embedded && (direction === "left" || direction === "right")) {
      emit("swipe", direction);
    }
  },
});
</script>

<template>
  <div
    ref="frame"
    :tabindex="embedded ? 0 : undefined"
    class="vue-chat relative flex size-full flex-col items-center justify-center overflow-hidden select-none"
    :class="[
      embedded
        ? 'bg-black outline-none'
        : [
            'max-w-dvw md:max-w-[calc(100dvw-9rem)]',
            showThumbnails ? 'max-h-[calc(100dvh-10rem)]' : 'max-h-[calc(100dvh-4.5rem)]',
          ],
      isFullscreen && 'max-h-none! max-w-none! bg-black',
      !showControls && isPlaying && 'cursor-none',
    ]"
    data-testid="viewer-video"
    :data-playing="String(isPlaying)"
    @pointerdown="onPointerDown"
    @mousemove="onMouseMove"
    @mouseleave="onMouseLeave"
    @wheel="onWheel"
  >
    <ViewerVideoError v-if="failed" @download="emit('download')" />

    <template v-else>
      <video
        ref="video"
        :src="playbackSrc"
        :poster="poster"
        :loop="loop"
        :muted="isMuted"
        playsinline
        preload="auto"
        class="size-full touch-pan-y object-contain cursor-pointer"
        @click="onVideoClick"
        @play="isPlaying = true; isEnded = false; emit('play')"
        @playing="isWaiting = false; isSeeking = false; isPlaying = true; isEnded = false"
        @pause="isPlaying = false; isWaiting = false; emit('pause')"
        @ended="onEnded(); emit('ended')"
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
        @error="failed = true; isWaiting = false; emit('error')"
      >
        <track
          v-for="track in tracks"
          :key="`${track.srclang}-${track.src}`"
          kind="subtitles"
          :src="track.src"
          :srclang="track.srclang"
          :label="track.label"
          :default="track.default"
        />
      </video>

      <ViewerVideoOverlay />
      <ViewerVideoControls />
    </template>
  </div>
</template>
