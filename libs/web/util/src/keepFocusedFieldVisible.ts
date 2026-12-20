import { isTextEntry, KEYBOARD_MIN_PX } from './useKeyboard';

/** Room kept under a field that lists suggestions (a combobox), so at least three rows show above the keyboard. */
const SUGGESTION_ROOM_PX = 180;
/** Gap between the page header and a revealed field. */
const GAP_PX = 8;
/** How long after the keyboard opens its animation may still be resizing the viewport. */
const SETTLE_MS = 700;

/** How far above a field its label may sit and still count as part of it (a stacked amount box). */
const LABEL_REACH_PX = 96;

/**
 * Where a field's box starts on screen: its own top, or its label's when the label sits just above it, so revealing
 * the field never cuts its label off.
 */
export function fieldBoxTop(field: HTMLElement): number {
  const top = field.getBoundingClientRect().top;
  const labels = 'labels' in field ? (field as HTMLInputElement).labels : null;
  let boxTop = top;
  for (const label of Array.from(labels ?? [])) {
    const labelTop = label.getBoundingClientRect().top;
    if (labelTop < boxTop && labelTop >= top - LABEL_REACH_PX) boxTop = labelTop;
  }
  return boxTop;
}

/** The bottom of the page's sticky header, or 0 when the page has none. */
function headerBottom(): number {
  const header = document.querySelector<HTMLElement>('.fsl-screen__header');
  if (!header) return 0;
  const rect = header.getBoundingClientRect();
  return rect.bottom > 0 ? rect.bottom : 0;
}

/**
 * Scroll `field` so it sits just under the page header when it is hidden or too low to type into.
 * A combobox also needs room under it for its list. Sheets keep their own field in view, so a field inside a
 * dialog is left alone. Returns whether it scrolled.
 */
export function revealField(field: HTMLElement): boolean {
  if (field.closest('[role="dialog"]')) return false;
  const vv = window.visualViewport;
  const visibleTop = Math.max(headerBottom(), vv ? vv.offsetTop : 0);
  const visibleBottom = vv ? vv.offsetTop + vv.height : window.innerHeight;
  const rect = field.getBoundingClientRect();
  const boxTop = fieldBoxTop(field);
  const below = field.getAttribute('role') === 'combobox' ? SUGGESTION_ROOM_PX : GAP_PX;
  if (boxTop >= visibleTop + GAP_PX && rect.bottom + below <= visibleBottom) return false;
  const previous = field.style.scrollMarginTop;
  // Leave room for the label above the field as well as the header.
  field.style.scrollMarginTop = `${Math.round(visibleTop + GAP_PX + (rect.top - boxTop))}px`;
  field.scrollIntoView({ block: 'start', inline: 'nearest' });
  field.style.scrollMarginTop = previous;
  return true;
}

/**
 * Keeps the field being typed into visible on phones. Browsers scroll a focused field into view only when the
 * keyboard covers it, ignoring the page's fixed bars, and Firefox on Android often not at all, so a field low on the
 * page ended up behind the keyboard or the save bar. Started once for the whole app; returns a stop function.
 */
export function startKeepFocusedFieldVisible(): () => void {
  if (typeof window === 'undefined' || !window.visualViewport) return () => {};
  const vv = window.visualViewport;
  let fullHeight = vv.height;
  let openedAt = 0;
  let rafId = 0;

  const focusedField = (): HTMLElement | null => {
    const el = document.activeElement;
    return el instanceof HTMLElement && isTextEntry(el) ? el : null;
  };

  const keyboardOpen = () => fullHeight - vv.height > KEYBOARD_MIN_PX;

  const scheduleReveal = () => {
    cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(() => {
      const field = focusedField();
      if (field && keyboardOpen()) revealField(field);
    });
  };

  const onResize = () => {
    if (!keyboardOpen()) {
      // Keyboard down: this is the keyboard-free height (it changes as the browser's toolbars come and go).
      fullHeight = vv.height;
      openedAt = 0;
      return;
    }
    if (!focusedField()) return;
    const now = Date.now();
    if (openedAt === 0) openedAt = now;
    // Follow the keyboard while it animates in; after that, leave the person's own scrolling alone.
    if (now - openedAt <= SETTLE_MS) scheduleReveal();
  };

  const onFocusIn = () => {
    // Moving to another field with the keyboard already up: no resize comes, so reveal now.
    if (keyboardOpen()) scheduleReveal();
  };

  vv.addEventListener('resize', onResize);
  document.addEventListener('focusin', onFocusIn);
  return () => {
    vv.removeEventListener('resize', onResize);
    document.removeEventListener('focusin', onFocusIn);
    cancelAnimationFrame(rafId);
  };
}
