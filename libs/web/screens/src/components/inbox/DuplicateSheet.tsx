import { useState, type JSX } from 'react';
import type {
  InboxFlagView,
  InboxItemView,
  WalletDetailView,
} from '@cc/core';
import { useT } from '@cc/web-i18n';
import { useResolveDuplicate } from '@cc/web-data-access/inbox';
import { Sheet } from '@cc/web-ui/components/Sheet';
import { DuplicateCompare } from './DuplicateCompare';

export interface DuplicateSheetProps {
  item: InboxItemView | null;
  flag: InboxFlagView | null;
  walletsById: Map<string, WalletDetailView>;
  allItemsById: Map<string, InboxItemView>;
  onClose: () => void;
  onResolved: (same: boolean) => void;
}

export function DuplicateSheet({
  item,
  flag,
  walletsById,
  allItemsById,
  onClose,
  onResolved,
}: DuplicateSheetProps): JSX.Element {
  const t = useT();
  const resolveDuplicate = useResolveDuplicate();
  const [error, setError] = useState<unknown>(null);

  const open = Boolean(item && flag);

  const handleResolve = async (same: boolean) => {
    if (!item || !flag) return;
    setError(null);
    try {
      await resolveDuplicate.mutateAsync({
        id: item.id,
        matchKind: flag.kind,
        matchId: flag.id,
        same,
      });
      onResolved(same);
      onClose();
    } catch (err) {
      setError(err);
    }
  };

  return (
    <Sheet open={open} onClose={onClose} title={t('inbox.dupSheetTitle')}>
      {item && flag && (
        <DuplicateCompare
          item={item}
          flag={flag}
          walletsById={walletsById}
          allItemsById={allItemsById}
          pending={resolveDuplicate.isPending}
          error={error}
          onResolve={(same) => void handleResolve(same)}
          containerTestId="inbox-duplicate-sheet"
          sameTestId="duplicate-same"
          differentTestId="duplicate-different"
        />
      )}
    </Sheet>
  );
}
