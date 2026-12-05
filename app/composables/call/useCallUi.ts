import { nextTick, onMounted, onUnmounted, ref, watch, type Ref } from "vue";
import type { RemoteStream } from "./session";

export interface CallUiOptions {
  localStream: Ref<MediaStream | null>;
  screenStream: Ref<MediaStream | null>;
  remoteVideos: Ref<Record<string, RemoteStream>>;
  remoteScreens: Ref<Record<string, RemoteStream>>;
  remoteWhiteboards?: Ref<Record<string, RemoteStream>>;
  /** Re-attach streams when this changes: minimizing swaps the <video> elements. */
  isMinimized: () => boolean;
  /** Re-attach streams when this changes: tiles moving between grid, stage and strip remount. */
  layoutKey?: () => string;
}

const CONTROLS_HIDE_AFTER_MS = 3000;

/** The call screen's view state, and keeping each <video> element showing the right stream. */
export function useCallUi(opts: CallUiOptions) {
  const { localStream, screenStream, remoteVideos, remoteScreens } = opts;

  // Template refs, bound by Call.vue.
  const localVideo = ref<HTMLVideoElement | null>(null);
  const localScreen = ref<HTMLVideoElement | null>(null);
  const remoteRefs = ref<Record<string, HTMLVideoElement | null>>({});
  const remoteScreenRefs = ref<Record<string, HTMLVideoElement | undefined>>({});
  const remoteWhiteboardRefs = ref<Record<string, HTMLVideoElement | undefined>>({});
  const remoteParents = ref<Record<string, HTMLElement>>({});

  // --- Controls fade out after a few seconds without input ---
  const showControls = ref(true);
  let controlsTimeout: ReturnType<typeof setTimeout> | undefined;
  function resetControlsTimeout() {
    showControls.value = true;
    clearTimeout(controlsTimeout);
    controlsTimeout = setTimeout(
      () => (showControls.value = false),
      CONTROLS_HIDE_AFTER_MS,
    );
  }
  const inputEvents = ["mousemove", "click", "keydown"] as const;
  onMounted(() => {
    resetControlsTimeout();
    inputEvents.forEach((e) => document.addEventListener(e, resetControlsTimeout));
  });
  onUnmounted(() => {
    inputEvents.forEach((e) => document.removeEventListener(e, resetControlsTimeout));
    clearTimeout(controlsTimeout);
    // The call goes on; only this view lets go of its elements.
    detachAll();
  });

  // --- Fullscreen: the whole call, or a single tile ---
  const isFullscreen = ref(false);
  // Browsers without the Fullscreen API on elements (iPhone Safari) get no button for it.
  const canFullscreen = typeof document !== "undefined" && !!document.fullscreenEnabled;
  // Read back from the document, not assumed: a request can be refused, and Esc or the browser's
  // own controls leave fullscreen without going through the toggle.
  const syncFullscreen = () => (isFullscreen.value = !!document.fullscreenElement);
  function toggleFullscreen(target: HTMLElement = document.documentElement) {
    const change = document.fullscreenElement
      ? document.exitFullscreen()
      : target.requestFullscreen?.();
    void change?.then(syncFullscreen, syncFullscreen);
  }
  onMounted(() => document.addEventListener("fullscreenchange", syncFullscreen));
  onUnmounted(() => document.removeEventListener("fullscreenchange", syncFullscreen));
  const toggleRemote = (tileId: string, el?: HTMLElement) => {
    const container = el ?? remoteParents.value[tileId];
    if (container) toggleFullscreen(container);
  };

  // --- Pausing a single tile ---
  const videoPaused = ref<Record<string, boolean>>({});
  function toggleVideoPause(tileId: string, el: HTMLVideoElement | null | undefined) {
    if (!(el instanceof HTMLVideoElement)) return;
    if (videoPaused.value[tileId]) void el.play();
    else el.pause();
    videoPaused.value[tileId] = !videoPaused.value[tileId];
  }

  // --- Keep each <video> showing its stream ---
  /** The browser refused to play a remote participant with sound until the user taps something. */
  const soundBlocked = ref(false);

  async function play(el: HTMLVideoElement) {
    try {
      await el.play();
    } catch (err) {
      if ((err as DOMException)?.name !== "NotAllowedError" || el.muted) return;
      // Mobile browsers (and desktop ones without prior interaction) refuse unmuted playback
      // that doesn't follow a tap, which would leave the tile black. Show the video muted and
      // offer a button to turn the sound on.
      el.muted = true;
      soundBlocked.value = true;
      await el.play().catch((e) => console.error("[vue-chat] Remote video can't play:", e));
    }
  }

  /** Unmutes the remote participants; must run from a user gesture. */
  function enableSound() {
    soundBlocked.value = false;
    for (const el of Object.values(remoteRefs.value)) {
      if (!el) continue;
      el.muted = false;
      void play(el);
    }
  }

  const attach = (el: HTMLVideoElement | null | undefined, entry: RemoteStream, audioOnly = false) => {
    if (!el) return;
    const lkTrack = audioOnly ? entry.audioTrack : entry.videoTrack;
    if (lkTrack) {
      if (!lkTrack.attachedElements.includes(el)) lkTrack.attach(el);
    } else if (el.srcObject !== entry.stream) {
      el.srcObject = entry.stream;
    }
    void play(el);
  };

  /** Points every <video> at its stream: after a stream changes, or tiles moved and remounted. */
  async function reattach() {
    await nextTick();
    if (localStream.value && localVideo.value && localVideo.value.srcObject !== localStream.value)
      localVideo.value.srcObject = localStream.value;
    if (localScreen.value && localScreen.value.srcObject !== screenStream.value)
      localScreen.value.srcObject = screenStream.value;
    for (const [id, entry] of Object.entries(remoteVideos.value))
      attach(remoteRefs.value[id], entry, true);
    for (const [id, entry] of Object.entries(remoteScreens.value))
      attach(remoteScreenRefs.value[id], entry);
    if (opts.remoteWhiteboards?.value) {
      for (const [id, entry] of Object.entries(opts.remoteWhiteboards.value))
        attach(remoteWhiteboardRefs.value[id], entry);
    }
  }

  watch(
    [
      localStream,
      screenStream,
      () => ({ ...remoteVideos.value }),
      () => ({ ...remoteScreens.value }),
      () => ({ ...opts.remoteWhiteboards?.value }),
      opts.isMinimized,
      () => opts.layoutKey?.(),
    ],
    reattach,
    { immediate: true },
  );

  /** Detaches every <video>, so no element keeps a stopped stream alive. */
  function detachAll() {
    for (const entry of Object.values(remoteVideos.value)) entry.audioTrack?.detach();
    for (const entry of Object.values(remoteScreens.value)) entry.videoTrack?.detach();
    if (opts.remoteWhiteboards?.value) {
      for (const entry of Object.values(opts.remoteWhiteboards.value)) entry.videoTrack?.detach();
    }
    const all = [
      localVideo.value,
      localScreen.value,
      ...Object.values(remoteRefs.value),
      ...Object.values(remoteScreenRefs.value),
      ...Object.values(remoteWhiteboardRefs.value),
    ];
    for (const el of all) if (el) el.srcObject = null;
  }

  return {
    localVideo,
    localScreen,
    remoteRefs,
    remoteScreenRefs,
    remoteWhiteboardRefs,
    remoteParents,
    showControls,
    resetControlsTimeout,
    isFullscreen,
    canFullscreen,
    toggleFullscreen: () => toggleFullscreen(),
    toggleRemote,
    videoPaused,
    toggleVideoPause,
    soundBlocked,
    enableSound,
    detachAll,
    reattach,
  };
}
