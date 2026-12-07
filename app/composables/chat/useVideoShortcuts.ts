import { useEventListener } from "@vueuse/core";
import type { Ref } from "vue";

export interface UseVideoShortcutsOptions {
  target?: Ref<HTMLElement | null>;
  hasMultipleItems: () => boolean;
  isFullscreen: Ref<boolean>;
  volume: Ref<number>;
  duration: Ref<number>;
  seek: (val: number) => void;
  togglePlay: () => void;
  skip: (delta: number) => void;
  setVolume: (val: number) => void;
  toggleMute: () => void;
  toggleFullscreen: () => void;
  togglePiP?: () => void;
  toggleCaptions?: () => void;
  stepPlaybackRate?: (delta: 1 | -1) => void;
  resetControlsTimeout: () => void;
}

/**
 * Registers keyboard shortcuts for the video player (Space/K, J/L, Arrows,
 * 0-9, Home/End, </>, M, F, P, C) while ignoring interactive form fields and PrimeVue Slider handles.
 */
export function useVideoShortcuts(options: UseVideoShortcutsOptions) {
  useEventListener(options.target ?? window, "keydown", (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
    const target = event.target as HTMLElement | null;
    if (target?.closest("input, textarea, [contenteditable='true'], [role='slider']")) {
      return;
    }

    const canSeekWithArrows = !options.hasMultipleItems() || options.isFullscreen.value;

    if (event.key >= "0" && event.key <= "9" && options.duration.value > 0) {
      event.preventDefault();
      const pct = Number(event.key) / 10;
      options.seek(options.duration.value * pct);
      options.resetControlsTimeout();
      return;
    }

    switch (event.key) {
      case "Home":
        if (options.duration.value > 0) {
          event.preventDefault();
          options.seek(0);
          options.resetControlsTimeout();
        }
        break;
      case "End":
        if (options.duration.value > 0) {
          event.preventDefault();
          options.seek(options.duration.value);
          options.resetControlsTimeout();
        }
        break;
      case "<":
        event.preventDefault();
        options.stepPlaybackRate?.(-1);
        break;
      case ">":
        event.preventDefault();
        options.stepPlaybackRate?.(1);
        break;
      case " ":
      case "k":
      case "K":
        event.preventDefault();
        options.togglePlay();
        options.resetControlsTimeout();
        break;
      case "j":
      case "J":
        event.preventDefault();
        options.skip(-5);
        break;
      case "l":
      case "L":
        event.preventDefault();
        options.skip(5);
        break;
      case "ArrowLeft":
        if (event.shiftKey || canSeekWithArrows) {
          event.preventDefault();
          options.skip(-5);
        }
        break;
      case "ArrowRight":
        if (event.shiftKey || canSeekWithArrows) {
          event.preventDefault();
          options.skip(5);
        }
        break;
      case "ArrowUp":
        event.preventDefault();
        options.setVolume(options.volume.value + 0.1);
        options.resetControlsTimeout();
        break;
      case "ArrowDown":
        event.preventDefault();
        options.setVolume(options.volume.value - 0.1);
        options.resetControlsTimeout();
        break;
      case "m":
      case "M":
        event.preventDefault();
        options.toggleMute();
        break;
      case "f":
      case "F":
        event.preventDefault();
        options.toggleFullscreen();
        break;
      case "p":
      case "P":
        event.preventDefault();
        options.togglePiP?.();
        break;
      case "c":
      case "C":
        event.preventDefault();
        options.toggleCaptions?.();
        break;
    }
  });
}
