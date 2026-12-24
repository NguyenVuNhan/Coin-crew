import type { ExpenseView } from '@cc/core';

export function parseTimeToMinutes(t: string): number | null {
  const clean = t.trim().toLowerCase();
  const colonMatch = clean.match(/^(\d{1,2})[:.](\d{2})$/);
  if (colonMatch && colonMatch[1] && colonMatch[2]) {
    const h = parseInt(colonMatch[1], 10);
    const m = parseInt(colonMatch[2], 10);
    return h * 60 + m;
  }
  const hMatch = clean.match(/^(\d{1,2})h(\d{1,2})?$/);
  if (hMatch && hMatch[1]) {
    const h = parseInt(hMatch[1], 10);
    const m = hMatch[2] ? parseInt(hMatch[2], 10) : 0;
    return h * 60 + m;
  }
  const numMatch = clean.match(/^(\d{1,2})$/);
  if (numMatch && numMatch[1]) {
    const h = parseInt(numMatch[1], 10);
    return h * 60;
  }
  return null;
}

export function parseStartAndDuration(timeRange: string): { startTime: string; durationHours: number } | null {
  if (!timeRange || typeof timeRange !== 'string') return null;
  const parts = timeRange.split(/[-–—~]|\s+(?:to|đến|tới)\s+/i);
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  const startMins = parseTimeToMinutes(parts[0]);
  const endMins = parseTimeToMinutes(parts[1]);
  if (startMins === null || endMins === null) return null;

  let adjustedEnd = endMins;
  if (adjustedEnd < startMins) {
    adjustedEnd += 24 * 60;
  }
  const diffMinutes = adjustedEnd - startMins;
  if (diffMinutes <= 0) return null;

  const durationHours = diffMinutes / 60;
  const startH = Math.floor(startMins / 60);
  const startM = startMins % 60;
  const startTime = `${String(startH).padStart(2, '0')}:${String(startM).padStart(2, '0')}`;

  return { startTime, durationHours };
}

export function formatTimeRange(startTime: string, durationHours: number): string {
  const mins = parseTimeToMinutes(startTime);
  if (mins === null) return startTime;
  const endMins = Math.round(mins + durationHours * 60);
  const startH = Math.floor(mins / 60) % 24;
  const startM = mins % 60;
  const endH = Math.floor(endMins / 60) % 24;
  const endM = endMins % 60;
  const startStr = `${String(startH).padStart(2, '0')}:${String(startM).padStart(2, '0')}`;
  const endStr = `${String(endH).padStart(2, '0')}:${String(endM).padStart(2, '0')}`;
  return `${startStr} - ${endStr}`;
}

export function extractRecentStartTimes(expenses: ExpenseView[] | undefined | null, maxCount = 3): string[] {
  if (!expenses || expenses.length === 0) return [];

  const sorted = [...expenses].sort((a, b) => {
    const dateA = a.spentOn || a.createdAt || '';
    const dateB = b.spentOn || b.createdAt || '';
    return dateB.localeCompare(dateA);
  });

  const uniqueTimes = new Set<string>();
  for (const exp of sorted) {
    const slots = exp.meta?.sport?.courtSlots;
    if (!slots || !Array.isArray(slots)) continue;
    for (const slot of slots) {
      if (!slot.timeRange) continue;
      const parsed = parseStartAndDuration(slot.timeRange);
      if (parsed) {
        uniqueTimes.add(parsed.startTime);
        if (uniqueTimes.size >= maxCount) {
          return Array.from(uniqueTimes);
        }
      }
    }
  }

  return Array.from(uniqueTimes);
}

/**
 * Overall span of the parseable slots, in minutes. Starts are placed on the
 * same night as the first slot (within ±12h), so 23:00–01:00 plus 00:00–02:00
 * spans 3h rather than 25h.
 */
export function slotsSpan(slots: { timeRange: string }[]): { start: number; end: number } | null {
  let anchor: number | null = null;
  let start = Infinity;
  let end = -Infinity;
  for (const slot of slots) {
    const parsed = parseStartAndDuration(slot.timeRange);
    if (!parsed) continue;
    let s = parseTimeToMinutes(parsed.startTime);
    if (s === null) continue;
    if (anchor === null) anchor = s;
    else if (s < anchor - 12 * 60) s += 24 * 60;
    else if (s > anchor + 12 * 60) s -= 24 * 60;
    start = Math.min(start, s);
    end = Math.max(end, s + parsed.durationHours * 60);
  }
  return anchor === null ? null : { start, end };
}

export function formatClock(mins: number): string {
  const m = ((Math.round(mins) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

export function formatSlotsRange(slots: { timeRange: string }[]): string {
  const span = slotsSpan(slots);
  return span ? `${formatClock(span.start)} – ${formatClock(span.end)}` : '';
}

export function calculateSlotsDuration(slots: { courtName: string; timeRange: string }[]): string | null {
  const span = slotsSpan(slots ?? []);
  if (!span) return null;

  const diff = span.end - span.start;
  if (diff <= 0) return null;
  const hours = Math.floor(diff / 60);
  const mins = Math.round(diff % 60);
  if (hours === 0) return `${mins}p`;
  if (mins === 0) return `${hours}h`;
  return `${hours}h${mins}p`;
}
