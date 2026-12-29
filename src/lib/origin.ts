const configuredOrigin = String(import.meta.env.VITE_API_ORIGIN || '').replace(/\/$/, '');

function isNativeShell(): boolean {
  if (typeof window === 'undefined') return false;
  return window.location.protocol === 'capacitor:' || window.location.protocol === 'ionic:';
}

function runtimeOrigin(): string {
  if (typeof window === 'undefined') return '';
  const fromWindow = String(
    (window as Window & { __CHAT_API_ORIGIN__?: string }).__CHAT_API_ORIGIN__ || ''
  ).replace(/\/$/, '');
  return fromWindow;
}

export function apiOrigin(): string {
  if (configuredOrigin) return configuredOrigin;
  const runtime = runtimeOrigin();
  if (runtime) return runtime;
  return '';
}

export function nativeBackendMissing(): boolean {
  return isNativeShell() && !apiOrigin();
}

export function resolveApiPath(path: string): string {
  if (!path.startsWith('/')) return path;
  const origin = apiOrigin();
  return origin ? `${origin}${path}` : path;
}

export function websocketUrl(token: string): string {
  const origin = apiOrigin();
  if (origin) {
    const url = new URL(origin);
    const proto = url.protocol === 'https:' ? 'wss' : 'ws';
    return `${proto}://${url.host}/ws?token=${encodeURIComponent(token)}`;
  }
  const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
  return `${proto}://${window.location.host}/ws?token=${encodeURIComponent(token)}`;
}
