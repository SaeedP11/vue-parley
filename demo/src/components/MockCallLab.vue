<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useCallStore } from "vue-parley";
import {
  createMockCallLab,
  type AddMockParticipantOptions,
  type MockPresetId,
} from "vue-parley/fakes";

const props = defineProps<{
  open: boolean;
}>();

const emit = defineEmits<{
  "update:open": [value: boolean];
}>();

const callStore = useCallStore();
const lab = createMockCallLab();
const minimized = ref(false);

const viewport = ref({ width: window.innerWidth, height: window.innerHeight });
const updateViewport = () => {
  viewport.value = { width: window.innerWidth, height: window.innerHeight };
};

onMounted(() => window.addEventListener("resize", updateViewport));
onBeforeUnmount(() => {
  window.removeEventListener("resize", updateViewport);
  lab.clearAll();
});

const breakpointLabel = computed(() => {
  const w = viewport.value.width;
  if (w < 640) return "mobile";
  if (w < 1024) return "tablet";
  return "desktop";
});

watch(
  () => callStore.session,
  (session) => {
    lab.attachSession(session);
  },
  { immediate: true },
);

async function ensureCallSession(): Promise<boolean> {
  if (!callStore.isActive) {
    callStore.startCall("c1", { video: true });
  }
  for (let i = 0; i < 30; i++) {
    if (callStore.session) {
      lab.attachSession(callStore.session);
      return true;
    }
    await nextTick();
    await new Promise((r) => setTimeout(r, 25));
  }
  return false;
}

async function runPreset(preset: MockPresetId) {
  const ready = await ensureCallSession();
  if (!ready) return;
  lab.applyPreset(preset);
}

async function addMedia(opts: AddMockParticipantOptions) {
  const ready = await ensureCallSession();
  if (!ready) return;
  lab.addParticipant(opts);
}

async function toggleLocalMock() {
  const ready = await ensureCallSession();
  if (!ready) return;
  if (lab.localMockActive.value) {
    lab.stopLocalMock();
  } else {
    lab.startLocalMock("landscape");
  }
}

const presets: { id: MockPresetId; label: string }[] = [
  { id: "one-on-one-portrait", label: "1:1 Portrait (9:16)" },
  { id: "one-on-one-landscape", label: "1:1 Landscape (16:9)" },
  { id: "group-5", label: "Group (5)" },
  { id: "crowded-10", label: "Crowded (10)" },
  { id: "multi-presentation", label: "Multi-Presentation" },
  { id: "edge-states", label: "Edge States" },
];
</script>

