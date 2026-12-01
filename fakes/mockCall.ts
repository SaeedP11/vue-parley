import { markRaw, ref, type Ref } from "vue";
import type { CallMediaState, ParticipantStatus } from "../app/types";

export interface MockableCallSession {
  peers: {
    remoteNames: Ref<Record<string, string>>;
    remoteJoinedAt: Ref<Record<string, number | undefined>>;
    remoteMedia: Ref<Record<string, CallMediaState | undefined>>;
    peerStatus: Ref<Record<string, ParticipantStatus>>;
    remoteVideos: Ref<Record<string, { name: string; stream: MediaStream }>>;
    remoteScreens: Ref<Record<string, { name: string; stream: MediaStream }>>;
    remoteWhiteboards: Ref<Record<string, { name: string; stream: MediaStream }>>;
    remove: (remoteId: string) => void;
  };
  media: {
    localStream: Ref<MediaStream | null>;
    isVideoOn: Ref<boolean>;
  };
}
import {
  createMockMediaStream,
  type MockCameraVariant,
  type MockScreenVariant,
  type MockStreamHandle,
} from "./mockMedia";

export type MockPresetId =
  | "one-on-one-portrait"
  | "one-on-one-landscape"
  | "group-5"
  | "crowded-10"
  | "multi-presentation"
  | "edge-states";

export interface MockParticipantEntry {
  id: string;
  name: string;
  cameraVariant: MockCameraVariant | null;
  cameraOn: boolean;
  micOn: boolean;
  screenVariant: MockScreenVariant | null;
  hasWhiteboard: boolean;
  status: ParticipantStatus;
  orientation: "landscape" | "portrait" | "square" | "off";
}

interface InternalMockParticipant {
  id: string;
  name: string;
  cameraVariant: MockCameraVariant;
  cameraOn: boolean;
  micOn: boolean;
  screenVariant: MockScreenVariant | null;
  hasWhiteboard: boolean;
  status: ParticipantStatus;
  cameraHandle?: MockStreamHandle;
  screenHandle?: MockStreamHandle;
  whiteboardHandle?: MockStreamHandle;
}

const SAMPLE_NAMES = [
  "Sara Ahmadi",
  "Dr. Reza Karimi",
  "Nima Moradi",
  "Elena Rostova",
  "Ali Hosseini",
  "Mina Rahimi",
  "Kaveh Tehrani",
  "Parisa Nouri",
  "Sina Bahrami",
  "Tara Farhadi",
  "Omid Jafari",
  "Darya Mansouri",
];

export interface AddMockParticipantOptions {
  name?: string;
  cameraVariant?: MockCameraVariant;
  cameraOn?: boolean;
  micOn?: boolean;
  screenVariant?: MockScreenVariant | null;
  hasWhiteboard?: boolean;
  status?: ParticipantStatus;
}

