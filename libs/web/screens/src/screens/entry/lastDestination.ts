const KEY_PREFIX = 'cc.add.lastDest.';

export interface LastDestination {
  tripId: string;
  personId: string | null;
}

function storageKey(userId: string): string {
  return `${KEY_PREFIX}${userId}`;
}

/** Last group or quick-expense ledger (with optional direct person) a user added an expense to. */
export function readLastDestinationFull(userId: string): LastDestination | null {
  if (!userId) return null;
  try {
    const raw = localStorage.getItem(storageKey(userId));
    if (!raw || raw.trim() === '') return null;
    if (raw.startsWith('{')) {
      try {
        const parsed = JSON.parse(raw) as unknown;
        if (typeof parsed === 'object' && parsed !== null) {
          const obj = parsed as { tripId?: unknown; personId?: unknown };
          if (typeof obj.tripId === 'string' && obj.tripId.trim() !== '') {
            const personId =
              typeof obj.personId === 'string' && obj.personId.trim() !== ''
                ? obj.personId
                : null;
            return { tripId: obj.tripId, personId };
          }
        }
      } catch {
        // Fall through to plain tripId string.
      }
    }
    return { tripId: raw, personId: null };
  } catch {
    return null;
  }
}

/** Last group (or quick-expense ledger) a person added an expense to, per user, on this phone. */
export function readLastDestination(userId: string): string | null {
  return readLastDestinationFull(userId)?.tripId ?? null;
}

export function writeLastDestination(
  userId: string,
  tripId: string,
  personId?: string | null,
): void {
  if (!userId || !tripId) return;
  try {
    const value =
      personId && personId.trim() !== ''
        ? JSON.stringify({ tripId, personId })
        : tripId;
    localStorage.setItem(storageKey(userId), value);
  } catch {
    // Swallow storage errors (private browsing, quota, etc.).
  }
}

export function clearLastDestination(userId: string): void {
  if (!userId) return;
  try {
    localStorage.removeItem(storageKey(userId));
  } catch {
    // Swallow storage errors.
  }
}
