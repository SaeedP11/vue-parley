<script setup lang="ts">
import { useCallStore } from "~/stores/callStore";
import { formatDuration } from "~/utils/format";
import useLocalI18n, { useDirection } from "~/composables/useLocalI18n";
import { chat } from "@i18n/locales";
import { computed, ref } from "vue";
import { useDraggable, useWindowSize } from "@vueuse/core";
import CallIcon from "./CallIcon.vue";
import { useCallMain } from "~/composables/call/useCallMain";
import CallStageVideo from "./CallStageVideo.vue";

/** The stage's minimized call: a draggable floating card, a compact strip on phones. */
const props = defineProps<{ title: string; featuredId?: string; beforeEnd?: () => unknown }>();

const { t, n } = useLocalI18n(chat);
const { dir } = useDirection();
const callStore = useCallStore();
const session = callStore.session!;
const { media } = session;

const participants = computed(() => session.participants.value);
// The same main view as the stage's, so a pick carries over both ways.
const mainView = useCallMain(session, () => props.featuredId);
const screenOwner = mainView.screenOwner;
const whiteboardOwner = mainView.whiteboardOwner;
const presentationOwner = computed(() => whiteboardOwner.value ?? screenOwner.value);
const main = computed(() => presentationOwner.value ?? mainView.person.value ?? participants.value[0]);
const pick = mainView.pick;
const nameOf = (person: (typeof participants.value)[number]) =>
  person.isSelf ? t("chat.call.you") : person.name || t("chat.call.stage.participant");
const stream = computed(() =>
  whiteboardOwner.value
    ? whiteboardOwner.value.whiteboard
    : screenOwner.value
      ? screenOwner.value.screen
      : main.value?.isSelf
        ? media.localStream.value
        : main.value?.camera,
);
const cameraOn = computed(() =>
  !!presentationOwner.value ||
  (main.value?.isSelf ? media.isVideoOn.value : main.value?.media?.video !== false && !!main.value?.camera?.getVideoTracks().length),
);
const personName = computed(() => (main.value ? nameOf(main.value) : t("chat.call.stage.participant")));
const name = computed(() =>
  whiteboardOwner.value
    ? whiteboardOwner.value.isSelf
      ? t("chat.call.stage.youAreSharingWhiteboard")
      : t("chat.call.stage.whiteboardTile", { name: personName.value })
    : !screenOwner.value
      ? personName.value
      : screenOwner.value.isSelf
        ? t("chat.call.stage.youArePresenting")
        : t("chat.call.stage.screenTile", { name: personName.value }),
);
const duration = computed(() => formatDuration(Math.max(0, Math.floor(callStore.elapsedTime))));

const card = ref<HTMLElement>();
const { width, height } = useWindowSize();
const { x, y, isDragging } = useDraggable(card, { initialValue: { x: 12, y: 96 }, preventDefault: true });
const style = computed(() => {
  const w = card.value?.offsetWidth ?? 0;
  const h = card.value?.offsetHeight ?? 0;
  return {
    left: `${Math.min(Math.max(0, x.value), Math.max(0, width.value - w))}px`,
    top: `${Math.min(Math.max(0, y.value), Math.max(0, height.value - h))}px`,
  };
});

const endCall = async () => {
  await props.beforeEnd?.();
  callStore.endCall();
};
</script>

