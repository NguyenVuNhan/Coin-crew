import type { ReactNode, RefObject } from 'react';
import { cn } from '../lib/utils';
import { ResponsiveSheet } from './ui/responsive-sheet';

export interface ModalProps {
  open: boolean;
  onClose?: () => void;
  title: string;
  children: ReactNode;
  className?: string;
  dismissible?: boolean;
  describedBy?: string;
  initialFocusRef?: RefObject<HTMLElement | null>;
}

export function Modal({
  open,
  onClose,
  title,
  children,
  className = '',
  dismissible = true,
  describedBy,
  initialFocusRef,
}: ModalProps) {
  return (
    <ResponsiveSheet
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose?.();
      }}
      title={title}
      dismissible={dismissible && typeof onClose === 'function'}
      className={cn('fsl-modal', className)}
      describedBy={describedBy}
      initialFocusRef={initialFocusRef}
    >
      {children}
    </ResponsiveSheet>
  );
}
