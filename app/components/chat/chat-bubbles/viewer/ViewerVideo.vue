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
import { useTemplateRef } from "vue";
import { useSwipe } from "@vueuse/core";
import ViewerVideoControls from "./ViewerVideoControls.vue";
import ViewerVideoError from "./ViewerVideoError.vue";
import ViewerVideoOverlay from "./ViewerVideoOverlay.vue";
import { provideVideoPlayer } from "~/composables/chat/useVideoPlayer";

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

const frame = useTemplateRef<HTMLElement>("frame");
const video = useTemplateRef<HTMLVideoElement>("video");

const {
  playbackSrc,
  isPlaying,
  isEnded,
  isSeeking,
  isWaiting,
  failed,
  isMuted,
  volume,
  isFullscreen,
  showControls,
  onTimeUpdate,
  updateBuffered,
  onMetadata,
  onEnded,
  onVideoClick,
  onMouseMove,
  onMouseLeave,
  onWheel,
} = provideVideoPlayer({
  src: () => props.src,
  hasMultipleItems: () => props.hasMultipleItems,
  frame,
  video,
});

useSwipe(video, {
  onSwipeEnd: (_, direction) => {
    if (direction === "left" || direction === "right") emit("swipe", direction);
  },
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
    <ViewerVideoError v-if="failed" @download="emit('download')" />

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

      <ViewerVideoOverlay />
      <ViewerVideoControls />
    </template>
  </div>
</template>
