<script setup lang="ts">
import { useCallStore } from "~/stores/callStore";
import { formatDuration } from "~/utils/format";
import useLocalI18n, { useDirection } from "~/composables/useLocalI18n";
import { chat } from "@i18n/locales";
import { computed, onBeforeUnmount, ref, watch } from "vue";
import { onClickOutside, onKeyStroke, useFullscreen } from "@vueuse/core";
import CallIcon from "./CallIcon.vue";
import CallStageVideo from "./CallStageVideo.vue";
import WhiteboardDialog from "~/components/whiteboard/WhiteboardDialog.vue";
import type { WhiteboardStreamQuality } from "~/components/whiteboard/types";
import { screenKey, whiteboardKey, useCallMain } from "~/composables/call/useCallMain";
import { useCallNotices } from "~/composables/call/useCallNotices";

/** A host's own button for one participant: it shows beside their name and in the control bar. */
export interface CallStageAction {
  label: string;
  /** Shown while the action is waiting for an answer. */
  busyLabel?: string;
  icon: "flashlightOn" | "flashlightOff";
  active?: boolean;
  busy?: boolean;
  disabled?: boolean;
  /** Runs when either action button is pressed. */
  command?: () => unknown;
  /** A line of status beside the name; `active` styles it as on. */
  note?: string;
}

/**
 * The call arranged for a phone, tablet or desktop: one participant large, the rest beside or
 * below, and the controls as a row of labelled buttons. It draws over `Call`'s own view, which
 * stays mounted beneath it for the sound and takes over again when the call is minimized.
 */
const props = defineProps<{
  title: string;
  subtitle?: string;
  /** Who is in the main view until someone is picked. */
  featuredId?: string;
  /** A line under the main participant's name. */
  featuredLabel?: string;
  /** A host button for the featured participant. */
  action?: CallStageAction | null;
  soundBlocked?: boolean;
  /** Runs before the call ends, e.g. to release something the host switched on. */
  beforeEnd?: () => unknown;
  whiteboardOpen?: boolean;
}>();
const emit = defineEmits<{
  action: [];
  enableSound: [];
  people: [];
  whiteboard: [];
  orientation: [value: "landscape" | "portrait"];
}>();

const orientation = ref<"landscape" | "portrait">();
const orientationNotice = ref<"landscape" | "portrait">();
let orientationTimer: ReturnType<typeof setTimeout> | undefined;
function onOrientation(value: "landscape" | "portrait") {
  const changed = orientation.value && orientation.value !== value;
  orientation.value = value;
  if (!changed) return;
  emit("orientation", value);
  orientationNotice.value = value;
  clearTimeout(orientationTimer);
  orientationTimer = setTimeout(() => (orientationNotice.value = undefined), 3000);
}
onBeforeUnmount(() => clearTimeout(orientationTimer));

const { t, n, locale } = useLocalI18n(chat);
const { dir } = useDirection();
const callStore = useCallStore();
const session = callStore.session!;
const { media } = session;

const participants = computed(() => session.participants.value);
const selfTile = computed(() => participants.value.find((person) => person.isSelf));

// --- Who is in the main view -------------------------------------------------------------------

// Whoever is in the main view stays there until someone else is picked.
const main = useCallMain(session, () => props.featuredId);
const presenters = main.presenters;
const whiteboardPresenters = main.whiteboardPresenters;
const activePresentations = main.activePresentations;
const screenOwner = main.screenOwner;
const whiteboardOwner = main.whiteboardOwner;
const isWhiteboard = computed(() => !!whiteboardOwner.value);
const presentationOwner = computed(() => whiteboardOwner.value ?? screenOwner.value);
const showScreen = computed(() => !!presentationOwner.value);
const mainTile = computed(() => presentationOwner.value ?? main.person.value ?? selfTile.value);
const counterpartId = computed(
  () =>
    participants.value.find((person) => person.id === props.featuredId)?.id ??
    participants.value.find((person) => !person.isSelf)?.id,
);
const mainStream = computed(() =>
  whiteboardOwner.value
    ? whiteboardOwner.value.whiteboard
    : screenOwner.value
      ? screenOwner.value.screen
      : streamOf(mainTile.value),
);
// A different video on the main card isn't a rotation.
watch([mainTile, () => showScreen.value], () => (orientation.value = undefined));

