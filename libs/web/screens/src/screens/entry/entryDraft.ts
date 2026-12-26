export type DraftEntryTab = 'expense' | 'income' | 'transfer';

export interface EntryDraft {
  savedAt: number;
  primaryExpr: string;
  categoryId: string | null;
  note: string;
  dateTime: string;
  timeAuto: boolean;
  walletId: string;
  chosenPeopleIds: string[];
  iAmPartOfThis: boolean;
  pickedGroupId: string | null;
}

export const ENTRY_DRAFT_MAX_AGE_MS = 24 * 60 * 60 * 1000;
export const ENTRY_DRAFT_DEBOUNCE_MS = 500;

export function entryDraftKey(type: DraftEntryTab): string {
  return `entry-draft:${type}`;
}

export function readEntryDraft(type: DraftEntryTab, now = Date.now()): EntryDraft | null {
  try {
    const raw = window.localStorage.getItem(entryDraftKey(type));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<EntryDraft> | null;
    if (!parsed || typeof parsed !== 'object') return null;
    if (typeof parsed.savedAt !== 'number' || now - parsed.savedAt >= ENTRY_DRAFT_MAX_AGE_MS) {
      window.localStorage.removeItem(entryDraftKey(type));
      return null;
    }
    if (typeof parsed.primaryExpr !== 'string' || parsed.primaryExpr.trim().length === 0) {
      return null;
    }
    return {
      savedAt: parsed.savedAt,
      primaryExpr: parsed.primaryExpr,
      categoryId: typeof parsed.categoryId === 'string' ? parsed.categoryId : null,
      note: typeof parsed.note === 'string' ? parsed.note : '',
      dateTime: typeof parsed.dateTime === 'string' ? parsed.dateTime : '',
      timeAuto: parsed.timeAuto === true,
      walletId: typeof parsed.walletId === 'string' ? parsed.walletId : '',
      chosenPeopleIds: Array.isArray(parsed.chosenPeopleIds)
        ? parsed.chosenPeopleIds.filter((id): id is string => typeof id === 'string')
        : [],
      iAmPartOfThis: typeof parsed.iAmPartOfThis === 'boolean' ? parsed.iAmPartOfThis : true,
      pickedGroupId: typeof parsed.pickedGroupId === 'string' ? parsed.pickedGroupId : null,
    };
  } catch {
    return null;
  }
}

export function writeEntryDraft(type: DraftEntryTab, draft: Omit<EntryDraft, 'savedAt' | 'timeAuto'> & { timeAuto?: boolean }): void {
  try {
    const payload: EntryDraft = {
      timeAuto: false,
      ...draft,
      savedAt: Date.now(),
    };
    window.localStorage.setItem(entryDraftKey(type), JSON.stringify(payload));
  } catch {
    /* ignore storage errors */
  }
}

export function clearEntryDraft(type: DraftEntryTab): void {
  try {
    window.localStorage.removeItem(entryDraftKey(type));
  } catch {
    /* ignore storage errors */
  }
}
