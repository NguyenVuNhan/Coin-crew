import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from 'react';
import { useKeyboardInset } from '@cc/web-util/useKeyboardInset';
import { Icon } from './icons';
import { cn } from '../lib/utils';

/** A short second line under the message, such as the budget a saved expense pushed into "spending fast". */
export interface SnackbarStatus {
  text: string;
  tone: 'warning' | 'danger';
}

export interface SnackbarProps {
  message: string;
  status?: SnackbarStatus;
  actionLabel?: string;
  onAction?: () => void;
  secondaryActionLabel?: string;
  onSecondaryAction?: () => void;
  /** Swipe down or Escape closes it. Without this the snackbar can't be dismissed by hand. */
  onDismiss?: () => void;
  /** Told true while a finger, pointer or keyboard focus is on the snackbar, so its timer can wait. */
  onHold?: (held: boolean) => void;
  /** Announce the message itself (role="status"). A host that keeps its own live region passes false. */
  announce?: boolean;
}

const GAP = 12;
/** Below this the snackbar would sit on the page header, so it goes to the top instead. */
const HEADER_CLEARANCE = 64;
/** Things the snackbar must never cover: bars docked at the bottom and the field being typed in (with its add bar). */
const DOCKED = '.fsl-bottom-bar, [data-snackbar-avoid]';
const FIELD = 'input, textarea, select, [contenteditable="true"]';

interface Placement {
  edge: 'bottom' | 'top';
  px: number | null;
}

/**
 * Keeps the snackbar clear of what the person is using: above a docked bottom bar, above the keyboard, and
 * above the focused field (adding names one after another); at the top of the screen when there's no room.
 */
function usePlacement(ref: RefObject<HTMLDivElement | null>, keyboard: number): Placement {
  const [placement, setPlacement] = useState<Placement>({
    edge: 'bottom',
    px: null,
  });
  useLayoutEffect(() => {
    if (typeof window === 'undefined') return;
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => schedule()) : null;
    const measure = () => {
      const el = ref.current;
      if (!el) return;
      ro?.observe(el);
      const vh = window.innerHeight;
      let floor = vh - keyboard;
      // Bars docked to the bottom (fixed, or sticky and stuck there): the page's bottom bar, the number pad.
      document.querySelectorAll<HTMLElement>(DOCKED).forEach((bar) => {
        const r = bar.getBoundingClientRect();
        const position = getComputedStyle(bar).position;
        if (r.height > 0 && r.bottom >= floor - 1 && (position === 'fixed' || position === 'sticky')) {
          ro?.observe(bar);
          floor = Math.min(floor, r.top);
        }
      });
      // The field being typed in, with its add bar and any suggestion list that opens above it.
      const active = document.activeElement as HTMLElement | null;
      if (active && active !== document.body && active.matches(FIELD) && !el.contains(active)) {
        const region = (active.closest('.fsl-add-bar') as HTMLElement | null) ?? active;
        ro?.observe(region);
        let top = Infinity;
        let bottom = -Infinity;
        [region, ...Array.from(region.querySelectorAll<HTMLElement>('[role="listbox"]'))].forEach((part) => {
          const r = part.getBoundingClientRect();
          if (r.height === 0) return;
          top = Math.min(top, r.top);
          bottom = Math.max(bottom, r.bottom);
        });
        if (top < floor && bottom > floor - el.offsetHeight - GAP) floor = Math.min(floor, top);
      }
      const needsLift = floor < vh - keyboard || keyboard > 0;
      if (floor - el.offsetHeight - GAP < HEADER_CLEARANCE) {
        setPlacement((p) => (p.edge === 'top' ? p : { edge: 'top', px: null }));
      } else {
        const px = needsLift ? Math.round(vh - floor + GAP) : null;
        setPlacement((p) => (p.edge === 'bottom' && p.px === px ? p : { edge: 'bottom', px }));
      }
    };
    // Typing can open the suggestion list and a hint can grow the bar: measure again on the next frame.
    let frame = 0;
    const schedule = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        measure();
      });
    };
    measure();
    const vv = window.visualViewport;
    window.addEventListener('resize', schedule);
    vv?.addEventListener('resize', schedule);
    document.addEventListener('focusin', schedule);
    document.addEventListener('focusout', schedule);
    document.addEventListener('input', schedule, true);
    document.addEventListener('scroll', schedule, { capture: true, passive: true });
    return () => {
      if (frame) cancelAnimationFrame(frame);
      window.removeEventListener('resize', schedule);
      vv?.removeEventListener('resize', schedule);
      document.removeEventListener('focusin', schedule);
      document.removeEventListener('focusout', schedule);
      document.removeEventListener('input', schedule, true);
      document.removeEventListener('scroll', schedule, true);
      ro?.disconnect();
    };
  }, [ref, keyboard]);
  return placement;
}

/**
 * A short status message at the bottom of the screen, above the bottom bar, with up to two actions such as Undo.
 * Rendered in place (not through sonner's toast queue) because callers drive it from state and screen readers
 * need it announced as a status the moment it shows.
 */
