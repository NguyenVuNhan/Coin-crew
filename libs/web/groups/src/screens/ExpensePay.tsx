import { useState, useEffect, useRef } from 'react';
import { Link, Navigate, useLocation, useParams, useSearchParams } from 'react-router';
import { formatMoneyCode, formatVnd, roundToThousand, type PaidBy } from '@cc/core';
import { payerLabel, type ExpensePayView } from '@cc/core-groups';
import { useT } from '../copy';
import { useTrip } from '@cc/web-shared/lib/tripBase';
import { ApiClientError } from '@cc/web-data-access/client';
import { useTripView, useMe } from '@cc/web-data-access/hooks';
import { useExpensePay, useReportExpensePayment } from '../data/expensePay';
import { newIdempotencyKey } from '../data/people';
import { Screen } from '@cc/web-shared/components/Screen';
import { GuestSignIn } from '../components/GuestGate';
import { Button } from '@cc/web-ui/components/Button';
import { Amount } from '@cc/web-ui/components/Amount';
import { Sheet } from '@cc/web-ui/components/Sheet';
import { PayQr } from '../components/PayQr';
import { Icon } from '@cc/web-ui/components/icons';
import { Skeleton } from '@cc/web-ui/components/Skeleton';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { GroupedList } from '@cc/web-ui/components/GroupedList';
import { WhoPaidSheet } from '../components/WhoPaidSheet';
import { MergeConfirmSheet } from '@cc/web-shared/components/MergeConfirmSheet';
import { SportBillTable } from '../components/SportBillTable';
import { fxRateText } from '@cc/web-shared/components/FxRateStrip';
import { sportBillCalc } from '../lib/sportBill';
import { browserUrl } from '@cc/web-util/openInBrowser';
import { formatDay } from '@cc/web-util/time';
import { nameOf } from '@cc/web-util/tripText';

function ClaimWaitingStrip({ name }: { name: string }) {
  const t = useT();
  const [showSteps, setShowSteps] = useState(false);
  const currentHref = typeof window !== 'undefined' && window.location ? window.location.href : '';
  const openBrowserHref = browserUrl(currentHref);

  return (
    <div className="rounded-xl bg-warning-soft px-4 py-3 flex flex-col gap-2">
      <div className="flex items-center gap-2 text-sm text-foreground">
        <Icon name="clock" size={16} className="shrink-0" />
        <span>{t('claim.waiting', { name })}</span>
      </div>
      {openBrowserHref ? (
        <Button
          variant="ghost"
          block
          href={openBrowserHref}
          className="min-h-11 justify-center"
        >
          {t('claim.openBrowser')}
        </Button>
      ) : (
        <>
          <Button
            variant="ghost"
            block
            onClick={() => setShowSteps((s) => !s)}
            className="min-h-11 justify-center"
          >
            {t('claim.openBrowser')}
          </Button>
          {showSteps && (
            <p className="m-0 text-sm text-muted-foreground text-center">
              {t('claim.browserSteps')}
            </p>
          )}
        </>
      )}
    </div>
  );
}

