import { nextTick, ref, watch, type Ref } from "vue";

export interface UseVideoSourceOptions {
  src: () => string;
  autoplay?: () => boolean;
  seekableFallback?: () => boolean;
  video: Ref<HTMLVideoElement | null>;
  getCachedBlob: (url: string) => Promise<Blob | null | undefined>;
  isMounted: Ref<boolean>;
  isPlaying: Ref<boolean>;
  isEnded: Ref<boolean>;
  isSeeking: Ref<boolean>;
  isWaiting: Ref<boolean>;
  failed: Ref<boolean>;
  onReset: () => void;
  setFullyBuffered: () => void;
  clearBuffered: () => void;
}

/**
 * Manages video playback source resolution, optimistic synchronous autoplay,
 * async IndexedDB blob upgrades, non-Range server blob fallback, and object URL cleanup.
 */
export function useVideoSource(options: UseVideoSourceOptions) {
  const playbackSrc = ref(options.src());
  let objectUrl: string | null = null;
  let probeController: AbortController | null = null;
  let sourceGeneration = 0;
  let userPaused = false;

  const releaseObjectUrl = () => {
    probeController?.abort();
    probeController = null;
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
      objectUrl = null;
    }
  };

  const setUserPaused = (paused: boolean) => {
    userPaused = paused;
  };

  const attemptAutoplay = (force = false) => {
    if (!options.isMounted.value || !playbackSrc.value) return;
    if (!force && options.autoplay && !options.autoplay()) return;
    options.video.value?.play().catch(() => {
      options.isWaiting.value = false;
    });
  };

  const setupSource = async (url: string) => {
    const gen = ++sourceGeneration;
    releaseObjectUrl();
    userPaused = false;
    options.isPlaying.value = false;
    options.isEnded.value = false;
    options.isSeeking.value = false;
    options.isWaiting.value = false;
    options.failed.value = false;
    options.onReset();

    if (!url) {
      playbackSrc.value = "";
      options.clearBuffered();
      return;
    }

    // Set src synchronously so onMounted can call play() within the user gesture
    playbackSrc.value = url;

    if (url.startsWith("blob:") || url.startsWith("data:")) {
      options.setFullyBuffered();
      await nextTick();
      if (gen === sourceGeneration) attemptAutoplay();
      return;
    }

    try {
      const cached = await options.getCachedBlob(url);
      if (gen !== sourceGeneration) return;
      if (cached) {
        const shouldResume =
          options.isPlaying.value || (!userPaused && !options.isEnded.value);
        objectUrl = URL.createObjectURL(cached);
        playbackSrc.value = objectUrl;
        options.setFullyBuffered();
        await nextTick();
        if (gen === sourceGeneration && shouldResume) attemptAutoplay();
        return;
      }
    } catch {
      if (gen !== sourceGeneration) return;
    }

    // Fallback for file servers that ignore `Range: bytes=0-` and respond with 200 (locking browser seeking).
    if (options.seekableFallback?.() && typeof fetch === "function") {
      const own = new AbortController();
      probeController = own;
      try {
        const response = await fetch(url, { headers: { Range: "bytes=0-" }, signal: own.signal });
        if (gen !== sourceGeneration || probeController !== own) return;
        if (!response.ok || response.status === 206) {
          own.abort();
          return;
        }
        const blob = await response.blob();
        if (gen !== sourceGeneration || probeController !== own) return;

        const el = options.video.value;
        const at = el?.currentTime ?? 0;
        const wasPlaying = !!el && !el.paused && !el.ended;
        objectUrl = URL.createObjectURL(blob);
        playbackSrc.value = objectUrl;
        options.setFullyBuffered();
        await nextTick();
        if (gen === sourceGeneration && el) {
          el.addEventListener(
            "loadedmetadata",
            () => {
              if (gen !== sourceGeneration) return;
              if (at > 0) el.currentTime = at;
              if (wasPlaying) el.play().catch(() => {});
            },
            { once: true },
          );
        }
      } catch {
        // Leave streaming source playing if probe/download fails or aborts
      }
    }
  };

  const retryPlayback = async () => {
    await setupSource(options.src());
    await nextTick();
    options.video.value?.load();
    attemptAutoplay(true);
  };

  const cleanup = () => {
    sourceGeneration++;
    releaseObjectUrl();
  };

  watch(options.src, setupSource, { immediate: true });

  return {
    playbackSrc,
    setUserPaused,
    attemptAutoplay,
    setupSource,
    retryPlayback,
    cleanup,
  };
}
