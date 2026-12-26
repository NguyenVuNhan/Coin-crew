/**
 * In-memory held date/time for consecutive new entries.
 * Intentionally NOT persisted to storage so a page/app reload always starts on today.
 */
let heldDateTime: string | null = null;

/** Returns the held `'YYYY-MM-DD' or 'YYYY-MM-DDTHH:mm'` value, or `null` when none is held. */
export function getHeldDateTime(): string | null {
  return heldDateTime;
}

/** Holds an absolute `'YYYY-MM-DD' or 'YYYY-MM-DDTHH:mm'` value for subsequent new entries. */
export function holdDateTime(value: string): void {
  heldDateTime = value;
}

/** Clears the held date/time so new entries start on today again. */
export function releaseHeldDateTime(): void {
  heldDateTime = null;
}

/** Returns true when `value` (`'YYYY-MM-DD...'`) falls on `today` (`'YYYY-MM-DD'`). */
export function isTodayLocal(value: string, today: string): boolean {
  return value.slice(0, 10) === today;
}