export function ExpensePay() {
  const { tripId, href, viaLink } = useTrip();
  const { expenseId = '' } = useParams<{ expenseId: string }>();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const t = useT();

  const [claimParam, setClaimParam] = useState<string | null>(() => searchParams.get('claim'));
  const [mergeConfirmOpen, setMergeConfirmOpen] = useState(
    () => searchParams.get('claim') === 'incoming',
  );

  useEffect(() => {
    const claim = searchParams.get('claim');
    if (claim) {
      setClaimParam(claim);
      if (claim === 'incoming') {
        setMergeConfirmOpen(true);
      }
      const nextParams = new URLSearchParams(searchParams);
      nextParams.delete('claim');
      setSearchParams(nextParams, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const {
    view,
    error: viewError,
    isLoading: isViewLoading,
    refetch: refetchView,
  } = useTripView(tripId, 5000, { stopAfterMs: 10 * 60_000 });

  const {
    data: payData,
    error: payError,
    isLoading: isPayLoading,
    refetch: refetchPay,
  } = useExpensePay(tripId, expenseId, view?.trip.version ?? 0);

  const me = useMe({ enabled: claimParam === 'incoming' }).data;

  const reportMutation = useReportExpensePayment(tripId, expenseId);
  const payKey = useRef<{ key: string; amount: number; paidBy: PaidBy } | null>(null);
  const submittingRef = useRef(false);
  const [submitError, setSubmitError] = useState<unknown>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [billOpen, setBillOpen] = useState(false);

  // A guest only has their pay pages (a member on a link is moved to the trip's address), so while this page loads
  // or fails, back goes where the loaded page sends a guest: the name picker.
  const fallbackBack = viaLink || view?.me.kind === 'guest' ? href('/who') : tripId ? href('/') : undefined;

  if (viewError || payError) {
    return (
      <Screen title={t('pay.titleGeneric')} back={fallbackBack}>
        <InlineError
          error={viewError || payError}
          onRetry={() => {
            if (viewError) refetchView();
            if (payError) refetchPay();
          }}
        />
      </Screen>
    );
  }

  if (isViewLoading || isPayLoading || !view || !payData) {
    return (
      <Screen title={t('pay.titleGeneric')} back={fallbackBack}>
        <div className="fsl-expense-pay flex flex-col gap-4 py-2">
          <Skeleton height={80} radius="lg" />
          <Skeleton width={240} height={240} radius="lg" className="mx-auto" />
        </div>
      </Screen>
    );
  }

  const row = 'row' in payData ? payData.row : null;
  const billExpense = view.expenses.find((x) => x.id === expenseId || x.rootId === expenseId);

  if (!row) {
    const waiting = payData.row === null ? payData.claim : undefined;
    if (waiting) {
      // A Zalo account waiting to join someone who owes nothing here: stay locked, never back to "Who are you?".
      return (
        <Screen title={t('pay.titleGeneric')}>
          <div
            data-testid="pay-locked"
            className="fsl-expense-pay flex flex-col gap-4 max-w-[480px] mx-auto w-full py-4"
          >
            <ClaimWaitingStrip name={waiting.name} />
            <p className="fsl-expense-pay__nothing m-0 text-base text-center text-muted-foreground">
              {t('claim.nothingToPay', { name: waiting.name })}
            </p>
          </div>
        </Screen>
      );
    }
    if (view.me.participantId === null) {
      const currentPath = location.pathname + location.search;
      return (
        <Navigate
          to={`${href('/who')}?expense=${encodeURIComponent(expenseId)}&next=${encodeURIComponent(currentPath)}`}
          replace
        />
      );
    }
    if (billExpense && billExpense.payerId === view.me.participantId) {
      return <Navigate to={href(`/expenses/${encodeURIComponent(expenseId)}`)} replace />;
    }
    const name = nameOf(view, view.me.participantId);
    return (
      // The bill's name heads the page, so it says what it is about (a screen reader lands on it).
      <Screen
        title={billExpense?.description || t('pay.titleGeneric')}
        titleLines={2}
        back={view.me.kind === 'guest' ? href('/who') : href('/')}
      >
        <div className="fsl-expense-pay fsl-expense-pay__nothing-here flex flex-col items-center gap-4 max-w-[480px] mx-auto w-full py-8 text-center">
          <p className="m-0 text-base font-medium text-foreground">
            {t('expensePay.nothingHere', { name })}
          </p>
          {view.me.kind === 'guest' && (
            <Link
              to={
                href('/who') +
                '?expense=' +
                encodeURIComponent(expenseId) +
                '&next=' +
                encodeURIComponent(location.pathname + location.search)
              }
              className="fsl-expense-pay__switch inline-flex min-h-11 items-center text-primary font-semibold"
            >
              {t('guest.switch', { name })}
            </Link>
          )}
          {view.me.kind === 'guest' ? (
            <GuestSignIn className="self-stretch" pending={Boolean(view.me.hasPendingMembershipRequest)} pendingName={name} />
          ) : (
            <Button variant="ghost" href={href()} className="fsl-expense-pay__see-group">
              {t('owe.seeGroup')}
            </Button>
          )}
        </div>
      </Screen>
    );
  }

  const v = payData as ExpensePayView;
  const isLocked = v.viewer === 'claim';
  const claimName = v.claim?.name ?? v.row.name;
  const incomingRequest =
    me?.mergeRequests.incoming.find((r) => r.survivor.name === claimName) ??
    me?.mergeRequests.incoming?.[0];

  const calc = billExpense ? sportBillCalc(view, billExpense) : null;

  // A foreign bill: the share in the paid currency with its VND, then (when the payable is lower) why.
  const payFx = v.expense.fx;
  const shareVnd = view?.trip.roundTransfers ? roundToThousand(v.row.share) : v.row.share;
  // The VND is exact only when it came from the bank total and the group doesn't round it.
  const shareExact = (payFx?.rateMode ?? billExpense?.meta?.fx?.rateMode) === 'total' && shareVnd === v.row.share;
  const paidSoFar = v.paid
    .filter((p) => !p.notArrived && (p.status === 'says_paid' || p.status === 'confirmed'))
    .reduce((sum, p) => sum + p.amount, 0);
  // `remaining` is the share less what was paid, capped by what is owed to the payer once the group's debts net out.
  const netted = shareVnd - paidSoFar - v.row.remaining > 500;
  const leftNote =
    payFx && v.row.remaining > 0 && v.row.remaining !== shareVnd
      ? paidSoFar > 0 && netted
        ? t('fx.read.leftAfterBoth', { amount: formatVnd(v.row.remaining), paid: formatVnd(paidSoFar), payer: v.payer.name })
        : paidSoFar > 0
          ? t('fx.read.leftAfterPaid', { amount: formatVnd(v.row.remaining), paid: formatVnd(paidSoFar) })
          : t('fx.read.leftAfterNetting', { amount: formatVnd(v.row.remaining), payer: v.payer.name })
      : null;

  const submitReport = async (r: { amount: number; paidBy: PaidBy }) => {
    if (reportMutation.isPending || submittingRef.current) return;
    submittingRef.current = true;
    setSubmitError(null);
    try {
      if (
        !payKey.current ||
        payKey.current.amount !== r.amount ||
        payKey.current.paidBy !== r.paidBy
      ) {
        payKey.current = { key: newIdempotencyKey(), amount: r.amount, paidBy: r.paidBy };
      }
      await reportMutation.mutateAsync({
        amount: r.amount,
        paidBy: r.paidBy,
        idempotencyKey: payKey.current.key,
      });
      payKey.current = null;
    } catch (err) {
      if (err instanceof ApiClientError && err.code === 'CONFLICT') {
        payKey.current = null;
      }
      setSubmitError(err);
      throw err;
    } finally {
      submittingRef.current = false;
    }
  };

  const onPaid = async () => {
    if (reportMutation.isPending || submittingRef.current) return;
    if (!isLocked && v.row.slots >= 2) {
      setSheetOpen(true);
      return;
    }
    try {
      await submitReport({
        amount: v.row.remaining,
        paidBy: v.viewer === 'claim' ? 'self' : v.viewer,
      });
    } catch {
      // submitError already set in submitReport
    }
  };

  const handleSheetReport = async (r: { amount: number; paidBy: PaidBy }) => {
    await submitReport(r);
  };

  return (
    <Screen title={t('expensePay.title', { name: v.payer.name })} back={isLocked ? undefined : view?.me.kind === 'guest' ? href('/who') : href('/')}>
      <div
        data-testid={isLocked ? 'pay-locked' : undefined}
        className="fsl-expense-pay flex flex-col gap-4 max-w-[480px] mx-auto w-full py-4"
      >
        {claimParam === 'taken' && (
          <p role="alert" className="m-0 text-sm text-danger">
            {t('claim.taken', { name: claimName })}
          </p>
        )}

        {claimParam === 'invalid' && (
          <InlineError error={new Error()} />
        )}

        {isLocked && (
          <ClaimWaitingStrip name={claimName} />
        )}

        <div className="fsl-expense-pay__header flex flex-col items-center text-center gap-1">
          <p className="fsl-expense-pay__subtitle m-0 text-sm text-muted-foreground">
            {`${v.expense.description} · ${formatDay(v.expense.spentOn)}`}
          </p>
          <p className="fsl-expense-pay__row-label m-0 text-base font-medium text-foreground tabular-nums">
            {payFx
              ? t(shareExact ? 'fx.read.payShareExact' : 'fx.read.payShareApprox', {
                  name: v.row.name,
                  fx: formatMoneyCode(payFx.shareAmount, payFx.currency),
                  vnd: formatVnd(shareVnd),
                })
              : t('expensePay.rowLabel', { name: v.row.name })}
          </p>
          {payFx && (
            // The QR stays in VND; a foreign bill adds what was paid and the rate, as quiet context.
            <p data-testid="expense-pay-fx" className="fsl-expense-pay__fx m-0 text-sm text-muted-foreground tabular-nums">
              {t('fx.billForeignMeta', {
                amount: formatMoneyCode(payFx.amount, payFx.currency),
                rate: fxRateText(t, payFx.currency, payFx.rate),
              })}
            </p>
          )}
          {leftNote && (
            <p className="fsl-expense-pay__left-note m-0 text-sm text-foreground tabular-nums">{leftNote}</p>
          )}
        </div>

        {v.row.remaining > 0 ? (
          <>
            {v.pay && v.pay.bankState === 'ok' ? (
              <PayQr variant="pay" info={v.pay} />
            ) : (
              <>
                <div className="fsl-expense-pay__amount flex justify-center py-2">
                  <Amount value={v.row.remaining} size="lg" />
                </div>
                <p className="fsl-expense-pay__bank-notice m-0 text-sm text-muted-foreground text-center">
                  {t(v.pay?.bankState === 'pending' ? 'pay.bankPending' : 'pay.bankNone', {
                    name: v.payer.name,
                  })}
                </p>
              </>
            )}

            {submitError !== null && <InlineError error={submitError} onRetry={onPaid} />}

            <Button
              variant="primary"
              block
              loading={reportMutation.isPending}
              onClick={onPaid}
            >
              {t('pay.iPaid')}
            </Button>
          </>
        ) : (
          <div className="fsl-expense-pay__all-paid flex items-center justify-center p-4 text-center font-medium text-success">
            <span>{t('expensePay.allPaid')}</span>
          </div>
        )}

        {billExpense && (
          <Button
            variant="secondary"
            block
            className="fsl-expense-pay__view-bill"
            onClick={() => setBillOpen(true)}
          >
            {t('expensePay.viewBill')}
          </Button>
        )}

        {v.paid.length > 0 && (
          <div className="fsl-expense-pay__paid-list flex flex-col gap-2 pt-2 border-t border-border">
            {v.paid.map((p) => {
              const isNotReceived = p.notArrived || p.status === 'rejected';
              const labelKind = payerLabel({
                paidBy: p.paidBy,
                fromIsMember: v.row.isMember,
                slots: v.row.slots,
              });
              let who = v.row.name;
              if (labelKind === 'friend') {
                who = t('expensePay.friendOf', { name: v.row.name });
              } else if (labelKind === 'name_or_friend') {
                who = t('expensePay.nameOrFriend', { name: v.row.name });
              }

              if (isNotReceived) {
                return (
                  <div
                    key={p.paymentId}
                    className="fsl-expense-pay__paid flex items-center gap-2 min-h-11 text-sm text-danger"
                  >
                    <Icon name="x" size={16} className="shrink-0" />
                    <span className="tabular-nums">
                      {t('expensePay.notReceived', {
                        payer: v.payer.name,
                        amount: formatVnd(p.amount),
                      })}
                    </span>
                  </div>
                );
              }

              const isWaiting = p.status === 'says_paid';

              return (
                <div
                  key={p.paymentId}
                  className="fsl-expense-pay__paid flex items-center flex-wrap gap-2 min-h-11 text-sm text-muted-foreground"
                >
                  <Icon
                    name={isWaiting ? 'clock' : 'circleCheck'}
                    size={16}
                    className={isWaiting ? 'text-muted-foreground shrink-0' : 'text-success shrink-0'}
                  />
                  <span className="tabular-nums text-foreground">
                    {t('expensePay.paidLine', {
                      who,
                      amount: formatVnd(p.amount),
                    })}
                  </span>
                  {isWaiting && (
                    <span className="text-muted-foreground">
                      {t('pay.waitingConfirm', { name: v.payer.name })}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        )}
        {view?.me.kind === 'guest' && !isLocked && <GuestSignIn pending={Boolean(view.me.hasPendingMembershipRequest)} pendingName={v.row.name} />}
      </div>
      <WhoPaidSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        row={v.row}
        viewer={v.viewer === 'claim' ? 'self' : v.viewer}
        onReport={handleSheetReport}
      />
      {incomingRequest && (
        <MergeConfirmSheet
          request={incomingRequest}
          open={mergeConfirmOpen}
          onClose={() => setMergeConfirmOpen(false)}
        />
      )}
      {billExpense && (
        <Sheet
          open={billOpen}
          onClose={() => setBillOpen(false)}
          title={t('expensePay.billTitle')}
        >
          {calc ? (
            <SportBillTable
              calc={calc}
              total={billExpense.amount}
              meId={view.me.participantId}
              roundTransfers={Boolean(view.trip.roundTransfers)}
            />
          ) : (
            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between gap-3 text-base">
                <span className="font-semibold text-foreground">{billExpense.description}</span>
                <Amount value={billExpense.amount} />
              </div>
              {billExpense.meta?.fx && (
                <p className="fsl-expense-pay__bill-fx m-0 text-sm text-muted-foreground tabular-nums">
                  {t('fx.billForeignMeta', {
                    amount: formatMoneyCode(billExpense.meta.fx.amount, billExpense.meta.fx.currency),
                    rate: fxRateText(t, billExpense.meta.fx.currency, billExpense.meta.fx.rate),
                  })}
                </p>
              )}
              <GroupedList bordered>
                {billExpense.shares.map((s) => {
                  const shareVal = view.trip.roundTransfers ? roundToThousand(s.amount) : s.amount;
                  return (
                    <div
                      key={s.participantId}
                      className="flex items-center justify-between gap-3 px-4 py-3 min-h-11 text-sm"
                    >
                      <span className="text-foreground">{nameOf(view, s.participantId)}</span>
                      <Amount value={shareVal} />
                    </div>
                  );
                })}
              </GroupedList>
            </div>
          )}
        </Sheet>
      )}
    </Screen>
  );
}
