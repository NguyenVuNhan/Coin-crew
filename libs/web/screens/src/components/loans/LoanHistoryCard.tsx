import { useState } from 'react';
import { formatMoney, type LoanHistoryView } from '@cc/core';
import { useT } from '@cc/web-i18n';
import { useReverseLoanAction } from '@cc/web-data-access/contractLoans';
import { Amount } from '@cc/web-ui/components/Amount';
import { Button } from '@cc/web-ui/components/Button';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { Sheet } from '@cc/web-ui/components/Sheet';
import { BaselineField, LoanReconfirmation, loanBaseline, parseLoanAmount, useLoanReconfirmation } from './ManualLoanFields';
import { LoanCard, loanDateLabel } from './LoanReadinessCards';

type ReverseItem = {
  kind: 'figures' | 'disbursements' | 'payments';
  id: string;
  date: string;
  reconfirmBaseline: boolean;
};

function ReverseLoanSheet({ loanId, history, item, close, available, refreshing }: {
  loanId: string; history: LoanHistoryView; item: ReverseItem; close: () => void; available: boolean; refreshing: boolean;
}) {
  const t = useT();
  const reverse = useReverseLoanAction(loanId);
  const revision = history.revision;
  const review = useLoanReconfirmation(revision, reverse.error);
  const [text, setText] = useState('');
  const baseline = item.reconfirmBaseline ? loanBaseline(history) : undefined;
  const baselinePrincipal = baseline ? parseLoanAmount(text) : null;
  const valid = available && !refreshing && (!review.required || review.confirmed) && (!baseline || baselinePrincipal !== null);
  return (
    <Sheet open onClose={close} title={t('loanManual.reverseConfirm')} footer={
      <Button block variant="danger" disabled={!valid || reverse.isPending} loading={reverse.isPending}
        onClick={() => reverse.mutate({ kind: item.kind, actionId: item.id, revision,
          ...(baselinePrincipal === null ? {} : { baselinePrincipal }) }, { onSuccess: close })}>
        {t('loanManual.reverse')}
      </Button>
    }>
      <div className="space-y-3 text-sm">
        <time dateTime={item.date}>{loanDateLabel(item.date)}</time>
        <p>{t('loanManual.reverseHelp')}</p>
        {baseline && <BaselineField date={baseline.date} value={text} onChange={setText} />}
        {reverse.error && <InlineError error={reverse.error} />}
        <LoanReconfirmation review={review} disabled={!available || refreshing || reverse.isPending} />
        {!available && <p className="text-danger">{t('loanManual.reversalUnavailable')}</p>}
      </div>
    </Sheet>
  );
}

export function LoanHistoryCard({ loanId, history, archived, refreshing }: {
  loanId: string; history: LoanHistoryView; archived: boolean; refreshing: boolean;
}) {
  const t = useT();
  const [selected, select] = useState<ReverseItem>();
  const baseline = loanBaseline(history);
  const superseded = new Set(history.anchors.filter((anchor) => !anchor.reversedAt).map((anchor) => anchor.supersedesAnchorId));
  const rows = [
    ...history.anchors.map((anchor) => ({
      ...anchor, kind: 'figures' as const, amounts: [{ label: t('loanManual.principal'), amount: anchor.principal }],
      title: t(anchor.kind === 'correction' ? 'loanManual.correction' : anchor.kind === 'cutover' ? 'loanManual.cutover' : 'loanManual.opening'),
      status: anchor.reversedAt ? t('loanManual.reversed') : superseded.has(anchor.id) ? t('loanManual.superseded') : null,
      canReverse: anchor.kind === 'correction' && !anchor.reversedAt && !superseded.has(anchor.id),
      reconfirmBaseline: Boolean(baseline && anchor.date < baseline.date), transactionId: null,
    })),
    ...history.draws.map((draw) => ({
      ...draw, kind: 'disbursements' as const, amounts: [{ label: t('loanManual.principal'), amount: draw.amount }],
      title: t('loanManual.draw'), status: null, canReverse: true,
      reconfirmBaseline: Boolean(baseline && draw.date <= baseline.date),
    })),
    ...history.payments.map((payment) => ({
      ...payment, kind: 'payments' as const,
      amounts: [
        { label: t('loanManual.principal'), amount: payment.principal },
        { label: t('loanManual.extraPrincipal'), amount: payment.extraPrincipal },
        { label: t('loanManual.interest'), amount: payment.interest },
        { label: t('loanManual.fee'), amount: payment.fee },
      ].filter(({ amount }) => amount > 0),
      title: t(payment.fee && !(payment.principal || payment.extraPrincipal || payment.interest) ? 'loanManual.fee' : 'loanManual.payment'),
      status: payment.source === 'other' ? t('loanManual.other') : null,
      canReverse: true, reconfirmBaseline: Boolean(baseline && payment.date <= baseline.date && (payment.principal || payment.extraPrincipal)),
    })),
  ].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  const currentSelection = selected && rows.find((row) => row.kind === selected.kind && row.id === selected.id);

  return (
    <LoanCard title={t('loanManual.history')}>
      {rows.length === 0 ? <p className="text-sm text-muted-foreground">{t('loanManual.noHistory')}</p> : (
        <ul className="divide-y divide-border">
          {rows.map((row) => (
            <li key={`${row.kind}:${row.id}`} className="space-y-1 py-3">
              <div className="flex flex-wrap justify-between gap-x-2 text-sm">
                <span className="font-semibold">{row.title}</span>
                <time className="tabular-nums text-muted-foreground" dateTime={row.date}>{loanDateLabel(row.date)}</time>
              </div>
              {row.status && <p className="text-xs text-muted-foreground">{row.status}</p>}
              <dl>
                {row.amounts.map(({ label, amount }) => (
                  <div key={label} className="flex flex-wrap justify-between gap-x-3 text-sm">
                    <dt className="text-muted-foreground">{label}</dt>
                    <dd><Amount value={amount} size="sm" /></dd>
                  </div>
                ))}
              </dl>
              {(row.transactionId || (!archived && row.canReverse)) && (
                <div className="flex flex-wrap gap-2 pt-1">
                  {row.transactionId && <Button variant="ghost" href={`/entries/${encodeURIComponent(row.transactionId)}`}>{t('loanManual.entry')}</Button>}
                  {!archived && row.canReverse && (
                    <Button
                      variant="ghost"
                      aria-label={`${t('loanManual.reverse')} ${row.title} ${row.amounts.map(({ amount }) => formatMoney(amount, 'VND')).join(' ')} ${loanDateLabel(row.date)}`}
                      onClick={() => select(row)}
                    >
                      {t('loanManual.reverse')}
                    </Button>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {selected && <ReverseLoanSheet item={currentSelection ?? selected} loanId={loanId} history={history}
        available={Boolean(currentSelection?.canReverse && !archived)} refreshing={refreshing} close={() => select(undefined)} />}
    </LoanCard>
  );
}
