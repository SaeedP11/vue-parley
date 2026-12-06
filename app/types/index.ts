import type { RoomConnectOptions, RoomOptions } from "livekit-client";
import type { BaseKeyProvider } from "livekit-client";

export type ThemeMode = "light" | "dark";

export interface CallMember extends Contact {
  stream: MediaStream | null;
  isScreenSharing: boolean;
  isCameraOn: boolean;
  isSpeaking: boolean;
  isMuted: boolean;
}

export type status = "pending" | "approved" | "rejected" | "expired";
export type ServicePresence = "online" | "on-site";
export type UserRoleKey = "user" | "employee" | "business" | "support";
export type StateKeys = "" | "online" | "ended" | "active";
export type MessageType = "text" | "image" | "file" | "voice" | "video" | "event";

export interface ChatEvent {
  type: string;
  actorId?: string;
  actorName?: string;
  targetId?: string;
  targetName?: string;
  duration?: number;
  callType?: "video" | "voice";
  messageId?: string;
  [key: string]: any;
}

/** One photo or video of an album. */
export interface MediaItem {
  url: string;
  kind: "image" | "video";
  size?: number;
}

export interface Message {
  id: string;
  conversationId: string;
  date: Date;
  type: MessageType;
  text?: string;
  /** Photos of an album. A host that also sends videos uses `media` instead. */
  imageUrl?: string[];
  /**
   * The album's photos and videos, in order, on a message of type `image`. Takes precedence over
   * `imageUrl`, which senders still fill with just the photos. A round video note is `videoUrl`.
   */
  media?: MediaItem[];
  /** Local send preference; only explicitly selected media is compressed. */
  compressMedia?: boolean;
  fileUrl?: string;
  fileName?: string;
  fileSize?: number;
  voiceUrl?: string;
  videoUrl?: string;
  isEdited: boolean;
  senderId: string;
  /** The actual sender in a group conversation, resolved by the host from persisted membership. */
  sender?: Pick<Contact, "id" | "name" | "lastName" | "imageUrl">;
  isSent: boolean;
  /** Set when the last send attempt failed, so the bubble can offer a retry. */
  isFailed?: boolean;
  isRead: boolean;
  repliedTo?: Message;
  request?: string;
  /** System or chat event represented as a centered label message. */
  event?: ChatEvent;
}

export interface Contact {
  id: string;
  name: string;
  lastName: string;
  isOnline: boolean;
  /** Omit when unknown; the header then hides the "last seen" line. */
  lastSeen?: Date;
  imageUrl: string;
  nationalCode?: string;
  phoneNumber?: string;
  isActive: boolean;
  birthDate: Date;
  lastMessage?: Message;
  /**
   * When the conversation last changed. The row shows it, and the lists sort by it, when there is
   * no `lastMessage`.
   */
  lastActivity?: Date;
  /** How many members the conversation has, for the call's "connected of total". */
  memberCount?: number;
  /**
   * A short label on the row that tells conversations with the same person apart, such as the
   * service it is about.
   */
  tag?: string;
  unreadCount?: number;
  serviceType?: "video-call" | "voice-call" | "chat";
  /**
   * Set while calls can't be started, e.g. outside the provider's service hours: the call buttons
   * stay visible but disabled, with this text as the reason.
   */
  callsUnavailable?: string;
  userType: UserRoleKey[];
}

export interface ChatFilter {
  key: StateKeys;
  label: string;
}

export interface ExtendedMessage extends Message {
  prevMessage?: Message;
  nextMessage?: Message;
  isFirstInDate: boolean;
  contact?: Contact;
}

export interface ChatProvider {
  fetchContacts: () => Promise<Contact[]>;
}

export type CallKind = "voice-call" | "video-call";

export interface LiveKitTokenResult {
  /** LiveKit server WebSocket URL (e.g. `wss://your-project.livekit.cloud`). */
  url: string;
  /** LiveKit participant access token (JWT). */
  token: string;
}

export interface CallE2EEOptions {
  /** Shared passphrase or raw key material for LiveKit end-to-end encryption. */
  sharedKey?: string | ArrayBuffer;
  /** Custom LiveKit key provider; defaults to `ExternalE2EEKeyProvider` when `sharedKey` is set. */
  keyProvider?: BaseKeyProvider;
  /** Custom E2EE Web Worker; defaults to `livekit-client/e2ee-worker` when omitted. */
  worker?: Worker;
}

export interface CallDataOptions {
  reliable?: boolean;
  topic?: string;
  destinationIdentities?: string[];
}

export interface CallDataMessage {
  senderIdentity: string;
  topic?: string;
  payload: Uint8Array;
  /** UTF-8 decoded text when the payload is valid text. */
  text?: string;
}

export interface CallRpcInvocation {
  callerIdentity: string;
  payload: string;
  responseTimeout: number;
}

export type CallRpcHandler = (data: CallRpcInvocation) => Promise<string>;

