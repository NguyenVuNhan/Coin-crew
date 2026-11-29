import type { JSX } from 'react';
import type { InboxItemView } from '@cc/core';
import { useT } from '@cc/web-i18n';
import { Sheet } from '@cc/web-ui/components/Sheet';
import { InboxItemPanel } from './InboxItemPanel';

export interface InboxItemSheetProps {
  item: InboxItemView | null;
  onClose: () => void;
  onConfirmed?: () => void;
  onDismiss?: () => void;
  onOpenDuplicate?: () => void;
}

export function InboxItemSheet({
  item,
  onClose,
  onConfirmed,
  onDismiss,
  onOpenDuplicate,
}: InboxItemSheetProps): JSX.Element {
  const t = useT();

  return (
    <Sheet open={Boolean(item)} onClose={onClose} title={t('inbox.sheetTitle')}>
      {item && (
        <InboxItemPanel
          item={item}
          onDone={onClose}
          onConfirmed={() => {
            onClose();
            onConfirmed?.();
          }}
          onDismiss={
            onDismiss
              ? () => {
                  onClose();
                  onDismiss();
                }
              : undefined
          }
          onOpenDuplicate={
            onOpenDuplicate
              ? () => {
                  onClose();
                  onOpenDuplicate();
                }
              : undefined
          }
        />
      )}
    </Sheet>
  );
}
