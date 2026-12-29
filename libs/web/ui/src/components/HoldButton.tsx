import { useEffect, useId, useRef, useState } from 'react';
import { cn } from '../lib/utils';
import { Button } from './Button';
import { Icon, type IconName } from './icons';

export const HOLD_CONFIRM_MS = 2000;
export type HoldKey = ' ' | 'Enter';

export interface HoldButtonProps {
  /** Primary action label; also used as the accessible button name. */
  label: string;
  /** Secondary helper text shown under the label and wired via aria-describedby. */
  hint?: string;
  /** Optional leading icon from `@cc/web-ui/components/icons`. */
  icon?: IconName;
  /** Disables holding and cancels any in-progress hold. */
  disabled?: boolean;
  /** Whether holding is currently allowed (e.g. parent menu is visible and uncovered). Defaults to true. */
  active?: boolean;
  /** Visual shape: `'row'` for a list row, `'button'` for a full-width danger-outline pill button. */
  variant?: 'row' | 'button';
  /** Hold duration in milliseconds. Defaults to 2000ms. */
  durationMs?: number;
  /** Called once when the hold finishes. Receives `' '` / `'Enter'` for keyboard holds, or `null` for pointer holds. */
  onComplete: (key: HoldKey | null) => void;
  className?: string;
  'data-testid'?: string;
}

/**
 * Tracks a Space/Enter key that completed a HoldButton hold and prevents
 * its release or auto-repeat from activating controls inside the opened confirmation.
 */
export function useHoldKeyGuard(open: boolean) {
  const keyRef = useRef<HoldKey | null>(null);
  useEffect(() => {
    if (!open) return;
    // Focus can move into the confirmation sheet/modal before the held key is released.
    function preventCarriedActivation(event: KeyboardEvent) {
      if (event.key !== keyRef.current) return;
      if (event.type === 'keyup' || event.repeat) event.preventDefault();
      if (event.type === 'keyup' || !event.repeat) keyRef.current = null;
    }
    window.addEventListener('keydown', preventCarriedActivation, true);
    window.addEventListener('keyup', preventCarriedActivation, true);
    return () => {
      keyRef.current = null;
      window.removeEventListener('keydown', preventCarriedActivation, true);
      window.removeEventListener('keyup', preventCarriedActivation, true);
    };
  }, [open]);
  return keyRef;
}

export function HoldButton({
  label,
  hint,
  icon,
  disabled = false,
  active = true,
  variant = 'button',
  durationMs = HOLD_CONFIRM_MS,
  onComplete,
  className,
  'data-testid': testId,
}: HoldButtonProps) {
  const hintId = useId();
  const hold = useRef<{ input: number | HoldKey; timer: number } | null>(null);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;
  const [holding, setHolding] = useState(false);

  function cancel() {
    if (!hold.current) return;
    window.clearTimeout(hold.current.timer);
    hold.current = null;
    setHolding(false);
  }

  useEffect(() => {
    if (!active || disabled) {
      cancel();
      return;
    }
    window.addEventListener('blur', cancel);
    window.addEventListener('pagehide', cancel);
    document.addEventListener('visibilitychange', cancel);
    document.addEventListener('pointerdown', cancel, true);
    return () => {
      cancel();
      window.removeEventListener('blur', cancel);
      window.removeEventListener('pagehide', cancel);
      document.removeEventListener('visibilitychange', cancel);
      document.removeEventListener('pointerdown', cancel, true);
    };
  }, [active, disabled]);

  function start(input: number | HoldKey) {
    if (!active || disabled || hold.current) return;
    setHolding(true);
    const timer = window.setTimeout(() => {
      cancel();
      onCompleteRef.current(typeof input === 'string' ? input : null);
    }, durationMs);
    hold.current = { input, timer };
  }

  const isRow = variant === 'row';

  const renderContent = (id?: string) => (
    <>
      {icon && <Icon name={icon} size={20} />}
      <span>
        {label}
        {hint && (
          <span id={id} className={cn('block text-sm font-normal', id && 'text-muted-foreground')}>
            {hint}
          </span>
        )}
      </span>
    </>
  );

  return (
    <Button
      variant="ghost"
      disabled={disabled}
      data-testid={testId}
      aria-describedby={hint ? hintId : undefined}
      aria-label={label}
      className={cn(
        'relative h-auto min-h-11 justify-start overflow-hidden border-0 whitespace-normal text-left select-none touch-pan-y motion-reduce:transition-none',
        isRow
          ? 'gap-2 rounded-lg px-3 py-2 text-base font-normal'
          : 'w-full gap-2.5 rounded-full inset-ring inset-ring-danger px-6 py-2.5 text-sm font-semibold',
        holding
          ? 'bg-danger-soft text-danger hover:bg-danger-soft hover:text-danger dark:hover:bg-danger-soft transition-none'
          : isRow
            ? 'bg-transparent text-danger hover:bg-danger-soft hover:text-danger dark:hover:bg-danger-soft motion-safe:transition-[color,background-color] motion-safe:duration-150 motion-safe:ease-out'
            : 'bg-card text-danger hover:bg-danger-soft hover:text-danger dark:hover:bg-danger-soft motion-safe:transition-[color,background-color] motion-safe:duration-150 motion-safe:ease-out',
        className,
      )}
      onContextMenu={(event) => event.preventDefault()}
      onPointerDown={(event) => {
        if (!event.isPrimary || event.button !== 0) return;
        event.currentTarget.setPointerCapture?.(event.pointerId);
        start(event.pointerId);
      }}
      onPointerMove={(event) => {
        if (hold.current?.input !== event.pointerId) return;
        // Touch capture keeps delivering events even outside the control.
        const rect = event.currentTarget.getBoundingClientRect();
        if (
          event.clientX < rect.left ||
          event.clientX >= rect.right ||
          event.clientY < rect.top ||
          event.clientY >= rect.bottom
        ) {
          cancel();
        }
      }}
      onPointerUp={cancel}
      onPointerCancel={cancel}
      onLostPointerCapture={cancel}
      onPointerLeave={() => {
        if (typeof hold.current?.input === 'number') cancel();
      }}
      onBlur={cancel}
      onKeyDown={(event) => {
        if (event.key === 'Escape') cancel();
        if (event.key !== ' ' && event.key !== 'Enter') return;
        event.preventDefault();
        if (!event.repeat) start(event.key);
      }}
      onKeyUp={(event) => {
        if (hold.current?.input === event.key) cancel();
      }}
    >
      {renderContent(hint ? hintId : undefined)}
      <span
        aria-hidden="true"
        className={cn(
          'pointer-events-none absolute inset-0 flex items-center justify-start rounded-none bg-destructive text-primary-foreground motion-reduce:hidden',
          isRow ? 'gap-2 px-3 py-2 text-base font-normal' : 'gap-2.5 px-6 py-2.5 text-sm font-semibold',
          holding
            ? 'opacity-100 [clip-path:inset(0_0_0_0)] motion-safe:transition-[clip-path] motion-safe:ease-linear'
            : 'opacity-0 [clip-path:inset(0_100%_0_0)] motion-safe:transition-[clip-path,opacity] motion-safe:duration-150 motion-safe:ease-out',
        )}
        style={{ transitionDuration: holding ? `${durationMs}ms` : undefined }}
      >
        {renderContent()}
      </span>
    </Button>
  );
}
