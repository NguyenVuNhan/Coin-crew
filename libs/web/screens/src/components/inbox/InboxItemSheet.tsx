import { useMemo, type JSX } from 'react';
import type { AssetView, CategoryView, InboxItemView } from '@cc/core';
import { useT } from '@cc/web-i18n';
import { useAssets, useCategories } from '@cc/web-data-access/personalMoney';
import { Sheet } from '@cc/web-ui/components/Sheet';
import { draftTitle } from '../PlannedItemCard';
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
  const categoriesQuery = useCategories();
  const assetsQuery = useAssets();

  const categoriesById = useMemo(() => {
    const map = new Map<string, CategoryView>();
    for (const c of categoriesQuery.data?.categories ?? []) map.set(c.id, c);
    return map;
  }, [categoriesQuery.data?.categories]);

  const assetsById = useMemo(() => {
    const map = new Map<string, AssetView>();
    for (const a of assetsQuery.data?.assets ?? []) map.set(a.id, a);
    return map;
  }, [assetsQuery.data?.assets]);

  const itemTitle = useMemo(() => {
    if (!item) return t('inbox.sheetTitle');
    if (item.capture) {
      const d = item.capture.draft;
      if (d.merchant?.trim()) return d.merchant.trim();
      if (d.type === 'transfer') return t('import.transferLabel');
      if (d.type === 'buy' || d.type === 'sell') {
        const asset = d.assetId ? assetsById.get(d.assetId) : undefined;
        const tradeLabel = d.type === 'buy' ? t('import.buyLabel') : t('import.sellLabel');
        return asset ? `${tradeLabel} ${asset.name}` : tradeLabel;
      }
      const cat = d.categoryId ? categoriesById.get(d.categoryId) : undefined;
      return cat?.name || t('inbox.unknownMerchant');
    }
    return draftTitle(item.draft, categoriesById, assetsById, t);
  }, [item, categoriesById, assetsById, t]);

  const title = progress
    ? `${itemTitle} · ${progress.current}/${progress.total}`
    : itemTitle;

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
