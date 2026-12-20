import { useCallback, useState } from 'react';

/** Only the phone keypad stage folds now (B9); the rest of the form is always visible. */
export type FoldPart = 'amount';

export interface UseEntryFoldOptions {
  enabled: boolean;
  isEdit: boolean;
}

export interface EntryFoldState {
  isOpen(part: FoldPart): boolean;
  open(part: FoldPart): void;
  finish(part: FoldPart): void;
}

/**
 * Tracks whether the phone amount-keypad stage is open.
 * When `enabled` is false (mouse/desktop) it always reports open.
 */
export function useEntryFold({ enabled, isEdit }: UseEntryFoldOptions): EntryFoldState {
  const [amountOpen, setAmountOpen] = useState(() => !isEdit);

  const isOpen = useCallback((_part: FoldPart) => !enabled || amountOpen, [enabled, amountOpen]);
  const open = useCallback((_part: FoldPart) => setAmountOpen(true), []);
  const finish = useCallback((_part: FoldPart) => setAmountOpen(false), []);

  return { isOpen, open, finish };
}