// Transform only the video, leaving the call controls stationary. Translation is in screen pixels.
const scale = ref(1);
const offset = ref({ x: 0, y: 0 });
const pointers = new Map<number, { x: number; y: number }>();
let pinch: { distance: number; scale: number; center: { x: number; y: number }; offset: { x: number; y: number } } | undefined;
const clampOffset = (x: number, y: number, nextScale = scale.value) => {
  const rect = mainCard.value?.getBoundingClientRect();
  const maxX = (rect?.width ?? 0) * (nextScale - 1) / 2;
  const maxY = (rect?.height ?? 0) * (nextScale - 1) / 2;
  offset.value = { x: Math.max(-maxX, Math.min(maxX, x)), y: Math.max(-maxY, Math.min(maxY, y)) };
};
const resetZoom = () => { scale.value = 1; offset.value = { x: 0, y: 0 }; };
const setScale = (value: number) => {
  scale.value = Math.max(1, Math.min(5, value));
  clampOffset(offset.value.x, offset.value.y);
};
const geometry = () => {
  const [a, b] = [...pointers.values()];
  if (!a || !b) return undefined;
  return { distance: Math.hypot(a.x - b.x, a.y - b.y), center: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
};
const pointerDown = (event: PointerEvent) => {
  if ((event.pointerType === "mouse" && event.button !== 0) || (event.target as HTMLElement).closest("button")) return;
  if (pointers.size >= 2) return;
  pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  const current = geometry();
  if (current) pinch = { ...current, scale: scale.value, offset: { ...offset.value } };
};
const pointerMove = (event: PointerEvent) => {
  const previous = pointers.get(event.pointerId);
  if (!previous) return;
  pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  const current = geometry();
  if (pinch && current && pinch.distance) {
    const next = Math.max(1, Math.min(5, pinch.scale * current.distance / pinch.distance));
    const rect = mainCard.value?.getBoundingClientRect();
    if (!rect) return;
    const origin = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    const ratio = next / pinch.scale;
    scale.value = next;
    clampOffset(current.center.x - origin.x - (pinch.center.x - origin.x - pinch.offset.x) * ratio,
      current.center.y - origin.y - (pinch.center.y - origin.y - pinch.offset.y) * ratio, next);
  } else if (pointers.size === 1 && scale.value > 1) {
    clampOffset(offset.value.x + event.clientX - previous.x, offset.value.y + event.clientY - previous.y);
  }
};
const pointerUp = (event: PointerEvent) => {
  pointers.delete(event.pointerId);
  pinch = undefined;
};

// --- Screen share & Whiteboard: each shared media is its own tile; all active streams stay listed ---
const screenTiles = computed(() =>
  presenters.value.filter((person) => !!person.screen?.getVideoTracks().length),
);
const whiteboardTiles = computed(() =>
  whiteboardPresenters.value.filter((person) => !!person.whiteboard?.getVideoTracks().length),
);
watch(main.key, resetZoom);

const thumbnails = computed(() =>
  [...participants.value].sort((a, b) => Number(b.isSelf) - Number(a.isSelf)),
);

const mediaFilter = ref<"all" | "presentations" | "members">("all");
const presentationsCount = computed(() => screenTiles.value.length + whiteboardTiles.value.length);
const totalMediaCount = computed(() => presentationsCount.value + thumbnails.value.length);
const hasMediaList = computed(() => presentationsCount.value > 0 || participants.value.length > 1);

watch(presentationsCount, (count) => {
  if (count === 0 && mediaFilter.value === "presentations") mediaFilter.value = "all";
});

const hasTileScreen = (tile?: Tile) =>
  tile ? (tile.isSelf ? media.isScreenSharing.value : !!tile.screen?.getVideoTracks().length) : false;
const hasTileWhiteboard = (tile?: Tile) =>
  tile ? (tile.isSelf ? media.isWhiteboardSharing.value : !!tile.whiteboard?.getVideoTracks().length) : false;
const hasTileCamera = (tile?: Tile) => cameraOn(tile);
const isTileScreenInMain = (tile?: Tile) => !!(screenOwner.value && tile && screenOwner.value.id === tile.id);
const isTileWhiteboardInMain = (tile?: Tile) => !!(whiteboardOwner.value && tile && whiteboardOwner.value.id === tile.id);
const isTileCameraInMain = (tile?: Tile) => !showScreen.value && mainTile.value?.id === tile?.id;

const displayedScreenTiles = computed(() =>
  mediaFilter.value === "members" ? [] : screenTiles.value,
);
const displayedWhiteboardTiles = computed(() =>
  mediaFilter.value === "members" ? [] : whiteboardTiles.value,
);
const displayedThumbnails = computed(() =>
  mediaFilter.value === "presentations" ? [] : thumbnails.value,
);
const displayedMediaCount = computed(
  () => displayedScreenTiles.value.length + displayedWhiteboardTiles.value.length + displayedThumbnails.value.length,
);

// One flip at a time: a second tap mid-flip would race the first for the camera.
const isFlipping = ref(false);
const flipLabel = computed(() =>
  media.facingMode.value === "environment" ? t("chat.call.stage.frontCamera") : t("chat.call.stage.backCamera"),
);
const flip = async () => {
  if (isFlipping.value) return;
  isFlipping.value = true;
  try {
    await session.flipCamera();
  } finally {
    isFlipping.value = false;
  }
};

const pickMain = (id: string) => main.pick(id);

type Tile = (typeof participants.value)[number];
const isFeatured = (tile?: Tile) => !!tile && !!props.featuredId && tile.id === props.featuredId;
const streamOf = (tile?: Tile) => (tile?.isSelf ? media.localStream.value : tile?.camera);
const cameraOn = (tile?: Tile) =>
  tile?.isSelf ? media.isVideoOn.value : tile?.media?.video !== false && !!tile?.camera?.getVideoTracks().length;
const micOn = (tile?: Tile) => (tile?.isSelf ? media.isAudioOn.value : tile?.media?.audio !== false);
const isMirrored = (tile?: Tile) => !!tile?.isSelf && media.facingMode.value !== "environment";
const nameOf = (tile?: Tile) => tile?.name || (tile?.isSelf ? t("chat.call.you") : t("chat.call.stage.participant"));
const isUnreachable = (tile?: Tile) => !!tile && !tile.isSelf && tile.status === "unreachable";
const isDisconnected = (tile?: Tile) => !!tile && !tile.isSelf && tile.status !== "connected" && !isUnreachable(tile);
const duration = computed(() => formatDuration(Math.max(0, Math.floor(callStore.elapsedTime))));

// --- Waiting and join/leave notices -----------------------------------------------------------

const waitingText = computed(() =>
  session.phase.value !== "waiting" || participants.value.length > 1
    ? ""
    : session.hadOthers.value
      ? t("chat.call.everyoneLeft")
      : t("chat.call.waiting"),
);
const notices = useCallNotices(
  session.participants,
  (key, params, plural) => t(key, params, plural),
  () => t("chat.call.andJoin"),
  () => String(locale.value),
);

// --- Fullscreen: the browser's where it has one (not an iPhone), else the screen's own ---------

const mainCard = ref<HTMLElement>();
const { isFullscreen, isSupported, toggle: toggleNative } = useFullscreen(mainCard);
const expanded = ref(false);
const isExpanded = computed(() => isFullscreen.value || expanded.value);
const toggleFullscreen = () => (isSupported.value ? toggleNative() : (expanded.value = !expanded.value));

// Any tile can go full screen on its own, without becoming the main view.
const tileFullscreen = (event: Event) => {
  const tile = (event.currentTarget as HTMLElement).closest("article");
  if (tile?.requestFullscreen) void tile.requestFullscreen();
  else if (tile) pickMain(tile.dataset.id ?? "");
};

const shareLabel = computed(() =>
  media.isScreenSharing.value ? t("chat.call.stage.stopSharing") : t("chat.call.stage.shareScreen"),
);

const endCall = async () => {
  await props.beforeEnd?.();
  callStore.endCall();
};

const action = computed(() => props.action);
const isLit = computed(() => !!action.value?.active);
const isBusy = computed(() => !!action.value?.busy);
const runAction = () => {
  if (action.value?.disabled || isBusy.value) return;
  if (action.value?.command) void action.value.command();
  else emit("action");
};

const isTileWhiteboard = (tile?: Tile) => {
  if (!tile) return false;
  if (tile.isSelf) return media.isWhiteboardSharing.value;
  return !!tile.whiteboard?.getVideoTracks().length;
};

const internalWhiteboardOpen = ref(false);
const isParentHandlingWhiteboard = computed(() => props.whiteboardOpen !== undefined);
const whiteboardVisible = computed({
  get: () => (isParentHandlingWhiteboard.value ? props.whiteboardOpen! : internalWhiteboardOpen.value),
  set: (val) => {
    if (isParentHandlingWhiteboard.value) {
      emit("whiteboard");
    } else {
      internalWhiteboardOpen.value = val;
    }
  },
});

const toggleWhiteboard = () => {
  if (isParentHandlingWhiteboard.value) {
    emit("whiteboard");
  } else {
    internalWhiteboardOpen.value = !internalWhiteboardOpen.value;
  }
};

watch(whiteboardVisible, (open) => {
  if (!open) {
    session.stopWhiteboardShare();
  }
});

const onCloseWhiteboard = () => {
  internalWhiteboardOpen.value = false;
  session.stopWhiteboardShare();
};

const whiteboardQuality = ref<WhiteboardStreamQuality>("medium");

const onStartWhiteboardStream = async (stream: MediaStream) => {
  await session.startWhiteboardShare(stream, whiteboardQuality.value);
};

const onStopWhiteboardStream = () => {
  session.stopWhiteboardShare();
};

const onWhiteboardQualityChange = async (quality: WhiteboardStreamQuality, stream: MediaStream | null) => {
  whiteboardQuality.value = quality;
  await session.setWhiteboardQuality(quality, stream);
};

const moreOpen = ref(false);
const moreButton = ref<HTMLElement>();
const extraPanel = ref<HTMLElement>();
const extraLit = computed(
  () => media.isScreenSharing.value || media.isWhiteboardSharing.value || isLit.value,
);
onClickOutside(extraPanel, () => (moreOpen.value = false), {
  ignore: [moreButton, ".p-popover", "[data-pc-name='popover']"],
});
onKeyStroke("Escape", () => (moreOpen.value = false));
onKeyStroke("[", (event) => {
  if (!event.altKey) return;
  event.preventDefault();
  main.stepMain(-1);
});
onKeyStroke("]", (event) => {
  if (!event.altKey) return;
  event.preventDefault();
  main.stepMain(1);
});
// Only the stage's own items close the menu; a host control may anchor a popover to its button.
const onExtraClick = (event: MouseEvent) => {
  if ((event.target as HTMLElement).closest("[data-testid^='call-stage-']")) moreOpen.value = false;
};
</script>

<template>
  <section
    class="call-screen vue-chat font-chat-family"
    :class="{ 'call-screen--solo': !hasMediaList }"
    :dir="dir"
    data-testid="call-stage"
  >
    <header class="call-header">
      <div class="call-brand">
        <span class="call-logo">
          <svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M16 28S4 21 4 13a6 6 0 0 1 11-3 6 6 0 0 1 11 3c0 8-10 15-10 15Z" />
            <path d="M7 17h5l2-4 3 8 2-4h6" />
          </svg>
        </span>
        <div class="min-w-0">
          <h1>{{ title }}</h1>
          <p v-if="subtitle">{{ subtitle }}</p>
        </div>
      </div>
      <div class="call-meta">
        <slot name="header-end">
          <span class="call-chip" data-testid="call-stage-duration" dir="ltr">
            <i class="call-dot" />
            <span class="call-time">{{ duration }}</span>
          </span>
        </slot>
        <button
          type="button"
          class="call-chip call-chip--button"
          :aria-label="t('chat.call.controls.people')"
          data-testid="call-stage-count"
          @click="emit('people')"
        >
          <CallIcon name="group" class="size-4" />
          {{ n(participants.length) }}
        </button>
        <button
          type="button"
          class="call-chip call-chip--button call-chip--icon"
          :aria-label="t('chat.call.controls.minimize')"
          data-testid="call-stage-minimize"
          @click="callStore.minimize"
        >
          <CallIcon name="pictureInPicture" class="size-4" />
        </button>
      </div>
    </header>

    <div ref="mainCard" class="call-main" :class="{ 'call-main--expanded': isExpanded, 'call-main--presenting': activePresentations.length > 0 }" @pointerdown="pointerDown" @pointermove="pointerMove" @pointerup="pointerUp" @pointercancel="pointerUp">
      <!-- Parallel Active Presentations Dock -->
      <div
        v-if="activePresentations.length > 0"
        class="call-presentation-dock"
        data-testid="call-stage-presentation-dock"
      >
        <div class="call-presentation-tabs">
          <button
            v-for="p in activePresentations"
            :key="p.key"
            type="button"
            class="call-presentation-tab"
            :class="{
              'call-presentation-tab--active': main.key.value === p.key,
              'call-presentation-tab--screen': p.type === 'screen',
              'call-presentation-tab--whiteboard': p.type === 'whiteboard',
            }"
            :data-testid="`call-stage-tab-${p.key}`"
            @click.stop="pickMain(p.key)"
          >
            <CallIcon :name="p.type === 'screen' ? 'presentToAll' : 'whiteboard'" class="size-4 shrink-0" />
            <span class="truncate">
              {{
                p.type === "screen"
                  ? t("chat.call.stage.screenTile", { name: nameOf(p.participant) })
                  : t("chat.call.stage.whiteboardTile", { name: nameOf(p.participant) })
              }}
            </span>
            <span
              v-if="p.isSelf"
              class="call-presentation-tab-stop"
              :title="t('chat.call.stage.stopSharing')"
              :aria-label="t('chat.call.stage.stopSharing')"
              @click.stop="p.type === 'screen' ? session.toggleScreenShare() : session.stopWhiteboardShare()"
            >
              ×
            </span>
          </button>
          <button
            v-if="showScreen"
            type="button"
            class="call-presentation-tab call-presentation-tab--camera"
            :class="{ 'call-presentation-tab--active': !showScreen }"
            :title="t('chat.call.stage.speakerCamera')"
            @click.stop="pickMain(presentationOwner?.id ?? counterpartId ?? selfTile?.id ?? '')"
          >
            <CallIcon name="videocam" class="size-4 shrink-0" />
            <span>{{ t("chat.call.stage.speakerCamera") }}</span>
          </button>
          <div v-if="main.mediaKeys.value.length > 1" class="call-presentation-nav">
            <button
              type="button"
              class="call-presentation-nav-btn"
              :title="t('chat.call.stage.prevMedia')"
              :aria-label="t('chat.call.stage.prevMedia')"
              data-testid="call-stage-prev-media"
              @click.stop="main.stepMain(-1)"
            >
              <CallIcon name="chevronLeft" class="size-4 rtl:rotate-180" />
            </button>
            <button
              type="button"
              class="call-presentation-nav-btn"
              :title="t('chat.call.stage.nextMedia')"
              :aria-label="t('chat.call.stage.nextMedia')"
              data-testid="call-stage-next-media"
              @click.stop="main.stepMain(1)"
            >
              <CallIcon name="chevronRight" class="size-4 rtl:rotate-180" />
            </button>
          </div>
        </div>
      </div>

      <div class="call-video-zoom" :style="{ transform: `translate(${offset.x}px, ${offset.y}px) scale(${scale})` }" :data-scale="scale" :data-offset-x="offset.x" :data-offset-y="offset.y">
      <CallStageVideo v-if="showScreen" :stream="mainStream" data-testid="call-stage-screen" @orientation="onOrientation" />
      <CallStageVideo v-else-if="cameraOn(mainTile)" :stream="streamOf(mainTile)" :mirrored="isMirrored(mainTile)" @orientation="onOrientation" />
      <div v-else class="call-avatar call-avatar--large">{{ nameOf(mainTile).charAt(0) }}</div>
      </div>
      <div class="call-shade" />
      <span v-if="showScreen || cameraOn(mainTile)" class="call-gesture-hint">{{ t("chat.call.stage.gestureHint") }}</span>
      <span v-if="orientationNotice" class="call-orientation-notice" role="status" data-testid="call-stage-orientation">
        {{ t(`chat.call.stage.${orientationNotice}`) }}
      </span>
      <div class="call-view-controls">
        <button v-if="scale > 1" type="button" :aria-label="t('chat.call.controls.resetZoom')" data-testid="call-stage-zoom-reset" @click="resetZoom">↺</button>
        <button type="button" class="call-zoom-step" :aria-label="t('chat.call.stage.zoomOut')" :disabled="scale <= 1" data-testid="call-stage-zoom-out" @click="setScale(scale / 1.25)">−</button>
        <button type="button" class="call-zoom-step" :aria-label="t('chat.call.stage.zoomIn')" :disabled="scale >= 5" data-testid="call-stage-zoom-in" @click="setScale(scale * 1.25)">+</button>
      </div>

      <span v-if="showScreen" class="call-badge call-badge--camera" role="status">
        <CallIcon :name="isWhiteboard ? 'whiteboard' : 'presentToAll'" class="size-4" />
        {{
          isWhiteboard
            ? presentationOwner?.isSelf
              ? t("chat.call.stage.youAreSharingWhiteboard")
              : t("chat.call.stage.sharingWhiteboard", { name: nameOf(presentationOwner) })
            : presentationOwner?.isSelf
              ? t("chat.call.stage.youArePresenting")
              : t("chat.call.stage.presenting", { name: nameOf(presentationOwner) })
        }}
        <button
          v-if="isWhiteboard && presentationOwner?.isSelf"
          type="button"
          class="ml-2 font-normal underline hover:text-white transition-colors cursor-pointer text-xs"
          @click.stop="session.stopWhiteboardShare()"
        >
          {{ t("chat.call.stage.stopSharing") }}
        </button>
      </span>
      <span v-else class="call-badge call-badge--camera">
        <i class="call-dot" :class="!cameraOn(mainTile) && 'call-dot--off'" />
        {{ cameraOn(mainTile) ? t("chat.call.cameraOn") : t("chat.call.cameraOff") }}
      </span>

      <button
        type="button"
        class="call-fullscreen"
        :aria-label="isExpanded ? t('chat.call.controls.exitFullscreen') : t('chat.call.controls.fullscreen')"
        data-testid="call-stage-fullscreen"
        @click="toggleFullscreen"
      >
        <CallIcon :name="isExpanded ? 'fullscreenExit' : 'fullscreen'" class="size-5" />
      </button>

      <span v-if="isDisconnected(mainTile)" class="call-badge call-badge--center">
        <CallIcon name="refresh" class="size-4 animate-spin motion-reduce:animate-none" />
        {{ t("chat.call.reconnecting") }}
      </span>
      <!-- Rebuilding this pair kept failing: say so, and let the user try again. -->
      <div v-if="isUnreachable(mainTile)" class="call-unreachable" role="status" data-testid="call-tile-unreachable">
        <span>{{ t("chat.call.cantConnect", { name: nameOf(mainTile) }) }}</span>
        <button type="button" class="call-retry" data-testid="call-tile-retry" @click="session.retryPeer(mainTile!.id)">
          <CallIcon name="refresh" class="size-4" />
          {{ t("chat.call.controls.retry") }}
        </button>
      </div>
      <div v-if="waitingText" class="call-badge call-badge--center" role="status" data-testid="call-waiting">
        {{ waitingText }}
      </div>
      <Transition name="call-notice">
        <span v-if="notices.current.value && !soundBlocked" :key="notices.current.value.id" class="call-notice" data-testid="call-notice">
          <bdi>{{ notices.current.value.text }}</bdi>
        </span>
      </Transition>
      <span class="sr-only" aria-live="polite">{{ notices.liveText.value }}</span>

      <button v-if="soundBlocked" type="button" class="call-sound" data-testid="call-stage-sound" @click="emit('enableSound')">
        {{ t("chat.call.controls.enableSound") }}
      </button>

      <div class="call-main-footer">
        <div class="call-identity">
          <strong>{{
            showScreen
              ? isWhiteboard
                ? t("chat.call.stage.whiteboardTile", { name: nameOf(presentationOwner) })
                : t("chat.call.stage.screenTile", { name: nameOf(presentationOwner) })
              : nameOf(mainTile)
          }}</strong>
          <span v-if="action?.note && isFeatured(mainTile) && !showScreen" class="call-torch-note" :class="isLit && 'call-torch-note--on'" role="status">
            {{ action.note }}
          </span>
        </div>

        <button
          v-if="action && isFeatured(mainTile) && !showScreen"
          type="button"
          class="call-torch-float"
          :class="isLit && 'call-torch-float--on'"
          :disabled="action.disabled || isBusy"
          :aria-pressed="isLit"
          :aria-busy="isBusy"
          data-testid="call-stage-action-float"
          @click="runAction"
        >
          <CallIcon v-if="isBusy" name="refresh" class="size-5 shrink-0 animate-spin motion-reduce:animate-none" />
          <CallIcon v-else :name="action.icon" class="size-5 shrink-0" />
          <span>{{ isBusy ? (action.busyLabel ?? action.label) : action.label }}</span>
          <CallIcon v-if="isLit" name="check" class="size-4 shrink-0" />
        </button>
      </div>
    </div>

    <template v-if="hasMediaList">
      <div class="call-others-title">
        <div class="call-others-title-main">
          <h2>{{ t("chat.call.stage.others") }}</h2>
          <span>{{ t("chat.call.stage.peopleCount", { count: n(thumbnails.length) }) }}</span>
        </div>
        <!-- Media stream filter tabs when presentations exist -->
        <div v-if="presentationsCount > 0" class="call-media-filter" role="tablist">
          <button
            type="button"
            class="call-media-filter-btn"
            :class="{ 'call-media-filter-btn--active': mediaFilter === 'all' }"
            data-testid="call-media-filter-all"
            @click="mediaFilter = 'all'"
          >
            {{ t("chat.call.stage.allMedia") }} ({{ n(totalMediaCount) }})
          </button>
          <button
            type="button"
            class="call-media-filter-btn"
            :class="{ 'call-media-filter-btn--active': mediaFilter === 'presentations' }"
            data-testid="call-media-filter-presentations"
            @click="mediaFilter = 'presentations'"
          >
            <CallIcon name="presentToAll" class="size-3 text-emerald-400" />
            {{ t("chat.call.stage.presentations") }} ({{ n(presentationsCount) }})
          </button>
          <button
            type="button"
            class="call-media-filter-btn"
            :class="{ 'call-media-filter-btn--active': mediaFilter === 'members' }"
            data-testid="call-media-filter-members"
            @click="mediaFilter = 'members'"
          >
            <CallIcon name="group" class="size-3" />
            {{ t("chat.call.stage.members") }} ({{ n(thumbnails.length) }})
          </button>
        </div>
      </div>

      <div class="call-others" :class="displayedMediaCount > 2 && 'call-others--scroll'">
        <div
          v-if="mediaFilter === 'all' && (displayedScreenTiles.length || displayedWhiteboardTiles.length)"
          class="call-others-section-label hidden md:flex"
        >
          <span>{{ t("chat.call.stage.presentations") }}</span>
          <span>{{ n(displayedScreenTiles.length + displayedWhiteboardTiles.length) }}</span>
        </div>

        <!-- Screen Tiles -->
        <article
          v-for="tile in displayedScreenTiles"
          :key="screenKey(tile.id)"
          :data-id="tile.id"
          class="call-tile call-tile--screen"
          :class="isTileScreenInMain(tile) && 'call-tile--active'"
          data-testid="call-stage-screen-tile"
        >
          <CallStageVideo :stream="tile.screen" />
          <span class="call-tile-type-badge call-tile-type-badge--screen">
            <CallIcon name="presentToAll" class="size-3.5" />
            {{ t("chat.call.stage.shareScreen") }}
          </span>
          <span v-if="isTileScreenInMain(tile)" class="call-tile-onstage" data-testid="call-tile-onstage">
            {{ t("chat.call.stage.onStage") }}
          </span>
          <div class="call-tile-footer">
            <span class="call-name">{{ t("chat.call.stage.screenTile", { name: nameOf(tile) }) }}</span>
          </div>
          <button
            type="button"
            class="call-tile-pick"
            :aria-label="t('chat.call.stage.showScreenInMain', { name: nameOf(tile) })"
            :aria-pressed="isTileScreenInMain(tile)"
            @click="pickMain(screenKey(tile.id))"
          />
          <button
            type="button"
            class="call-tile-zoom"
            :aria-label="t('chat.call.stage.tileFullscreen', { name: t('chat.call.stage.screenTile', { name: nameOf(tile) }) })"
            data-testid="call-stage-tile-fullscreen"
            @click.stop="tileFullscreen"
          >
            <CallIcon name="fullscreen" class="size-4" />
          </button>
        </article>

        <!-- Whiteboard Tiles -->
        <article
          v-for="tile in displayedWhiteboardTiles"
          :key="whiteboardKey(tile.id)"
          :data-id="tile.id"
          class="call-tile call-tile--whiteboard"
          :class="isTileWhiteboardInMain(tile) && 'call-tile--active'"
          data-testid="call-stage-whiteboard-tile"
        >
          <CallStageVideo :stream="tile.whiteboard" />
          <span class="call-tile-type-badge call-tile-type-badge--whiteboard">
            <CallIcon name="whiteboard" class="size-3.5" />
            {{ t("chat.call.stage.whiteboard") }}
          </span>
          <span v-if="isTileWhiteboardInMain(tile)" class="call-tile-onstage" data-testid="call-tile-onstage">
            {{ t("chat.call.stage.onStage") }}
          </span>
          <div class="call-tile-footer">
            <span class="call-name">{{ t("chat.call.stage.whiteboardTile", { name: nameOf(tile) }) }}</span>
          </div>
          <button
            type="button"
            class="call-tile-pick"
            :aria-label="t('chat.call.stage.showWhiteboardInMain', { name: nameOf(tile) })"
            :aria-pressed="isTileWhiteboardInMain(tile)"
            @click="pickMain(whiteboardKey(tile.id))"
          />
          <button
            type="button"
            class="call-tile-zoom"
            :aria-label="t('chat.call.stage.tileFullscreen', { name: t('chat.call.stage.whiteboardTile', { name: nameOf(tile) }) })"
            data-testid="call-stage-tile-fullscreen"
            @click.stop="tileFullscreen"
          >
            <CallIcon name="fullscreen" class="size-4" />
          </button>
        </article>

        <div
          v-if="mediaFilter === 'all' && (displayedScreenTiles.length || displayedWhiteboardTiles.length) && displayedThumbnails.length"
          class="call-others-section-label hidden md:flex"
        >
          <span>{{ t("chat.call.stage.members") }}</span>
          <span>{{ n(displayedThumbnails.length) }}</span>
        </div>

        <!-- Participant Member Tiles with Multi-Stream Switchers -->
        <article
          v-for="tile in displayedThumbnails"
          :key="tile.id"
          :data-id="tile.id"
          class="call-tile"
          :class="[!cameraOn(tile) && 'call-tile--off', isTileCameraInMain(tile) && 'call-tile--active']"
        >
          <CallStageVideo v-if="cameraOn(tile)" :stream="streamOf(tile)" :mirrored="isMirrored(tile)" />
          <template v-else>
            <div class="call-avatar">{{ nameOf(tile).charAt(0) }}</div>
            <span class="call-badge call-badge--tile">{{ t("chat.call.cameraOff") }}</span>
          </template>
          <span v-if="isDisconnected(tile)" class="call-badge call-badge--center">
            <CallIcon name="refresh" class="size-4 animate-spin motion-reduce:animate-none" />
          </span>
          <div v-if="isUnreachable(tile)" class="call-unreachable" role="status" data-testid="call-tile-unreachable">
            <span class="sr-only">{{ t("chat.call.cantConnect", { name: nameOf(tile) }) }}</span>
            <button
              type="button"
              class="call-retry"
              :aria-label="t('chat.call.controls.retry')"
              data-testid="call-tile-retry"
              @click.stop="session.retryPeer(tile.id)"
            >
              <CallIcon name="refresh" class="size-4" />
            </button>
          </div>

          <!-- Multi-media quick switchers on member card -->
          <div
            v-if="hasTileScreen(tile) || hasTileWhiteboard(tile)"
            class="call-tile-media-dock"
            data-testid="call-tile-media-dock"
          >
            <button
              type="button"
              class="call-tile-media-btn call-tile-media-btn--camera"
              :class="{ 'call-tile-media-btn--active': isTileCameraInMain(tile) }"
              :title="t('chat.call.stage.viewCamera')"
              :aria-label="t('chat.call.stage.viewCamera')"
              @click.stop="pickMain(tile.id)"
            >
              <CallIcon name="videocam" class="size-3.5" />
            </button>
            <button
              v-if="hasTileScreen(tile)"
              type="button"
              class="call-tile-media-btn call-tile-media-btn--screen"
              :class="{ 'call-tile-media-btn--active': isTileScreenInMain(tile) }"
              :title="t('chat.call.stage.viewScreen')"
              :aria-label="t('chat.call.stage.viewScreen')"
              @click.stop="pickMain(screenKey(tile.id))"
            >
              <CallIcon name="presentToAll" class="size-3.5" />
            </button>
            <button
              v-if="hasTileWhiteboard(tile)"
              type="button"
              class="call-tile-media-btn call-tile-media-btn--whiteboard"
              :class="{ 'call-tile-media-btn--active': isTileWhiteboardInMain(tile) }"
              :title="t('chat.call.stage.viewWhiteboard')"
              :aria-label="t('chat.call.stage.viewWhiteboard')"
              @click.stop="pickMain(whiteboardKey(tile.id))"
            >
              <CallIcon name="whiteboard" class="size-3.5" />
            </button>
          </div>

          <span v-else-if="isTileCameraInMain(tile)" class="call-tile-onstage" data-testid="call-tile-onstage">
            {{ t("chat.call.stage.onStage") }}
          </span>

          <div class="call-tile-footer">
            <span class="call-name">{{ nameOf(tile) }}</span>
            <span class="call-mic" :class="!micOn(tile) && 'call-mic--off'">
              <CallIcon :name="micOn(tile) ? 'mic' : 'micOff'" class="size-4.5" />
            </span>
          </div>
          <button
            type="button"
            class="call-tile-pick"
            :aria-label="t('chat.call.stage.showNameInMain', { name: nameOf(tile) })"
            :aria-pressed="isTileCameraInMain(tile)"
            @click="pickMain(tile.id)"
          />
          <button
            type="button"
            class="call-tile-zoom"
            :aria-label="t('chat.call.stage.tileFullscreen', { name: nameOf(tile) })"
            data-testid="call-stage-tile-fullscreen"
            @click.stop="tileFullscreen"
          >
            <CallIcon name="fullscreen" class="size-4" />
          </button>
        </article>
      </div>
    </template>

    <nav class="call-controls" role="toolbar">
      <div class="call-control call-control--end">
        <button type="button" class="call-control-button call-control-button--end" :aria-label="t('chat.call.controls.endCall')" data-testid="call-stage-end" @click="endCall">
          <CallIcon name="callEnd" class="size-6" />
        </button>
        <span>{{ t("chat.call.stage.end") }}</span>
      </div>
      <!-- Phones only: the secondary controls fold into this menu. -->
      <div class="call-control call-control--more" :class="extraLit && 'call-control--lit'">
        <button
          ref="moreButton"
          type="button"
          class="call-control-button"
          :class="moreOpen && 'call-control-button--open'"
          :aria-label="t('chat.call.stage.more')"
          :aria-expanded="moreOpen"
          aria-controls="call-controls-extra"
          data-testid="call-stage-more"
          @click="moreOpen = !moreOpen"
        >
          <CallIcon name="moreVert" class="size-6" />
          <span v-if="extraLit && !moreOpen" class="call-control-dot" aria-hidden="true" />
        </button>
        <span>{{ t("chat.call.stage.more") }}</span>
      </div>
      <div id="call-controls-extra" ref="extraPanel" class="call-controls-extra" :class="moreOpen && 'call-controls-extra--open'" @click="onExtraClick">
        <div v-if="media.canFlipCamera.value && media.isVideoOn.value" class="call-control">
          <button
            type="button"
            class="call-control-button"
            :aria-label="flipLabel"
            :disabled="isFlipping"
            data-testid="call-stage-flip"
            :data-facing="media.facingMode.value ?? undefined"
            @click="flip"
          >
            <CallIcon :name="isFlipping ? 'refresh' : 'cameraSwitch'" class="size-6" :class="isFlipping && 'animate-spin motion-reduce:animate-none'" />
          </button>
          <span>{{ t("chat.call.stage.flipCamera") }}</span>
        </div>
        <div v-if="callStore.canShareScreen && media.canShareScreen" class="call-control" :class="media.isScreenSharing.value && 'call-control--lit'">
          <button
            type="button"
            class="call-control-button"
            :class="media.isScreenSharing.value && 'call-control-button--lit'"
            :aria-label="shareLabel"
            :aria-pressed="media.isScreenSharing.value"
            :disabled="media.isScreenShareStarting.value"
            data-testid="call-stage-screen-share"
            @click="session.toggleScreenShare()"
          >
            <CallIcon :name="media.isScreenSharing.value ? 'cancelPresentation' : 'presentToAll'" class="size-6" />
          </button>
          <span>{{ shareLabel }}</span>
        </div>
        <div class="call-control" :class="media.isWhiteboardSharing.value && 'call-control--lit'">
          <button
            type="button"
            class="call-control-button"
            :class="[
              media.isWhiteboardSharing.value && 'call-control-button--lit',
              whiteboardVisible && 'call-control-button--open',
            ]"
            :aria-label="t('chat.call.stage.whiteboard')"
            :aria-pressed="media.isWhiteboardSharing.value"
            data-testid="call-stage-whiteboard"
            @click="toggleWhiteboard"
          >
            <CallIcon name="whiteboard" class="size-6" />
          </button>
          <span>{{ t("chat.call.stage.whiteboard") }}</span>
        </div>
        <div v-if="action" class="call-control" :class="isLit && 'call-control--lit'">
          <button
            type="button"
            class="call-control-button"
            :class="isLit && 'call-control-button--lit'"
            :aria-label="action.label"
            :aria-pressed="isLit"
            :aria-busy="isBusy"
            :disabled="action.disabled || isBusy"
            data-testid="call-stage-action"
            @click="runAction"
          >
            <CallIcon v-if="isBusy" name="refresh" class="size-6 animate-spin motion-reduce:animate-none" />
            <CallIcon v-else :name="action.icon" class="size-6" />
          </button>
          <span>{{ action.label }}</span>
        </div>
        <slot name="controls" />
      </div>
      <div class="call-control">
        <button
          type="button"
          class="call-control-button"
          :aria-label="t('chat.call.stage.camera')"
          :aria-pressed="!media.isVideoOn.value"
          :disabled="!media.isCameraAvailable.value"
          data-testid="call-stage-camera"
          @click="media.toggleVideo()"
        >
          <CallIcon :name="media.isVideoOn.value ? 'videocam' : 'videocamOff'" class="size-6" />
        </button>
        <span>{{ t("chat.call.stage.camera") }}</span>
      </div>
      <div class="call-control">
        <button
          type="button"
          class="call-control-button"
          :aria-label="t('chat.call.stage.microphone')"
          :aria-pressed="!media.isAudioOn.value"
          :disabled="!media.isMicrophoneAvailable.value"
          data-testid="call-stage-mic"
          @click="media.toggleAudio()"
        >
          <CallIcon :name="media.isAudioOn.value ? 'mic' : 'micOff'" class="size-6" />
        </button>
        <span>{{ t("chat.call.stage.microphone") }}</span>
      </div>
    </nav>

    <WhiteboardDialog
      v-if="!isParentHandlingWhiteboard"
      v-model:visible="internalWhiteboardOpen"
      :stream-active="media.isWhiteboardSharing.value"
      :participants="participants"
      @stream-start="onStartWhiteboardStream"
      @stream-stop="onStopWhiteboardStream"
      @update:stream-quality="whiteboardQuality = $event"
      @stream-quality-change="onWhiteboardQualityChange"
      @close="onCloseWhiteboard"
    />
  </section>
