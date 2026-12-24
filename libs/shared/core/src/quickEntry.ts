
/**
 * Builds a 1–80 character quick-expense description from the trimmed note or fallback.
 */
export function quickExpenseDescription(input: { note: string; fallback: string }): string {
  const trimmedNote = input.note.trim();
  const base = trimmedNote.length > 0 ? trimmedNote : input.fallback.trim();
  return base.slice(0, 80).trim();
}
