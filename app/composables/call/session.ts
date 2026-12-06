import { computed, effectScope, markRaw, ref, shallowRef, watch } from "vue";
import {
  AudioPresets,
  ConnectionState,
  DisconnectReason,
  ExternalE2EEKeyProvider,
  isE2EESupported,
  Room,
  RoomEvent,
  ScreenSharePresets,
  Track,
  VideoPresets,
  type ByteStreamHandler,
  type LocalTrackPublication,
  type RemoteParticipant,
  type RemoteTrack,
  type RemoteTrackPublication,
  type RoomOptions,
  type TextStreamHandler,
} from "livekit-client";
import type {
  CallDataMessage,
  CallDataOptions,
  CallHandlers,
  CallMediaState,
  CallPhase,
  CallRpcHandler,
  ParticipantStatus,
} from "~/types";
import { createLogger, readDebugFlag } from "~/utils/logger";
import { useCallMedia } from "./media";
import { byJoinOrder, maxParticipantsOf } from "./limits";
import { registerLiveKitVideoTrack } from "./trackRegistry";
import { WHITEBOARD_QUALITY_PRESETS, type WhiteboardStreamQuality } from "~/components/whiteboard/types";

export interface CallSessionOptions {
  handlers: CallHandlers;
  channel: string;
  self: { id: string; name: () => string; avatar: () => Blob | undefined };
  /** Shows an error; `key` is a translation key, `params` its named values. */
  notify: (key: string, params?: Record<string, unknown>) => void;
  /** Join with the camera on (the default) or off, for a voice call. */
  video?: boolean;
  /** We turned out to be one too many for the call's cap and are leaving it (`phase` "full"). */
  onFull?: () => void;
  /** Disconnected because the same participant identity joined from another device. */
  onReplaced?: () => void;
}

/** One person (or device) in the call, the user included. */
export interface Participant {
  /** LiveKit participant identity (or local self identity). */
  id: string;
  /** User id associated with this participant. */
  userId: string;
  name: string;
  isSelf: boolean;
  /** When they entered the call (epoch ms). */
  joinedAt?: number;
  /** Their mic and camera state. */
  media?: CallMediaState;
  camera?: MediaStream;
  screen?: MediaStream;
  whiteboard?: MediaStream;
  status: ParticipantStatus;
  /** LiveKit-specific participant state. */
  isSpeaking?: boolean;
  metadata?: string;
  attributes?: Readonly<Record<string, string>>;
  isEncrypted?: boolean;
}

export interface RemoteStream {
  name: string;
  stream: MediaStream;
  videoTrack?: RemoteTrack;
  audioTrack?: RemoteTrack;
}

const WHITEBOARD_TRACK_NAME = "whiteboard";

const isMobile = () =>
  /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent) ||
  !!window.matchMedia?.("(max-width: 768px)").matches ||
  (navigator.maxTouchPoints > 1 && !!window.matchMedia?.("(pointer: coarse)").matches);

/**
 * One LiveKit call session, from joining to hanging up: room connection, E2EE, media tracks,
 * data channels, RPC, and participant state sync.
 */
