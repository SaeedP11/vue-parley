<script setup lang="ts">
import Button from "primevue/button";
import BIcon from "~/components/global/BIcon.vue";
import useLocalI18n from "~/composables/useLocalI18n";
import { useVideoPlayerContext } from "~/composables/chat/useVideoPlayer";
import { mediaViewer } from "@i18n/locales";

const emit = defineEmits<{
  download: [];
}>();

const { t } = useLocalI18n(mediaViewer);
const { retryPlayback } = useVideoPlayerContext();
</script>

<template>
  <div
    class="flex max-w-88 flex-col items-center gap-y-4 rounded-2xl bg-white/5 p-6 text-center text-white/90 backdrop-blur-md ring-1 ring-white/15 shadow-2xl"
  >
    <div class="flex size-12 items-center justify-center rounded-full bg-white/10 text-white">
      <BIcon icon="PhWarningCircle" class="size-7" />
    </div>
    <p class="text-body-md text-white/85">{{ t("cantPlay") }}</p>
    <div class="flex flex-wrap items-center justify-center gap-2 pt-1">
      <Button
        size="small"
        severity="secondary"
        rounded
        class="bg-white/15! border-white/20! text-white! hover:bg-white/25!"
        @click="retryPlayback"
      >
        <BIcon icon="PhArrowsClockwise" class="size-4 me-1.5" />
        <span>{{ t("actions.retry") }}</span>
      </Button>
      <Button
        size="small"
        severity="secondary"
        variant="text"
        rounded
        class="text-white/85! hover:bg-white/15! hover:text-white!"
        @click="emit('download')"
      >
        <BIcon icon="PhDownloadSimple" class="size-4 me-1.5" />
        <span>{{ t("actions.download") }}</span>
      </Button>
    </div>
  </div>
</template>
