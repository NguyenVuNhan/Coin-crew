import type { useT } from '@cc/web-i18n';
import type { MessageKey } from '@cc/web-i18n/en';
import { todayLocal } from '@cc/web-util/localDate';

function parseDay(date: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

function shiftDay(now: Date, days: number): string {
  return todayLocal(new Date(now.getFullYear(), now.getMonth(), now.getDate() + days));
}

/** Formats a `YYYY-MM-DD` date as "Hôm nay" / "Hôm qua" / localized date string. */
export function formatEntryDayLabel(
  date: string,
  t: ReturnType<typeof useT>,
  now?: Date,
): string {
  const current = now ?? new Date();
  const today = todayLocal(current);
  const yesterday = shiftDay(current, -1);

  const parsed = parseDay(date);
  if (date === today) return t('entryDate.today');
  if (date === yesterday) return t('entryDate.yesterday');
  if (parsed) {
    const sameYear = parsed.getFullYear() === current.getFullYear();
    return t(sameYear ? 'entryDate.dayFormat' : 'entryDate.dayFormatYear', {
      weekday: t(`entryDate.wd.${parsed.getDay()}` as MessageKey),
      day: parsed.getDate(),
      month: t(`entryDate.mon.${parsed.getMonth()}` as MessageKey),
      year: parsed.getFullYear(),
    });
  }
  return date;
}

/**
 * Formats a `YYYY-MM-DD` date for the held-date pill and save snackbar:
 * yesterday -> lower-case relative word + `dd/MM` (e.g. "hôm qua 18/12"); older days -> `dd/MM`.
 */
export function formatHeldDayLabel(
  date: string,
  t: ReturnType<typeof useT>,
  now?: Date,
): string {
  const current = now ?? new Date();
  const parsed = parseDay(date);
  if (!parsed) return date;
  const ddMM = `${String(parsed.getDate()).padStart(2, '0')}/${String(parsed.getMonth() + 1).padStart(2, '0')}`;
  const today = todayLocal(current);
  const yesterday = shiftDay(current, -1);
  if (date === today) return `${t('entryDate.today').toLocaleLowerCase()} ${ddMM}`;
  if (date === yesterday) return `${t('entryDate.yesterday').toLocaleLowerCase()} ${ddMM}`;
  return ddMM;
}