<template>
  <div
    ref="card"
    :dir="dir"
    role="region"
    :aria-label="title"
    data-testid="call-stage-mini"
    :style="style"
    class="call-mini vue-chat font-chat-family"
    :class="isDragging && 'call-mini--dragging'"
  >
    <div class="call-mini-head">
      <span class="call-mini-avatar">{{ personName.charAt(0) }}</span>
      <div class="call-mini-title">
        <strong>{{ title }}</strong>
        <span>{{ duration }} · {{ t("chat.call.stage.peopleCount", { count: n(participants.length) }) }}</span>
      </div>
      <button
        type="button"
        class="call-mini-btn"
        :aria-label="t('chat.call.stage.returnToCall')"
        data-testid="call-stage-mini-expand"
        @pointerdown.stop
        @click="callStore.maximize()"
      >
        <CallIcon name="fullscreen" class="size-4.5" />
      </button>
      <button
        type="button"
        class="call-mini-btn call-mini-btn--end"
        :aria-label="t('chat.call.controls.endCall')"
        data-testid="call-stage-mini-end"
        @pointerdown.stop
        @click="endCall"
      >
        <CallIcon name="callEnd" class="size-4.5" />
      </button>
    </div>

    <div class="call-mini-video">
      <CallStageVideo v-if="cameraOn" :stream="stream" />
      <span v-else class="call-mini-off">{{ t("chat.call.cameraOff") }}</span>
      <span class="call-mini-name">{{ name }}</span>
    </div>

    <div
      v-if="participants.length > 1 || mainView.activePresentations.value.length > 0"
      class="call-mini-people"
      role="group"
      :aria-label="t('chat.call.stage.miniView')"
      data-testid="call-stage-mini-people"
    >
      <button
        v-for="p in mainView.activePresentations.value"
        :key="p.key"
        type="button"
        class="call-mini-person"
        :class="p.type === 'screen' ? 'text-emerald-400!' : 'text-indigo-400!'"
        :aria-pressed="mainView.key.value === p.key"
        @pointerdown.stop
        @click="pick(p.key)"
      >
        <CallIcon :name="p.type === 'screen' ? 'presentToAll' : 'whiteboard'" class="size-3 inline-block me-1" />
        {{ p.type === 'screen' ? t("chat.call.stage.screenTile", { name: nameOf(p.participant) }) : t("chat.call.stage.whiteboardTile", { name: nameOf(p.participant) }) }}
      </button>
      <button
        v-for="person in participants"
        :key="person.id"
        type="button"
        class="call-mini-person"
        :aria-pressed="!screenOwner && !whiteboardOwner && person.id === main?.id"
        :aria-label="t('chat.call.stage.showInMini', { name: nameOf(person) })"
        data-testid="call-stage-mini-person"
        @pointerdown.stop
        @click="pick(person.id)"
      >
        {{ nameOf(person) }}
      </button>
    </div>
  </div>
</template>

<style scoped>
.call-mini {
  position: fixed;
  z-index: 9999;
  width: min(22rem, calc(100vw - 1.5rem));
  padding: 0.75rem;
  border-radius: 1.25rem;
  background: #111822;
  color: #fff;
  outline: 1px solid rgb(255 255 255 / 0.12);
  box-shadow: 0 18px 50px rgb(2 6 14 / 0.45);
  cursor: grab;
  touch-action: none;
  user-select: none;
}

.call-mini--dragging {
  cursor: grabbing;
}

.call-mini-head {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.call-mini-title {
  display: flex;
  min-width: 0;
  flex: 1;
  flex-direction: column;
  align-items: flex-start;
  font-size: 0.75rem;
}

.call-mini-title span {
  color: rgb(255 255 255 / 0.6);
  font-size: 0.6875rem;
}

.call-mini-avatar,
.call-mini-btn {
  display: grid;
  flex-shrink: 0;
  width: 2.25rem;
  height: 2.25rem;
  place-items: center;
  border-radius: 0.75rem;
}

.call-mini-avatar {
  background: #2f4469;
  font-weight: 700;
}

.call-mini-btn {
  background: #2b3a47;
  cursor: pointer;
}

.call-mini-btn--end {
  background: #ef4a5f;
}

.call-mini-video {
  position: relative;
  height: 8rem;
  margin-top: 0.625rem;
  overflow: hidden;
  border-radius: 0.9rem;
  background: #1c2a36;
}

.call-mini-off {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  color: rgb(255 255 255 / 0.6);
  font-size: 0.75rem;
}

.call-mini-name {
  position: absolute;
  inset-inline-start: 0.5rem;
  bottom: 0.5rem;
  font-size: 0.75rem;
  font-weight: 700;
  text-shadow: 0 1px 4px rgb(0 0 0 / 0.6);
}

.call-mini-people {
  display: flex;
  gap: 0.375rem;
  margin-top: 0.5rem;
  overflow-x: auto;
  scrollbar-width: none;
}

.call-mini-person {
  flex-shrink: 0;
  max-width: 8rem;
  padding: 0.25rem 0.625rem;
  overflow: hidden;
  border-radius: 999px;
  background: #2b3a47;
  font-size: 0.6875rem;
  text-overflow: ellipsis;
  white-space: nowrap;
  cursor: pointer;
}

.call-mini-person[aria-pressed="true"] {
  background: #2f6fed;
  font-weight: 700;
}

@media (max-width: 640px) {
  .call-mini {
    width: min(15.5rem, calc(100vw - 1rem));
    padding: 0.5rem;
    border-radius: 1rem;
  }

  .call-mini-avatar,
  .call-mini-btn {
    width: 2.5rem;
    height: 2.5rem;
  }

  .call-mini-video {
    height: 5.5rem;
    margin-top: 0.5rem;
  }

  .call-mini-person {
    padding: 0.25rem 0.5rem;
  }
}
</style>
