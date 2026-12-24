import type { AllocTarget } from '@cc/core';

/** The line's key wherever a "kind" id travels (suggestion lines, earmarks, rows): `type:id`. */
export function allocTargetKey(t: AllocTarget): string {
  return `${t.type}:${t.id}`;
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
