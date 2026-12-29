import { api } from './api';
import type { ContactRelation, Conversation, StarredMessage, StatusItem } from '../types/chat';

export async function fetchStarred(): Promise<StarredMessage[]> {
  const data = await api<{ stars: StarredMessage[] }>('/api/starred');
  return data.stars || [];
}

export async function setMessageStar(conversationId: string, messageId: string, starred: boolean) {
  return api<{ stars: StarredMessage[] }>(
    `/api/conversations/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}/star`,
    { method: 'POST', body: JSON.stringify({ starred }) }
  );
}

export async function fetchStatuses(): Promise<StatusItem[]> {
  const data = await api<{ statuses: StatusItem[] }>('/api/status');
  return data.statuses || [];
}

export async function postStatus(text: string, mediaDataUrl = '') {
  return api<{ status: StatusItem }>('/api/status', {
    method: 'POST',
    body: JSON.stringify({ text, mediaDataUrl }),
  });
}

export async function viewStatus(statusId: string) {
  return api(`/api/status/${encodeURIComponent(statusId)}/view`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export async function updateContact(peerUid: string, patch: Partial<ContactRelation>) {
  return api<{ contact: ContactRelation }>(`/api/contacts/${encodeURIComponent(peerUid)}`, {
    method: 'POST',
    body: JSON.stringify(patch),
  });
}

export async function searchMessages(q: string) {
  return api<{ hits: { conversationId: string; message: unknown }[] }>(
    `/api/search?q=${encodeURIComponent(q)}`
  );
}

export async function setAnnouncement(conversationId: string, announcement: string) {
  return api<{ conversation: Conversation }>(
    `/api/conversations/${encodeURIComponent(conversationId)}/announce`,
    { method: 'POST', body: JSON.stringify({ announcement }) }
  );
}

export async function createInvite(conversationId: string) {
  return api<{ code: string; url: string }>(
    `/api/conversations/${encodeURIComponent(conversationId)}/invite`,
    { method: 'POST', body: JSON.stringify({}) }
  );
}

export async function joinInvite(code: string) {
  return api<{ conversation: Conversation }>('/api/join-invite', {
    method: 'POST',
    body: JSON.stringify({ code }),
  });
}

export async function createChannel(title: string) {
  return api<{ conversation: Conversation }>('/api/conversations/channel', {
    method: 'POST',
    body: JSON.stringify({ title }),
  });
}

export async function setMemberRole(conversationId: string, uid: string, role: 'admin' | 'member') {
  return api(`/api/conversations/${encodeURIComponent(conversationId)}/role`, {
    method: 'POST',
    body: JSON.stringify({ uid, role }),
  });
}

export async function votePoll(conversationId: string, messageId: string, optionId: string) {
  return api(
    `/api/conversations/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}/vote`,
    { method: 'POST', body: JSON.stringify({ optionId }) }
  );
}

export async function markViewOnce(conversationId: string, messageId: string) {
  return api(
    `/api/conversations/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}/view-once`,
    { method: 'POST', body: JSON.stringify({}) }
  );
}