export interface CallHandlers {
  /**
   * Fetches the LiveKit server URL and participant token for joining conversation `channelId`.
   */
  getToken: (channelId: string) => Promise<LiveKitTokenResult>;
  /** Optional LiveKit `RoomOptions` (e.g. `adaptiveStream`, `dynacast`, `publishDefaults`). */
  roomOptions?: RoomOptions;
  /** Optional LiveKit `RoomConnectOptions` (e.g. `autoSubscribe`, `rtcConfig`). */
  connectOptions?: RoomConnectOptions;
  /** Optional end-to-end encryption configuration. */
  e2ee?: CallE2EEOptions;
  /**
   * Optional pre-flight guard called before starting or joining a call.
   * Return `false` to cancel (e.g. after a handoff confirmation dialog is declined).
   */
  beforeStartCall?: (event: {
    channelId: string;
    video: boolean;
  }) => boolean | Promise<boolean>;
  /**
   * Optional hook invoked when this client starts or ends a call, allowing hosts to
   * broadcast ongoing call state to members outside the LiveKit room.
   */
  onCallStateChange?: (event: {
    channelId: string;
    active: boolean;
    video: boolean;
    /** `'replaced'` when disconnected because the same identity joined from another device. */
    reason?: "ended" | "replaced";
  }) => void | Promise<void>;
  /** Logs LiveKit room, track, data, and media events to the console. */
  debug?: boolean;
  /** Most participants in one call. Default 4, minimum 2. */
  maxParticipants?: number;
}

/** How a call's connection to one other participant is doing. */
export type ParticipantStatus = "connecting" | "connected" | "recovering" | "unreachable";

/**
 * Where the user's own call is: getting media (`connecting`), alone (`waiting`), with someone
 * (`active`), turned away because it was full (`full`), or over (`ended`).
 */
export type CallPhase = "connecting" | "waiting" | "active" | "full" | "ended";

/** Whether a participant's microphone and camera are on, as they announced it. */
export interface CallMediaState {
  audio: boolean;
  video: boolean;
}

export interface FetchContactsParams {
  page: number;
  pageSize: number;
  state: StateKeys;
  search?: string;
}

export interface ContactsPage {
  data: Contact[];
  hasNextPage: boolean;
}

export interface ChatHandlers {
  fetchConversations(params: FetchContactsParams): Promise<ContactsPage>;
  deleteConversation(id: string): Promise<void>;
  /** Optional; the "end conversation" action is only offered when provided. */
  endConversation?(id: string): Promise<void>;
}

export interface MediaDownloadOptions {
  signal?: AbortSignal;
  onProgress?: (percent: number) => void;
}

export interface MediaHandlers {
  download(url: string, opts?: MediaDownloadOptions): Promise<Blob>;
  getFileSize(url: string): Promise<number | null>;
}

export interface UploadProgressEvent {
  uploaded: number;
  total: number;
  progress: number;
}

export interface SendMessageOptions {
  onProgress?: (e: UploadProgressEvent) => void;
  signal?: AbortSignal;
}

export interface FetchMessagesParams {
  conversationId: string;
  page: number;
  pageSize: number;
}

/** Someone who has read one of the viewer's messages. */
export interface MessageReader {
  /** The reader's user id. */
  id: string;
  name: string;
  lastName?: string;
  imageUrl?: string;
  /**
   * When the reader last caught up on the conversation. That is when they read the newest message
   * they have seen, so for an older message it can be later than when they actually read it.
   */
  readAt?: Date;
}

export interface MessagesHandlers {
  sendMessage(msg: Message, opts?: SendMessageOptions): Promise<Message>;
  editMessage(id: string, text: string): Promise<Message>;
  deleteMessages(ids: string[]): Promise<void>;
  fetchMessages(params: FetchMessagesParams): Promise<Message[]>;
  /**
   * Persists that the viewer has read a conversation, up to `lastMessageId` when one is loaded.
   * Called when a conversation opens and again as messages from others arrive while it is on
   * screen. Optional; without it read state stays local.
   */
  markRead?(conversationId: string, lastMessageId?: string): Promise<void>;
  /**
   * Who among the other participants has read one of the viewer's own messages. Optional; when
   * given, the message menu lists them ("Seen by").
   */
  fetchReaders?(message: Message): Promise<MessageReader[]>;
}

export interface FetchProfileAttachmentsParams {
  conversationId: string;
  page: number;
  pageSize: number;
}

export interface ProfileAttachmentsPage {
  data: string[];
  hasNextPage: boolean;
}

export interface ProfileHandlers {
  fetchMedia(
    params: FetchProfileAttachmentsParams,
  ): Promise<ProfileAttachmentsPage>;
  fetchFiles(
    params: FetchProfileAttachmentsParams,
  ): Promise<ProfileAttachmentsPage>;
}

// A plain object rather than a `const enum`, which consumers compiling with isolatedModules or
// erasableSyntaxOnly can't use from a .d.ts.
export type TrackType = "webcam" | "screen" | "audio" | "webcam_audio" | "whiteboard";

export type { MenuOption, MessageOptions } from "./components/menu-options";
