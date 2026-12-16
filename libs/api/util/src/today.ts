const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Today's calendar day in Vietnam (UTC+7 all year), as `YYYY-MM-DD`. */
export function vietnamToday(now: Date = new Date()): string {
  return new Date(now.getTime() + VN_OFFSET_MS).toISOString().slice(0, 10);
}

/**
 * Today for the person making the request: the phone's day from the `X-Client-Date` header when
 * it is a real date no more than a day from the UTC day (true in every time zone), otherwise
 * Vietnam's day. Never the UTC day: between 00:00 and 07:00 in Vietnam that is still yesterday.
 */
export function requestToday(header: string | null | undefined, now: Date = new Date()): string {
  const m = header ? DATE_RE.exec(header.trim()) : null;
  if (m) {
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    const ms = Date.UTC(y, mo - 1, d);
    const dt = new Date(ms);
    const real = dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
    const utcDay = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    if (real && Math.abs(ms - utcDay) <= DAY_MS) return `${m[1]}-${m[2]}-${m[3]}`;
  }
  return vietnamToday(now);
}
