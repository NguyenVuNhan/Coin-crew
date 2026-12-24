import { useMemo, useState, type JSX } from 'react';
import { nameKey } from '@cc/core-capture';
import { type BookRow, type ImportRow } from '@cc/core';
import { useLang } from '@cc/web-i18n';
import { useT } from '../../copy';
import { Pill } from '@cc/web-ui/components/Pill';
import { GroupedList } from '@cc/web-ui/components/GroupedList';
import { TransactionRow } from '@cc/web-shared/components/TransactionRow';
import { CurrencyNetList, groupRows, rowKey } from '@cc/web-shared/components/groupRows';
import {
  importRowToEntryView,
  type ImportPreviewContext,
} from '../../lib/importPreview';
import {
  ImportPreviewSheet,
  type PreviewDetailItem,
} from './ImportPreviewSheet';

export interface ImportPreviewListProps {
  rows: ImportRow[];
  ctx: ImportPreviewContext;
  rowTestId: string;
  duplicateLines?: ReadonlySet<number>;
  creatingCategoryKeys?: ReadonlySet<string>;
}

export function ImportPreviewList({
  rows,
  ctx,
  rowTestId,
  duplicateLines,
  creatingCategoryKeys,
}: ImportPreviewListProps): JSX.Element {
  const t = useT();
  const [lang] = useLang();
  const [selectedEntryId, setSelectedEntryId] = useState<string | null>(null);

  const { bookRows, metaByEntryId } = useMemo(() => {
    const built: BookRow[] = [];
    const meta = new Map<string, PreviewDetailItem>();

    rows.forEach((row, index) => {
      const entry = importRowToEntryView(row, ctx, index);
      built.push({ kind: 'entry', entry });

      const fallbackWalletName = row.wallet?.trim() || undefined;
      const fallbackCounterpartName =
        row.type === 'transfer' ? (row.toWallet?.trim() || undefined) : undefined;

      let fallbackCategoryName: string | undefined;
      if (
        (row.type === 'expense' || row.type === 'income') &&
        !entry.categoryId &&
        row.category?.trim()
      ) {
        const key = `${row.type}:${nameKey(row.category)}`;
        if (creatingCategoryKeys?.has(key)) {
          fallbackCategoryName = row.category.trim();
        }
      }

      meta.set(entry.id, {
        row,
        entry,
        fallbackWalletName,
        fallbackCounterpartName,
        fallbackCategoryName,
        isDuplicate: duplicateLines?.has(row.line) ?? false,
      });
    });

    return { bookRows: built, metaByEntryId: meta };
  }, [rows, ctx, duplicateLines, creatingCategoryKeys]);

  const groups = useMemo(
    () => groupRows(bookRows, 'day', ctx.categories, lang, t),
    [bookRows, ctx.categories, lang, t],
  );

  const selectedItem = selectedEntryId
    ? (metaByEntryId.get(selectedEntryId) ?? null)
    : null;

  return (
    <>
      <div className="flex flex-col gap-3">
        {groups.map((group) => (
          <section
            key={group.id}
            data-testid={`tx-group-${group.id}`}
            className="fsl-tx-group flex flex-col gap-1.5"
          >
            <div className="fsl-tx-group__header flex items-center justify-between gap-2 px-1">
              <h3 className="m-0 text-xs font-semibold text-muted-foreground">
                {group.title}
              </h3>
              <CurrencyNetList
                nets={group.nets}
                hasExcludedMovements={group.hasExcludedMovements}
              />
            </div>
            <GroupedList>
              {group.rows.map((row) => {
                if (row.kind !== 'entry') return null;
                const info = metaByEntryId.get(row.entry.id);
                return (
                  <TransactionRow
                    key={rowKey(row)}
                    row={row}
                    wallets={ctx.wallets}
                    categories={ctx.categories}
                    assets={ctx.assets}
                    alwaysShowWallet
                    fallbackWalletName={info?.fallbackWalletName}
                    fallbackCounterpartName={info?.fallbackCounterpartName}
                    fallbackCategoryName={info?.fallbackCategoryName}
                    missingCategoryLabel={t('import.previewNoCategory')}
                    badge={
                      info?.isDuplicate ? (
                        <Pill tone="warning">{t('import.countDuplicate')}</Pill>
                      ) : undefined
                    }
                    testId={rowTestId}
                    onOpenEntry={(entry) => setSelectedEntryId(entry.id)}
                  />
                );
              })}
            </GroupedList>
          </section>
        ))}
      </div>

      <ImportPreviewSheet
        item={selectedItem}
        wallets={ctx.wallets}
        categories={ctx.categories}
        assets={ctx.assets}
        onClose={() => setSelectedEntryId(null)}
      />
    </>
  );
}
