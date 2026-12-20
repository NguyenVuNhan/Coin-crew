import { useEffect, useRef, useState } from 'react';

export interface KeyboardState {
  /** The visible height dropped by more than KEYBOARD_MIN_PX from the keyboard-free height while typing, and stays true until the viewport recovers. */
  open: boolean;
  /** px of the LAYOUT viewport the keyboard covers (what a position:fixed bottom element must lift by). 0 when the layout viewport itself shrank. Same formula as today: max(0, round(innerHeight - vv.height - vv.offsetTop)). */
  inset: number;
  /** visualViewport.offsetTop, rounded (0 without visualViewport). Lets a fixed element anchor its top to the visible area. */
  viewportTop: number;
}

/** A keyboard shrinks the visible viewport by far more than browser chrome (a bottom address bar is ~60-80px). */
export const KEYBOARD_MIN_PX = 150;

const NON_TEXT_INPUT_TYPES = new Set([
  'button',
  'checkbox',
  'radio',
  'submit',
  'reset',
  'file',
  'range',
  'color',
]);

export function isTextEntry(el: Element | null): boolean {
  if (!el) return false;
  if (el instanceof HTMLTextAreaElement) return true;
  if (el instanceof HTMLElement && el.isContentEditable) return true;
  if (el instanceof HTMLInputElement) {
    return !NON_TEXT_INPUT_TYPES.has(el.type);
  }
  return false;
}

type Orientation = 'portrait' | 'landscape';

const ZERO_STATE: KeyboardState = { open: false, inset: 0, viewportTop: 0 };

const baselines: Partial<Record<Orientation, number>> = {};

export function resetKeyboardBaselineForTests(): void {
  delete baselines.portrait;
  delete baselines.landscape;
}

/**
 * The device's orientation, not the page's shape: when the keyboard shrinks the page (Firefox, and Chrome with
 * interactive-widget=resizes-content) a portrait phone's page becomes wider than tall, and reading that as landscape
 * swapped in a fresh baseline, so the keyboard never counted as open.
 */
function getOrientation(): Orientation {
  const type = typeof screen !== 'undefined' ? screen.orientation?.type : undefined;
  if (type) return type.startsWith('landscape') ? 'landscape' : 'portrait';
  if (typeof screen !== 'undefined' && screen.width > 0 && screen.height > 0) {
    return screen.width > screen.height ? 'landscape' : 'portrait';
  }
  return window.innerWidth > window.innerHeight ? 'landscape' : 'portrait';
}

function readKeyboardState(previousOpen: boolean): KeyboardState {
  if (typeof window === 'undefined' || !window.visualViewport) {
    return ZERO_STATE;
  }

  const vv = window.visualViewport;
  const orientation = getOrientation();
  const activeEl = typeof document !== 'undefined' ? document.activeElement : null;
  const typing = isTextEntry(activeEl);

  let baseline = baselines[orientation] ?? window.innerHeight;
  if (!typing && !previousOpen) {
    baseline = Math.max(baseline, window.innerHeight, vv.height);
  }
  baselines[orientation] = baseline;

  const offsetTop = vv.offsetTop ?? 0;
  const open = baseline - vv.height > KEYBOARD_MIN_PX && (typing || previousOpen);
  const inset = Math.max(0, Math.round(window.innerHeight - vv.height - offsetTop));
  const viewportTop = Math.round(offsetTop);

  return { open, inset, viewportTop };
}

/**
 * Tracks on-screen keyboard state using a remembered keyboard-free height per orientation,
 * so browsers that shrink the layout viewport (Firefox Android, Zalo WebView) are detected
 * alongside browsers that only shrink visualViewport (Chrome).
 */
export function useKeyboard(enabled: boolean = true): KeyboardState {
  const [state, setState] = useState<KeyboardState>(() =>
    enabled ? readKeyboardState(false) : ZERO_STATE,
  );
  const openRef = useRef(state.open);

  useEffect(() => {
    if (!enabled || typeof window === 'undefined' || !window.visualViewport) {
      openRef.current = false;
      setState(ZERO_STATE);
      return;
    }

    const vv = window.visualViewport;
    let rafId = 0;
    let lastHeight = vv.height;

    const update = () => {
      const next = readKeyboardState(openRef.current);
      const heightChanged = next.open && vv.height !== lastHeight;
      lastHeight = vv.height;
      openRef.current = next.open;
      setState((prev) =>
        !heightChanged &&
        prev.open === next.open &&
        prev.inset === next.inset &&
        prev.viewportTop === next.viewportTop
          ? prev
          : next,
      );
    };

    const onFocusOut = () => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(update);
    };

    update();
    vv.addEventListener('resize', update);
    vv.addEventListener('scroll', update);
    window.addEventListener('resize', update);
    document.addEventListener('focusin', update);
    document.addEventListener('focusout', onFocusOut);

    return () => {
      vv.removeEventListener('resize', update);
      vv.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
      document.removeEventListener('focusin', update);
      document.removeEventListener('focusout', onFocusOut);
      cancelAnimationFrame(rafId);
    };
  }, [enabled]);

  return enabled ? state : ZERO_STATE;
}
