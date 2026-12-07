export interface BufferedRange {
  startPct: number;
  widthPct: number;
}

export type TimeRangesLike = Pick<TimeRanges, "length" | "start" | "end">;

/**
 * Converts HTML5 TimeRanges into percentage segments relative to total duration.
 */
export function computeBufferedRanges(
  buffered: TimeRangesLike | null | undefined,
  duration: number,
): { ranges: BufferedRange[]; maxPercent: number } {
  if (!buffered || buffered.length === 0 || !Number.isFinite(duration) || duration <= 0) {
    return { ranges: [], maxPercent: 0 };
  }

  const ranges: BufferedRange[] = [];
  let maxEnd = 0;

  for (let i = 0; i < buffered.length; i++) {
    const start = Math.max(0, buffered.start(i));
    const end = Math.min(duration, buffered.end(i));
    if (end > start) {
      ranges.push({
        startPct: (start / duration) * 100,
        widthPct: ((end - start) / duration) * 100,
      });
      if (end > maxEnd) maxEnd = end;
    }
  }

  return {
    ranges,
    maxPercent: Math.min(100, (maxEnd / duration) * 100),
  };
}

/**
 * Checks whether a given timestamp (in seconds) falls inside any buffered range.
 */
export function isTimeInBufferedRanges(
  buffered: TimeRangesLike | null | undefined,
  time: number,
): boolean {
  if (!buffered) return false;
  for (let i = 0; i < buffered.length; i++) {
    if (buffered.start(i) <= time && time <= buffered.end(i)) {
      return true;
    }
  }
  return false;
}

/**
 * Clamps a seekbar tooltip percentage so it never clips outside the player frame edges.
 */
export function clampTooltipPercent(percent: number, min = 5, max = 95): number {
  if (!Number.isFinite(percent)) return min;
  return Math.max(min, Math.min(max, percent));
}

/**
 * Resolves finite duration for MediaRecorder/WebM streams that report `Infinity`.
 * Returns `true` when an async `1e101` probe was initiated.
 */
export function resolveWebMDuration(
  el: HTMLVideoElement,
  onResolved: (duration: number) => void,
  options: { restoreTime?: boolean; onFinish?: () => void } = {},
): boolean {
  const { restoreTime = true, onFinish } = options;
  const d = el.duration;

  if (Number.isFinite(d) && d > 0) {
    onResolved(d);
    onFinish?.();
    return false;
  }

  if (d !== Infinity && Number.isFinite(d)) {
    onFinish?.();
    return false;
  }

  const initialTime = el.currentTime;
  const wasPaused = el.paused;

  const onTime = () => {
    el.removeEventListener("timeupdate", onTime);
    const resolved =
      Number.isFinite(el.duration) && el.duration > 0 ? el.duration : el.currentTime;
    if (Number.isFinite(resolved) && resolved > 0) {
      onResolved(resolved);
    }
    if (restoreTime) {
      el.currentTime = initialTime;
      if (!wasPaused) {
        el.play().catch(() => {});
      }
    } else {
      el.currentTime = 0;
    }
    onFinish?.();
  };

  el.addEventListener("timeupdate", onTime, { once: true });
  el.currentTime = 1e101;
  return true;
}

/**
 * Computes clamped seek percentage (0–100) and time (seconds) from a horizontal pointer coordinate.
 */
export function computeSeekPosition(
  clientX: number,
  rect: { left: number; width: number },
  duration: number,
): { percent: number; time: number } | null {
  if (!Number.isFinite(duration) || duration <= 0 || !Number.isFinite(rect.width) || rect.width <= 0) {
    return null;
  }
  const offsetX = Math.max(0, Math.min(clientX - rect.left, rect.width));
  const percent = (offsetX / rect.width) * 100;
  return { percent, time: (percent / 100) * duration };
}
