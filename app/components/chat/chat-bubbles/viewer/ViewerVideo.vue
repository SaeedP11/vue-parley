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
    autoplay?: boolean;
    embedded?: boolean;
  }>(),
  {
    hasMultipleItems: false,
    showThumbnails: false,
    autoplay: true,
    embedded: false,
  },
);

const emit = defineEmits<{
  swipe: [direction: "left" | "right"];
  download: [];
  play: [];
  pause: [];
  ended: [];
  error: [];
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
  autoplay: () => props.autoplay,
  embedded: () => props.embedded,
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
    :tabindex="embedded ? 0 : undefined"
    class="relative flex size-full flex-col items-center justify-center overflow-hidden select-none"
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
      />

      <ViewerVideoOverlay />
      <ViewerVideoControls />
    </template>
  </div>
</template>