export function createCallSession(opts: CallSessionOptions) {
  const { handlers, channel } = opts;
  const scope = effectScope(true);

  const debug = handlers.debug || readDebugFlag();
  const logger = createLogger("call", debug);
  const log = logger.debug;

  const maxParticipants = maxParticipantsOf(handlers);
  const joinedAt = Date.now();
  const selfId = opts.self.id;

  let ended = false;
  let e2eeWorker: Worker | null = null;

  const notified = new Set<string>();
  const notifyOnce = (key: string) => {
    if (notified.has(key) || ended) return;
    notified.add(key);
    opts.notify(key);
  };

  const room = shallowRef<Room | null>(null);
  const isConnected = ref(false);
  const isReconnecting = ref(false);
  const isE2EEEnabled = ref(false);
  const hadOthers = ref(false);
  const finalPhase = ref<"full" | "ended" | null>(null);
  const activeSpeakers = ref<string[]>([]);

  // Reactive remote participant state synced from LiveKit Room events.
  const remoteVideos = ref<Record<string, RemoteStream>>({});
  const remoteScreens = ref<Record<string, RemoteStream>>({});
  const remoteWhiteboards = ref<Record<string, RemoteStream>>({});
  const remoteNames = ref<Record<string, string>>({});
  const remoteJoinedAt = ref<Record<string, number | undefined>>({});
  const remoteMedia = ref<Record<string, CallMediaState | undefined>>({});
  const peerStatus = ref<Record<string, ParticipantStatus>>({});
  const remoteMeta = ref<
    Record<
      string,
      {
        metadata?: string;
        attributes?: Readonly<Record<string, string>>;
        isEncrypted?: boolean;
      }
    >
  >({});

  // Data listeners registered via session.onData()
  const dataListeners = new Set<(msg: CallDataMessage) => void>();
  const textDecoder = new TextDecoder();
  const textEncoder = new TextEncoder();

  // Track references for local publications so we can mute/unmute/replace/unpublish cleanly.
  let cameraPub: LocalTrackPublication | null = null;
  let micPub: LocalTrackPublication | null = null;
  let screenPub: LocalTrackPublication | null = null;
  let whiteboardPub: LocalTrackPublication | null = null;

  const media = useCallMedia({
    notify: notifyOnce,
    isMobile,
    onTrackAdded: (track, kind) => {
      if (ended || !room.value || !isConnected.value) return;
      void publishLocalMediaTrack(track, kind);
    },
  });

  async function publishLocalMediaTrack(track: MediaStreamTrack, kind: "video" | "audio") {
    const lkRoom = room.value;
    if (!lkRoom || ended) return;
    try {
      if (kind === "video") {
        if (cameraPub) await lkRoom.localParticipant.unpublishTrack(cameraPub.track!, false);
        cameraPub = await lkRoom.localParticipant.publishTrack(track, {
          source: Track.Source.Camera,
          name: "camera",
        });
        if (!media.isVideoOn.value) await cameraPub.mute();
      } else {
        if (micPub) await lkRoom.localParticipant.unpublishTrack(micPub.track!, false);
        micPub = await lkRoom.localParticipant.publishTrack(track, {
          source: Track.Source.Microphone,
          name: "microphone",
        });
        if (!media.isAudioOn.value) await micPub.mute();
      }
    } catch (err) {
      log("failed to publish local track", kind, err);
    }
  }

  function syncRemoteParticipant(p: RemoteParticipant) {
    const id = p.identity;
    remoteNames.value[id] = p.name || id;
    remoteJoinedAt.value[id] ??= p.joinedAt?.getTime();
    remoteMeta.value[id] = {
      metadata: p.metadata,
      attributes: p.attributes,
      isEncrypted: p.isEncrypted,
    };

    const camTracks: MediaStreamTrack[] = [];
    const screenTracks: MediaStreamTrack[] = [];
    const wbTracks: MediaStreamTrack[] = [];
    let camVideoTrack: RemoteTrack | undefined;
    let camAudioTrack: RemoteTrack | undefined;
    let screenVideoTrack: RemoteTrack | undefined;
    let screenAudioTrack: RemoteTrack | undefined;
    let wbVideoTrack: RemoteTrack | undefined;

    let audioOn = false;
    let videoOn = false;

    for (const pub of p.trackPublications.values()) {
      const track = pub.track as RemoteTrack | undefined;
      if (pub.source === Track.Source.Microphone) {
        audioOn = !pub.isMuted;
        if (track?.mediaStreamTrack) {
          camAudioTrack = track;
          camTracks.push(track.mediaStreamTrack);
        }
      } else if (pub.source === Track.Source.Camera) {
        videoOn = !pub.isMuted;
        if (track?.mediaStreamTrack) {
          camVideoTrack = track;
          camTracks.push(track.mediaStreamTrack);
        }
      } else if (pub.trackName === WHITEBOARD_TRACK_NAME) {
        if (track?.mediaStreamTrack) {
          wbVideoTrack = track;
          wbTracks.push(track.mediaStreamTrack);
        }
      } else if (pub.source === Track.Source.ScreenShare || pub.source === Track.Source.ScreenShareAudio) {
        if (track?.mediaStreamTrack) {
          if (pub.source === Track.Source.ScreenShare) screenVideoTrack = track;
          else screenAudioTrack = track;
          screenTracks.push(track.mediaStreamTrack);
        }
      } else if (track?.mediaStreamTrack) {
        camTracks.push(track.mediaStreamTrack);
      }
    }

    remoteMedia.value[id] = { audio: audioOn, video: videoOn };
    peerStatus.value[id] = isReconnecting.value ? "recovering" : "connected";

    if (camTracks.length) {
      const stream = new MediaStream(camTracks);
      if (camVideoTrack) registerLiveKitVideoTrack(stream, camVideoTrack);
      remoteVideos.value[id] = {
        name: p.name || id,
        stream,
        videoTrack: camVideoTrack,
        audioTrack: camAudioTrack,
      };
    } else {
      delete remoteVideos.value[id];
    }

    if (screenTracks.length) {
      const stream = new MediaStream(screenTracks);
      if (screenVideoTrack) registerLiveKitVideoTrack(stream, screenVideoTrack);
      remoteScreens.value[id] = {
        name: p.name || id,
        stream,
        videoTrack: screenVideoTrack,
        audioTrack: screenAudioTrack,
      };
    } else {
      delete remoteScreens.value[id];
    }

    if (wbTracks.length) {
      const stream = new MediaStream(wbTracks);
      if (wbVideoTrack) registerLiveKitVideoTrack(stream, wbVideoTrack);
      remoteWhiteboards.value[id] = {
        name: p.name || id,
        stream,
        videoTrack: wbVideoTrack,
      };
    } else {
      delete remoteWhiteboards.value[id];
    }
  }

  function removeRemoteParticipant(id: string) {
    delete remoteNames.value[id];
    delete remoteJoinedAt.value[id];
    delete remoteMedia.value[id];
    delete peerStatus.value[id];
    delete remoteVideos.value[id];
    delete remoteScreens.value[id];
    delete remoteWhiteboards.value[id];
    delete remoteMeta.value[id];
  }

  function syncAllParticipants() {
    const lkRoom = room.value;
    if (!lkRoom) return;
    for (const p of lkRoom.remoteParticipants.values()) {
      syncRemoteParticipant(p);
    }
    if (lkRoom.remoteParticipants.size > 0) {
      hadOthers.value = true;
    }
  }

  const participants = computed<Participant[]>(() => {
    const selfName = opts.self.name() || selfId;
    const speakerSet = new Set(activeSpeakers.value);
    const localP = room.value?.localParticipant;

    const selfEntry: Participant = {
      id: selfId,
      userId: opts.self.id,
      name: selfName,
      isSelf: true,
      joinedAt,
      media: { audio: media.isAudioOn.value, video: media.isVideoOn.value },
      camera: media.localStream.value ?? undefined,
      screen: media.screenStream.value ?? undefined,
      whiteboard: media.whiteboardStream.value ?? undefined,
      status: isReconnecting.value ? "recovering" : "connected",
      isSpeaking: speakerSet.has(selfId),
      metadata: localP?.metadata,
      attributes: localP?.attributes,
      isEncrypted: isE2EEEnabled.value,
    };

    const others: Participant[] = Object.keys(remoteNames.value).map((id) => ({
      id,
      userId: id,
      name: remoteNames.value[id] ?? id,
      isSelf: false,
      joinedAt: remoteJoinedAt.value[id],
      media: remoteMedia.value[id],
      camera: remoteVideos.value[id]?.stream,
      screen: remoteScreens.value[id]?.stream,
      whiteboard: remoteWhiteboards.value[id]?.stream,
      status: peerStatus.value[id] ?? "connected",
      isSpeaking: speakerSet.has(id),
      metadata: remoteMeta.value[id]?.metadata,
      attributes: remoteMeta.value[id]?.attributes,
      isEncrypted: remoteMeta.value[id]?.isEncrypted,
    }));

    return [selfEntry, ...others].sort(byJoinOrder);
  });

  const participantCount = computed(() => participants.value.length);

  const tileCount = computed(() =>
    participants.value.reduce(
      (n, p) =>
        n +
        1 +
        (p.screen?.getVideoTracks().length ? 1 : 0) +
        (p.whiteboard?.getVideoTracks().length ? 1 : 0),
      0,
    ),
  );

  const phase = computed<CallPhase>(() => {
    if (finalPhase.value) return finalPhase.value;
    if (!media.ready.value || !isConnected.value) return "connecting";
    return participants.value.length > 1 ? "active" : "waiting";
  });

  // Keep LiveKit track mute states in sync with media.ts toggles.
  scope.run(() => {
    watch(
      () => media.isAudioOn.value,
      (on) => {
        if (!micPub) return;
        if (on) void micPub.unmute();
        else void micPub.mute();
      },
    );

    watch(
      () => media.isVideoOn.value,
      (on) => {
        if (!cameraPub) return;
        if (on) void cameraPub.unmute();
        else void cameraPub.mute();
      },
    );
  });

  async function buildRoom(): Promise<Room> {
    const { publishDefaults, ...restRoomOptions } = handlers.roomOptions ?? {};
    const baseOptions: RoomOptions = {
      adaptiveStream: true,
      dynacast: true,
      publishDefaults: {
        simulcast: true,
        dtx: true,
        audioPreset: AudioPresets.speech,
        videoEncoding: VideoPresets.h720.encoding,
        screenShareEncoding: ScreenSharePresets.h1080fps15.encoding,
        ...publishDefaults,
      },
      ...restRoomOptions,
    };

    if (handlers.e2ee) {
      if (isE2EESupported() && typeof Worker !== "undefined") {
        const keyProvider = handlers.e2ee.keyProvider ?? new ExternalE2EEKeyProvider();
        if (handlers.e2ee.sharedKey && keyProvider instanceof ExternalE2EEKeyProvider) {
          await keyProvider.setKey(handlers.e2ee.sharedKey);
        }
        e2eeWorker =
          handlers.e2ee.worker ??
          new Worker(new URL("livekit-client/e2ee-worker", import.meta.url), {
            type: "module",
          });
        baseOptions.e2ee = { keyProvider, worker: e2eeWorker };
      } else {
        log("E2EE requested but not supported in this browser/context");
      }
    }

    const lkRoom = new Room(baseOptions);

    lkRoom
      .on(RoomEvent.ConnectionStateChanged, (state) => {
        isConnected.value = state === ConnectionState.Connected;
        isReconnecting.value =
          state === ConnectionState.Reconnecting || state === ConnectionState.SignalReconnecting;
        if (state === ConnectionState.Connected) {
          syncAllParticipants();
        }
      })
      .on(RoomEvent.ParticipantConnected, (p) => {
        log("participant connected:", p.identity);
        hadOthers.value = true;
        syncRemoteParticipant(p);
      })
      .on(RoomEvent.ParticipantDisconnected, (p) => {
        log("participant disconnected:", p.identity);
        removeRemoteParticipant(p.identity);
      })
      .on(RoomEvent.TrackSubscribed, (_track, _pub, p) => syncRemoteParticipant(p))
      .on(RoomEvent.TrackUnsubscribed, (_track, _pub, p) => syncRemoteParticipant(p))
      .on(RoomEvent.TrackPublished, (_pub, p) => syncRemoteParticipant(p))
      .on(RoomEvent.TrackUnpublished, (_pub, p) => syncRemoteParticipant(p))
      .on(RoomEvent.TrackMuted, (_pub, p) => {
        if ("identity" in p && p.identity !== lkRoom.localParticipant.identity) {
          syncRemoteParticipant(p as RemoteParticipant);
        }
      })
      .on(RoomEvent.TrackUnmuted, (_pub, p) => {
        if ("identity" in p && p.identity !== lkRoom.localParticipant.identity) {
          syncRemoteParticipant(p as RemoteParticipant);
        }
      })
      .on(RoomEvent.ParticipantNameChanged, (_name, p) => {
        if (p.identity !== lkRoom.localParticipant.identity) {
          syncRemoteParticipant(p as RemoteParticipant);
        }
      })
      .on(RoomEvent.ParticipantMetadataChanged, (_meta, p) => {
        if (p.identity !== lkRoom.localParticipant.identity) {
          syncRemoteParticipant(p as RemoteParticipant);
        }
      })
      .on(RoomEvent.ParticipantAttributesChanged, (_attrs, p) => {
        if (p.identity !== lkRoom.localParticipant.identity) {
          syncRemoteParticipant(p as RemoteParticipant);
        }
      })
      .on(RoomEvent.ActiveSpeakersChanged, (speakers) => {
        activeSpeakers.value = speakers.map((s) => s.identity);
      })
      .on(RoomEvent.DataReceived, (payload, participant, _kind, topic) => {
        let text: string | undefined;
        try {
          text = textDecoder.decode(payload);
        } catch {
          text = undefined;
        }
        const msg: CallDataMessage = {
          senderIdentity: participant?.identity ?? "",
          topic,
          payload,
          text,
        };
        dataListeners.forEach((cb) => cb(msg));
      })
      .on(RoomEvent.EncryptionError, (err) => {
        log("E2EE encryption error:", err);
      })
      .on(RoomEvent.Disconnected, (reason) => {
        isConnected.value = false;
        isReconnecting.value = false;
        if (reason === DisconnectReason.DUPLICATE_IDENTITY && !ended) {
          notifyOnce("chat.call.errors.replacedByAnotherDevice");
          end("replaced");
          opts.onReplaced?.();
        }
      });

    return lkRoom;
  }

  /** Connects to the LiveKit room, acquires camera/mic, and publishes initial tracks. */
  async function start() {
    if (ended) return;

    const mediaPromise = media
      .checkPermissions()
      .then(() => media.start({ video: opts.video ?? true }));

    try {
      const [{ url, token }, lkRoom] = await Promise.all([
        handlers.getToken(channel),
        buildRoom(),
      ]);
      if (ended) {
        void lkRoom.disconnect();
        return;
      }

      room.value = markRaw(lkRoom);
      await lkRoom.connect(url, token, handlers.connectOptions);
      if (ended) {
        void lkRoom.disconnect();
        return;
      }

      if (baseHasE2EE(lkRoom)) {
        await lkRoom.setE2EEEnabled(true);
        isE2EEEnabled.value = true;
      }

      // Enforce maxParticipants cap if configured.
      if (1 + lkRoom.remoteParticipants.size > maxParticipants) {
        finalPhase.value = "full";
        notifyOnce("chat.call.errors.callFull");
        opts.onFull?.();
        end();
        return;
      }

      isConnected.value = true;
      syncAllParticipants();
      void handlers.onCallStateChange?.({
        channelId: channel,
        active: true,
        video: opts.video ?? true,
      });

      await mediaPromise;
      if (ended) return;

      const stream = media.localStream.value;
      if (stream) {
        const audioTrack = stream.getAudioTracks()[0];
        const videoTrack = stream.getVideoTracks()[0];
        if (audioTrack) await publishLocalMediaTrack(audioTrack, "audio");
        if (videoTrack) await publishLocalMediaTrack(videoTrack, "video");
      }
    } catch (err) {
      log("failed to start LiveKit call:", err);
      notifyOnce("chat.call.errors.mediaInitError");
    }
  }

  function baseHasE2EE(lkRoom: Room) {
    return !!lkRoom.options.e2ee && isE2EESupported();
  }

  /** Starts or stops sharing the screen and publishes/unpublishes the track in LiveKit. */
  async function toggleScreenShare() {
    const lkRoom = room.value;
    if (media.isScreenSharing.value) {
      const track = media.stopScreenShare();
      if (lkRoom && screenPub?.track) {
        await lkRoom.localParticipant.unpublishTrack(screenPub.track, false);
        screenPub = null;
      }
      void track;
      return;
    }

    const stream = await media.startScreenShare(() => {
      if (lkRoom && screenPub?.track) {
        void lkRoom.localParticipant.unpublishTrack(screenPub.track, false);
        screenPub = null;
      }
    });
    if (!stream || ended || !lkRoom) return;
    const videoTrack = stream.getVideoTracks()[0];
    if (videoTrack) {
      screenPub = await lkRoom.localParticipant.publishTrack(videoTrack, {
        source: Track.Source.ScreenShare,
        name: "screen",
      });
    }
  }

  /** Publishes a canvas-captured whiteboard stream into the LiveKit room. */
  async function startWhiteboardShare(stream: MediaStream, quality: WhiteboardStreamQuality = "medium") {
    if (ended || !room.value) return;
    const preset = WHITEBOARD_QUALITY_PRESETS[quality] ?? WHITEBOARD_QUALITY_PRESETS.medium;
    const shared = media.startWhiteboardShare(stream, () => {
      void stopWhiteboardShare();
    });
    if (!shared || ended) return;
    const videoTrack = shared.getVideoTracks()[0];
    if (videoTrack) {
      whiteboardPub = await room.value.localParticipant.publishTrack(videoTrack, {
        source: Track.Source.Unknown,
        name: WHITEBOARD_TRACK_NAME,
        videoEncoding: {
          maxBitrate: preset.maxBitrate,
          maxFramerate: preset.fps,
        },
        degradationPreference: "maintain-resolution",
      });
    }
  }

  /** Updates the active whiteboard stream track and LiveKit sender encoding for a new quality preset. */
  async function setWhiteboardQuality(quality: WhiteboardStreamQuality, newStream: MediaStream | null) {
    if (ended) return;
    const preset = WHITEBOARD_QUALITY_PRESETS[quality] ?? WHITEBOARD_QUALITY_PRESETS.medium;
    if (newStream) {
      media.replaceWhiteboardStream(newStream, () => {
        void stopWhiteboardShare();
      });
    }
    const localTrack = whiteboardPub?.track;
    if (!localTrack || !room.value) return;
    const nextVideoTrack = newStream?.getVideoTracks()[0];
    if (nextVideoTrack) {
      await localTrack.replaceTrack(nextVideoTrack);
    }
    const sender = localTrack.sender;
    if (sender && typeof sender.getParameters === "function" && typeof sender.setParameters === "function") {
      try {
        const params = sender.getParameters();
        if (params.encodings?.length) {
          params.encodings = params.encodings.map((enc) => ({
            ...enc,
            maxBitrate: preset.maxBitrate,
            maxFramerate: preset.fps,
          }));
          await sender.setParameters(params);
        }
      } catch (err) {
        log("failed to update whiteboard sender encoding:", err);
      }
    }
  }

  async function stopWhiteboardShare() {
    const stream = media.stopWhiteboardShare();
    if (!stream) return;
    if (room.value && whiteboardPub?.track) {
      await room.value.localParticipant.unpublishTrack(whiteboardPub.track, false);
      whiteboardPub = null;
    }
  }

  async function replaceCameraTrack(track: MediaStreamTrack | null) {
    const stream = media.localStream.value;
    if (track && room.value && isConnected.value) {
      if (cameraPub?.track) {
        await cameraPub.track.replaceTrack(track);
      } else {
        await publishLocalMediaTrack(track, "video");
      }
    }
    return stream;
  }

  async function switchCamera(deviceId: string) {
    return replaceCameraTrack(await media.switchCamera(deviceId));
  }

  async function flipCamera() {
    return replaceCameraTrack(await media.flipCamera());
  }

  // --- LiveKit Data Channels, Text/Byte Streams, RPC, and State Sync ---

  async function sendData(payload: Uint8Array | string, options?: CallDataOptions) {
    const lkRoom = room.value;
    if (!lkRoom || !isConnected.value) return;
    const bytes = typeof payload === "string" ? textEncoder.encode(payload) : payload;
    await lkRoom.localParticipant.publishData(bytes as Uint8Array<ArrayBuffer>, {
      reliable: options?.reliable ?? true,
      topic: options?.topic,
      destinationIdentities: options?.destinationIdentities,
    });
  }

  function onData(handler: (msg: CallDataMessage) => void) {
    dataListeners.add(handler);
    return () => {
      dataListeners.delete(handler);
    };
  }

  async function sendText(text: string, topic?: string) {
    const lkRoom = room.value;
    if (!lkRoom || !isConnected.value) return;
    await lkRoom.localParticipant.sendText(text, topic ? { topic } : undefined);
  }

  async function sendFile(file: File, topic?: string) {
    const lkRoom = room.value;
    if (!lkRoom || !isConnected.value) return;
    await lkRoom.localParticipant.sendFile(file, topic ? { topic } : undefined);
  }

  function registerTextStreamHandler(topic: string, handler: TextStreamHandler) {
    room.value?.registerTextStreamHandler(topic, handler);
  }

  function registerByteStreamHandler(topic: string, handler: ByteStreamHandler) {
    room.value?.registerByteStreamHandler(topic, handler);
  }

  async function performRpc(
    destinationIdentity: string,
    method: string,
    payload: string,
    responseTimeout?: number,
  ) {
    const lkRoom = room.value;
    if (!lkRoom || !isConnected.value) {
      throw new Error("[vue-parley] Cannot perform RPC: LiveKit room is not connected");
    }
    return lkRoom.localParticipant.performRpc({
      destinationIdentity,
      method,
      payload,
      responseTimeout,
    });
  }

  function registerRpcMethod(method: string, handler: CallRpcHandler) {
    room.value?.registerRpcMethod(method, handler);
  }

  function unregisterRpcMethod(method: string) {
    room.value?.unregisterRpcMethod(method);
  }

  async function setMetadata(metadata: string) {
    await room.value?.localParticipant.setMetadata(metadata);
  }

  async function setAttributes(attributes: Record<string, string>) {
    await room.value?.localParticipant.setAttributes(attributes);
  }

  /** Leaves the LiveKit room, releases camera and mic, and cleans up resources. */
  function end(reason: "ended" | "replaced" = "ended") {
    if (ended) return;
    ended = true;
    finalPhase.value ??= "ended";

    if (media.isWhiteboardSharing.value) {
      void stopWhiteboardShare();
    }

    const lkRoom = room.value;
    room.value = null;
    isConnected.value = false;
    isReconnecting.value = false;
    dataListeners.clear();

    if (lkRoom) {
      void lkRoom.disconnect();
    }
    if (e2eeWorker && !handlers.e2ee?.worker) {
      e2eeWorker.terminate();
      e2eeWorker = null;
    }

    media.stopAll();
    scope.stop();

    void handlers.onCallStateChange?.({
      channelId: channel,
      active: false,
      video: opts.video ?? true,
      reason,
    });
  }

  return {
    room,
    media,
    peers: {
      remoteMedia,
      peerStatus,
      remoteNames,
      remoteVideos,
      remoteScreens,
      remoteWhiteboards,
    },
    channel,
    selfId,
    joinedAt,
    maxParticipants,
    participantCount,
    tileCount,
    participants,
    phase,
    hadOthers,
    activeSpeakers,
    isConnected,
    isReconnecting,
    isE2EEEnabled,
    start,
    end,
    toggleScreenShare,
    startWhiteboardShare,
    setWhiteboardQuality,
    stopWhiteboardShare,
    switchCamera,
    flipCamera,
    retryPeer: (_id: string) => {},
    // LiveKit data, streams, RPC, and state sync
    sendData,
    onData,
    sendText,
    sendFile,
    registerTextStreamHandler,
    registerByteStreamHandler,
    performRpc,
    registerRpcMethod,
    unregisterRpcMethod,
    setMetadata,
    setAttributes,
  };
}

export type CallSession = ReturnType<typeof createCallSession>;
