<script setup lang="ts">
/**
 * Everyone in the call, in a drawer from the inline end (the right, or the left in RTL): their
 * initial, name, microphone and camera, and whether they can't be reached (FR-013).
 */
import { computed } from "vue";
import Avatar from "primevue/avatar";
import BIcon from "~/components/global/BIcon.vue";
import Drawer from "primevue/drawer";
import useLocalI18n, { useDirection } from "~/composables/useLocalI18n";
import { chat } from "@i18n/locales";
import type { Participant } from "~/composables/call/session";
import { screenKey, whiteboardKey } from "~/composables/call/useCallMain";
import CallButton from "./CallButton.vue";
import CallIcon from "./CallIcon.vue";
import { callButtonDt, callDrawerDt, focusRing } from "./tokens";
import { avatarToneStyle, nameInitials } from "~/utils/avatar";

defineProps<{ participants: Participant[]; activeKey?: string }>();
const emit = defineEmits<{ select: [key: string] }>();
const visible = defineModel<boolean>("visible", { default: false });

const { t } = useLocalI18n(chat);
const { dir } = useDirection();
const position = computed(() => (dir.value === "rtl" ? "left" : "right"));

const nameOf = (p: Participant) => p.name || (p.isSelf ? t("chat.call.you") : "");
// No name (yourself, before your profile loads): no initials, the person icon.
const initialsOf = (p: Participant) => nameInitials(p.name);
const statusOf = (p: Participant) =>
  p.isSelf
    ? ""
    : p.status === "unreachable"
      ? t("chat.call.cantConnect", { name: nameOf(p) })
      : p.status === "recovering"
        ? t("chat.call.reconnecting")
        : p.status === "connecting"
          ? t("chat.call.connecting")
          : "";

const hasScreen = (p: Participant) => !!p.screen?.getVideoTracks().length;
const hasWhiteboard = (p: Participant) => !!p.whiteboard?.getVideoTracks().length;
</script>

<template>
  <Drawer
    v-model:visible="visible"
    :position="position"
    :dt="callDrawerDt"
    :show-close-icon="false"
    :dir="dir"
    class="vue-chat font-chat-family w-full! sm:w-80!"
    data-testid="call-people-list"
  >
    <template #header>
      <div class="flex w-full items-center justify-between gap-x-2">
        <h2 class="text-title-md text-white">
          {{ t("chat.call.people") }}
          <span class="ms-1 text-neutral-400">({{ participants.length }})</span>
        </h2>
        <CallButton
          icon="close"
          :label="t('chat.call.controls.closePeople')"
          :dt="callButtonDt"
          :text="false"
          icon-class="size-5"
          :class="['size-11!', focusRing]"
          data-testid="call-people-close"
          @click="visible = false"
        />
      </div>
    </template>

    <ul class="flex flex-col">
      <li
        v-for="p in participants"
        :key="p.id"
        data-testid="call-participant"
        :data-participant-id="p.id"
        class="flex min-h-14 items-center gap-x-3 rounded-xl px-2 py-2"
      >
        <Avatar
          :label="initialsOf(p) || undefined"
          shape="circle"
          class="shrink-0 font-semibold select-none"
          :style="avatarToneStyle(p.name, null, 'dark')"
        >
          <template v-if="!initialsOf(p)" #icon><BIcon icon="PhUser" class="size-1/2" /></template>
        </Avatar>
        <div class="min-w-0 flex-1">
          <p class="truncate text-body-md text-neutral-100">
            <bdi>{{ nameOf(p) }}</bdi>
            <span v-if="p.isSelf" class="text-neutral-400"> ({{ t("chat.call.you") }})</span>
          </p>
          <p
            v-if="statusOf(p)"
            :data-testid="p.status === 'unreachable' ? 'call-participant-unreachable' : undefined"
            class="truncate text-label-sm"
            :class="p.status === 'unreachable' ? 'text-red-400' : 'text-neutral-400'"
          >
            {{ statusOf(p) }}
          </p>
        </div>
        <!-- Dedicated media switchers & indicators -->
        <span class="flex shrink-0 items-center gap-x-1 text-neutral-300">
          <button
            v-if="hasScreen(p)"
            type="button"
            :aria-label="t('chat.call.stage.showScreenInMain', { name: nameOf(p) })"
            :aria-pressed="activeKey === screenKey(p.id)"
            class="inline-flex size-10 sm:size-8 items-center justify-center rounded-lg text-emerald-400 transition-colors hover:bg-white/10"
            :class="[focusRing, activeKey === screenKey(p.id) && 'bg-emerald-500/20 ring-1 ring-emerald-400/60']"
            data-testid="call-participant-screen"
            @click="emit('select', screenKey(p.id))"
          >
            <CallIcon name="presentToAll" class="size-5" />
          </button>
          <button
            v-if="hasWhiteboard(p)"
            type="button"
            :aria-label="t('chat.call.stage.showWhiteboardInMain', { name: nameOf(p) })"
            :aria-pressed="activeKey === whiteboardKey(p.id)"
            class="inline-flex size-10 sm:size-8 items-center justify-center rounded-lg text-indigo-400 transition-colors hover:bg-white/10"
            :class="[focusRing, activeKey === whiteboardKey(p.id) && 'bg-indigo-500/20 ring-1 ring-indigo-400/60']"
            data-testid="call-participant-whiteboard"
            @click="emit('select', whiteboardKey(p.id))"
          >
            <CallIcon name="whiteboard" class="size-5" />
          </button>
          <template v-if="p.media">
            <span
              role="img"
              :aria-label="p.media.audio ? t('chat.call.micOn') : t('chat.call.muted')"
              class="inline-flex size-10 sm:size-8 items-center justify-center"
              :class="!p.media.audio && 'text-red-400'"
            >
              <CallIcon :name="p.media.audio ? 'mic' : 'micOff'" class="size-5" />
            </span>
            <button
              type="button"
              :aria-label="t('chat.call.stage.showNameInMain', { name: nameOf(p) })"
              :aria-pressed="activeKey === p.id"
              class="inline-flex size-10 sm:size-8 items-center justify-center rounded-lg transition-colors hover:bg-white/10"
              :class="[focusRing, !p.media.video && 'text-red-400', activeKey === p.id && 'bg-sky-500/20 text-sky-300 ring-1 ring-sky-400/60']"
              data-testid="call-participant-camera"
              @click="emit('select', p.id)"
            >
              <CallIcon :name="p.media.video ? 'videocam' : 'videocamOff'" class="size-5" />
            </button>
          </template>
        </span>
      </li>
    </ul>
  </Drawer>
</template>
