import { api } from './api';
import { hydrateConversation, hydrateMessage, hydrateUserProfile } from './hydrate';
import type { PreparedMedia } from './media';
import type {
  ChatMessage,
  Conversation,
  DisappearingTtl,
  ReplyPreview,
  UserConvState,
  UserPrivatePrefs,
  UserProfile,
} from '../types/chat';

export function buildSavedConvId(uid: string): string {
  return `saved_${uid}`;
}

export function buildDirectConvId(uidA: string, uidB: string): string {
  return `dm_${[uidA, uidB].sort().join('_')}`;
}

export async function ensureUserAndSavedChat(): Promise<{
  profile: UserProfile;
  prefs: UserPrivatePrefs;
}> {
  const data = await api<{ profile: UserProfile; prefs: UserPrivatePrefs }>('/api/bootstrap');
  return { profile: data.profile, prefs: data.prefs };
}

export async function updateUserProfile(
  _uid: string,
  currentHandle: string,
  updates: {
    displayName?: string;
    bio?: string;
    handle?: string;
    readReceiptsEnabled?: boolean;
  }
): Promise<void> {
  await api('/api/profile', {
    method: 'POST',
    body: JSON.stringify({ ...updates, handle: updates.handle || currentHandle }),
  });
}

export async function deleteAccount(): Promise<void> {
  await api('/api/account/delete', {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export async function updateUserPrivatePrefs(
  _uid: string,
  updates: {
    soundEnabled?: boolean;
    theme?: 'light' | 'dark';
  }
): Promise<void> {
  await api('/api/prefs', {
    method: 'POST',
    body: JSON.stringify(updates),
  });
}

export async function saveUserConvState(
  _uid: string,
  convId: string,
  existing: UserConvState | undefined,
  partial: {
    isPinned?: boolean;
    isMuted?: boolean;
    isArchived?: boolean;
    folder?: string;
    draftText?: string;
    privateReadSeq?: number;
  }
): Promise<void> {
  await api(`/api/conversations/${encodeURIComponent(convId)}/state`, {
    method: 'POST',
    body: JSON.stringify({
      isPinned: partial.isPinned ?? existing?.isPinned ?? false,
      isMuted: partial.isMuted ?? existing?.isMuted ?? false,
      isArchived: partial.isArchived ?? existing?.isArchived ?? false,
      folder: partial.folder ?? existing?.folder ?? '',
      draftText: (partial.draftText ?? existing?.draftText ?? '').slice(0, 4000),
      privateReadSeq: Math.max(
        existing?.privateReadSeq ?? 0,
        partial.privateReadSeq ?? existing?.privateReadSeq ?? 0
      ),
    }),
  });
}

export async function touchUserPresence(_uid: string): Promise<void> {
  await api('/api/bootstrap').catch(() => {});
}

export async function findUserByHandle(rawHandle: string): Promise<UserProfile | null> {
  const handle = rawHandle.replace(/^@/, '').toLowerCase().trim();
  if (!handle) return null;
  const data = await api<{ user: UserProfile | null }>(`/api/handles/${encodeURIComponent(handle)}`);
  return data.user ? hydrateUserProfile(data.user) : null;
}

export async function listDirectoryUsers(): Promise<UserProfile[]> {
  const data = await api<{ users: UserProfile[] }>('/api/users');
  return (data.users || []).map((u) => hydrateUserProfile(u));
}

export async function startDirectChat(currentUid: string, peerUid: string): Promise<string> {
  if (currentUid === peerUid) return buildSavedConvId(currentUid);
  const data = await api<{ conversation: Conversation }>('/api/conversations/direct', {
    method: 'POST',
    body: JSON.stringify({ peerUid }),
  });
  return hydrateConversation(data.conversation).id;
}

export async function createGroupChat(
  _currentUid: string,
  _creatorName: string,
  title: string,
  otherUids: string[]
): Promise<string> {
  const data = await api<{ conversation: Conversation }>('/api/conversations/group', {
    method: 'POST',
    body: JSON.stringify({ title, memberUids: otherUids }),
  });
  return hydrateConversation(data.conversation).id;
}

export async function addGroupMembers(
  conv: Conversation,
  _actorUid: string,
  _actorName: string,
  newMembers: UserProfile[]
): Promise<void> {
  if (conv.type !== 'group' || newMembers.length === 0) return;
  await api(`/api/conversations/${encodeURIComponent(conv.id)}/members`, {
    method: 'POST',
    body: JSON.stringify({ memberUids: newMembers.map((u) => u.uid) }),
  });
}

export interface SendMessageParams {
  conv: Conversation;
  senderUid: string;
  senderConvState?: UserConvState;
  type: 'text' | 'image' | 'voice' | 'file' | 'sticker' | 'poll';
  content: string;
  preparedMedia?: PreparedMedia;
  replyTo?: ReplyPreview | null;
  isSilent?: boolean;
  forwardedFrom?: string | null;
  mentions?: string[];
  poll?: { question: string; options: { text: string }[] };
  viewOnce?: boolean;
}

export async function sendMessage(params: SendMessageParams): Promise<string> {
  const content = params.content.trim().slice(0, 4000);
  if (params.type === 'text' && !content) return '';
  const data = await api<{ message: ChatMessage }>(
    `/api/conversations/${encodeURIComponent(params.conv.id)}/messages`,
    {
      method: 'POST',
      body: JSON.stringify({
        type: params.type,
        content,
        preparedMedia: params.preparedMedia,
        replyTo: params.replyTo || null,
        isSilent: !!params.isSilent,
        forwardedFrom: params.forwardedFrom || null,
        mentions: params.mentions || [],
        poll: params.poll,
        viewOnce: !!params.viewOnce,
      }),
    }
  );
  return hydrateMessage(data.message as unknown as Record<string, unknown>).id;
}

export async function forwardMessageToConv(
  targetConv: Conversation,
  senderUid: string,
  senderConvState: UserConvState | undefined,
  originalSenderName: string,
  sourceMsg: ChatMessage
): Promise<void> {
  let preparedMedia: PreparedMedia | undefined;
  if (sourceMsg.mediaId && sourceMsg.mediaMeta) {
    const { fetchMediaDataUrl } = await import('./media');
    const dataUrl = await fetchMediaDataUrl(sourceMsg.conversationId, sourceMsg.mediaId);
    if (dataUrl) {
      preparedMedia = {
        dataUrl,
        meta: sourceMsg.mediaMeta,
      };
    }
  }
  const type = sourceMsg.type === 'system' ? 'text' : sourceMsg.type;
  await sendMessage({
    conv: targetConv,
    senderUid,
    senderConvState,
    type,
    content: sourceMsg.content,
    preparedMedia,
    forwardedFrom: sourceMsg.forwardedFrom || originalSenderName,
    isSilent: false,
  });
}

export async function editTextMessage(
  conv: Conversation,
  msgId: string,
  newContent: string,
  _isLatest: boolean
): Promise<void> {
  const clean = newContent.trim().slice(0, 4000);
  if (!clean) return;
  await api(
    `/api/conversations/${encodeURIComponent(conv.id)}/messages/${encodeURIComponent(msgId)}/edit`,
    {
      method: 'POST',
      body: JSON.stringify({ content: clean }),
    }
  );
}

export async function deleteMessageForEveryone(
  conv: Conversation,
  msg: ChatMessage,
  _isLatest: boolean
): Promise<void> {
  await api(
    `/api/conversations/${encodeURIComponent(conv.id)}/messages/${encodeURIComponent(msg.id)}/delete`,
    { method: 'POST', body: JSON.stringify({}) }
  );
}

export async function toggleMessageReaction(
  convId: string,
  msgId: string,
  emoji: string,
  _uid: string,
  _currentReactions: Record<string, string[]>
): Promise<void> {
  await api(
    `/api/conversations/${encodeURIComponent(convId)}/messages/${encodeURIComponent(msgId)}/react`,
    {
      method: 'POST',
      body: JSON.stringify({ emoji }),
    }
  );
}

export async function togglePinMessage(convId: string, msg: ChatMessage | null): Promise<void> {
  await api(`/api/conversations/${encodeURIComponent(convId)}/pin`, {
    method: 'POST',
    body: JSON.stringify({ messageId: msg?.id || null }),
  });
}

export async function setDisappearingTimer(
  conv: Conversation,
  _actorUid: string,
  _actorName: string,
  ttl: DisappearingTtl
): Promise<void> {
  if (conv.disappearingTtlSeconds === ttl) return;
  await api(`/api/conversations/${encodeURIComponent(conv.id)}/ttl`, {
    method: 'POST',
    body: JSON.stringify({ ttl }),
  });
}

export async function updateMyMemberState(
  convId: string,
  _uid: string,
  partial: {
    lastDeliveredSeq?: number;
    lastReadSeq?: number;
    typingAt?: unknown;
  }
): Promise<void> {
  await api(`/api/conversations/${encodeURIComponent(convId)}/member`, {
    method: 'POST',
    body: JSON.stringify({
      lastDeliveredSeq: partial.lastDeliveredSeq,
      lastReadSeq: partial.lastReadSeq,
      typing: partial.typingAt ? true : partial.typingAt === null ? false : undefined,
    }),
  });
}