</template>

<style scoped>
.call-unreachable {
  position: absolute;
  inset: 0;
  z-index: 4;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.75rem;
  padding: 0.75rem;
  background: rgb(11 17 25 / 0.85);
  color: #fff;
  text-align: center;
}
.call-screen .call-retry {
  display: inline-flex;
  align-items: center;
  gap: 0.375rem;
  min-width: 2.75rem;
  min-height: 2.75rem;
  justify-content: center;
  padding: 0 0.875rem;
  border-radius: 999px;
  background: #fff;
  color: #0b1119;
  cursor: pointer;
}
.call-notice {
  position: absolute;
  inset-block-start: 0.75rem;
  left: 50%;
  z-index: 4;
  max-width: calc(100% - 2rem);
  overflow: hidden;
  padding: 0.375rem 1rem;
  border-radius: 999px;
  background: rgb(0 0 0 / 0.7);
  color: #fff;
  text-overflow: ellipsis;
  white-space: nowrap;
  pointer-events: none;
  transform: translateX(-50%);
}
.call-notice-enter-active,
.call-notice-leave-active {
  transition: opacity 0.2s;
}
.call-notice-enter-from,
.call-notice-leave-to {
  opacity: 0;
}
@media (prefers-reduced-motion: reduce) {
  .call-notice-enter-active,
  .call-notice-leave-active {
    transition: none;
  }
}
.call-screen .call-tile-zoom {
  position: absolute;
  inset-block-start: 0.375rem;
  inset-inline-end: 0.375rem;
  z-index: 3;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 1.75rem;
  height: 1.75rem;
  border-radius: 999px;
  background: rgb(0 0 0 / 0.55);
  color: #fff;
}
.call-screen .call-tile-zoom::after {
  content: "";
  position: absolute;
  inset: -0.375rem;
}
.call-tile:fullscreen {
  border-radius: 0;
}
.call-tile:fullscreen .call-tile-pick,
.call-tile:fullscreen .call-tile-zoom {
  display: none;
}
.call-chip--button {
  position: relative;
  cursor: pointer;
}
.call-chip--button::after {
  content: "";
  position: absolute;
  inset: -0.25rem;
}
.call-chip.call-chip--icon {
  justify-content: center;
  aspect-ratio: 1;
  padding: 0;
}
:where(.call-screen) button {
  padding: 0;
  color: inherit;
  font: inherit;
  cursor: pointer;
  border: 0;
  background: none;
}

