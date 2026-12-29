import { resolveApiPath } from './origin';
import { authHeaders, type ChatSession } from './session';

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = {
    ...authHeaders(),
    ...(init.headers || {}),
  };
  const res = await fetch(resolveApiPath(path), { ...init, headers });
  const data = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) {
    throw new ApiError(data.error || `请求失败 (${res.status})`, res.status);
  }
  return data;
}

export async function joinChat(displayName: string, handle?: string): Promise<{
  session: ChatSession;
  bootstrap: unknown;
}> {
  return api('/api/join', {
    method: 'POST',
    body: JSON.stringify({ displayName, handle }),
  });
}

export async function resumeChat(token: string): Promise<{
  session: ChatSession;
  bootstrap: unknown;
}> {
  return api('/api/resume', {
    method: 'POST',
    body: JSON.stringify({ token }),
  });
}
