<script setup lang="ts">
/**
 * Full-screen viewer for photos and videos, on PrimeVue's Galleria. A top bar carries who sent the
 * current item and when, the position, zoom, download and close; round arrows (on wider screens),
 * swipes and the arrow keys move through the items; thumbnails run along the bottom when they fit.
 * Photos zoom and pan (ViewerImage); videos play with their own controls (ViewerVideo).
 */
import { computed, onUnmounted, ref, useTemplateRef, watch } from "vue";
import Galleria from "primevue/galleria";
import { useEventListener } from "@vueuse/core";
import IconButton from "~/components/general/IconButton.vue";
import MediaThumb from "~/components/general/MediaThumb.vue";
import ViewerImage from "./viewer/ViewerImage.vue";
import ViewerVideo from "./viewer/ViewerVideo.vue";
import useLocalI18n, { useDirection } from "~/composables/useLocalI18n";
import { useDate } from "~/composables/useDate.js";
import { useHostLocale } from "~/composables/useHostI18n";
import { useMediaStore } from "~/stores/mediaStore";
import { mediaViewer } from "@i18n/locales";
import { ZOOM_MAX, ZOOM_MIN, type ViewerItem } from "~/utils/media";

const props = defineProps<{
  items: ViewerItem[];
  sender: string;
  /** Left out where the send time is unknown, e.g. the profile's media tab. */
  date?: Date;
}>();

// Galleria's strip never scrolls here, so past this many it is left out.
const MAX_THUMBNAILS = 10;

const mediaStore = useMediaStore();
const { t } = useLocalI18n(mediaViewer);
const { dir } = useDirection();
const { formatDateShort, formatTime } = useDate();

const isOpen = ref(false);
const activeIndex = ref(0);
const hasMany = computed(() => props.items.length > 1);
const active = computed(() => props.items[activeIndex.value]);
const showThumbnails = computed(() => hasMany.value && props.items.length <= MAX_THUMBNAILS);
const activeSender = computed(() => active.value?.sender ?? props.sender);
const sentOn = computed(() => {
  const date = active.value?.date ?? props.date;
  if (!date) return "";
  return t("sentOn", { day: formatDateShort(date), time: formatTime(date) });
});
const locale = useHostLocale();
const num = (n: number) => n.toLocaleString(locale.value);

const imageStage = useTemplateRef<InstanceType<typeof ViewerImage>>("imageStage");
const scale = ref(1);
const zoomed = computed(() => scale.value > 1.01);

watch(
  () => props.items,
  (items) => {
    if (activeIndex.value >= items.length) activeIndex.value = 0;
  },
);
watch(activeIndex, () => (scale.value = 1));

const go = (step: number) => {
  const next = activeIndex.value + step;
  if (next >= 0 && next < props.items.length) activeIndex.value = next;
};

/** A swipe or arrow key toward the reading direction's end moves forward. */
const goToward = (direction: "left" | "right") =>
  go((direction === "left") === (dir.value !== "rtl") ? 1 : -1);

useEventListener(window, "keydown", (event: KeyboardEvent) => {
  if (!isOpen.value || event.defaultPrevented) return;
  if ((event.target as HTMLElement | null)?.closest("input, textarea, [contenteditable='true']")) return;
  if ((event.target as HTMLElement | null)?.closest("[role='slider']")) return;
  // If in fullscreen video, let the video player handle arrow keys
  if (document.fullscreenElement) return;

  if (event.key === "ArrowLeft" && !event.shiftKey && hasMany.value) goToward("right");
  else if (event.key === "ArrowRight" && !event.shiftKey && hasMany.value) goToward("left");
  else if (event.key === "+" || event.key === "=") imageStage.value?.zoomStep(1);
  else if (event.key === "-") imageStage.value?.zoomStep(-1);
  else return;
  event.preventDefault();
});

const download = async () => {
  const item = active.value;
  if (!item) return;
  try {
    const blob = await mediaStore.download(item.url);
    const href = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = href;
    link.download =
      item.url.split("/").pop()?.split("?")[0] || (item.kind === "video" ? "video.mp4" : "image.jpg");
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(href);
  } catch (error) {
    console.error("Failed to download media:", error);
  }
};

// The browser's Back button closes the viewer instead of leaving the page.
const handlePopState = () => {
  isOpen.value = false;
};

watch(isOpen, (open) => {
  if (open) {
    window.history.pushState({ viewerOpen: true }, "");
    window.addEventListener("popstate", handlePopState);
    return;
  }
  window.removeEventListener("popstate", handlePopState);
  if (window.history.state?.viewerOpen) window.history.back();
});

onUnmounted(() => {
  window.removeEventListener("popstate", handlePopState);
  if (isOpen.value && window.history.state?.viewerOpen) window.history.back();
});

defineExpose({
  open: (index: number) => {
    activeIndex.value = index;
    isOpen.value = true;
  },
  close: () => {
    isOpen.value = false;
  },
  download,
});

const NAV =
  "absolute! top-1/2! z-10 hidden! size-12! -translate-y-1/2 items-center justify-center rounded-full! bg-white/10! text-white! backdrop-blur-md transition-colors hover:bg-white/20! md:flex! disabled:invisible!";

