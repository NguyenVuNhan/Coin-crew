import { useEffect, useSyncExternalStore, type JSX } from 'react';
import { Snackbar, type SnackbarStatus } from '@cc/web-ui/components/Snackbar';

/**
 * One app-wide undo snackbar. A confirmation can remove the card that showed it (the last waiting payment of a
 * grouped approval), so the snackbar lives here, not in the card, and its Undo still works.
 */
interface UndoItem {
  message: string;
  status?: SnackbarStatus;
  /** Without an action it's a plain notice; Undo or Xem when there's something to do. */
  actionLabel?: string;
  onAction?: () => void;
  secondaryActionLabel?: string;
  onSecondaryAction?: () => void;
}

/** Each show gets its own id, so a new message animates in (and is placed afresh) instead of swapping text. */
let current: (UndoItem & { id: number }) | null = null;
let nextId = 1;
let timer: ReturnType<typeof setTimeout> | null = null;
/** Time left on the current snackbar, and when that countdown last (re)started; null while it's held. */
let remaining = 0;
let startedAt: number | null = null;
const listeners = new Set<() => void>();

function set(next: (UndoItem & { id: number }) | null) {
  current = next;
  listeners.forEach((l) => l());
}

function clearTimer() {
  if (timer) clearTimeout(timer);
  timer = null;
}

function run() {
  clearTimer();
  startedAt = Date.now();
  timer = setTimeout(() => {
    timer = null;
    startedAt = null;
    set(null);
  }, remaining);
}

/** Long enough to read the message and reach an action: 4 s plus 60 ms a character, at least 6 s with an action, 10 s at most. */
export function snackbarDuration(
  item: Pick<UndoItem, 'message' | 'status' | 'actionLabel'>,
  ms: number,
): number {
  const chars = item.message.length + (item.status?.text.length ?? 0);
  const floor = item.actionLabel !== undefined ? 6_000 : 0;
  return Math.min(10_000, Math.max(ms, floor, 4_000 + chars * 60));
}

export function showUndo(item: UndoItem, ms = 6000): void {
  remaining = snackbarDuration(item, ms);
  set({ ...item, id: nextId++ });
  run();
}

export function hideUndo(): void {
  clearTimer();
  startedAt = null;
  set(null);
}

/** Pause while a finger, pointer or focus is on the snackbar; resume with the time that was left. */
function hold(held: boolean) {
  if (!current) return;
  if (held) {
    if (startedAt === null) return;
    remaining = Math.max(0, remaining - (Date.now() - startedAt));
    startedAt = null;
    clearTimer();
  } else if (startedAt === null) {
    remaining = Math.max(remaining, 2_000);
    run();
  }
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

const CONTROL = 'button, a[href], input, textarea, select, [role=button], [role=option], [contenteditable=true]';

export function UndoSnackbarHost(): JSX.Element {
  const item = useSyncExternalStore(
    subscribe,
    () => current,
    () => null,
  );

  // Tapping another control means the person moved on: close, so a run of adds never stacks up behind it.
  useEffect(() => {
    if (!item) return;
    // A click, not a pointerdown: touching a row only to scroll the list must not close it.
    const onTap = (e: MouseEvent) => {
      const target = e.target as Element | null;
      if (!target || target.closest('.fsl-snackbar')) return;
      if (target.closest(CONTROL)) hideUndo();
    };
    document.addEventListener('click', onTap, true);
    return () => document.removeEventListener('click', onTap, true);
  }, [item]);

  return (
    // Always mounted (the snackbar inside is fixed, so this takes no room): screen readers announce what appears
    // in a live region that already exists, where one created with its text is often skipped.
    <div className="fsl-snackbar-host" role="status" aria-live="polite">
      {item && (
        <Snackbar
          key={item.id}
          announce={false}
          message={item.message}
          status={item.status}
          actionLabel={item.actionLabel}
          onAction={
            item.onAction
              ? () => {
                  hideUndo();
                  item.onAction?.();
                }
              : undefined
          }
          secondaryActionLabel={item.secondaryActionLabel}
          onSecondaryAction={
            item.onSecondaryAction
              ? () => {
                  hideUndo();
                  item.onSecondaryAction?.();
                }
              : undefined
          }
          onDismiss={hideUndo}
          onHold={hold}
        />
      )}
    </div>
  );
}
