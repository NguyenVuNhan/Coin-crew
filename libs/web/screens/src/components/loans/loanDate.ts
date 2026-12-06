export function formatLoanDate(date: string, lang: string): string {
  const timestamp = Date.parse(date);
  return Number.isFinite(timestamp)
    ? new Intl.DateTimeFormat(lang, { dateStyle: 'long', timeZone: 'UTC' }).format(timestamp)
    : '';
}