<template>
  <button
    v-if="!props.open && callStore.isActive"
    type="button"
    class="mock-lab-fab"
    data-testid="mock-lab-fab"
    @click="emit('update:open', true)"
  >
    <span>📹 Mock Call Lab</span>
    <span v-if="lab.entries.value.length" class="mock-lab-badge">{{ lab.entries.value.length }}</span>
  </button>

  <aside v-if="props.open" class="mock-lab" :class="{ 'mock-lab--mini': minimized }">
    <div class="mock-lab-header">
      <button class="mock-lab-title" type="button" @click="minimized = !minimized">
        <span>📹 Mock Call Lab</span>
        <span class="mock-lab-badge">{{ lab.entries.value.length }} mocks</span>
        <span class="mock-lab-vp">{{ viewport.width }}×{{ viewport.height }} ({{ breakpointLabel }})</span>
      </button>
      <div class="mock-lab-head-actions">
        <button type="button" class="mock-btn" @click="minimized = !minimized">
          {{ minimized ? "Expand" : "Minimize" }}
        </button>
        <button type="button" class="mock-btn" @click="emit('update:open', false)">✕</button>
      </div>
    </div>

    <div v-if="!minimized" class="mock-lab-body">
      <div class="mock-section">
        <div class="mock-label">Scenarios (auto-starts call)</div>
        <div class="mock-grid">
          <button
            v-for="p in presets"
            :key="p.id"
            type="button"
            class="mock-btn mock-btn--primary"
            @click="runPreset(p.id)"
          >
            {{ p.label }}
          </button>
        </div>
      </div>

      <div class="mock-section">
        <div class="mock-label">Add Mock Participant / Media</div>
        <div class="mock-grid">
          <button type="button" class="mock-btn" @click="addMedia({ cameraVariant: 'landscape' })">+ Landscape 16:9</button>
          <button type="button" class="mock-btn" @click="addMedia({ cameraVariant: 'portrait' })">+ Portrait 9:16</button>
          <button type="button" class="mock-btn" @click="addMedia({ cameraVariant: 'square' })">+ Square 1:1</button>
          <button type="button" class="mock-btn" @click="addMedia({ cameraOn: false })">+ Cam Off</button>
          <button type="button" class="mock-btn" @click="addMedia({ cameraVariant: 'landscape', screenVariant: 'screen-code' })">+ Code Screen</button>
          <button type="button" class="mock-btn" @click="addMedia({ cameraVariant: 'portrait', screenVariant: 'screen-dashboard' })">+ Dashboard Screen</button>
          <button type="button" class="mock-btn" @click="addMedia({ cameraOn: false, screenVariant: 'screen-ultrawide' })">+ Ultrawide Screen</button>
          <button type="button" class="mock-btn" @click="addMedia({ cameraOn: false, screenVariant: 'screen-tall' })">+ Tall Screen</button>
          <button type="button" class="mock-btn" @click="addMedia({ cameraVariant: 'landscape', hasWhiteboard: true })">+ Whiteboard</button>
        </div>
      </div>

      <div class="mock-section mock-row">
        <button type="button" class="mock-btn" @click="toggleLocalMock">
          {{ lab.localMockActive.value ? "Stop Mock Self Cam" : "Mock Self Cam" }}
        </button>
        <button
          v-if="lab.localMockActive.value"
          type="button"
          class="mock-btn"
          @click="lab.rotateLocalMock()"
        >
          Rotate Self ({{ lab.localMockOrientation.value }})
        </button>
        <button
          v-if="lab.entries.value.length"
          type="button"
          class="mock-btn mock-btn--danger"
          @click="lab.clearAll()"
        >
          Clear Mocks
        </button>
        <button
          v-if="callStore.isActive"
          type="button"
          class="mock-btn mock-btn--danger"
          @click="callStore.endCall()"
        >
          End Call
        </button>
      </div>

      <div v-if="lab.entries.value.length" class="mock-section">
        <div class="mock-label">Active Mock Participants ({{ lab.entries.value.length }})</div>
        <div class="mock-list">
          <div v-for="entry in lab.entries.value" :key="entry.id" class="mock-item">
            <div class="mock-item-info">
              <strong>{{ entry.name }}</strong>
              <span class="mock-item-meta">
                {{ entry.orientation }} · {{ entry.status }}
                <template v-if="entry.screenVariant"> · {{ entry.screenVariant }}</template>
                <template v-if="entry.hasWhiteboard"> · whiteboard</template>
              </span>
            </div>
            <div class="mock-item-actions">
              <button type="button" class="mock-mini-btn" @click="lab.toggleCamera(entry.id)">
                {{ entry.cameraOn ? "Cam✓" : "Cam✕" }}
              </button>
              <button type="button" class="mock-mini-btn" @click="lab.toggleMic(entry.id)">
                {{ entry.micOn ? "Mic✓" : "Mic✕" }}
              </button>
              <button type="button" class="mock-mini-btn" title="Rotate 90°" @click="lab.rotateCamera(entry.id)">
                ↻ 90°
              </button>
              <button type="button" class="mock-mini-btn" @click="lab.toggleScreen(entry.id)">
                {{ entry.screenVariant ? "Scr✓" : "Scr" }}
              </button>
              <button type="button" class="mock-mini-btn" @click="lab.toggleWhiteboard(entry.id)">
                {{ entry.hasWhiteboard ? "WB✓" : "WB" }}
              </button>
              <button type="button" class="mock-mini-btn" @click="lab.cycleStatus(entry.id)">
                {{ entry.status }}
              </button>
              <button type="button" class="mock-mini-btn mock-btn--danger" @click="lab.removeParticipant(entry.id)">
                ✕
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  </aside>
</template>