const pt = computed(() => ({
  mask: {
    class: "vue-chat bg-black/95! backdrop-blur-sm",
    // Teleported to <body>, so it does not inherit the chat's direction.
    dir: dir.value,
    "data-testid": "image-viewer",
    "data-open": String(isOpen.value),
  },
  root: { class: "relative flex! h-dvh w-dvw flex-col border-0! rounded-none! bg-transparent!" },
  closeButton: { class: "hidden!" },
  header: { class: "absolute inset-x-0 top-0 z-20" },
  content: { class: "min-h-0 flex-1 bg-transparent!" },
  itemsContainer: { class: "h-full" },
  items: { class: "h-full" },
  item: { class: "h-full" },
  prevButton: { class: `${NAV} start-6! end-auto! rtl:left-auto! rtl:right-6!`, "aria-label": t("actions.previous") },
  nextButton: { class: `${NAV} end-6! start-auto! rtl:right-auto! rtl:left-6!`, "aria-label": t("actions.next") },
  // Every thumbnail fits (albums hold at most 10), so they sit together instead of scrolling.
  // Phones go without: the counter and swiping cover it, and ten would not fit.
  thumbnails: { class: "hidden! shrink-0 pb-3 md:block!" },
  thumbnailContent: { class: "justify-center bg-transparent! p-2!" },
  thumbnailPrevButton: { class: "hidden!" },
  thumbnailNextButton: { class: "hidden!" },
  thumbnailsViewport: { class: "w-auto! max-w-full grow-0!" },
  // Galleria reverses the strip in RTL for its scrolling; ours never scrolls, so it reads naturally.
  thumbnailItems: { class: "rtl:flex-row!" },
  thumbnailItem: { class: "flex-[0_0_auto]! opacity-100! p-1!" },
}));
</script>

<template>
  <Galleria
    v-model:visible="isOpen"
    v-model:active-index="activeIndex"
    :value="items"
    full-screen
    :dir="dir"
    :show-thumbnails="showThumbnails"
    :show-item-navigators="hasMany"
    :num-visible="Math.min(items.length, MAX_THUMBNAILS)"
    :pt="pt"
  >
    <template #header>
      <div
        class="flex items-start justify-between gap-x-4 bg-linear-to-b from-black/70 to-transparent px-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-10 text-white md:px-5"
      >
        <div class="min-w-0 ps-1">
          <div class="truncate text-label-md" data-testid="viewer-sender">{{ activeSender }}</div>
          <div v-if="sentOn" class="truncate text-body-sm text-white/70">{{ sentOn }}</div>
        </div>
        <div class="flex shrink-0 items-center gap-x-1">
          <span
            v-if="hasMany"
            data-testid="viewer-counter"
            class="me-2 rounded-full bg-white/10 px-2.5 py-1 text-label-sm tabular-nums"
          >
            {{ t("counter", { current: num(activeIndex + 1), total: num(items.length) }) }}
          </span>
          <template v-if="active?.kind === 'image'">
            <IconButton
              icon="PhMagnifyingGlassMinus"
              :label="t('actions.zoomOut')"
              :disabled="scale <= ZOOM_MIN + 0.01"
              class="text-white! hover:bg-white/10! disabled:opacity-40!"
              @click="imageStage?.zoomStep(-1)"
            />
            <IconButton
              icon="PhMagnifyingGlassPlus"
              :label="t('actions.zoomIn')"
              :disabled="scale >= ZOOM_MAX - 0.01"
              class="text-white! hover:bg-white/10! disabled:opacity-40!"
              @click="imageStage?.zoomStep(1)"
            />
          </template>
          <IconButton
            v-if="zoomed"
            icon="PhCornersIn"
            :label="t('actions.resetZoom')"
            class="text-white! hover:bg-white/10!"
            @click="imageStage?.reset()"
          />
          <IconButton
            icon="PhDownloadSimple"
            :label="t('actions.download')"
            class="text-white! hover:bg-white/10!"
            @click="download"
          />
          <IconButton
            icon="PhX"
            :label="t('actions.close')"
            class="text-white! hover:bg-white/10!"
            data-testid="viewer-close"
            @click="isOpen = false"
          />
        </div>
      </div>
    </template>

    <template #item="{ item }">
      <div
        class="flex size-full items-center justify-center pt-16 pb-[env(safe-area-inset-bottom)] md:px-18 md:pb-0"
        @click.self="isOpen = false"
      >
        <ViewerImage
          v-if="item.kind === 'image'"
          ref="imageStage"
          :key="item.url"
          :src="item.url"
          @swipe="goToward"
          @zoomed="scale = $event"
          @dismiss="isOpen = false"
        />
        <ViewerVideo
          v-else
          :key="item.url"
          :src="item.url"
          :has-multiple-items="hasMany"
          :show-thumbnails="showThumbnails"
          @swipe="goToward"
          @download="download"
        />
      </div>
    </template>

    <template #previousitemicon>
      <BIcon icon="PhCaretLeft" class="size-6 rtl:-scale-x-100" />
    </template>
    <template #nextitemicon>
      <BIcon icon="PhCaretLeft" class="size-6 -scale-x-100 rtl:scale-x-100" />
    </template>

    <template #thumbnail="{ item }">
      <MediaThumb
        :item="item"
        badge="sm"
        :show-duration="false"
        class="size-12 rounded-lg ring-offset-2 ring-offset-black transition md:size-14"
        :class="item === active ? 'opacity-100 ring-2 ring-white' : 'opacity-50 hover:opacity-80'"
      />
    </template>
  </Galleria>
</template>
