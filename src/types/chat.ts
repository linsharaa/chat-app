import type { ChatTimestamp } from '../lib/timestamp';

export type Timestamp = ChatTimestamp;

export type DisappearingTtl = 0 | 60 | 86400 | 604800;

export type FilterTab = 'all' | 'unread' | 'groups' | 'pinned' | 'archived' | 'channels';

export type NavTab = 'contacts' | 'chats' | 'moments' | 'settings';

export const QUICK_REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🙏'] as const;

export interface UserProfile {
  uid: string;
  handle: string;
  displayName: string;
  photoURL: string;
  bio: string;
  readReceiptsEnabled: boolean;
  lastSeenAt: Timestamp | null;
  createdAt: Timestamp | null;
  deleted?: boolean;
}

export interface UserPrivatePrefs {
  uid: string;
  soundEnabled: boolean;
  theme: 'light' | 'dark';
  updatedAt: Timestamp | null;
}

export interface Conversation {
  id: string;
  type: 'saved' | 'direct' | 'group' | 'channel';
  announcement?: string;
  memberIds: string[];
  createdBy: string;
  title: string;
  disappearingTtlSeconds: DisappearingTtl;
  messageSeq: number;
  pinnedMessageId: string | null;
  pinnedMessagePreview: string | null;
  lastMessageId: string;
  lastMessageText: string;
  lastMessageSenderId: string;
  lastMessageType: 'text' | 'image' | 'voice' | 'file' | 'system' | 'sticker' | 'poll' | '';
  lastMessageSilent: boolean;
  updatedAt: Timestamp | null;
  createdAt: Timestamp | null;
}

export interface UserConvState {
  convId: string;
  isPinned: boolean;
  isMuted: boolean;
  isArchived?: boolean;
  folder?: string;
  draftText: string;
  privateReadSeq: number;
  updatedAt: Timestamp | null;
}

export interface ConversationMember {
  uid: string;
  role: 'owner' | 'admin' | 'member';
  lastDeliveredSeq: number;
  lastReadSeq: number;
  typingAt: Timestamp | null;
  joinedAt: Timestamp | null;
}

export interface MediaMeta {
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  width?: number;
  height?: number;
  durationSec?: number;
  waveform?: string;
}

export interface ReplyPreview {
  messageId: string;
  senderId: string;
  senderName: string;
  preview: string;
}

export interface ChatMessage {
  id: string;
  conversationId: string;
  senderId: string;
  seq: number;
  type: 'text' | 'image' | 'voice' | 'file' | 'system' | 'sticker' | 'poll';
  content: string;
  mediaId: string | null;
  mediaMeta: MediaMeta | null;
  replyTo: ReplyPreview | null;
  forwardedFrom: string | null;
  reactions: Record<string, string[]>;
  isSilent: boolean;
  mentions?: string[];
  poll?: {
    question: string;
    multiple?: boolean;
    options: { id: string; text: string; voterIds: string[] }[];
  } | null;
  viewOnce?: boolean;
  viewedBy?: string[];
  editedAt: Timestamp | null;
  deletedAt: Timestamp | null;
  expiresAt: Timestamp | null;
  createdAt: Timestamp | null;
  hasPendingWrites?: boolean;
}

export interface StarredMessage {
  conversationId: string;
  messageId: string;
  preview: string;
  starredAt: number;
}

export interface StatusItem {
  id: string;
  uid: string;
  text: string;
  mediaDataUrl: string;
  createdAt: number;
  expiresAt: number;
  viewerIds: string[];
}

export interface ContactRelation {
  uid: string;
  remark: string;
  blocked: boolean;
  starred: boolean;
}

export interface ChatMediaDoc {
  uploaderId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  dataUrl: string;
  createdAt: Timestamp | null;
}
