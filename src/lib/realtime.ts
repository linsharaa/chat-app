import { api } from './api';
import {
  hydrateBootstrap,
  hydrateConversation,
  hydrateConversationMember,
  hydrateMessage,
  hydrateUserProfile,
  type ChatBootstrap,
} from './hydrate';
import { readSession } from './session';
import type { ChatMessage, Conversation, ConversationMember, UserProfile } from '../types/chat';

export interface RealtimeHandlers {
  onBootstrap: (data: ChatBootstrap) => void;
  onUser: (user: UserProfile) => void;
  onConversation: (conversation: Conversation, members?: Record<string, ConversationMember>) => void;
  onMember: (conversationId: string, member: ConversationMember) => void;
  onMessage: (conversationId: string, message: ChatMessage) => void;
  onStatus?: (connected: boolean) => void;
  onEvent?: (payload: Record<string, unknown>) => void;
}

export function connectRealtime(handlers: RealtimeHandlers): () => void {
  let closed = false;
  let socket: WebSocket | null = null;
  let retry = 0;
  let pingTimer: number | null = null;
  let retryTimer: number | null = null;

  const clearTimers = () => {
    if (pingTimer) window.clearInterval(pingTimer);
    if (retryTimer) window.clearTimeout(retryTimer);
    pingTimer = null;
    retryTimer = null;
  };

  const open = () => {
    if (closed) return;
    const session = readSession();
    if (!session) return;
    const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
    socket = new WebSocket(`${proto}://${window.location.host}/ws?token=${encodeURIComponent(session.token)}`);

    socket.onopen = () => {
      retry = 0;
      handlers.onStatus?.(true);
      api<unknown>('/api/bootstrap')
        .then((raw) => {
          if (!closed) handlers.onBootstrap(hydrateBootstrap(raw));
        })
        .catch(() => {});
      pingTimer = window.setInterval(() => {
        if (socket?.readyState === WebSocket.OPEN) {
          socket.send(JSON.stringify({ type: 'ping' }));
        }
      }, 25000);
    };

    socket.onmessage = (event) => {
      try {
        const payload = JSON.parse(String(event.data)) as Record<string, unknown>;
        if (payload.type === 'user' && payload.user) {
          handlers.onUser(hydrateUserProfile(payload.user));
        } else if (payload.type === 'conversation' && payload.conversation) {
          const membersRaw = (payload.members || {}) as Record<string, unknown>;
          const members: Record<string, ConversationMember> = {};
          for (const [uid, member] of Object.entries(membersRaw)) {
            members[uid] = hydrateConversationMember(member);
          }
          handlers.onConversation(hydrateConversation(payload.conversation), members);
        } else if (payload.type === 'member' && payload.member && payload.conversationId) {
          handlers.onMember(String(payload.conversationId), hydrateConversationMember(payload.member));
        } else if (payload.type === 'message' && payload.message && payload.conversationId) {
          handlers.onMessage(String(payload.conversationId), hydrateMessage(payload.message as Record<string, unknown>));
        } else {
          handlers.onEvent?.(payload);
        }
      } catch {
        // ignore malformed events
      }
    };

    socket.onclose = () => {
      handlers.onStatus?.(false);
      clearTimers();
      if (closed) return;
      const wait = Math.min(8000, 600 * 2 ** retry);
      retry += 1;
      retryTimer = window.setTimeout(open, wait);
    };
  };

  api<unknown>('/api/bootstrap')
    .then((raw) => {
      if (!closed) handlers.onBootstrap(hydrateBootstrap(raw));
    })
    .catch(() => {});

  open();

  return () => {
    closed = true;
    clearTimers();
    socket?.close();
  };
}

export function sendTyping(conversationId: string): void {
  // Typing is sent over HTTP so it still works if the socket is reconnecting.
  api(`/api/conversations/${encodeURIComponent(conversationId)}/member`, {
    method: 'POST',
    body: JSON.stringify({ typing: true }),
  }).catch(() => {});
}
