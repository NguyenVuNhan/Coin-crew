import { useState, type JSX } from 'react';
import { useT } from '@cc/web-i18n';
import { useImport, useUndoImport } from '@cc/web-data-access/imports';
import { Button } from '@cc/web-ui/components/Button';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { Sheet } from '@cc/web-ui/components/Sheet';
import { SkeletonList } from '@cc/web-ui/components/Skeleton';
import { formatDayMonth } from '../../lib/scheduleWords';

export interface UndoImportSheetProps {
  importId: string | null;
  onClose: () => void;
  onUndone: (removed: number) => void;
}

function formatDateRange(
  firstDate: string | null,
  lastDate: string | null,
): string | null {
  if (!firstDate && !lastDate) return null;
  if (firstDate && lastDate && firstDate !== lastDate) {
    return `${formatDayMonth(firstDate)}–${formatDayMonth(lastDate)}`;
  }
  return formatDayMonth(firstDate ?? lastDate!);
}

export function UndoImportSheet({
  importId,
  onClose,
  onUndone,
}: UndoImportSheetProps): JSX.Element {
  const t = useT();
  const open = Boolean(importId);
  const importQuery = useImport(importId, { enabled: open });
  const undoImport = useUndoImport();
  const [undoError, setUndoError] = useState<unknown>(null);

  const data = importQuery.data;
  const preview = data?.undoPreview;
  const totalCount = preview ? preview.confirmed + preview.waiting : 0;

  const providerLabel = data
    ? data.provider === 'gemini'
      ? t('import.source.gemini')
      : t('import.source.sheet')
    : null;
  const range = data ? formatDateRange(data.firstDate, data.lastDate) : null;
  const subtitle = [providerLabel, range].filter(Boolean).join(' · ');

  const handleConfirm = async () => {
    if (!importId) return;
    setUndoError(null);
    try {
      const res = await undoImport.mutateAsync(importId);
      onUndone(res.removed);
      onClose();
    } catch (err) {
      setUndoError(err);
    }
  };

  return (
    <Sheet open={open} onClose={onClose} title={t('import.undoTitle')}>
      <div
        data-testid="undo-import-sheet"
        className="fsl-undo-import flex flex-col gap-4"
      >
        {importQuery.isPending ? (
          <SkeletonList rows={3} />
        ) : importQuery.error ? (
          <InlineError
            error={importQuery.error}
            onRetry={() => void importQuery.refetch()}
          />
        ) : data && preview ? (
          <>
            {subtitle && (
              <p className="m-0 text-sm font-medium text-muted-foreground tabular-nums">
                {subtitle}
              </p>
            )}

            <div className="rounded-xl bg-muted/60 p-4 flex flex-col gap-2 text-sm text-foreground tabular-nums">
              <p className="m-0 font-semibold">
                {t('import.undoConfirmedCount', { count: preview.confirmed })}
              </p>
              <p className="m-0 font-semibold">
                {t('import.undoWaitingCount', { count: preview.waiting })}
              </p>
              <p className="m-0 text-muted-foreground">
                {t('import.undoBalancesRestored')}
              </p>
              {preview.replaced > 0 && (
                <p className="m-0 text-muted-foreground">
                  {t('import.undoReplacedNote', { count: preview.replaced })}
                </p>
              )}
            </div>

            {preview.oversellWarnings.length > 0 && (
              <div
                data-testid="undo-import-oversell"
                className="rounded-xl bg-warning-soft text-warning-foreground p-3.5 text-sm flex flex-col gap-1.5"
              >
                {preview.oversellWarnings.map((w, idx) => (
                  <p key={`${w.assetName}-${w.date}-${idx}`} className="m-0">
                    {t('import.undoOversellWarning', {
                      asset: w.assetName,
                      date: formatDayMonth(w.date),
                    })}
                  </p>
                ))}
              </div>
            )}

            {undoError !== null && <InlineError error={undoError} />}

            <div className="flex flex-col gap-2.5">
              <Button
                variant="ghost"
                block
                data-testid="undo-import-confirm"
                disabled={undoImport.isPending}
                loading={undoImport.isPending}
                onClick={() => void handleConfirm()}
                className="border border-danger-soft text-danger hover:bg-danger-soft/50"
              >
                {t('import.undoConfirm', { count: totalCount })}
              </Button>
              <Button
                variant="secondary"
                block
                data-testid="undo-import-cancel"
                disabled={undoImport.isPending}
                onClick={onClose}
              >
                {t('import.undoCancel')}
              </Button>
            </div>
          </>
        ) : null}
      </div>
    </Sheet>
  );
}