export function Snackbar({
  message,
  status,
  actionLabel,
  onAction,
  secondaryActionLabel,
  onSecondaryAction,
  onDismiss,
  onHold,
  announce = true,
}: SnackbarProps) {
  const keyboard = useKeyboardInset();
  const innerRef = useRef<HTMLDivElement>(null);
  const placement = usePlacement(innerRef, keyboard);
  const returnFocus = useRef<HTMLElement | null>(null);
  const focusedInside = useRef(false);
  const drag = useRef<{ y: number; id: number } | null>(null);
  const [dragY, setDragY] = useState(0);

  const hasPrimary = actionLabel !== undefined && onAction !== undefined;
  const hasSecondary = secondaryActionLabel !== undefined && onSecondaryAction !== undefined;
  // One short line and one action fit on a row; anything more stacks so the message keeps the full width.
  const stacked = hasSecondary || status !== undefined || message.length > 32;

  // Closing while a button had focus would drop focus to <body>: hand it back to where it came from.
  useEffect(
    () => () => {
      if (!focusedInside.current) return;
      const back = returnFocus.current;
      queueMicrotask(() => {
        const now = document.activeElement;
        if ((now === null || now === document.body) && back?.isConnected) back.focus();
      });
    },
    [],
  );

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    onHold?.(true);
    if (!onDismiss || (e.target as HTMLElement).closest('button')) return;
    drag.current = { y: e.clientY, id: e.pointerId };
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!drag.current || drag.current.id !== e.pointerId) return;
    const dy = e.clientY - drag.current.y;
    setDragY(placement.edge === 'top' ? Math.min(0, dy) : Math.max(0, dy));
  };
  const onPointerEnd = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'mouse') onHold?.(false);
    if (!drag.current) return;
    drag.current = null;
    if (Math.abs(dragY) > 40) onDismiss?.();
    else setDragY(0);
  };

  // Tapping Undo while typing names must not take focus from the field (that drops the phone keyboard).
  const keepFocus = (e: ReactMouseEvent<HTMLButtonElement>) => {
    const active = document.activeElement;
    if (active instanceof HTMLElement && active.matches(FIELD)) e.preventDefault();
  };

  const actionClass =
    'fsl-snackbar__action min-h-11 min-w-11 shrink-0 cursor-pointer rounded-full px-3 font-semibold text-secondary hover:bg-background/10 focus-visible:ring-2 focus-visible:ring-secondary focus-visible:outline-none';

  return (
    <div
      className={cn(
        'fsl-snackbar pointer-events-none fixed inset-x-0 z-30 flex justify-center px-4',
        placement.edge === 'top'
          ? 'top-[calc(env(safe-area-inset-top,0px)+8px)]'
          : 'bottom-[calc(72px+env(safe-area-inset-bottom,0px)+12px)] lg:bottom-6',
      )}
      role={announce ? 'status' : undefined}
      data-placement={placement.edge}
      style={placement.edge === 'bottom' && placement.px !== null ? { bottom: placement.px } : undefined}
    >
      <div
        ref={innerRef}
        className={cn(
          'fsl-snackbar__inner pointer-events-auto flex w-full max-w-[448px] touch-pan-x rounded-2xl bg-foreground text-base text-background shadow-lg animate-in fade-in motion-reduce:animate-none',
          placement.edge === 'top' ? 'slide-in-from-top-2' : 'slide-in-from-bottom-2',
          stacked ? 'flex-col gap-1 pt-3 pr-2 pb-1 pl-4' : 'min-h-12 items-center gap-2 py-1 pr-2 pl-4',
          dragY === 0 && 'transition-transform duration-200 ease-out motion-reduce:transition-none',
        )}
        style={
          dragY !== 0
            ? {
                transform: `translateY(${dragY}px)`,
                opacity: Math.max(0.3, 1 - Math.abs(dragY) / 120),
              }
            : undefined
        }
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        onPointerEnter={(e) => e.pointerType === 'mouse' && onHold?.(true)}
        onPointerLeave={(e) => e.pointerType === 'mouse' && onHold?.(false)}
        onFocus={(e) => {
          if (!focusedInside.current) returnFocus.current = e.relatedTarget as HTMLElement | null;
          focusedInside.current = true;
          onHold?.(true);
        }}
        onBlur={(e) => {
          if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
          focusedInside.current = false;
          onHold?.(false);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && onDismiss) {
            e.stopPropagation();
            onDismiss();
          }
        }}
      >
        <div className={cn('flex min-w-0 flex-col gap-0.5', stacked ? 'pr-2' : 'flex-1 py-2')}>
          <span className="fsl-snackbar__message line-clamp-2 min-w-0 tabular-nums">{message}</span>
          {status && (
            <span className="fsl-snackbar__status flex min-w-0 items-center gap-1.5 text-sm text-background/80">
              <Icon
                name={status.tone === 'danger' ? 'ban' : 'zap'}
                size={16}
                className={cn('shrink-0', status.tone === 'danger' ? 'text-danger-soft' : 'text-warning-border')}
              />
              <span className="truncate">{status.text}</span>
            </span>
          )}
        </div>
        {(hasPrimary || hasSecondary) && (
          <div className={cn('fsl-snackbar__actions flex shrink-0 items-center gap-1', stacked && 'justify-end')}>
            {hasSecondary && (
              <button type="button" className={actionClass} onMouseDown={keepFocus} onClick={onSecondaryAction}>
                {secondaryActionLabel}
              </button>
            )}
            {hasPrimary && (
              <button type="button" className={actionClass} onMouseDown={keepFocus} onClick={onAction}>
                {actionLabel}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
