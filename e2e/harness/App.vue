<script setup lang="ts">
import { ref } from "vue";
import {
  Call,
  ChatPage,
  useCallStore,
  useChatStore,
  useMediaStore,
  useMessagesStore,
} from "~/index";
import { backend, call } from "./backend";

const renderCall = ref(true);

// `stage=1` renders the call outside the chat page, with host stage options and a demo action.
const stage = new URLSearchParams(location.search).has("stage");
const lit = ref(false);
const stageOptions = {
  subtitle: "Video visit",
  featuredLabel: "Main view",
  get action() {
    return {
      label: "Light",
      icon: lit.value ? ("flashlightOn" as const) : ("flashlightOff" as const),
      active: lit.value,
      note: lit.value ? "Light is on" : "Light is off",
      command: () => (lit.value = !lit.value),
    };
  },
};

// `open=<id>` selects a conversation before the chat mounts, as a host routing straight to one does.
const open = new URLSearchParams(location.search).get("open");
if (open) useChatStore().setSelectedChat(open);

const callStore = useCallStore();

// Test hooks. Stores are created here rather than in main.ts: some need a component's setup.
Object.assign(window, {
  __harness: {
    // Live objects: specs flip `state.failNext*` and read `state.calls`.
    state: backend.state,
    stateEvents: call.stateEvents,
    chatStore: useChatStore(),
    messagesStore: useMessagesStore(),
    callStore,
    mediaStore: useMediaStore(),
    /** Mounts or unmounts the call view, as a host navigating away would. */
    setRenderCall: (value: boolean) => (renderCall.value = value),
    /** The running call as plain data: who is in it, its phase, and participant statuses. */
    session() {
      const session = callStore.session;
      if (!session) return null;
      return {
        selfId: session.selfId,
        phase: session.phase.value,
        participants: session.participants.value.map(({ camera, screen, ...p }) => ({
          ...p,
          hasCamera: !!camera,
          hasScreen: !!screen,
        })),
        peerStatus: { ...session.peers.peerStatus.value },
      };
    },
  },
});
</script>

<template>
  <div style="height: 100vh">
    <ChatPage :render-call="renderCall && !stage" />
    <Call v-if="stage && callStore.session && renderCall" :stage="stageOptions" />
  </div>
</template>
