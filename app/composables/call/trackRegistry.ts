import type { RemoteTrack } from "livekit-client";

/** Maps a remote MediaStream created by `syncRemoteParticipant` back to its LiveKit video track. */
const streamVideoTracks = new WeakMap<MediaStream, RemoteTrack>();

export function registerLiveKitVideoTrack(stream: MediaStream, track: RemoteTrack): void {
  streamVideoTracks.set(stream, track);
}

export function getLiveKitVideoTrack(stream: MediaStream): RemoteTrack | undefined {
  return streamVideoTracks.get(stream);
}
