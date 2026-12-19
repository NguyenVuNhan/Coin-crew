const KEY_PREFIX = 'cc.add.lastDest.';

function storageKey(userId: string): string {
  return `${KEY_PREFIX}${userId}`;
}

/** Last group (or quick-expense ledger) a person added an expense to, per user, on this phone. */
export function readLastDestination(userId: string): string | null {
  if (!userId) return null;
  try {
    const raw = localStorage.getItem(storageKey(userId));
    return raw && raw.trim() !== '' ? raw : null;
  } catch {
    return null;
  }
}

export function writeLastDestination(userId: string, tripId: string): void {
  if (!userId || !tripId) return;
  try {
    localStorage.setItem(storageKey(userId), tripId);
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
