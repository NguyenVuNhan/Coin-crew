import type { ReactNode, RefObject } from 'react';
import { cn } from '../lib/utils';
import { ResponsiveSheet } from './ui/responsive-sheet';

export interface SheetProps {
  open: boolean;
  onClose?: () => void;
  title: string;
  children: ReactNode;
  className?: string;
  dismissible?: boolean;
  describedBy?: string;
  /** Optional element to focus when the sheet opens. */
  initialFocusRef?: RefObject<HTMLElement | null>;
  /** Where focus goes on close instead of the opener. */
  finalFocusRef?: RefObject<HTMLElement | null>;
}

export function Sheet({
  open,
  onClose,
  title,
  children,
  className = '',
  dismissible = true,
  describedBy,
  initialFocusRef,
  finalFocusRef,
}: SheetProps) {
  return (
    <ResponsiveSheet
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose?.();
      }}
      title={title}
      dismissible={dismissible && typeof onClose === 'function'}
      className={cn('fsl-sheet', className)}
      describedBy={describedBy}
      initialFocusRef={initialFocusRef}
      finalFocusRef={finalFocusRef}
    >
      {children}
    </ResponsiveSheet>
  );
}
