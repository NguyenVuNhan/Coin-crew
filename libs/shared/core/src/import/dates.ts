import { vnDate } from '../recurring';

export type DateOrder = 'dmy' | 'ymd' | 'mdy';

const EXCEL_EPOCH_UTC_MS = Date.UTC(1899, 11, 30);
const DAY_MS = 86_400_000;
const VN_OFFSET_MS = 7 * 3_600_000;

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function toValidYmd(year: number, month: number, day: number): string | null {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return null;
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const d = new Date(Date.UTC(year, month - 1, day));
  if (
    d.getUTCFullYear() !== year ||
    d.getUTCMonth() !== month - 1 ||
    d.getUTCDate() !== day
  ) {
    return null;
  }
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

function expandYear(year: number, rawLen: number): number {
  if (rawLen > 2) return year;
  return year >= 70 ? 1900 + year : 2000 + year;
}

export function parseDateCell(raw: string | number | Date, order: DateOrder): string | null {
  if (raw instanceof Date) {
    if (Number.isNaN(raw.getTime())) return null;
    return vnDate(raw);
  }

  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw < 1 || raw > 2958465) return null;
    const d = new Date(EXCEL_EPOCH_UTC_MS + Math.floor(raw) * DAY_MS);
    return toValidYmd(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
  }

  const s = raw.trim();
  if (!s) return null;

  const isoMatch = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s].*)?$/.exec(s);
  if (isoMatch) {
    return toValidYmd(Number(isoMatch[1]), Number(isoMatch[2]), Number(isoMatch[3]));
  }

  const partsMatch = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})(?:\s.*)?$/.exec(s);
  if (!partsMatch) return null;

  const p1 = Number(partsMatch[1]);
  const p2 = Number(partsMatch[2]);
  const p3 = Number(partsMatch[3]);
  const len1 = partsMatch[1]?.length ?? 0;
  const len3 = partsMatch[3]?.length ?? 0;

  if (order === 'mdy') {
    return toValidYmd(expandYear(p3, len3), p1, p2);
  }
  if (order === 'ymd') {
    return toValidYmd(expandYear(p1, len1), p2, p3);
  }
  return toValidYmd(expandYear(p3, len3), p2, p1);
}

export function parseTimeCell(raw: string | number | Date | null): string | null {
  if (raw === null || raw === undefined) return null;

  if (raw instanceof Date) {
    if (Number.isNaN(raw.getTime())) return null;
    const vn = new Date(raw.getTime() + VN_OFFSET_MS);
    return `${pad2(vn.getUTCHours())}:${pad2(vn.getUTCMinutes())}`;
  }

  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw < 0) return null;
    const frac = raw - Math.floor(raw);
    const totalMinutes = Math.round(frac * 24 * 60) % (24 * 60);
    return `${pad2(Math.floor(totalMinutes / 60))}:${pad2(totalMinutes % 60)}`;
  }

  const s = raw.trim();
  if (!s) return null;

  const timeMatch =
    /(?:^|[T\s])(\d{1,2}):(\d{2})(?::\d{2})?(?:\s*(AM|PM))?$/i.exec(s);
  if (!timeMatch) return null;

  let hour = Number(timeMatch[1]);
  const minute = Number(timeMatch[2]);
  const meridiem = timeMatch[3]?.toUpperCase();

  if (meridiem === 'AM') {
    if (hour === 12) hour = 0;
  } else if (meridiem === 'PM') {
    if (hour < 12) hour += 12;
  }

  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  return `${pad2(hour)}:${pad2(minute)}`;
}

export function detectDateOrder(samples: string[]): DateOrder {
  let dmyEvidence = 0;
  let mdyEvidence = 0;
  let ymdEvidence = 0;

  for (const sample of samples) {
    const s = sample.trim();
    if (!s) continue;

    if (/^\d{4}[-/]\d{1,2}[-/]\d{1,2}(?:[T\s].*)?$/.test(s)) {
      ymdEvidence++;
      continue;
    }

    const m = /^(\d{1,2})[-/.](\d{1,2})[-/.]\d{2,4}(?:\s.*)?$/.exec(s);
    if (!m) continue;
    const p1 = Number(m[1]);
    const p2 = Number(m[2]);
    if (p1 > 12 && p1 <= 31) dmyEvidence++;
    if (p2 > 12 && p2 <= 31) mdyEvidence++;
  }

  if (mdyEvidence > 0 && dmyEvidence === 0) return 'mdy';
  if (ymdEvidence > 0 && dmyEvidence === 0 && mdyEvidence === 0) return 'ymd';
  return 'dmy';
}
