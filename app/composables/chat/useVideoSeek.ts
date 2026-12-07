import { computed, ref, type Ref } from "vue";
import {
  clampTooltipPercent,
  computeBufferedRanges,
  computeSeekPosition,
  isTimeInBufferedRanges,
  resolveWebMDuration,
  type BufferedRange,
} from "~/utils/video";

const THROTTLE_SEEK_MS = 100;

export interface UseVideoSeekOptions {
  video: Ref<HTMLVideoElement | null>;
  playbackSrc: Ref<string>;
  sliderContainer: Ref<HTMLElement | null>;
  isWaiting: Ref<boolean>;
}

/**
 * Manages video seekbar state, throttled decoder seeks, buffered range calculation,
 * hover/scrubbing timestamp tooltips, and WebM Infinity duration resolution.
 */
export function useVideoSeek(options: UseVideoSeekOptions) {
  const current = ref(0);
  const duration = ref(0);
  const isSeeking = ref(false);
  const scrubbing = ref(false);
  const bufferedRanges = ref<BufferedRange[]>([]);
  const bufferedPercent = ref(0);
  const hoverPercent = ref<number | null>(null);
  const hoverTime = ref<number | null>(null);

  let cachedSliderRect: DOMRect | null = null;
  let lastBufferedUpdate = 0;
  let lastSeekTimestamp = 0;
  let isResolvingDuration = false;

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
    return clampTooltipPercent(raw);
  });

  const setFullyBuffered = () => {
    if (bufferedPercent.value !== 100) {
      bufferedRanges.value = [{ startPct: 0, widthPct: 100 }];
      bufferedPercent.value = 100;
    }
  };

  const clearBuffered = () => {
    if (bufferedRanges.value.length > 0 || bufferedPercent.value !== 0) {
      bufferedRanges.value = [];
      bufferedPercent.value = 0;
    }
  };

  const updateBuffered = (force = false) => {
    const el = options.video.value;
    if (!el || !duration.value || duration.value <= 0) {
      clearBuffered();
      return;
    }
    if (
      options.playbackSrc.value.startsWith("blob:") ||
      options.playbackSrc.value.startsWith("data:")
    ) {
      setFullyBuffered();
      return;
    }

    const now = performance.now();
    if (!force && now - lastBufferedUpdate < 500) return;
    lastBufferedUpdate = now;

    const { ranges, maxPercent } = computeBufferedRanges(el.buffered, duration.value);
    if (ranges.length === 0) {
      clearBuffered();
      return;
    }
    bufferedRanges.value = ranges;
    bufferedPercent.value = maxPercent;
  };

  const applySeekTime = (time: number, isFast = false) => {
    const el = options.video.value;
    if (!el) return;
    if (!isTimeInBufferedRanges(el.buffered, time)) {
      options.isWaiting.value = true;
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
    current.value = time;

    if (!scrubbing.value) {
      applySeekTime(time, false);
      return;
    }

    const now = performance.now();
    if (now - lastSeekTimestamp >= THROTTLE_SEEK_MS) {
      lastSeekTimestamp = now;
      applySeekTime(time, true);
    }
  };

  const onSlideEnd = (event?: any) => {
    scrubbing.value = false;
    const rawValue =
      event && typeof event === "object" && "value" in event ? event.value : event;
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
    if (options.isWaiting.value) {
      options.isWaiting.value = false;
    }
    if (!scrubbing.value && !isSeeking.value && options.video.value) {
      current.value = options.video.value.currentTime;
      if (
        (!duration.value || !Number.isFinite(duration.value)) &&
        options.video.value.currentTime > 0
      ) {
        duration.value = Math.max(duration.value || 0, options.video.value.currentTime);
      }
    }
    updateBuffered(false);
  };

  const resolveDuration = () => {
    const el = options.video.value;
    if (!el || isResolvingDuration) return;
    if (duration.value > 0 && !Number.isFinite(el.duration)) return;

    isResolvingDuration = resolveWebMDuration(
      el,
      (resolved) => {
        duration.value = resolved;
      },
      {
        restoreTime: true,
        onFinish: () => {
          isResolvingDuration = false;
        },
      },
    );
  };

  const invalidateSliderRect = () => {
    cachedSliderRect = null;
  };

  const getSliderRect = (): DOMRect | null => {
    if (!options.sliderContainer.value) return null;
    if (!cachedSliderRect || cachedSliderRect.width <= 0) {
      cachedSliderRect = options.sliderContainer.value.getBoundingClientRect();
    }
    return cachedSliderRect.width > 0 ? cachedSliderRect : null;
  };

  const getPositionFromClientX = (clientX: number): { percent: number; time: number } | null => {
    const rect = getSliderRect();
    if (!rect) return null;
    return computeSeekPosition(clientX, rect, duration.value);
  };

  const onSliderMouseEnter = () => {
    if (options.sliderContainer.value) {
      cachedSliderRect = options.sliderContainer.value.getBoundingClientRect();
    }
  };

  const onSliderMouseMove = (e: MouseEvent | PointerEvent) => {
    const pos = getPositionFromClientX(e.clientX);
    if (!pos) {
      hoverTime.value = null;
      hoverPercent.value = null;
      return;
    }
    hoverPercent.value = pos.percent;
    hoverTime.value = pos.time;
    if (scrubbing.value) {
      seek(pos.time);
    }
  };

  const onSliderMouseLeave = () => {
    if (scrubbing.value) return;
    cachedSliderRect = null;
    hoverTime.value = null;
    hoverPercent.value = null;
  };

  const onSliderPointerDown = (e: PointerEvent) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if (!duration.value || duration.value <= 0) return;
    e.preventDefault();
    cachedSliderRect = options.sliderContainer.value?.getBoundingClientRect() ?? null;
    const pos = getPositionFromClientX(e.clientX);
    if (!pos) return;
    const target = e.currentTarget as HTMLElement | null;
    target?.setPointerCapture?.(e.pointerId);
    scrubbing.value = true;
    lastSeekTimestamp = 0;
    hoverPercent.value = pos.percent;
    hoverTime.value = pos.time;
    seek(pos.time);
  };

  const onSliderPointerUp = (e: PointerEvent) => {
    if (!scrubbing.value) return;
    const target = e.currentTarget as HTMLElement | null;
    if (target?.hasPointerCapture?.(e.pointerId)) {
      target.releasePointerCapture(e.pointerId);
    }
    const pos = e.type === "pointercancel" ? null : getPositionFromClientX(e.clientX);
    onSlideEnd(pos ? pos.time : current.value);
    if (e.type === "pointercancel") {
      cachedSliderRect = null;
      hoverTime.value = null;
      hoverPercent.value = null;
    }
  };

  const resetSeekState = () => {
    isResolvingDuration = false;
    cachedSliderRect = null;
    current.value = 0;
    duration.value = 0;
    hoverTime.value = null;
    hoverPercent.value = null;
  };

  return {
    current,
    duration,
    isSeeking,
    scrubbing,
    bufferedRanges,
    bufferedPercent,
    hoverPercent,
    tooltipTime,
    clampedTooltipPercent,
    seek,
    onSlideEnd,
    onTimeUpdate,
    updateBuffered,
    resolveDuration,
    invalidateSliderRect,
    onSliderMouseEnter,
    onSliderMouseMove,
    onSliderMouseLeave,
    onSliderPointerDown,
    onSliderPointerUp,
    resetSeekState,
    setFullyBuffered,
    clearBuffered,
  };
}
