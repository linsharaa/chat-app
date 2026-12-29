export interface ChatSession {
  token: string;
  uid: string;
  handle: string;
  displayName: string;
  photoURL: string;
}

const STORAGE_KEY = 'chat_session_v1';

export function readSession(): ChatSession | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ChatSession;
    if (!parsed?.token || !parsed?.uid) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function writeSession(session: ChatSession): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
}

export function clearSession(): void {
  localStorage.removeItem(STORAGE_KEY);
}

export function authHeaders(session = readSession()): HeadersInit {
  return session?.token
    ? {
        Authorization: `Bearer ${session.token}`,
        'Content-Type': 'application/json',
      }
    : { 'Content-Type': 'application/json' };
}
