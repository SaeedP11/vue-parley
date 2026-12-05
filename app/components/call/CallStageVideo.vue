<script lang="ts">
import type { RemoteTrack } from "livekit-client";
import { getLiveKitVideoTrack } from "~/composables/call/trackRegistry";

// One <video> per stream, moved between the views that show it instead of rebuilt. A new element
// stays black until the stream's next frame, and an idle shared screen can send none for minutes.
const players = new WeakMap<MediaStream, HTMLVideoElement>();
const inUse = new WeakSet<HTMLVideoElement>();

function take(stream: MediaStream) {
  const cached = players.get(stream);
  if (cached && !inUse.has(cached)) return cached;
  // Already on screen elsewhere: this view gets an element of its own.
  const video = document.createElement("video");
  video.muted = true;
  video.autoplay = true;
  video.playsInline = true;
  if (!getLiveKitVideoTrack(stream)) {
    video.srcObject = stream;
  }
  if (!cached) players.set(stream, video);
  return video;
}
</script>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from "vue";
/** A muted view of a stream the call already holds: the call's own elements play the sound. */
const props = defineProps<{ stream?: MediaStream | null; mirrored?: boolean }>();
const emit = defineEmits<{ orientation: [value: "landscape" | "portrait"] }>();

const host = ref<HTMLElement>();
let video: HTMLVideoElement | null = null;
let attachedTrack: RemoteTrack | null = null;

const classes = () => `size-full bg-black object-contain${props.mirrored ? " -scale-x-100" : ""}`;

// Fires when the sender rotates their device: the track's frame size flips.
let last: "landscape" | "portrait" | undefined;
function onResize() {
  if (!video?.videoWidth) return;
  const value = video.videoWidth > video.videoHeight ? "landscape" : "portrait";
  // Let the viewer see the turn: spin from the old orientation into the new one.
  if (last && last !== value) {
    video.animate([{ rotate: value === "landscape" ? "-90deg" : "90deg", opacity: 0.6 }, { rotate: "0deg", opacity: 1 }], {
      duration: 450,
      easing: "ease-out",
    });
  }
  last = value;
  emit("orientation", value);
}

function release() {
  video?.removeEventListener("resize", onResize);
  if (attachedTrack && video) {
    attachedTrack.detach(video);
    attachedTrack = null;
  }
  last = undefined;
  if (video) inUse.delete(video);
  video = null;
}

function show() {
  if (!host.value || !props.stream) return;
  video = take(props.stream);
  inUse.add(video);
  const lkTrack = getLiveKitVideoTrack(props.stream);
  if (lkTrack) {
    // Attach via LiveKit so adaptiveStream observes element size and visibility.
    lkTrack.attach(video);
    attachedTrack = lkTrack;
  } else if (video.srcObject !== props.stream) {
    video.srcObject = props.stream;
  }
  video.addEventListener("resize", onResize);
  onResize();
  video.className = classes();
  host.value.append(video);
  if (video.paused) video.play().catch(() => undefined);
}

onMounted(show);
// Before the next view mounts, so it can take this element over.
onBeforeUnmount(release);

watch(
  () => props.stream,
  () => {
    video?.remove();
    release();
    show();
  },
);
watch(
  () => props.mirrored,
  () => video && (video.className = classes()),
);

// Flipping the camera keeps the stream and swaps its track: Safari only listens when srcObject changes.
defineExpose({
  refresh: () => {
    if (!video || attachedTrack) return;
    video.srcObject = null;
    video.srcObject = props.stream ?? null;
    video.play().catch(() => undefined);
  },
});
</script>

<template>
  <div ref="host" class="size-full" />
</template>
