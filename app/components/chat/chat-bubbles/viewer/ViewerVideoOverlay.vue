<script setup lang="ts">
import ProgressSpinner from "primevue/progressspinner";
import BIcon from "~/components/global/BIcon.vue";
import useLocalI18n from "~/composables/useLocalI18n";
import { useVideoPlayerContext } from "~/composables/chat/useVideoPlayer";
import { mediaViewer } from "@i18n/locales";

const { t } = useLocalI18n(mediaViewer);
const { isPlaying, isEnded, showLoading, feedbackState, togglePlay, replay } =
  useVideoPlayerContext();
</script>

<template>
  <!-- Buffering & Loading Overlay -->
  <Transition name="loading-fade">
    <div
      v-if="showLoading"
      class="pointer-events-none absolute top-1/2 left-1/2 -translate-1/2 z-30 flex flex-col items-center justify-center gap-y-2 rounded-2xl bg-black/55 p-4 text-white backdrop-blur-md ring-1 ring-white/15 shadow-2xl transition-all duration-200"
    >
      <ProgressSpinner stroke-width="3" class="size-10! [&_circle]:stroke-white!" />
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
