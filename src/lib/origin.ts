const configuredOrigin = String(import.meta.env.VITE_API_ORIGIN || '').replace(/\/$/, '');

export function apiOrigin(): string {
  if (configuredOrigin) return configuredOrigin;
  return '';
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