export function createMockCallLab() {
  let currentSession: MockableCallSession | null = null;
  let seq = 0;
  let joinBase = Date.now();
  const internal = new Map<string, InternalMockParticipant>();
  const entries = ref<MockParticipantEntry[]>([]);
  const localMockHandle = ref<MockStreamHandle | null>(null);
  const localMockOrientation = ref<"landscape" | "portrait" | "square" | null>(null);

  const syncEntries = () => {
    entries.value = [...internal.values()].map((p) => ({
      id: p.id,
      name: p.name,
      cameraVariant: p.cameraOn ? p.cameraVariant : null,
      cameraOn: p.cameraOn,
      micOn: p.micOn,
      screenVariant: p.screenVariant,
      hasWhiteboard: p.hasWhiteboard,
      status: p.status,
      orientation: p.cameraOn && p.cameraHandle ? p.cameraHandle.orientation : "off",
    }));
  };

  const attachSession = (session: MockableCallSession | null) => {
    if (currentSession === session) return;
    clearAll();
    currentSession = session;
  };

  const syncPeer = (p: InternalMockParticipant) => {
    if (!currentSession) return;
    const { peers } = currentSession;
    peers.remoteNames.value[p.id] = p.name;
    if (!peers.remoteJoinedAt.value[p.id]) {
      peers.remoteJoinedAt.value[p.id] = ++joinBase;
    }
    peers.remoteMedia.value[p.id] = { audio: p.micOn, video: p.cameraOn };
    peers.peerStatus.value[p.id] = p.status;

    if (p.cameraOn && p.cameraHandle) {
      peers.remoteVideos.value[p.id] = {
        name: p.name,
        stream: markRaw(p.cameraHandle.stream),
      };
    } else {
      delete peers.remoteVideos.value[p.id];
    }

    if (p.screenVariant && p.screenHandle) {
      peers.remoteScreens.value[p.id] = {
        name: p.name,
        stream: markRaw(p.screenHandle.stream),
      };
    } else {
      delete peers.remoteScreens.value[p.id];
    }

    if (p.hasWhiteboard && p.whiteboardHandle) {
      peers.remoteWhiteboards.value[p.id] = {
        name: p.name,
        stream: markRaw(p.whiteboardHandle.stream),
      };
    } else {
      delete peers.remoteWhiteboards.value[p.id];
    }
  };

  const addParticipant = (opts: AddMockParticipantOptions = {}) => {
    if (!currentSession) return null;
    seq++;
    const id = `mock-${seq}:device`;
    const name = opts.name ?? SAMPLE_NAMES[(seq - 1) % SAMPLE_NAMES.length]!;
    const cameraVariant = opts.cameraVariant ?? "landscape";
    const cameraOn = opts.cameraOn ?? true;
    const micOn = opts.micOn ?? true;
    const screenVariant = opts.screenVariant ?? null;
    const hasWhiteboard = opts.hasWhiteboard ?? false;
    const status = opts.status ?? "connected";

    const entry: InternalMockParticipant = {
      id,
      name,
      cameraVariant,
      cameraOn,
      micOn,
      screenVariant,
      hasWhiteboard,
      status,
      cameraHandle: cameraOn
        ? markRaw(createMockMediaStream({ variant: cameraVariant, label: name }))
        : undefined,
      screenHandle: screenVariant
        ? markRaw(createMockMediaStream({ variant: screenVariant, label: name }))
        : undefined,
      whiteboardHandle: hasWhiteboard
        ? markRaw(createMockMediaStream({ variant: "whiteboard", label: name }))
        : undefined,
    };

    internal.set(id, entry);
    syncPeer(entry);
    syncEntries();
    return id;
  };

  const removeParticipant = (id: string) => {
    const entry = internal.get(id);
    if (!entry) return;
    entry.cameraHandle?.stop();
    entry.screenHandle?.stop();
    entry.whiteboardHandle?.stop();
    internal.delete(id);
    currentSession?.peers.remove(id);
    syncEntries();
  };

  const clearAll = () => {
    for (const id of [...internal.keys()]) {
      removeParticipant(id);
    }
    stopLocalMock();
  };

  const toggleCamera = (id: string) => {
    const entry = internal.get(id);
    if (!entry) return;
    entry.cameraOn = !entry.cameraOn;
    if (entry.cameraOn && !entry.cameraHandle) {
      entry.cameraHandle = markRaw(
        createMockMediaStream({ variant: entry.cameraVariant, label: entry.name }),
      );
    } else if (!entry.cameraOn && entry.cameraHandle) {
      entry.cameraHandle.stop();
      entry.cameraHandle = undefined;
    }
    syncPeer(entry);
    syncEntries();
  };

  const toggleMic = (id: string) => {
    const entry = internal.get(id);
    if (!entry) return;
    entry.micOn = !entry.micOn;
    syncPeer(entry);
    syncEntries();
  };

  const rotateCamera = (id: string) => {
    const entry = internal.get(id);
    if (!entry) return;
    if (!entry.cameraOn || !entry.cameraHandle) {
      entry.cameraOn = true;
      entry.cameraVariant = entry.cameraVariant === "portrait" ? "landscape" : "portrait";
      entry.cameraHandle = markRaw(
        createMockMediaStream({ variant: entry.cameraVariant, label: entry.name }),
      );
    } else {
      entry.cameraHandle.rotate();
    }
    syncPeer(entry);
    syncEntries();
  };

  const toggleScreen = (id: string, variant: MockScreenVariant = "screen-code") => {
    const entry = internal.get(id);
    if (!entry) return;
    if (entry.screenVariant) {
      entry.screenHandle?.stop();
      entry.screenHandle = undefined;
      entry.screenVariant = null;
    } else {
      entry.screenVariant = variant;
      entry.screenHandle = markRaw(
        createMockMediaStream({ variant, label: entry.name }),
      );
    }
    syncPeer(entry);
    syncEntries();
  };

  const toggleWhiteboard = (id: string) => {
    const entry = internal.get(id);
    if (!entry) return;
    if (entry.hasWhiteboard) {
      entry.whiteboardHandle?.stop();
      entry.whiteboardHandle = undefined;
      entry.hasWhiteboard = false;
    } else {
      entry.hasWhiteboard = true;
      entry.whiteboardHandle = markRaw(
        createMockMediaStream({ variant: "whiteboard", label: entry.name }),
      );
    }
    syncPeer(entry);
    syncEntries();
  };

  const cycleStatus = (id: string) => {
    const entry = internal.get(id);
    if (!entry) return;
    const order: ParticipantStatus[] = ["connected", "connecting", "unreachable"];
    const next = order[(order.indexOf(entry.status) + 1) % order.length]!;
    entry.status = next;
    syncPeer(entry);
    syncEntries();
  };

  const startLocalMock = (variant: MockCameraVariant = "landscape") => {
    if (!currentSession) return;
    localMockHandle.value?.stop();
    const handle = markRaw(createMockMediaStream({ variant, label: "You (Mock)" }));
    localMockHandle.value = handle;
    localMockOrientation.value = handle.orientation;
    currentSession.media.localStream.value = markRaw(handle.stream);
    currentSession.media.isVideoOn.value = true;
  };

  const rotateLocalMock = () => {
    if (!localMockHandle.value) return;
    localMockOrientation.value = localMockHandle.value.rotate();
  };

  const stopLocalMock = () => {
    if (localMockHandle.value) {
      localMockHandle.value.stop();
      localMockHandle.value = null;
      localMockOrientation.value = null;
    }
  };

  const applyPreset = (preset: MockPresetId) => {
    if (!currentSession) return;
    for (const id of [...internal.keys()]) {
      removeParticipant(id);
    }

    if (preset === "one-on-one-portrait") {
      addParticipant({ name: "Sara (Mobile)", cameraVariant: "portrait" });
    } else if (preset === "one-on-one-landscape") {
      addParticipant({ name: "Dr. Karimi (Desktop)", cameraVariant: "landscape" });
    } else if (preset === "group-5") {
      addParticipant({ name: "Sara Ahmadi", cameraVariant: "landscape" });
      addParticipant({ name: "Nima (Phone)", cameraVariant: "portrait", micOn: false });
      addParticipant({ name: "Elena Rostova", cameraVariant: "square" });
      addParticipant({ name: "Ali Hosseini", cameraOn: false, micOn: true });
    } else if (preset === "crowded-10") {
      const configs: AddMockParticipantOptions[] = [
        { cameraVariant: "landscape" },
        { cameraVariant: "portrait" },
        { cameraVariant: "square", micOn: false },
        { cameraOn: false },
        { cameraVariant: "landscape", micOn: false },
        { cameraVariant: "portrait" },
        { cameraOn: false, micOn: false },
        { cameraVariant: "landscape" },
        { cameraVariant: "portrait" },
      ];
      configs.forEach((c) => addParticipant(c));
    } else if (preset === "multi-presentation") {
      addParticipant({
        name: "Dr. Karimi",
        cameraVariant: "landscape",
        screenVariant: "screen-code",
      });
      addParticipant({
        name: "Sara Ahmadi",
        cameraVariant: "portrait",
        screenVariant: "screen-dashboard",
      });
      addParticipant({
        name: "Nima Moradi",
        cameraVariant: "square",
        hasWhiteboard: true,
      });
      addParticipant({
        name: "Elena Rostova",
        cameraVariant: "landscape",
        hasWhiteboard: true,
      });
      addParticipant({ name: "Ali Hosseini", cameraOn: false, micOn: false });
    } else if (preset === "edge-states") {
      addParticipant({ name: "Connected User", cameraVariant: "landscape", status: "connected" });
      addParticipant({ name: "Reconnecting User", cameraVariant: "portrait", status: "connecting" });
      addParticipant({ name: "Unreachable User", cameraOn: false, status: "unreachable" });
      addParticipant({ name: "Ultrawide Screen", cameraOn: false, screenVariant: "screen-ultrawide" });
      addParticipant({ name: "Tall Screen", cameraOn: false, screenVariant: "screen-tall" });
    }
  };

  return {
    entries,
    localMockActive: localMockHandle,
    localMockOrientation,
    attachSession,
    applyPreset,
    addParticipant,
    removeParticipant,
    clearAll,
    toggleCamera,
    toggleMic,
    rotateCamera,
    toggleScreen,
    toggleWhiteboard,
    cycleStatus,
    startLocalMock,
    rotateLocalMock,
    stopLocalMock,
  };
}
