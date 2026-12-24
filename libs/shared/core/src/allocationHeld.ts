
/** What a plan line points at (spec §11c, B1): a category, an asset, or a whole wallet. */
export type AllocTargetType = 'category' | 'asset' | 'wallet';

export const ALLOC_TARGET_TYPES: readonly AllocTargetType[] = ['category', 'asset', 'wallet'];

export interface AllocTarget {
  type: AllocTargetType;
  id: string;
}

/** The line's key wherever a "kind" id travels (suggestion lines, earmarks, rows): `type:id`. */
export function allocTargetKey(t: AllocTarget): string {
  return `${t.type}:${t.id}`;
}

export function parseAllocTargetKey(key: string): AllocTarget | null {
  const i = key.indexOf(':');
  if (i <= 0) return null;
  const type = key.slice(0, i) as AllocTargetType;
  const id = key.slice(i + 1);
  if (!ALLOC_TARGET_TYPES.includes(type) || id.length === 0) return null;
  return { type, id };
}

function resolveYearlyDate(year: number, dueMmdd: string): string {
  const [mmRaw, ddRaw] = dueMmdd.split('-').map(Number);
  const mm = Math.max(1, Math.min(12, mmRaw ?? 1));
  const maxDay = new Date(Date.UTC(year, mm, 0)).getUTCDate();
  const dd = Math.max(1, Math.min(maxDay, ddRaw ?? 1));
  return `${year}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
}

export function nextDueDate(dueMmdd: string, today: string): string {
  const year = Number(today.slice(0, 4));
  const thisYear = resolveYearlyDate(year, dueMmdd);
  if (today <= thisYear) {
    return thisYear;
  }
  return resolveYearlyDate(year + 1, dueMmdd);
}

export function yearlyFundNeed(p: {
  target: number;
  saved: number;
  dueMmdd: string;
  today: string;
  paydaysLeft: number;
  step: number;
}): number {
  const missing = p.target - Math.max(0, p.saved);
  if (missing <= 0) return 0;
  const paydays = Math.max(1, Math.floor(p.paydaysLeft));
  const raw = Math.ceil(missing / paydays);
  const effStep = Math.max(1, Math.floor(p.step));
  return Math.ceil(raw / effStep) * effStep;
}
