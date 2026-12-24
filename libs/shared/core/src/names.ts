export type MatchReason = 'same' | 'typo' | 'part';
export interface NameCandidate { id: string; name: string }

export function normalizeName(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function suggestNames(prefix: string, existing: NameCandidate[]): NameCandidate[] {
  const p = normalizeName(prefix);
  if (!p) return [];
  return existing.filter((c) => normalizeName(c.name).split(' ').some((w) => w.startsWith(p)));
}
