// LiveKit call handlers for demos, playgrounds, and local testing.
// Supports a real LiveKit server (via `url` + `token` / `getToken`) and broadcasts
// ongoing call state over BroadcastChannel so multiple tabs of the same browser stay in sync.
import type { CallE2EEOptions, CallHandlers, LiveKitTokenResult } from "../app/types";

export interface FakeCallHandlersOptions {
  /** LiveKit WebSocket URL (defaults to `ws://localhost:7880` or `?lkUrl=` query param). */
  url?: string;
  /** Static LiveKit participant token (or use `getToken` for per-channel tokens). */
  token?: string;
  /**
   * Local dev-only LiveKit API key & secret (e.g. `devkey` / `secret` with `livekit-server --dev`).
   * Never ship an API secret in production client code.
   */
  apiKey?: string;
  apiSecret?: string;
  /** Participant identity used when minting local dev tokens. */
  identity?: string;
  /** Custom async token fetcher; overrides `url`, `token`, and dev credentials when provided. */
  getToken?: (channelId: string) => Promise<LiveKitTokenResult>;
  /** BroadcastChannel name for syncing ongoing-call presence across browser tabs. */
  channelName?: string;
  /** Optional E2EE configuration (e.g. `{ sharedKey: "demo-secret" }`). */
  e2ee?: CallE2EEOptions;
  /** Logs LiveKit room and media events to the console. */
  debug?: boolean;
  /** Maximum participants per call. */
  maxParticipants?: number;
}

export interface FakeCallHandlers extends CallHandlers {
  /** History of call state events emitted by this tab. */
  stateEvents: Array<{ channelId: string; active: boolean; video: boolean }>;
  /** Subscribes to ongoing-call state events from other tabs on the BroadcastChannel. */
  onRemoteCallState: (
    callback: (event: { channelId: string; active: boolean; video: boolean }) => void,
  ) => () => void;
}

async function createDevLiveKitToken(
  apiKey: string,
  apiSecret: string,
  room: string,
  identity: string,
): Promise<string> {
  const b64url = (input: ArrayBuffer | Uint8Array | string) => {
    const bytes =
      typeof input === "string" ? new TextEncoder().encode(input) : new Uint8Array(input);
    let bin = "";
    for (const b of bytes) bin += String.fromCharCode(b);
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  };

  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const payload = b64url(
    JSON.stringify({
      iss: apiKey,
      sub: identity,
      name: identity,
      nbf: now,
      exp: now + 3600,
      video: {
        roomJoin: true,
        room,
        canPublish: true,
        canSubscribe: true,
        canPublishData: true,
      },
    }),
  );

  const signingInput = `${header}.${payload}`;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(apiSecret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(signingInput));
  return `${signingInput}.${b64url(sig)}`;
}

export function createLiveKitCallHandlers(
  options: FakeCallHandlersOptions = {},
): FakeCallHandlers {
  const channelName = options.channelName ?? "vue-parley-livekit-call";
  const bus = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel(channelName) : null;
  const stateEvents: Array<{ channelId: string; active: boolean; video: boolean }> = [];
  const listeners = new Set<(e: { channelId: string; active: boolean; video: boolean }) => void>();

  if (bus) {
    bus.onmessage = (e) => {
      const data = JSON.parse(e.data) as { channelId: string; active: boolean; video: boolean };
      listeners.forEach((cb) => cb(data));
    };
  }

  return {
    stateEvents,
    e2ee: options.e2ee,
    debug: options.debug,
    maxParticipants: options.maxParticipants,
    async getToken(channelId) {
      if (options.getToken) return options.getToken(channelId);
      const params =
        typeof location !== "undefined" ? new URLSearchParams(location.search) : null;
      const url = options.url ?? params?.get("lkUrl") ?? "ws://localhost:7880";
      let token = options.token ?? params?.get("lkToken") ?? "";
      if (!token && options.apiKey && options.apiSecret) {
        const identity = options.identity ?? `user-${Math.random().toString(36).slice(2, 8)}`;
        token = await createDevLiveKitToken(options.apiKey, options.apiSecret, channelId, identity);
      }
      if (!token) {
        throw new Error(
          "[vue-parley/fakes] LiveKit token is required. Pass `token`, `getToken`, or local `apiKey`/`apiSecret` to createLiveKitCallHandlers(), or add `?lkToken=<jwt>` to the URL.",
        );
      }
      return { url, token };
    },
    async onCallStateChange(event) {
      stateEvents.push(event);
      bus?.postMessage(JSON.stringify(event));
    },
    onRemoteCallState(callback) {
      listeners.add(callback);
      return () => {
        listeners.delete(callback);
      };
    },
  };
}
