// `vue-parley/fakes`: an in-memory backend for demos, playgrounds and tests. Not for
// production: nothing is persisted, and calls only reach other tabs of the same browser.
export { createFakeBackend } from "./backend";
export type { FakeBackend, FakeBackendOptions, FakeBackendState } from "./backend";
export { createLiveKitCallHandlers } from "./call";
export type { FakeCallHandlers, FakeCallHandlersOptions } from "./call";
export { demoData, e2eData } from "./data";
export type { FakeData } from "./data";
export { createMockMediaStream } from "./mockMedia";
export type {
  MockCameraVariant,
  MockMediaOptions,
  MockMediaVariant,
  MockScreenVariant,
  MockStreamHandle,
} from "./mockMedia";
export { createMockCallLab } from "./mockCall";
export type {
  AddMockParticipantOptions,
  MockableCallSession,
  MockParticipantEntry,
  MockPresetId,
} from "./mockCall";
