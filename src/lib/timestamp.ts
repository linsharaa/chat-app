export class ChatTimestamp {
  readonly seconds: number;
  readonly nanoseconds: number;

  constructor(seconds: number, nanoseconds = 0) {
    this.seconds = seconds;
    this.nanoseconds = nanoseconds;
  }

  toDate(): Date {
    return new Date(this.toMillis());
  }

  toMillis(): number {
    return this.seconds * 1000 + Math.floor(this.nanoseconds / 1e6);
  }

  static fromMillis(ms: number): ChatTimestamp {
    const seconds = Math.floor(ms / 1000);
    const nanoseconds = Math.floor((ms % 1000) * 1e6);
    return new ChatTimestamp(seconds, nanoseconds);
  }

  static now(): ChatTimestamp {
    return ChatTimestamp.fromMillis(Date.now());
  }
}

export type TimestampLike = ChatTimestamp | { toDate: () => Date; toMillis?: () => number } | number | string | null | undefined;

export function hydrateTimestamp(value: unknown): ChatTimestamp | null {
  if (value == null || value === '') return null;
  if (value instanceof ChatTimestamp) return value;
  if (typeof value === 'number' && Number.isFinite(value)) {
    return ChatTimestamp.fromMillis(value);
  }
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? ChatTimestamp.fromMillis(parsed) : null;
  }
  if (typeof value === 'object') {
    const rec = value as { seconds?: unknown; nanoseconds?: unknown; toDate?: unknown; toMillis?: unknown };
    if (typeof rec.toMillis === 'function') {
      const ms = rec.toMillis();
      return typeof ms === 'number' ? ChatTimestamp.fromMillis(ms) : null;
    }
    if (typeof rec.toDate === 'function') {
      const d = rec.toDate();
      return d instanceof Date && !Number.isNaN(d.getTime()) ? ChatTimestamp.fromMillis(d.getTime()) : null;
    }
    if (typeof rec.seconds === 'number') {
      const nanos = typeof rec.nanoseconds === 'number' ? rec.nanoseconds : 0;
      return new ChatTimestamp(rec.seconds, nanos);
    }
  }
  return null;
}

export function timestampToMillis(value: unknown): number | null {
  const ts = hydrateTimestamp(value);
  return ts ? ts.toMillis() : null;
}
