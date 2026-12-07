<script setup lang="ts">
import { ref } from "vue";
import Slider from "primevue/slider";
import IconButton from "~/components/general/IconButton.vue";
import ViewerVideoSeekbar from "./ViewerVideoSeekbar.vue";
import useLocalI18n from "~/composables/useLocalI18n";
import { useVideoPlayerContext } from "~/composables/chat/useVideoPlayer";
import { PLAYBACK_RATE_OPTIONS } from "~/composables/chat/useVideoPlayback";
import { formatDuration } from "~/utils/media";
import { mediaViewer } from "@i18n/locales";

const { t } = useLocalI18n(mediaViewer);
const showSpeedMenu = ref(false);
const {
  showControls,
  isPlaying,
  isMuted,
  volume,
  isFullscreen,
  supportsPiP,
  hasCaptions,
  captionsEnabled,
  playbackRate,
  current,
  displayedDuration,
  showRemainingTime,
  showVolumeSlider,
  togglePlay,
  skip,
  setPlaybackRate,
  toggleMute,
  setVolume,
  onVolumeFocusOut,
  toggleCaptions,
  togglePiP,
  toggleFullscreen,
} = useVideoPlayerContext();

const onSpeedSelect = (rate: number) => {
  setPlaybackRate(rate);
  showSpeedMenu.value = false;
};

const onSpeedFocusOut = (e: FocusEvent) => {
  const container = e.currentTarget as HTMLElement | null;
  if (!container?.contains(e.relatedTarget as Node | null)) {
    showSpeedMenu.value = false;
  }
};
</script>

<template>
  <div
    dir="ltr"
    class="absolute inset-x-0 bottom-0 z-20 flex flex-col justify-end bg-linear-to-t from-black/90 via-black/50 to-transparent px-3 pt-12 pb-[max(0.75rem,env(safe-area-inset-bottom))] text-white transition-opacity duration-300 md:px-5"
    :class="showControls ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'"
    @mouseenter="showControls = true"
  >
    <ViewerVideoSeekbar />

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
        <!-- Captions Toggle -->
        <IconButton
          v-if="hasCaptions"
          icon="PhClosedCaptioning"
          :weight="captionsEnabled ? 'fill' : 'regular'"
          :label="t('actions.captions')"
          :title="`${t('actions.captions')} (C)`"
          :aria-pressed="captionsEnabled"
          class="size-9! sm:size-10! hover:bg-white/15! focus-visible:outline-2! focus-visible:outline-white!"
          :class="captionsEnabled ? 'text-white!' : 'text-white/70! hover:text-white!'"
          @click="toggleCaptions"
        />

        <!-- Playback Speed Menu -->
        <div class="relative" @focusout="onSpeedFocusOut">
          <button
            type="button"
            class="flex h-9 min-w-10 items-center justify-center rounded-lg px-2 text-label-sm font-semibold tabular-nums text-white/85 transition hover:bg-white/15 hover:text-white cursor-pointer focus-visible:outline-2 focus-visible:outline-white"
            :title="t('actions.speed')"
            :aria-label="`${t('actions.speed')}: ${playbackRate}x`"
            :aria-expanded="showSpeedMenu"
            @click="showSpeedMenu = !showSpeedMenu"
          >
            {{ playbackRate }}x
          </button>
          <div
            v-if="showSpeedMenu"
            class="absolute bottom-full end-0 mb-2 flex min-w-20 flex-col rounded-xl bg-black/90 p-1 text-white shadow-2xl ring-1 ring-white/15 backdrop-blur-md"
            role="menu"
          >
            <button
              v-for="rate in PLAYBACK_RATE_OPTIONS"
              :key="rate"
              type="button"
              role="menuitemradio"
              :aria-checked="playbackRate === rate"
              class="flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium tabular-nums transition cursor-pointer hover:bg-white/15"
              :class="playbackRate === rate ? 'bg-white/20 text-white font-semibold' : 'text-white/80'"
              @click="onSpeedSelect(rate)"
            >
              <span>{{ rate }}x</span>
            </button>
          </div>
        </div>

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
              @update:model-value="setVolume(Array.isArray($event) ? $event[0]! : $event)"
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
