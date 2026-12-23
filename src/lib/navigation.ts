export interface NavOrigin {
  from: string;
  fromLabel: string;
}

export function navOrigin(from: string, fromLabel: string): NavOrigin {
  return { from, fromLabel };
}

export function readNavOrigin(state: unknown, fallback: NavOrigin): NavOrigin {
  if (state && typeof state === 'object' && 'from' in state && 'fromLabel' in state) {
    const s = state as { from?: unknown; fromLabel?: unknown };
    if (typeof s.from === 'string' && s.from.startsWith('/') && typeof s.fromLabel === 'string') {
      return { from: s.from, fromLabel: s.fromLabel };
    }
  }
  return fallback;
}
