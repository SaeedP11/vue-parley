import { ref } from "vue";
import { useCallStore } from "~/stores/callStore";
import { useCallUi } from "./call/useCallUi";

/**
 * The view side of the running call, for Call.vue. The call itself (signalling, peers, media)
 * lives in the call store, so unmounting this view doesn't end it.
 */
export default function useCall({ layoutKey }: { layoutKey?: () => string } = {}) {
  const callStore = useCallStore();
  const session = callStore.session;
  if (!session) {
    throw new Error("[vue-chat] useCall() needs a running call: callStore.startCall() first");
  }
  const { media, peers } = session;

  const ui = useCallUi({
    localStream: media.localStream,
    screenStream: media.screenStream,
    remoteVideos: peers.remoteVideos,
    remoteScreens: peers.remoteScreens,
    remoteWhiteboards: peers.remoteWhiteboards,
    isMinimized: () => callStore.isMinimized,
    layoutKey,
  });

  async function switchCamera(deviceId: string) {
    refreshPreview(await session!.switchCamera(deviceId));
  }

  async function flipCamera() {
    refreshPreview(await session!.flipCamera());
  }

  function refreshPreview(stream: MediaStream | null) {
    // Same stream object with a new track: the preview has to be told, and Safari only listens
    // when srcObject actually changes.
    const el = ui.localVideo.value;
    if (stream && el) {
      el.srcObject = null;
      el.srcObject = stream;
      el.play().catch(() => {});
    }
  }

  return {
    // Call state
    participantCount: session.participantCount,
    tileCount: session.tileCount,
    participants: session.participants,
    phase: session.phase,
    hadOthers: session.hadOthers,
    maxParticipants: session.maxParticipants,
    remoteMedia: peers.remoteMedia,
    peerStatus: peers.peerStatus,
    remoteNames: peers.remoteNames,
    localStream: media.localStream,
    remoteVideos: peers.remoteVideos,
    remoteScreens: peers.remoteScreens,
    remoteWhiteboards: peers.remoteWhiteboards,
    // Local media
    cameras: media.cameras,
    microphones: media.microphones,
    isCameraAvailable: media.isCameraAvailable,
    isMicrophoneAvailable: media.isMicrophoneAvailable,
    facingMode: media.facingMode,
    canFlipCamera: media.canFlipCamera,
    isAudioOn: media.isAudioOn,
    isVideoOn: media.isVideoOn,
    isScreenSharing: media.isScreenSharing,
    isWhiteboardSharing: media.isWhiteboardSharing,
    whiteboardStream: media.whiteboardStream,
    canShareScreen: media.canShareScreen,
    isScreenShareStarting: media.isScreenShareStarting,
    isFlashlightOn: media.isFlashlightOn,
    isFlashlightSupported: media.isFlashlightSupported,
    toggleAudio: media.toggleAudio,
    toggleVideo: media.toggleVideo,
    toggleFlashlight: media.toggleFlashlight,
    toggleScreenShare: session.toggleScreenShare,
    startWhiteboardShare: session.startWhiteboardShare,
    stopWhiteboardShare: session.stopWhiteboardShare,
    switchCamera,
    flipCamera,
    endCall: callStore.endCall,
    // View
    showCameraModal: ref(false),
    showControls: ui.showControls,
    resetControlsTimeout: ui.resetControlsTimeout,
    isFullscreen: ui.isFullscreen,
    canFullscreen: ui.canFullscreen,
    toggleFullscreen: ui.toggleFullscreen,
    toggleRemote: ui.toggleRemote,
    videoPaused: ui.videoPaused,
    soundBlocked: ui.soundBlocked,
    enableSound: ui.enableSound,
    toggleVideoPause: ui.toggleVideoPause,
    localVideo: ui.localVideo,
    localScreen: ui.localScreen,
    remoteRefs: ui.remoteRefs,
    remoteScreenRefs: ui.remoteScreenRefs,
    remoteWhiteboardRefs: ui.remoteWhiteboardRefs,
    remoteParents: ui.remoteParents,
    reattach: ui.reattach,
    retryPeer: session.retryPeer,
    // LiveKit transport extras
    room: session.room,
    activeSpeakers: session.activeSpeakers,
    isConnected: session.isConnected,
    isReconnecting: session.isReconnecting,
    isE2EEEnabled: session.isE2EEEnabled,
    sendData: session.sendData,
    onData: session.onData,
    sendText: session.sendText,
    sendFile: session.sendFile,
    registerTextStreamHandler: session.registerTextStreamHandler,
    registerByteStreamHandler: session.registerByteStreamHandler,
    performRpc: session.performRpc,
    registerRpcMethod: session.registerRpcMethod,
    unregisterRpcMethod: session.unregisterRpcMethod,
    setMetadata: session.setMetadata,
    setAttributes: session.setAttributes,
  };
}
