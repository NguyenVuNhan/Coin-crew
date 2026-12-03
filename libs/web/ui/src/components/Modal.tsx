import type { ReactNode } from 'react';
import { cn } from '../lib/utils';
import { ResponsiveSheet } from './ui/responsive-sheet';

export interface ModalProps {
  open: boolean;
  onClose?: () => void;
  title: string;
  children: ReactNode;
  className?: string;
  dismissible?: boolean;
  /** Pinned bottom bar rendered after the scrolling body. */
  footer?: ReactNode;
  /** Focus the first text field when the modal opens. */
  autoFocusField?: boolean;
}

export function Modal({
  open,
  onClose,
  title,
  children,
  className = '',
  dismissible = true,
  footer,
  autoFocusField,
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
      footer={footer}
      autoFocusField={autoFocusField}
    >
      {children}
    </ResponsiveSheet>
  );
}
