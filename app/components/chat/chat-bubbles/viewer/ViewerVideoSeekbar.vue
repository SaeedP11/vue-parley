<script setup lang="ts">
import Slider from "primevue/slider";
import useLocalI18n from "~/composables/useLocalI18n";
import { useVideoPlayerContext } from "~/composables/chat/useVideoPlayer";
import { formatDuration } from "~/utils/media";
import { mediaViewer } from "@i18n/locales";

const { t } = useLocalI18n(mediaViewer);
const {
  sliderContainer,
  current,
  duration,
  scrubbing,
  bufferedRanges,
  hoverPercent,
  tooltipTime,
  clampedTooltipPercent,
  seek,
  onSlideEnd,
  onSliderMouseEnter,
  onSliderMouseMove,
  onSliderMouseLeave,
  onSliderPointerDown,
  onSliderPointerUp,
} = useVideoPlayerContext();
</script>

<template>
  <!-- Timeline Seek Bar with Buffered Range & Hover Tooltip -->
  <div
    :ref="(el) => { sliderContainer = el as HTMLElement | null; }"
    class="group/slider relative flex min-h-9 w-full items-center py-3 touch-none cursor-pointer"
    @pointerenter="onSliderMouseEnter"
    @pointerdown="onSliderPointerDown"
    @pointermove="onSliderMouseMove"
    @pointerup="onSliderPointerUp"
    @pointercancel="onSliderPointerUp"
    @pointerleave="onSliderMouseLeave"
  >
    <!-- Hover / Scrubbing Timestamp Tooltip -->
    <div
      v-if="tooltipTime !== null && duration > 0"
      class="pointer-events-none absolute bottom-full z-20 -translate-x-1/2 whitespace-nowrap rounded-md bg-black/85 px-2 py-0.5 text-xs font-medium text-white backdrop-blur-md ring-1 ring-white/15 shadow-md tabular-nums"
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
          class: `pointer-events-none! bg-transparent! transition-[height] duration-150 group-hover/slider:h-1.5! ${scrubbing ? 'h-1.5!' : 'h-1!'}`,
        },
        range: { class: 'bg-white! h-full! rounded-full!' },
        handle: {
          class:
            'pointer-events-none! opacity-0! bg-transparent! before:bg-transparent! shadow-none! focus-visible:opacity-100! focus-visible:bg-white! focus-visible:outline-2 focus-visible:outline-white',
        },
      }"
      :dt="{ track: { background: 'transparent' } }"
      @update:model-value="seek"
      @slidestart="scrubbing = true"
      @slideend="onSlideEnd"
    />
  </div>
</template>
