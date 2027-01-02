import { useEffect, useState, type JSX } from 'react';
import { ApiClientError } from '@cc/web-data-access/client';
import { formatMoney } from '@cc/core';
import type { ImportGroupPayment } from '@cc/core-capture';
import { useT } from '../../copy';
import { useImport, useUndoImport } from '../../data/imports';
import { Button } from '@cc/web-ui/components/Button';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { Sheet } from '@cc/web-ui/components/Sheet';
import { SkeletonList } from '@cc/web-ui/components/Skeleton';
import { formatImportCount, formatImportDateRange } from '../../lib/importFormat';
import { formatDayMonth } from '@cc/web-shared/lib/scheduleWords';

export interface UndoImportSheetProps {
  importId: string | null;
  onClose: () => void;
  onUndone: (removed: number, reversed?: number) => void;
}

const paymentLine = (p: ImportGroupPayment) =>
  [p.personName, formatMoney(p.amount, 'VND'), p.tripName].filter(Boolean).join(', ');

function Payments({ title, payments, testId }: { title: string; payments: ImportGroupPayment[]; testId: string }) {
  return (
    <div data-testid={testId} className="rounded-xl bg-muted/60 p-4 flex flex-col gap-2 text-sm text-foreground tabular-nums">
      <p className="m-0 font-semibold">{title}</p>
      {payments.map((p) => (
        <p key={p.paymentId} className="m-0">
          {paymentLine(p)}
        </p>
      ))}
    </div>
  );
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
  const [paymentsChanged, setPaymentsChanged] = useState(false);
  const [undoError, setUndoError] = useState<unknown>(null);
  const [stoppedEarly, setStoppedEarly] = useState(false);
  const [removedBeforeResume, setRemovedBeforeResume] = useState(0);
  const [failedRunHandled, setFailedRunHandled] = useState(true);
  // Undone, with payments left in their groups: the sheet stays to name them.
  const [finished, setFinished] = useState<{ removed: number; reversed: number; kept: string[]; refused: ImportGroupPayment[] } | null>(null);

  useEffect(() => {
    setPaymentsChanged(false);
    setUndoError(null);
    setStoppedEarly(false);
    setRemovedBeforeResume(0);
    setFailedRunHandled(true);
    setFinished(null);
  }, [importId]);

  useEffect(() => {
    if (failedRunHandled || undoImport.isPending || !undoImport.isError) return;
    setFailedRunHandled(true);
    if (undoImport.progress.removed > 0) {
      setRemovedBeforeResume((prev) => prev + undoImport.progress.removed);
      setStoppedEarly(true);
    }
  }, [failedRunHandled, undoImport.isPending, undoImport.isError, undoImport.progress.removed]);

  const data = importQuery.data;
  const preview = data?.undoPreview;
  const payments = data?.groupPayments?.filter((p) => p.open) ?? [];
  const totalCount = preview ? preview.confirmed + preview.waiting + payments.length : 0;
  const removedSoFar = removedBeforeResume + undoImport.progress.removed;

  const providerLabel = data
    ? data.kind === 'pictures'
      ? t('pictures.row')
      : t(data.provider === 'gemini' ? 'import.source.gemini' : 'import.source.sheet')
    : null;
  const range = data ? formatImportDateRange(data.firstDate, data.lastDate) : null;
  const subtitle = [providerLabel, range].filter(Boolean).join(' · ');

  const completed = (removed: number, reversed: number) => {
    if (reversed) onUndone(removed, reversed);
    else onUndone(removed);
  };

  const handleConfirm = async () => {
    if (!importId) return;
    setPaymentsChanged(false);
    setUndoError(null);
    setStoppedEarly(false);
    setFailedRunHandled(false);
    try {
      const res = await undoImport.mutateAsync({ id: importId, payments });
      const totalRemoved = removedBeforeResume + res.removed;
      if (res.done) {
        setRemovedBeforeResume(0);
        setStoppedEarly(false);
        setFailedRunHandled(true);
        if (res.refused.length || res.kept?.length) {
          setFinished({ removed: totalRemoved, reversed: res.reversed, kept: res.kept ?? [], refused: res.refused });
        } else {
          completed(totalRemoved, res.reversed);
          onClose();
        }
      } else {
        setRemovedBeforeResume(totalRemoved);
        setStoppedEarly(true);
        setFailedRunHandled(true);
      }
    } catch (err) {
      if (err instanceof ApiClientError && err.details.paymentsChanged) {
        setPaymentsChanged(true);
        await importQuery.refetch();
      } else setUndoError(err);
    }
  };

  const close = () => {
    if (finished) completed(finished.removed, finished.reversed);
    onClose();
  };

  return (
    <Sheet open={open} onClose={close} title={t('import.undoTitle')}>
      <div
        data-testid="undo-import-sheet"
        className="fsl-undo-import flex flex-col gap-4"
      >
        {finished ? (
          <>
            {finished.refused.length > 0 && (
              <Payments testId="undo-import-refused" title={t('import.undoPaymentsRefused')} payments={finished.refused} />
            )}
            {finished.kept.length > 0 && (
              <p className="m-0 text-sm">{t('import.undoKept', { names: finished.kept.join(', ') })}</p>
            )}
            <Button variant="secondary" block data-testid="undo-import-close" onClick={close}>
              {t('import.undoClose')}
            </Button>
          </>
        ) : importQuery.isPending ? (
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

            {(preview.confirmed > 0 || preview.waiting > 0 || preview.replaced > 0) && (
              <div className="rounded-xl bg-muted/60 p-4 flex flex-col gap-2 text-sm text-foreground tabular-nums">
                {preview.confirmed > 0 && (
                  <p className="m-0 font-semibold">
                    {t('import.undoConfirmedCount', {
                      count: formatImportCount(preview.confirmed),
                    })}
                  </p>
                )}
                {preview.waiting > 0 && (
                  <p className="m-0 font-semibold">
                    {t('import.undoWaitingCount', {
                      count: formatImportCount(preview.waiting),
                    })}
                  </p>
                )}
                {preview.confirmed > 0 && (
                  <p className="m-0 text-muted-foreground">
                    {t('import.undoBalancesRestored')}
                  </p>
                )}
                {preview.replaced > 0 && (
                  <p className="m-0 text-muted-foreground">
                    {t('import.undoReplacedNote', {
                      count: formatImportCount(preview.replaced),
                    })}
                  </p>
                )}
              </div>
            )}

            {data.kind && !data.check?.removed && (
              <p className="m-0 text-sm">{t('import.undoCheck')}</p>
            )}
            {paymentsChanged && (
              <p role="alert" className="m-0 text-sm font-semibold">{t('import.undoReviewPayments')}</p>
            )}
            {payments.length > 0 && (
              <Payments testId="undo-import-payments" title={t('import.undoPayments')} payments={payments} />
            )}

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

            {undoImport.isPending && (
              <p
                role="status"
                data-testid="undo-import-progress"
                className="m-0 text-sm text-muted-foreground tabular-nums"
              >
                {removedSoFar === 0
                  ? t('import.undoStarting')
                  : t('import.undoProgress', { count: formatImportCount(removedSoFar) })}
              </p>
            )}

            {stoppedEarly && (
              <p
                role="status"
                data-testid="undo-import-stopped-early"
                className="m-0 rounded-xl bg-secondary p-3 text-sm text-secondary-foreground tabular-nums"
              >
                {t('import.undoIncomplete', {
                  count: formatImportCount(removedBeforeResume),
                })}
              </p>
            )}

            {undoError !== null && <InlineError error={undoError} />}

            <div className="flex flex-col gap-2.5">
              <Button
                variant="ghost"
                block
                data-testid="undo-import-confirm"
                disabled={undoImport.isPending || importQuery.isFetching}
                loading={undoImport.isPending}
                onClick={() => void handleConfirm()}
                className="border border-danger/40 text-danger hover:bg-danger-soft/50"
              >
                {stoppedEarly
                  ? t('import.undoContinue')
                  : t('import.undoConfirm', { count: formatImportCount(totalCount) })}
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
