import type { JSX } from 'react';
import type { InboxItemView } from '@cc/core';
import { useT } from '@cc/web-i18n';
import { Sheet } from '@cc/web-ui/components/Sheet';
import { InboxItemPanel } from './InboxItemPanel';

export interface InboxItemSheetProps {
  item: InboxItemView | null;
  progress?: { current: number; total: number } | null;
  onClose: () => void;
  onConfirmed?: () => void;
  onDismiss?: () => void;
  onOpenDuplicate?: () => void;
  onDuplicateResolved?: (same: boolean) => void;
}

export function InboxItemSheet({
  item,
  progress = null,
  onClose,
  onConfirmed,
  onDismiss,
  onOpenDuplicate,
  onDuplicateResolved,
}: InboxItemSheetProps): JSX.Element {
  const t = useT();
  const title = progress
    ? t('inbox.sheetTitleProgress', {
        current: progress.current,
        total: progress.total,
      })
    : t('inbox.sheetTitle');

  return (
    <Sheet open={Boolean(item)} onClose={onClose} title={title}>
      {item && (
        <InboxItemPanel
          item={item}
          onConfirmed={() => {
            if (onConfirmed) {
              onConfirmed();
            } else {
              onClose();
            }
          }}
          onDismiss={
            onDismiss
              ? () => {
                  onDismiss();
                }
              : undefined
          }
          onDuplicateResolved={(same) => {
            if (onDuplicateResolved) {
              onDuplicateResolved(same);
            } else {
              onClose();
            }
          }}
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
