import type { SplitMode } from '@cc/core';

export interface ExpenseDraft {
  savedAt: number;
  description: string;
  amountText: string;
  payerId: string;
  mode: SplitMode;
  includedIds: string[];
  amountsInputs: Record<string, string>;
  percentInputs: Record<string, string>;
  sharesInputs: Record<string, string>;
  adjustInputs: Record<string, string>;
  spentOn: string;
  note: string;
}

export const EXPENSE_DRAFT_MAX_AGE_MS = 24 * 60 * 60 * 1000;
export const EXPENSE_DRAFT_DEBOUNCE_MS = 500;

const VALID_SPLIT_MODES = new Set<SplitMode>(['equal', 'amounts', 'percent', 'shares', 'adjust']);

function sanitizeStringRecord(value: unknown): Record<string, string> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const result: Record<string, string> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (typeof v === 'string') result[k] = v;
  }
  return result;
}

export function expenseDraftKey(tripId: string): string {
  return `expense-draft:${tripId}`;
}

export function hasExpenseDraftContent(
  draft: Pick<ExpenseDraft, 'description' | 'amountText' | 'note'>,
): boolean {
  return (
    draft.description.trim().length > 0 ||
    draft.amountText.trim().length > 0 ||
    draft.note.trim().length > 0
  );
}

export function readExpenseDraft(tripId: string, now = Date.now()): ExpenseDraft | null {
  try {
    const raw = window.localStorage.getItem(expenseDraftKey(tripId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ExpenseDraft> | null;
    if (!parsed || typeof parsed !== 'object') return null;
    if (typeof parsed.savedAt !== 'number' || now - parsed.savedAt >= EXPENSE_DRAFT_MAX_AGE_MS) {
      window.localStorage.removeItem(expenseDraftKey(tripId));
      return null;
    }
    const description = typeof parsed.description === 'string' ? parsed.description : '';
    const amountText = typeof parsed.amountText === 'string' ? parsed.amountText : '';
    const note = typeof parsed.note === 'string' ? parsed.note : '';
    if (!hasExpenseDraftContent({ description, amountText, note })) {
      return null;
    }
    const mode: SplitMode =
      typeof parsed.mode === 'string' && VALID_SPLIT_MODES.has(parsed.mode as SplitMode)
        ? (parsed.mode as SplitMode)
        : 'equal';
    return {
      savedAt: parsed.savedAt,
      description,
      amountText,
      payerId: typeof parsed.payerId === 'string' ? parsed.payerId : '',
      mode,
      includedIds: Array.isArray(parsed.includedIds)
        ? parsed.includedIds.filter((id): id is string => typeof id === 'string')
        : [],
      amountsInputs: sanitizeStringRecord(parsed.amountsInputs),
      percentInputs: sanitizeStringRecord(parsed.percentInputs),
      sharesInputs: sanitizeStringRecord(parsed.sharesInputs),
      adjustInputs: sanitizeStringRecord(parsed.adjustInputs),
      spentOn: typeof parsed.spentOn === 'string' ? parsed.spentOn : '',
      note,
    };
  } catch {
    return null;
  }
}

export function writeExpenseDraft(tripId: string, draft: Omit<ExpenseDraft, 'savedAt'>): void {
  try {
    const payload: ExpenseDraft = {
      ...draft,
      savedAt: Date.now(),
    };
    window.localStorage.setItem(expenseDraftKey(tripId), JSON.stringify(payload));
  } catch {
    /* ignore storage errors */
  }
}

export function clearExpenseDraft(tripId: string): void {
  try {
    window.localStorage.removeItem(expenseDraftKey(tripId));
  } catch {
    /* ignore storage errors */
  }
}
