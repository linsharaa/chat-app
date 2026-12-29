import type { ChatTimestamp } from '../lib/timestamp';

export type Timestamp = ChatTimestamp;

export type DisappearingTtl = 0 | 60 | 86400 | 604800;

export type FilterTab = 'all' | 'unread' | 'groups' | 'pinned';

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
}

export interface UserPrivatePrefs {
  uid: string;
  soundEnabled: boolean;
  theme: 'light' | 'dark';
  updatedAt: Timestamp | null;
}

export interface Conversation {
  id: string;
  type: 'saved' | 'direct' | 'group';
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
  lastMessageType: 'text' | 'image' | 'voice' | 'file' | 'system' | '';
  lastMessageSilent: boolean;
  updatedAt: Timestamp | null;
  createdAt: Timestamp | null;
}

export interface UserConvState {
  convId: string;
  isPinned: boolean;
  isMuted: boolean;
  draftText: string;
  privateReadSeq: number;
  updatedAt: Timestamp | null;
}

export interface ConversationMember {
  uid: string;
  role: 'owner' | 'member';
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
  type: 'text' | 'image' | 'voice' | 'file' | 'system';
  content: string;
  mediaId: string | null;
  mediaMeta: MediaMeta | null;
  replyTo: ReplyPreview | null;
  forwardedFrom: string | null;
  reactions: Record<string, string[]>;
  isSilent: boolean;
  editedAt: Timestamp | null;
  deletedAt: Timestamp | null;
  expiresAt: Timestamp | null;
  createdAt: Timestamp | null;
  hasPendingWrites?: boolean;
}

export interface ChatMediaDoc {
  uploaderId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  dataUrl: string;
  createdAt: Timestamp | null;
}
