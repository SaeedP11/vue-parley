import { defineStore, acceptHMRUpdate } from "pinia";
import { markRaw, ref, shallowRef } from "vue";
import type { CallHandlers } from "~/types";
import type { CallSession } from "~/composables/call/session";
import { maxParticipantsOf } from "~/composables/call/limits";
import { useAppToast } from "~/composables/useAppToast";
import { useStoreI18n } from "~/composables/useHostI18n";
import { useProfileStore } from "./profileStore";
import { chat } from "@i18n/locales";

export const useCallStore = defineStore("call-modal", () => {
  const { t } = useStoreI18n(chat);
  const { openToast } = useAppToast();
  const profileStore = useProfileStore();

  let handlers: CallHandlers | null = null;
  function setHandlers(val: CallHandlers) {
    handlers = val;
  }

  /**
   * The running call. Lives here, not in a component, so it survives the call view unmounting.
   * Null until its code has loaded: calling is fetched on first use.
   */
  const session = shallowRef<CallSession | null>(null);
  /** Bumped on every start/end, so a slow load can tell it was overtaken. */
  let attempt = 0;

  const timerInterval = ref<ReturnType<typeof setInterval> | null>(null);
  const channelId = ref<string | null>(null);
  const startTime = ref<number | null>(null);
  const isMinimized = ref(false);
  const isActive = ref(false);
  /** Whether the call bar offers screen sharing, from `createChat({ screenShare })`. */
  const canShareScreen = ref(true);
  const elapsedTime = ref(0);
  /** Whether the running call was started as a video call rather than a voice call. */
  const isVideoCall = ref(true);
  /** How the most recent call ended (`'replaced'` when another device of the same user took over). */
  const lastEndReason = ref<"ended" | "replaced" | null>(null);

  const stopTimer = () => {
    if (timerInterval.value) clearInterval(timerInterval.value);
    timerInterval.value = null;
    startTime.value = null;
  };

  const startTimer = () => {
    stopTimer();
    startTime.value = Date.now();
    timerInterval.value = setInterval(() => {
      elapsedTime.value = Math.floor(
        (Date.now() - (startTime.value || 0)) / 1000,
      );
    }, 1000);
  };

  /** Starts a call in conversation `id`; `video: false` joins with the camera off. */
  const startCall = async (id: string, { video = true }: { video?: boolean } = {}) => {
    // One call at a time; asking again just brings the running one back into view.
    if (isActive.value) {
      isMinimized.value = false;
      return;
    }
    if (!handlers) {
      throw new Error(
        "[vue-chat] No call handlers: pass `call` to createChat() or use provideCallHandlers()",
      );
    }

    // Whatever button asked: a full call is not joined, and the people in it notice nothing.
    if (ongoingCall(id)?.full) {
      openToast(t("chat.call.errors.callFull", { max: maxParticipantsOf(handlers) }), "error");
      return;
    }

    const callHandlers = handlers;
    const current = ++attempt;
    if (callHandlers.beforeStartCall) {
      const allowed = await callHandlers.beforeStartCall({ channelId: id, video });
      if (!allowed || current !== attempt || isActive.value) return;
    }

    lastEndReason.value = null;
    startTimer();
    channelId.value = id;
    isVideoCall.value = video;
    isActive.value = true;
    isMinimized.value = false;

    void import("~/composables/call/session").then(({ createCallSession }) => {
      if (current !== attempt) return; // ended or restarted while loading
      const call = createCallSession({
        handlers: callHandlers,
        channel: id,
        self: {
          id: profileStore.userId,
          name: () => profileStore.userName ?? "",
          avatar: () => profileStore.userAvatar,
        },
        notify: (key, params) => openToast(t(key, params), "error"),
        video,
        // Turned away from a call that filled up as we joined: let go of it here too.
        onFull: () => {
          if (current === attempt) endCall();
        },
        onReplaced: () => {
          if (current === attempt) endCall("replaced");
        },
      });
      // Streams and connections inside must not be made deeply reactive.
      session.value = markRaw(call);
      void call.start();
    });
  };

  const endCall = (reason: "ended" | "replaced" = "ended") => {
    attempt++;
    lastEndReason.value = reason;
    session.value?.end(reason);
    session.value = null;
    stopTimer();
    isActive.value = false;
    isMinimized.value = false;
    elapsedTime.value = 0;
    channelId.value = null;
  };

  const minimize = () => {
    isMinimized.value = true;
  };

  const maximize = () => {
    isMinimized.value = false;
  };

  /**
   * Calls running in conversations, as reported by the host:
   * channel → `{ count, video, until }`.
   */
  const ongoing = ref<
    Record<string, { count: number; video?: boolean; until: number }>
  >({});
  let sweepTimer: ReturnType<typeof setInterval> | undefined;

  const sweep = () => {
    const now = Date.now();
    for (const [channel, entry] of Object.entries(ongoing.value)) {
      if (entry.until <= now) delete ongoing.value[channel];
    }
    if (!Object.keys(ongoing.value).length) {
      clearInterval(sweepTimer);
      sweepTimer = undefined;
    }
  };

  /**
   * Feeds the store ongoing-call state for a conversation so the header can offer to join a
   * running LiveKit room.
   */
  const observeCall = (
    channel: string,
    state: { active: boolean; count?: number; video?: boolean },
  ) => {
    if (!channel) return;
    if (!state.active) {
      delete ongoing.value[channel];
      return;
    }
    ongoing.value[channel] = {
      count: Math.max(1, state.count ?? 1),
      video: state.video,
      until: Date.now() + 45_000,
    };
    sweepTimer ??= setInterval(sweep, 5_000);
  };

  /**
   * The call others are in on conversation `id`, if any: whether it is a video call, how many are
   * in it, and whether it has reached `maxParticipants`.
   */
  const ongoingCall = (id: string | null | undefined) => {
    const entry = id ? ongoing.value[id] : undefined;
    if (!entry) return null;
    const max = maxParticipantsOf(handlers);
    return {
      video: !!entry.video,
      count: entry.count,
      max,
      full: entry.count >= max,
    };
  };

  /** Ends a running call and forgets the calls heard of elsewhere, for the next signed-in user. */
  const reset = () => {
    endCall();
    clearInterval(sweepTimer);
    sweepTimer = undefined;
    ongoing.value = {};
  };

  return {
    session,
    isActive,
    isMinimized,
    canShareScreen,
    elapsedTime,
    channelId,
    isVideoCall,
    lastEndReason,
    setHandlers,
    startCall,
    endCall,
    minimize,
    maximize,
    observeCall,
    ongoingCall,
    reset,
  };
});

if (import.meta.hot) {
  import.meta.hot.accept(acceptHMRUpdate(useCallStore, import.meta.hot));
}
