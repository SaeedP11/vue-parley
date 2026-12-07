import { useEventListener } from "@vueuse/core";
import type { Ref } from "vue";

export interface UseVideoShortcutsOptions {
  target?: Ref<HTMLElement | null>;
  hasMultipleItems: () => boolean;
  isFullscreen: Ref<boolean>;
  volume: Ref<number>;
  togglePlay: () => void;
  skip: (delta: number) => void;
  setVolume: (val: number) => void;
  toggleMute: () => void;
  toggleFullscreen: () => void;
  resetControlsTimeout: () => void;
}

/**
 * Registers global keyboard shortcuts for the video player (Space/K, J/L, Arrows, M, F)
 * while ignoring interactive form fields and PrimeVue Slider handles.
 */
export function useVideoShortcuts(options: UseVideoShortcutsOptions) {
  useEventListener(options.target ?? window, "keydown", (event: KeyboardEvent) => {
    if (event.defaultPrevented) return;
    const target = event.target as HTMLElement | null;
    if (target?.closest("input, textarea, [contenteditable='true'], [role='slider']")) {
      return;
    }

    const canSeekWithArrows = !options.hasMultipleItems() || options.isFullscreen.value;

    switch (event.key) {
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
    }
  });
}
