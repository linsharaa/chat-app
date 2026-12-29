import { hydrateTimestamp } from './timestamp';
import type {
  ChatMessage,
  ContactRelation,
  Conversation,
  ConversationMember,
  StarredMessage,
  StatusItem,
  UserConvState,
  UserPrivatePrefs,
  UserProfile,
} from '../types/chat';

export interface ChatBootstrap {
  profile: UserProfile;
  prefs: UserPrivatePrefs;
  users: Record<string, UserProfile>;
  conversations: Conversation[];
  members: Record<string, Record<string, ConversationMember>>;
  convStates: Record<string, UserConvState>;
  messages: Record<string, ChatMessage[]>;
  stars: StarredMessage[];
  statuses: StatusItem[];
  contacts: Record<string, ContactRelation>;
  stickers: string[];
}

function hydrateUser(raw: Record<string, unknown>): UserProfile {
  return {
    uid: String(raw.uid || ''),
    handle: String(raw.handle || ''),
    displayName: String(raw.displayName || ''),
    photoURL: String(raw.photoURL || ''),
    bio: String(raw.bio || ''),
    readReceiptsEnabled: raw.readReceiptsEnabled !== false,
    lastSeenAt: hydrateTimestamp(raw.lastSeenAt),
    createdAt: hydrateTimestamp(raw.createdAt),
  };
}

function hydrateConv(raw: Record<string, unknown>): Conversation {
  return {
    ...(raw as unknown as Conversation),
    updatedAt: hydrateTimestamp(raw.updatedAt),
    createdAt: hydrateTimestamp(raw.createdAt),
  };
}

function hydrateMember(raw: Record<string, unknown>): ConversationMember {
  return {
    ...(raw as unknown as ConversationMember),
    typingAt: hydrateTimestamp(raw.typingAt),
    joinedAt: hydrateTimestamp(raw.joinedAt),
  };
}

function hydrateState(raw: Record<string, unknown>): UserConvState {
  return {
    ...(raw as unknown as UserConvState),
    updatedAt: hydrateTimestamp(raw.updatedAt),
  };
}

export function hydrateMessage(raw: Record<string, unknown>): ChatMessage {
  return {
    ...(raw as unknown as ChatMessage),
    editedAt: hydrateTimestamp(raw.editedAt),
    deletedAt: hydrateTimestamp(raw.deletedAt),
    expiresAt: hydrateTimestamp(raw.expiresAt),
    createdAt: hydrateTimestamp(raw.createdAt),
  };
}

export function hydrateBootstrap(raw: unknown): ChatBootstrap {
  const data = (raw || {}) as Record<string, unknown>;
  const usersRaw = (data.users || {}) as Record<string, Record<string, unknown>>;
  const users: Record<string, UserProfile> = {};
  for (const [id, user] of Object.entries(usersRaw)) {
    users[id] = hydrateUser(user);
  }

  const membersRaw = (data.members || {}) as Record<string, Record<string, Record<string, unknown>>>;
  const members: Record<string, Record<string, ConversationMember>> = {};
  for (const [convId, map] of Object.entries(membersRaw)) {
    members[convId] = {};
    for (const [uid, member] of Object.entries(map || {})) {
      members[convId][uid] = hydrateMember(member);
    }
  }

  const statesRaw = (data.convStates || {}) as Record<string, Record<string, unknown>>;
  const convStates: Record<string, UserConvState> = {};
  for (const [convId, state] of Object.entries(statesRaw)) {
    convStates[convId] = hydrateState(state);
  }

  const messagesRaw = (data.messages || {}) as Record<string, Record<string, unknown>[]>;
  const messages: Record<string, ChatMessage[]> = {};
  for (const [convId, list] of Object.entries(messagesRaw)) {
    messages[convId] = (list || []).map((m) => hydrateMessage(m));
  }

  const conversations = Array.isArray(data.conversations)
    ? (data.conversations as Record<string, unknown>[]).map(hydrateConv)
    : [];

  return {
    profile: hydrateUser((data.profile || {}) as Record<string, unknown>),
    prefs: {
      uid: String((data.prefs as UserPrivatePrefs | undefined)?.uid || ''),
      soundEnabled: (data.prefs as UserPrivatePrefs | undefined)?.soundEnabled ?? true,
      theme: (data.prefs as UserPrivatePrefs | undefined)?.theme === 'dark' ? 'dark' : 'light',
      updatedAt: hydrateTimestamp((data.prefs as { updatedAt?: unknown } | undefined)?.updatedAt),
    },
    users,
    conversations,
    members,
    convStates,
    messages,
    stars: Array.isArray(data.stars) ? (data.stars as StarredMessage[]) : [],
    statuses: Array.isArray(data.statuses) ? (data.statuses as StatusItem[]) : [],
    contacts: (data.contacts || {}) as Record<string, ContactRelation>,
    stickers: Array.isArray(data.stickers) ? (data.stickers as string[]) : [],
  };
}

export function hydrateConversation(raw: unknown): Conversation {
  return hydrateConv((raw || {}) as Record<string, unknown>);
}

export function hydrateConversationMember(raw: unknown): ConversationMember {
  return hydrateMember((raw || {}) as Record<string, unknown>);
}

export function hydrateUserProfile(raw: unknown): UserProfile {
  return hydrateUser((raw || {}) as Record<string, unknown>);
}
