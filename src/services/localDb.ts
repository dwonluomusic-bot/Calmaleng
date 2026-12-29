export interface TimestampLike {
  seconds: number;
  nanoseconds: number;
  toMillis: () => number;
  toDate: () => Date;
}

export function createTimestamp(ms = Date.now()): TimestampLike {
  const safeMs = Number.isFinite(ms) ? Math.floor(ms) : Date.now();
  const seconds = Math.floor(safeMs / 1000);
  const nanoseconds = (safeMs % 1000) * 1_000_000;
  return {
    seconds,
    nanoseconds,
    toMillis: () => safeMs,
    toDate: () => new Date(safeMs),
  };
}

export function toMillis(raw: unknown): number {
  if (!raw) return 0;
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw === 'string') {
    const parsed = Date.parse(raw);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  if (typeof raw === 'object') {
    const obj = raw as { toMillis?: () => number; seconds?: number; _seconds?: number; nanoseconds?: number };
    if (typeof obj.toMillis === 'function') {
      const ms = obj.toMillis();
      return Number.isFinite(ms) ? ms : 0;
    }
    const secs = typeof obj.seconds === 'number' ? obj.seconds : typeof obj._seconds === 'number' ? obj._seconds : NaN;
    if (Number.isFinite(secs)) {
      const nanos = typeof obj.nanoseconds === 'number' && Number.isFinite(obj.nanoseconds) ? obj.nanoseconds : 0;
      return Math.floor(secs * 1000 + nanos / 1_000_000);
    }
  }
  return 0;
}

export function hydrateTimestamp(raw: unknown): TimestampLike | null {
  const ms = toMillis(raw);
  return ms > 0 ? createTimestamp(ms) : null;
}

const memoryFallback = new Map<string, string>();
const listenersByKey = new Map<string, Set<() => void>>();

let crossTabListenerAttached = false;

function ensureCrossTabListener() {
  if (crossTabListenerAttached || typeof window === 'undefined') return;
  crossTabListenerAttached = true;
  window.addEventListener('storage', (event) => {
    if (!event.key) {
      for (const set of listenersByKey.values()) {
        for (const fn of set) {
          try { fn(); } catch { /* ignore listener error */ }
        }
      }
      return;
    }
    const set = listenersByKey.get(event.key);
    if (!set) return;
    for (const fn of set) {
      try { fn(); } catch { /* ignore listener error */ }
    }
  });
}

function notifyKey(key: string) {
  const set = listenersByKey.get(key);
  if (!set) return;
  for (const fn of set) {
    try { fn(); } catch { /* ignore listener error */ }
  }
}

export function readLocalJson<T>(key: string, fallback: T): T {
  try {
    const raw =
      typeof window !== 'undefined' && window.localStorage
        ? window.localStorage.getItem(key)
        : memoryFallback.get(key) ?? null;
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    const mem = memoryFallback.get(key);
    if (mem) {
      try { return JSON.parse(mem) as T; } catch { /* ignore */ }
    }
    return fallback;
  }
}

export function writeLocalJson<T>(key: string, value: T): void {
  const serialized = JSON.stringify(value, (_k, v) => {
    if (v && typeof v === 'object' && typeof (v as { toMillis?: unknown }).toMillis === 'function') {
      const ms = (v as { toMillis: () => number }).toMillis();
      return { seconds: Math.floor(ms / 1000), nanoseconds: (ms % 1000) * 1_000_000 };
    }
    return v;
  });
  memoryFallback.set(key, serialized);
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(key, serialized);
    } catch {
      // Keep in-memory fallback when localStorage quota is exceeded or blocked
    }
  }
  notifyKey(key);
}

export function subscribeLocalKey<T>(
  key: string,
  read: () => T,
  onData: (value: T) => void
): () => void {
  ensureCrossTabListener();
  let set = listenersByKey.get(key);
  if (!set) {
    set = new Set();
    listenersByKey.set(key, set);
  }
  const emit = () => {
    try {
      onData(read());
    } catch {
      // Ignore individual subscriber errors
    }
  };
  set.add(emit);
  emit();
  return () => {
    const active = listenersByKey.get(key);
    if (active) {
      active.delete(emit);
      if (active.size === 0) listenersByKey.delete(key);
    }
  };
}