<style scoped>
.mock-lab {
  position: fixed;
  top: 3rem;
  right: 0.75rem;
  z-index: 9999;
  width: min(440px, calc(100vw - 1.5rem));
  max-height: calc(100vh - 4rem);
  display: flex;
  flex-direction: column;
  background: rgba(15, 23, 42, 0.94);
  color: #f8fafc;
  border: 1px solid rgba(148, 163, 184, 0.3);
  border-radius: 0.75rem;
  box-shadow: 0 18px 40px rgba(0, 0, 0, 0.45);
  backdrop-filter: blur(10px);
  font: 12px/1.4 system-ui, sans-serif;
}
.mock-lab--mini {
  width: auto;
}
.mock-lab-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  padding: 0.5rem 0.75rem;
  border-bottom: 1px solid rgba(148, 163, 184, 0.2);
}
.mock-lab--mini .mock-lab-header {
  border-bottom: none;
}
.mock-lab-title {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.4rem;
  background: none;
  border: none;
  color: inherit;
  font-weight: 600;
  cursor: pointer;
  padding: 0;
  text-align: left;
}
.mock-lab-badge {
  background: rgba(20, 184, 166, 0.25);
  color: #5eead4;
  padding: 0.1rem 0.45rem;
  border-radius: 999px;
  font-size: 11px;
}
.mock-lab-vp {
  color: #94a3b8;
  font-weight: 400;
  font-size: 11px;
}
.mock-lab-head-actions {
  display: flex;
  gap: 0.35rem;
}
.mock-lab-body {
  overflow-y: auto;
  padding: 0.75rem;
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}
.mock-section {
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
}
.mock-row {
  flex-direction: row;
  flex-wrap: wrap;
}
.mock-label {
  font-size: 11px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: #94a3b8;
}
.mock-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 0.35rem;
}
.mock-btn {
  padding: 0.3rem 0.55rem;
  border-radius: 0.4rem;
  border: 1px solid rgba(148, 163, 184, 0.3);
  background: rgba(30, 41, 59, 0.9);
  color: #e2e8f0;
  cursor: pointer;
  font-size: 11.5px;
}
.mock-btn:hover {
  background: rgba(51, 65, 85, 0.95);
}
.mock-btn--primary {
  background: rgba(13, 148, 136, 0.3);
  border-color: rgba(45, 212, 191, 0.45);
  color: #ccfbf1;
}
.mock-btn--danger {
  border-color: rgba(244, 63, 94, 0.45);
  color: #fecdd3;
}
.mock-list {
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
  max-height: 220px;
  overflow-y: auto;
}
.mock-item {
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
  padding: 0.45rem 0.55rem;
  background: rgba(30, 41, 59, 0.65);
  border: 1px solid rgba(148, 163, 184, 0.18);
  border-radius: 0.45rem;
}
.mock-item-info {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 0.5rem;
}
.mock-item-meta {
  font-size: 10.5px;
  color: #94a3b8;
}
.mock-item-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.25rem;
}
.mock-mini-btn {
  padding: 0.15rem 0.4rem;
  border-radius: 0.3rem;
  border: 1px solid rgba(148, 163, 184, 0.25);
  background: rgba(15, 23, 42, 0.85);
  color: #cbd5e1;
  cursor: pointer;
  font-size: 10.5px;
}
.mock-lab-fab {
  position: fixed;
  top: 4rem;
  right: 0.75rem;
  z-index: 9999;
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  padding: 0.4rem 0.75rem;
  border-radius: 999px;
  border: 1px solid rgba(148, 163, 184, 0.4);
  background: rgba(15, 23, 42, 0.9);
  color: #f8fafc;
  font: 600 12px/1.2 system-ui, sans-serif;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
  backdrop-filter: blur(8px);
  cursor: pointer;
}
.mock-lab-fab:hover {
  background: rgba(30, 41, 59, 0.96);
  border-color: rgba(148, 163, 184, 0.7);
}
</style>