:where(.call-screen) button:disabled {
  cursor: not-allowed;
}

.call-screen {
  --background-primary: #0b1119;
  --background-secondary: #111822;
  --background-header: #1c2934;
  --background-panel: #19232e;
  --background-control: #303c4a;
  --accent-turquoise: #2ac9bc;
  --accent-turquoise-dark: #197c93;
  --accent-yellow: #f8b448;
  --accent-danger: #f34c59;
  --accent-danger-border: #f7787d;
  --accent-success: #42dcb5;
  --background-success: #0d342d;
  --text-primary: #f4f7fb;
  --text-secondary: #cbd8e5;
  --text-muted: #8294a9;
  --border-soft: rgb(255 255 255 / 0.09);
  --gutter: clamp(0.75rem, 3.3vw, 1.125rem);

  position: fixed;
  inset: 0;
  /* Above vue-parley's screen and its toolbar. */
  z-index: 62;
  display: flex;
  flex-direction: column;
  height: 100vh;
  height: 100dvh;
  padding-top: env(safe-area-inset-top);
  padding-bottom: calc(env(safe-area-inset-bottom) + clamp(0.5rem, 1.5dvh, 0.875rem));
  overflow: hidden;
  color: var(--text-primary);
  font-family: inherit;
  background: radial-gradient(circle at 50% -20%, #1d3040 0%, #111822 37%, #0b1119 85%);
}

.call-header {
  display: flex;
  flex-shrink: 0;
  gap: 0.5rem;
  align-items: center;
  justify-content: space-between;
  min-height: clamp(3.5rem, 8dvh, 5.4375rem);
  margin-inline: var(--gutter);
  border-bottom: 1px solid rgb(255 255 255 / 0.07);
}

.call-brand {
  display: flex;
  gap: 0.6875rem;
  align-items: center;
  min-width: 0;
}

.call-brand h1 {
  overflow: hidden;
  font-size: clamp(0.95rem, 3.6vw, 1.25rem);
  font-weight: 800;
  line-height: 1.3;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.call-brand p {
  overflow: hidden;
  color: #97a7b8;
  font-size: 0.75rem;
  white-space: nowrap;
  text-overflow: ellipsis;
}

@media (max-width: 479.98px) {
  .call-brand {
    gap: 0.5rem;
  }

  .call-brand p {
    display: none;
  }

  .call-meta {
    gap: 0.3125rem;
  }

  .call-chip {
    height: 2.125rem;
    padding-inline: 0.5rem;
    font-size: 0.75rem;
    border-radius: 11px;
  }
}

.call-logo {
  display: grid;
  flex-shrink: 0;
  place-items: center;
  width: clamp(2.25rem, 8.15vw, 2.75rem);
  aspect-ratio: 1;
  color: #fff;
  border-radius: 14px;
  background: linear-gradient(145deg, var(--accent-turquoise), var(--accent-turquoise-dark));
  box-shadow: 0 6px 22px rgb(32 190 182 / 0.17);
}

.call-logo svg {
  width: 68%;
}

.call-meta {
  display: flex;
  flex-shrink: 0;
  gap: 0.5rem;
}

.call-chip {
  display: flex;
  gap: 0.4375rem;
  align-items: center;
  height: 2.3125rem;
  padding-inline: 0.6875rem;
  color: #dce7f1;
  font-size: 0.8125rem;
  font-weight: 600;
  border: 1px solid rgb(255 255 255 / 0.09);
  border-radius: 14px;
  background: var(--background-header);
}

.call-time {
  color: #84e1d3;
  font-variant-numeric: tabular-nums;
}

.call-dot {
  flex-shrink: 0;
  width: 0.4375rem;
  height: 0.4375rem;
  border-radius: 50%;
  background: var(--accent-success);
  box-shadow: 0 0 0 3px rgb(66 212 164 / 0.1);
}

.call-dot--off {
  background: var(--text-muted);
}

.call-main {
  position: relative;
  flex: 1 1 0;
  min-height: 9rem;
  margin: clamp(0.5rem, 1.5dvh, 0.75rem) var(--gutter) 0;
  overflow: hidden;
  border-radius: 23px;
  outline: 1px solid rgb(255 255 255 / 0.125);
  background: var(--background-secondary);
  box-shadow: 0 18px 50px rgb(2 6 14 / 0.33);
}

.call-video-zoom { width: 100%; height: 100%; transform-origin: center; }
.call-main { touch-action: none; user-select: none; }
.call-gesture-hint { display: none; }
.call-orientation-notice { position: absolute; top: 4.5rem; left: 50%; transform: translateX(-50%); z-index: 4; padding: 0.4rem 0.75rem; border-radius: 0.6rem; background: rgb(6 20 27 / 0.75); color: #fff; font-size: 0.8rem; pointer-events: none; white-space: nowrap; }
@media (max-width: 767.98px) { .call-gesture-hint { position: absolute; bottom: 5.25rem; inset-inline-start: 1rem; z-index: 3; display: block; max-width: 48%; padding: 0.35rem 0.55rem; border-radius: 0.6rem; background: rgb(6 20 27 / 0.7); color: #fff; font-size: 0.7rem; pointer-events: none; } }
.call-screen .call-view-controls { position: absolute; bottom: 4.75rem; inset-inline-end: 1rem; display: flex; gap: 0.4rem; z-index: 4; }
.call-screen .call-view-controls button { display: grid; place-items: center; width: 2.5rem; height: 2.5rem; border: 1px solid rgb(255 255 255 / 0.28); border-radius: 12px; background: rgb(6 20 27 / 0.75); color: white; font-size: 1.4rem; }
.call-screen .call-view-controls button:disabled { opacity: 0.4; }
@media (max-width: 767.98px) {
  .call-screen .call-view-controls { bottom: 5.25rem; }
  .call-screen .call-view-controls .call-zoom-step { display: none; }
}
.call-main--expanded {
  margin: 0;
  border-radius: 0;
}

/* The fallback where the browser has no fullscreen: the screen's whole height, over its siblings. */
.call-main--expanded:not(:fullscreen) {
  position: absolute;
  inset: 0;
  z-index: 2;
}

.call-shade {
  position: absolute;
  inset: 0;
  pointer-events: none;
  background: linear-gradient(to bottom, rgb(10 27 43 / 0.33) 0%, transparent 23%, transparent 54%, rgb(6 19 26 / 0.67) 100%);
}

.call-badge {
  position: absolute;
  display: flex;
  gap: 0.5rem;
  align-items: center;
  padding: 0.5rem 0.6875rem;
  color: #fff;
  font-size: 0.75rem;
  border: 1px solid rgb(255 255 255 / 0.2);
  border-radius: 12px;
  background: rgb(6 20 27 / 0.67);
  backdrop-filter: blur(10px);
}

.call-badge--camera {
  top: 1.0625rem;
  inset-inline-start: 1.0625rem;
}

.call-badge--tile {
  top: 0.75rem;
  inset-inline-start: 0.75rem;
  padding: 0.3125rem 0.5rem;
  color: #c3d4e2;
  font-size: 0.625rem;
  border: 0;
  border-radius: 7px;
  background: rgb(13 23 37 / 0.49);
  backdrop-filter: none;
}

.call-badge--center {
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  white-space: nowrap;
}

.call-screen .call-fullscreen {
  position: absolute !important;
  top: 1.0625rem;
  inset-inline-end: 1.0625rem;
  width: 2.375rem;
  height: 2.375rem;
  display: inline-flex !important;
  align-items: center;
  justify-content: center;
  padding: 0 !important;
  color: #fff !important;
  border: 1px solid rgb(255 255 255 / 0.28) !important;
  border-radius: 12px !important;
  background: rgb(6 20 27 / 0.57) !important;
  backdrop-filter: blur(12px);
}

.call-screen .call-fullscreen::after {
  /* The design's 38px, with a thumb's reach. */
  content: '';
  position: absolute;
  inset: -3px;
}

.call-screen .call-sound {
  position: absolute !important;
  top: 4rem;
  left: 50%;
  color: #0b1119 !important;
  font-size: 0.8125rem;
  white-space: nowrap;
  border: 0 !important;
  border-radius: 14px !important;
  background: var(--text-primary) !important;
  transform: translateX(-50%);
}

.call-main-footer {
  position: absolute;
  inset-inline: clamp(0.75rem, 3.3vw, 1.125rem);
  bottom: clamp(0.75rem, 3.3vw, 1.125rem);
  display: flex;
  gap: 0.5rem;
  align-items: flex-end;
  justify-content: space-between;
}

.call-identity {
  display: flex;
  flex: 1 1 0;
  flex-direction: column;
  gap: 0.125rem;
  align-items: flex-start;
  min-width: 0;
}

.call-identity strong {
  display: -webkit-box;
  overflow: hidden;
  font-size: clamp(1rem, 3.9vw, 1.3125rem);
  font-weight: 750;
  line-height: 1.4;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}

.call-identity small {
  margin-top: 0.25rem;
  color: #d8e4e7;
  font-size: 0.75rem;
}

.call-torch-note {
  display: inline-flex;
  gap: 0.4375rem;
  align-items: center;
  margin-top: clamp(0.25rem, 1.1dvh, 0.75rem);
  padding: 0.4375rem 0.625rem;
  color: var(--text-secondary);
  font-size: 0.6875rem;
  line-height: 1.4;
  border: 1px solid var(--border-soft);
  border-radius: 10px;
  background: rgb(10 18 27 / 0.55);
}

.call-torch-note--on {
  color: #b2fbe9;
  border-color: rgb(112 224 197 / 0.3);
  background: rgb(13 52 45 / 0.9);
}

.call-screen .call-torch-float {
  flex-shrink: 0;
  gap: 0.5rem;
  min-height: 2.875rem;
  padding: 0.75rem 0.875rem !important;
  color: var(--text-primary) !important;
  font-size: 0.875rem;
  font-weight: 800;
  white-space: nowrap;
  border: 0 !important;
  border-radius: 14px !important;
  background: var(--background-control) !important;
  box-shadow: 0 7px 22px rgb(29 26 10 / 0.37);
  opacity: 1 !important;
}

.call-screen .call-torch-float--on {
  color: #222327 !important;
  background: var(--accent-yellow) !important;
}

.call-presentation-dock {
  position: absolute;
  top: 3.75rem;
  inset-inline: 0.75rem;
  z-index: 10;
  display: flex;
  justify-content: center;
  pointer-events: none;
}

@media (min-width: 1024px) {
  .call-presentation-dock {
    top: 0.75rem;
    inset-inline: 15rem 4.25rem;
  }
}

.call-main--presenting .call-notice {
  inset-block-start: 6.75rem;
}

.call-main--presenting .call-sound {
  top: 6.75rem;
}

.call-main--presenting .call-orientation-notice {
  top: 7.25rem;
}

@media (min-width: 1024px) {
  .call-main--presenting .call-notice,
  .call-main--presenting .call-sound {
    top: 4.25rem;
    inset-block-start: 4.25rem;
  }

  .call-main--presenting .call-orientation-notice {
    top: 4.75rem;
  }
}

.call-presentation-tabs {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  max-width: 100%;
  padding: 0.375rem;
  overflow-x: auto;
  border-radius: 9999px;
  background: rgba(13, 21, 39, 0.85);
  backdrop-filter: blur(8px);
  border: 1px solid rgba(255, 255, 255, 0.12);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.4);
  pointer-events: auto;
}

.call-presentation-tab {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  padding: 0.35rem 0.75rem;
  font-size: 0.75rem;
  font-weight: 500;
  color: #c6d4e1;
  border-radius: 9999px;
  background: rgba(255, 255, 255, 0.08);
  border: 1px solid transparent;
  cursor: pointer;
  transition: all 0.15s ease;
  white-space: nowrap;
}

.call-presentation-tab:hover {
  background: rgba(255, 255, 255, 0.15);
  color: #fff;
}

.call-presentation-tab--active {
  color: #fff;
  background: rgba(255, 255, 255, 0.22);
  border-color: rgba(255, 255, 255, 0.35);
  box-shadow: 0 0 12px rgba(255, 255, 255, 0.15);
}

.call-presentation-tab--screen {
  color: #a7f3d0;
}
.call-presentation-tab--screen.call-presentation-tab--active {
  border-color: #34d399;
  background: rgba(16, 185, 129, 0.25);
  color: #ecfdf5;
}

.call-presentation-tab--whiteboard {
  color: #c7d2fe;
}
.call-presentation-tab--whiteboard.call-presentation-tab--active {
  border-color: #818cf8;
  background: rgba(99, 102, 241, 0.25);
  color: #eef2ff;
}

.call-presentation-tab-stop {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 1.1rem;
  height: 1.1rem;
  margin-inline-start: 0.25rem;
  font-size: 0.875rem;
  line-height: 1;
  border-radius: 50%;
  background: rgba(239, 68, 68, 0.35);
  color: #fca5a5;
  transition: all 0.15s ease;
}
.call-presentation-tab-stop:hover {
  background: #ef4444;
  color: #fff;
}

.call-others-title {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  flex-wrap: wrap;
  margin: clamp(0.375rem, 1.7dvh, 1.125rem) calc(var(--gutter) + 2px) clamp(0.25rem, 1dvh, 0.6875rem);
}

.call-others-title-main {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.call-media-filter {
  display: flex;
  align-items: center;
  gap: 0.25rem;
  max-width: 100%;
  overflow-x: auto;
  scrollbar-width: none;
  background: rgba(255, 255, 255, 0.06);
  padding: 0.2rem;
  border-radius: 0.5rem;
  border: 1px solid rgba(255, 255, 255, 0.08);
}

.call-media-filter-btn {
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  gap: 0.3rem;
  padding: 0.2rem 0.5rem;
  font-size: 0.6875rem;
  font-weight: 500;
  color: var(--text-muted);
  border-radius: 0.375rem;
  background: transparent;
  border: none;
  cursor: pointer;
  white-space: nowrap;
  transition: all 0.15s ease;
}

.call-media-filter-btn:hover {
  color: #fff;
}

.call-media-filter-btn--active {
  background: rgba(255, 255, 255, 0.15);
  color: #fff;
  font-weight: 600;
}

.call-tile-type-badge {
  position: absolute;
  top: 0.5rem;
  inset-inline-start: 0.5rem;
  z-index: 2;
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;
  padding: 0.25rem 0.5rem;
  font-size: 0.6875rem;
  font-weight: 600;
  border-radius: 0.375rem;
  backdrop-filter: blur(6px);
  pointer-events: none;
}

.call-tile-type-badge--screen {
  background: rgba(6, 78, 59, 0.85);
  color: #a7f3d0;
  border: 1px solid rgba(52, 211, 153, 0.35);
}

.call-tile-type-badge--whiteboard {
  background: rgba(49, 46, 129, 0.85);
  color: #c7d2fe;
  border: 1px solid rgba(129, 140, 248, 0.35);
}

.call-tile-media-dock {
  position: absolute;
  top: 0.5rem;
  inset-inline-start: 0.5rem;
  z-index: 4;
  display: flex;
  align-items: center;
  gap: 0.25rem;
  background: rgba(13, 21, 39, 0.78);
  backdrop-filter: blur(6px);
  padding: 0.2rem;
  border-radius: 0.5rem;
  border: 1px solid rgba(255, 255, 255, 0.14);
  pointer-events: auto;
}

.call-tile--active {
  outline: 2px solid #38bdf8;
  outline-offset: -2px;
  box-shadow: 0 0 0 1px rgb(56 189 248 / 0.35);
}

.call-tile-onstage {
  position: absolute;
  top: 0.5rem;
  inset-inline-end: 2.35rem;
  z-index: 2;
  padding: 0.2rem 0.45rem;
  font-size: 0.625rem;
  font-weight: 700;
  letter-spacing: 0.02em;
  color: #e0f2fe;
  background: rgba(2, 132, 199, 0.85);
  border: 1px solid rgba(56, 189, 248, 0.45);
  border-radius: 0.375rem;
  backdrop-filter: blur(6px);
  pointer-events: none;
}

.call-others-section-label {
  align-items: center;
  justify-content: space-between;
  padding: 0.25rem 0.25rem 0;
  font-size: 0.6875rem;
  font-weight: 600;
  letter-spacing: 0.03em;
  text-transform: uppercase;
  color: var(--text-muted);
}

.call-presentation-nav {
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
  margin-inline-start: 0.25rem;
  padding-inline-start: 0.375rem;
  border-inline-start: 1px solid rgba(255, 255, 255, 0.14);
}

.call-presentation-nav-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 1.75rem;
  height: 1.75rem;
  border-radius: 9999px;
  background: rgba(255, 255, 255, 0.08);
  border: 1px solid rgba(255, 255, 255, 0.12);
  color: #e2e8f0;
  cursor: pointer;
  transition: background 0.15s ease, color 0.15s ease;
}

.call-presentation-nav-btn:hover {
  background: rgba(255, 255, 255, 0.2);
  color: #fff;
}

.call-tile-media-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 1.5rem;
  height: 1.5rem;
  border-radius: 0.375rem;
  background: rgba(255, 255, 255, 0.08);
  border: 1px solid transparent;
  color: #c6d4e1;
  cursor: pointer;
  transition: all 0.15s ease;
}

.call-tile-media-btn:hover {
  background: rgba(255, 255, 255, 0.2);
  color: #fff;
}

.call-tile-media-btn--screen {
  color: #34d399;
}
.call-tile-media-btn--whiteboard {
  color: #818cf8;
}

.call-tile-media-btn--active {
  background: rgba(255, 255, 255, 0.25);
  border-color: rgba(255, 255, 255, 0.4);
  color: #fff;
  box-shadow: 0 0 6px rgba(255, 255, 255, 0.2);
}

.call-others-title h2 {
  color: var(--text-secondary);
  font-size: 0.8125rem;
  font-weight: 400;
}

.call-others-title span {
  color: var(--text-muted);
  font-size: 0.6875rem;
}

.call-others {
  display: flex;
  flex-shrink: 0;
  gap: 0.75rem;
  height: clamp(5.75rem, 16.76dvh, 11.3125rem);
  padding-inline: var(--gutter);
}

.call-others--scroll {
  overflow-x: auto;
  scrollbar-width: none;
}

.call-tile {
  position: relative;
  flex: 1 1 0;
  min-width: 0;
  max-width: calc(50% - 0.375rem);
  overflow: hidden;
  border-radius: 19px;
  outline: 1px solid rgb(255 255 255 / 0.105);
  outline-offset: -1px;
  background: #1c2a36;
}

.call-tile--off {
  background: radial-gradient(circle at 50% 40%, #32445a 0%, #192633 66%);
}

.call-tile::after {
  content: '';
  position: absolute;
  inset: 0;
  pointer-events: none;
  background: linear-gradient(to bottom, transparent 35%, rgb(14 27 38 / 0.68) 100%);
}

.call-others--scroll .call-tile {
  flex: 0 0 44%;
  max-width: none;
}

.call-avatar {
  position: absolute;
  top: 45%;
  left: 50%;
  display: grid;
  place-items: center;
  width: clamp(2.5rem, 8.3dvh, 5.625rem);
  aspect-ratio: 1;
  color: #e7edff;
  font-size: clamp(1.25rem, 3.7dvh, 2.5rem);
  font-weight: 600;
  border-radius: 50%;
  background: #3d496c;
  transform: translate(-50%, -50%);
}

.call-avatar--large {
  width: 6rem;
  font-size: 2rem;
}

.call-tile-footer {
  position: absolute;
  inset-inline: clamp(0.5rem, 2.2vw, 0.75rem);
  bottom: clamp(0.5rem, 2.2vw, 0.75rem);
  z-index: 1;
  display: flex;
  gap: 0.375rem;
  align-items: center;
  justify-content: space-between;
}

.call-name {
  overflow: hidden;
  padding: 0.4375rem 0.5625rem;
  font-size: 0.75rem;
  line-height: 1.2;
  white-space: nowrap;
  text-overflow: ellipsis;
  border-radius: 9px;
  background: rgb(13 21 39 / 0.72);
}

.call-mic {
  display: grid;
  flex-shrink: 0;
  place-items: center;
  width: 1.875rem;
  height: 1.875rem;
  color: #68e6c7;
  border-radius: 9px;
  background: #143e3a;
}

.call-mic--off {
  color: #fff;
  background: #ef5764;
}

.call-screen .call-tile-pick {
  position: absolute !important;
  inset: 0;
  z-index: 2;
  width: 100%;
  height: 100%;
  padding: 0 !important;
  border: 0 !important;
  border-radius: inherit !important;
  background: transparent !important;
}

.call-controls {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: space-around;
  gap: 0.25rem;
  margin: clamp(0.375rem, 1.5dvh, 0.875rem) var(--gutter) 0;
  padding: clamp(0.375rem, 1.1dvh, 0.75rem) 0.625rem;
  border: 1px solid rgb(255 255 255 / 0.086);
  border-radius: 22px;
  background: var(--background-panel);
  box-shadow:
    0 -8px 26px rgb(0 0 0 / 0.14),
    0 16px 32px rgb(0 0 0 / 0.27);
}


.call-tile:has(.call-tile-media-dock) .call-badge--tile {
  display: none;
}

@media (max-width: 767.98px) {
  .call-tile-onstage {
    max-width: calc(100% - 3.25rem);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .call-tile:has(.call-tile-media-dock) .call-tile-onstage {
    display: none;
  }
}

@media (min-width: 768px) and (min-height: 520px) {
  .call-screen {
    display: grid;
    grid-template-rows: auto auto minmax(0, 1fr) auto;
    grid-template-columns: clamp(15rem, 23vw, 22rem) minmax(0, 1fr);
    gap: 0 1rem;
    padding: 1.5rem;
  }

  .call-header {
    grid-row: 1;
    grid-column: 1 / 3;
    margin: 0 0 1.25rem;
  }

  .call-main {
    grid-row: 2 / 4;
    grid-column: 2;
    margin: 0;
  }

  .call-screen--solo .call-main {
    grid-column: 1 / 3;
  }

  .call-others-title {
    grid-row: 2;
    grid-column: 1;
    margin: 0 0 0.75rem;
  }

  .call-others {
    grid-row: 3;
    grid-column: 1;
    flex-direction: column;
    gap: 0.75rem;
    height: auto;
    min-height: 0;
    padding: 0 1px;
    overflow-x: hidden;
    overflow-y: auto;
  }

  .call-tile,
  .call-others--scroll .call-tile {
    flex: 0 0 clamp(8.5rem, 20vh, 12rem);
    width: 100%;
    max-width: none;
  }

  .call-controls {
    grid-row: 4;
    grid-column: 1 / 3;
    justify-content: center;
    gap: 0.75rem;
    margin: 1.25rem 0 0;
  }
}

@media (max-height: 519.98px) {
  .call-header {
    min-height: 2.75rem;
  }

  .call-brand p {
    display: none;
  }

  .call-others {
    height: 5.25rem;
  }

  .call-others--scroll .call-tile {
    flex: 0 0 9.5rem;
  }

  .call-controls {
    justify-content: center;
    gap: 0.5rem;
    padding: 0.375rem 0.625rem;
  }
}

</style>

<!-- Unscoped: a host's own buttons in the `controls` slot use these classes too. -->
<style>
.call-control {
  display: flex;
  flex: 1 1 0;
  flex-direction: column;
  gap: clamp(0.25rem, 0.65dvh, 0.4375rem);
  align-items: center;
  justify-content: center;
  min-width: 0;
  color: #c6d4e1;
  font-size: 0.6875rem;
  font-weight: 600;
  text-align: center;
  white-space: nowrap;
}

/* Long labels wrap instead of running into the neighbouring control on narrow phones. */
.call-control > span {
  max-width: 100%;
  min-height: 2.4em;
  line-height: 1.2;
  white-space: normal;
  overflow-wrap: anywhere;
}

.call-control--lit {
  color: #ffc572;
}

.call-control--end {
  color: #f4a9ae;
}

.call-screen .call-control-button {
  position: relative;
  display: grid;
  place-items: center;
  width: clamp(2.75rem, min(12.5vw, 6.5dvh), 3.5rem);
  height: clamp(2.75rem, min(12.5vw, 6.5dvh), 3.5rem);
  padding: 0 !important;
  color: #eff6fb !important;
  border: 1px solid rgb(255 255 255 / 0.1) !important;
  border-radius: 19px !important;
  background: var(--background-control) !important;
  opacity: 1 !important;
  transition: transform 0.12s;
}

.call-screen .call-control-button:disabled {
  opacity: 0.4 !important;
  cursor: not-allowed !important;
  transform: none !important;
}

/* Keep the glyph centred independently of the host application's SVG and RTL rules. */
.call-screen .call-control-button > svg {
  position: absolute;
  top: 50%;
  left: 50%;
  display: block;
  flex: none;
  width: 1.5rem;
  height: 1.5rem;
  margin: 0;
  transform: translate(-50%, -50%);
}

.call-screen .call-control-button:active,
.call-screen .call-torch-float:active {
  transform: scale(0.94);
}

.call-screen .call-control-button--lit {
  color: #242c33 !important;
  border-color: #ffdb95 !important;
  background: var(--accent-yellow) !important;
  box-shadow: 0 4px 18px rgb(236 173 74 / 0.18);
}

.call-screen .call-control-button--end {
  color: #fff !important;
  border-color: var(--accent-danger-border) !important;
  border-radius: 20px !important;
  background: var(--accent-danger) !important;
  box-shadow: 0 5px 20px rgb(238 62 80 / 0.22);
}

@media (prefers-reduced-motion: reduce) {
  .call-screen .call-control-button {
    transition: none;
  }
}

.call-screen .call-control-button--open {
  border-color: rgb(255 255 255 / 0.28) !important;
  background: rgb(255 255 255 / 0.16) !important;
}

.call-screen .call-control-dot {
  position: absolute;
  inset-block-start: 0.375rem;
  inset-inline-end: 0.375rem;
  width: 0.5rem;
  height: 0.5rem;
  border-radius: 999px;
  background: var(--accent-yellow);
}

@media (min-width: 768px) {
  .call-screen .call-control {
    flex: 0 1 5.5rem;
  }

  .call-screen .call-control--more {
    display: none;
  }

  .call-screen .call-controls-extra {
    display: contents;
  }
}

@media (max-height: 519.98px) {
  .call-screen .call-control > span {
    display: none;
  }

  .call-screen .call-control-button {
    width: 2.5rem;
    height: 2.5rem;
    border-radius: 14px !important;
  }
}

@media (max-width: 767.98px) {
  .call-screen .call-controls {
    position: relative;
  }

  .call-screen .call-controls:not(:has(.call-controls-extra > *)) .call-control--more,
  .call-screen .call-controls-extra:not(.call-controls-extra--open) {
    display: none;
  }

  .call-screen .call-controls-extra--open {
    position: absolute;
    inset-inline: 0;
    bottom: calc(100% + 0.5rem);
    z-index: 5;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(4.5rem, 1fr));
    gap: 0.75rem 0.25rem;
    padding: 0.875rem 0.625rem 0.5rem;
    border: 1px solid rgb(255 255 255 / 0.086);
    border-radius: 22px;
    background: var(--background-panel);
    box-shadow: 0 -12px 32px rgb(0 0 0 / 0.32);
  }
}
</style>
