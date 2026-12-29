import { useId, useState, type FormEvent } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { isValidAmount, vnDate, type LoanHistoryView, type LoanInterestSchedule } from '@cc/core';
import { interestAccrualStart, lastProtectedInterestDate, planLoanDues } from '@cc/core-loans';
import { useLang } from '@cc/web-i18n';
import { useT } from '../copy';
import {
  useCreateManualLoan, useLoan, useLoanHistory, useLoanReadiness, useUpdateManualLoan,
  type LoanReadinessResponse,
} from '@cc/web-data-access/contractLoans';
import { useWalletDetails } from '@cc/web-data-access/personalMoney';
import { Amount } from '@cc/web-ui/components/Amount';
import { Button } from '@cc/web-ui/components/Button';
import { Icon } from '@cc/web-ui/components/icons';
import { InlineError, ownLoadError } from '@cc/web-ui/components/InlineError';
import { SkeletonList } from '@cc/web-ui/components/Skeleton';
import { Checkbox } from '@cc/web-ui/components/ui/checkbox';
import { Input } from '@cc/web-ui/components/ui/input';
import { Label } from '@cc/web-ui/components/ui/label';
import { Screen } from '@cc/web-shared/components/Screen';
import { WalletPickerSheet } from '@cc/web-shared/components/WalletPickerSheet';
import { LoanMigrationReview } from '../components/LoanMigrationReview';
import { LoanReconfirmation, loanBaseline, parseLoanAmount, useLoanReconfirmation } from '../components/ManualLoanFields';
import { loanDateLabel } from '../components/LoanReadinessCards';
import { LoanMoneyField, LoanTargetFields, LoanTermsFields } from '../components/LoanPlanFields';
import {
  emptyLoanTerms, isLegacyMonthlySchedule, isUnsupportedLegacySchedule, mergeHistoryPayments,
  readinessHoldings, readinessObligations, savedLoanTerms, scheduleOutdated,
  suggestedNextInterestDate, switchInterestPeriod, validateAndParseLoanTerms,
  type LoanInterestPeriod, type LoanTermsText,
} from '../components/loanTermsForm';

export function LoanFormScreen() {
  const { id } = useParams();
  const t = useT();
  const [lang] = useLang();
  const loan = useLoan(id);
  const history = useLoanHistory(id);
  const readiness = useLoanReadiness(id);
  const back = id ? `/loans/${encodeURIComponent(id)}` : '/recurring';
  const title = t(id ? 'loanManual.edit' : 'loanManual.create');

  if (!id) return <ManualLoanForm key="new" title={title} back={back} />;
  const error = loan.error ?? history.error ?? readiness.error;
  if (error && (!loan.data || !history.data || !readiness.data)) {
    return <Screen title={title} back={back}><InlineError error={loan.error ?? history.error ?? readiness.error}
      onRetry={() => { void loan.refetch(); void history.refetch(); void readiness.refetch(); }} /></Screen>;
  }
  if (!loan.data || !history.data || !readiness.data) {
    return <Screen title={title} back={back}><SkeletonList rows={4} /></Screen>;
  }
  if (loan.data.loan.archivedAt) return <Screen title={title} back={back}><p>{t('loanManual.archived')}</p></Screen>;

  const today = vnDate(new Date());
  const savedDues = mergeHistoryPayments(readiness.data.obligations, history.data.payments);

  return <ManualLoanForm key={id} title={title} back={back} loan={{
    id, name: loan.data.loan.name, startDate: loan.data.loan.startDate,
    interest: loan.data.loan.interest,
    history: history.data, overview: readiness.data,
    needsReview: readiness.data.needsReview || history.data.needsReview,
    terms: savedLoanTerms(loan.data.loan, readiness.data.scheduledEndDate, today, lang, savedDues),
  }} refreshError={error} refreshing={loan.isFetching || history.isFetching || readiness.isFetching}
    refresh={() => { void loan.refetch(); void history.refetch(); void readiness.refetch(); }} />;
}

interface EditableLoan {
  id: string;
  name: string;
  startDate: string;
  interest: LoanInterestSchedule;
  history: LoanHistoryView;
  overview: LoanReadinessResponse;
  needsReview: boolean;
  terms: LoanTermsText;
}

function ManualLoanForm({ title, back, loan, refreshError, refreshing, refresh }: {
  title: string; back: string; loan?: EditableLoan; refreshError?: Error | null; refreshing?: boolean; refresh?: () => void;
}) {
  const t = useT();
  const reviewId = useId();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const fromTransfer = !loan && params.get('disburse') === '1';
  const wallets = useWalletDetails({ enabled: !loan });
  const create = useCreateManualLoan();
  const update = useUpdateManualLoan(loan?.id ?? '');
  const revision = loan?.history.revision;
  const mutationError = create.error ?? update.error;
  const review = useLoanReconfirmation(revision, update.error);
  const opening = loan ? loanBaseline(loan.history) : undefined;
  const [editedName, setName] = useState<string>();
  const [editedStartDate, setStartDate] = useState<string | undefined>(() => {
    const date = fromTransfer ? params.get('date') : null;
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return undefined;
    const parsed = new Date(date);
    return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date ? date : undefined;
  });
  const [principal, setPrincipal] = useState(() => {
    if (opening) return String(opening.principal);
    const amount = fromTransfer ? params.get('amount') : null;
    return amount && /^\d+$/.test(amount) && isValidAmount(Number(amount), 'VND') ? amount : '';
  });
  const [walletId, setWalletId] = useState(() => loan ? '' : params.get('wallet') ?? '');
  const [walletPickerOpen, setWalletPickerOpen] = useState(false);
  const [editedTarget, setTarget] = useState<string>();
  const [reviewedRevision, setReviewedRevision] = useState<number>();
  const [editedTerms, setTerms] = useState<LoanTermsText>();
  const [anchorTouched, setAnchorTouched] = useState(false);
  const name = editedName ?? loan?.name ?? '';
  const startDate = editedStartDate ?? loan?.startDate ?? opening?.date ?? vnDate(new Date());
  const target = editedTarget ?? (loan?.overview.monthlyTarget == null ? '' : String(loan.overview.monthlyTarget));
  const reviewed = revision !== undefined && reviewedRevision === revision;
  const today = vnDate(new Date());
  const startDateDirty = Boolean(loan && startDate !== loan.startDate);

  const openingPrincipal = parseLoanAmount(principal);
  const availableWallets = wallets.data?.wallets.filter((wallet) => !wallet.archived && wallet.currency === 'VND') ?? [];
  const openingWallet = availableWallets.find((wallet) => wallet.id === walletId);
  const openingWalletId = openingWallet?.id;
  const monthlyTarget = parseLoanAmount(target);
  const pending = create.isPending || update.isPending;

  const savedDues = loan ? mergeHistoryPayments(loan.overview.obligations, loan.history.payments) : [];
  const lastProtected = lastProtectedInterestDate(savedDues, today);
  const defaultAddTerms: LoanTermsText = {
    ...emptyLoanTerms,
    anchorDate: suggestedNextInterestDate(startDate, today, editedTerms?.endDate),
  };
  const savedTerms = loan ? loan.terms : defaultAddTerms;
  const rawTermsText = editedTerms ?? savedTerms;
  const termsText: LoanTermsText = !loan && !anchorTouched && rawTermsText.every !== 'end'
    ? { ...rawTermsText, anchorDate: suggestedNextInterestDate(startDate, today, rawTermsText.endDate) }
    : rawTermsText;
  const termsEdited = editedTerms !== undefined && JSON.stringify(termsText) !== JSON.stringify(savedTerms);
  const scheduleChanged = termsText.every !== savedTerms.every ||
    termsText.dueDay !== savedTerms.dueDay ||
    termsText.anchorDate !== savedTerms.anchorDate;
  const preserveLegacyMonthly = Boolean(loan && isLegacyMonthlySchedule(loan.interest) && !scheduleChanged);
  const unsupportedLegacy = Boolean(loan && isUnsupportedLegacySchedule(loan.interest));

  const parsedTerms = validateAndParseLoanTerms(termsText, {
    startDate,
    today,
    isEdit: Boolean(loan),
    lastProtected,
    preserveLegacyMonthly,
  });
  const terms = parsedTerms.terms;
  const termsError = termsEdited || (startDateDirty && Boolean(loan && !unsupportedLegacy && savedTerms.endDate))
    ? parsedTerms.error
    : null;
  const termsIncomplete = termsError !== null;
  // Without new details the saved schedule stays, unless it no longer matches what is owed.
  const recalculate = terms && (
    !loan || termsEdited || startDateDirty || (!unsupportedLegacy && scheduleOutdated(loan.overview, today))
  ) ? terms : null;
  const principalOwed = loan ? loan.overview.outstandingPrincipal : openingPrincipal;
  const dues = recalculate && principalOwed !== null
    ? planLoanDues({ ...recalculate, startDate, endDate: termsText.endDate, principal: principalOwed, today, saved: savedDues })
      .map((row) => {
        const saved = savedDues.find((due) => due.date === row.date && due.type === row.type);
        return { ...row, paidPrincipal: saved?.paidPrincipal ?? 0, paidInterest: saved?.paidInterest ?? 0 };
      })
    : savedDues;

  // Preview next two upcoming interest dates from the same planner function used for saving.
  const previewDues = recalculate && principalOwed !== null
    ? dues
    : terms && principalOwed !== null && !unsupportedLegacy
      ? planLoanDues({ ...terms, startDate, endDate: termsText.endDate, principal: principalOwed, today, saved: savedDues })
        .map((row) => {
          const saved = savedDues.find((due) => due.date === row.date && due.type === row.type);
          return { ...row, paidPrincipal: saved?.paidPrincipal ?? 0, paidInterest: saved?.paidInterest ?? 0 };
        })
      : savedDues;
  const nextInterests = termsError
    ? []
    : previewDues
      .filter((due) => due.type === 'monthly' && due.date > today && due.interest > due.paidInterest)
      .map((due) => due.date)
      .slice(0, 2);

  const unlinkedInterestWarning = Boolean(loan && recalculate?.interest && (() => {
    const accrualStart = interestAccrualStart({
      startDate, interest: recalculate.interest, saved: savedDues, today,
    });
    return loan.history.payments.some((payment) =>
      !payment.obligationId && payment.interest > 0 &&
      (lastProtected !== null ? payment.date > lastProtected : payment.date >= accrualStart),
    );
  })());

  const readiness = principalOwed !== null && !termsIncomplete && dues.some((due) => due.type === 'annual') ? {
    today, outstandingPrincipal: principalOwed, freshContributions: loan?.overview.freshContributions ?? 0,
    holdings: loan ? readinessHoldings(loan.overview) : [], obligations: readinessObligations(dues),
  } : null;
  const valid = !termsIncomplete && !refreshError && !refreshing && (!review.required || review.confirmed) &&
    Boolean(name.trim() && name.trim().length <= 40 && startDate) &&
    monthlyTarget !== null && monthlyTarget >= 0 &&
    (Boolean(loan) || (
      openingPrincipal !== null && openingPrincipal >= 0 &&
      (!walletId || !wallets.isPending) &&
      (!fromTransfer || Boolean(openingWalletId)) &&
      (!openingWalletId || openingPrincipal > 0)
    ));
  const saved = (id: string) => navigate(`/loans/${encodeURIComponent(id)}`, { replace: true });

  function pickOpeningWallet(id: string) {
    setWalletId(id);
    setWalletPickerOpen(false);
  }

  function handlePeriodChange(nextEvery: LoanInterestPeriod) {
    setTerms(switchInterestPeriod(termsText, nextEvery, {
      isEdit: Boolean(loan), startDate, today, lastProtected,
    }));
  }

  function handleAnchorDateChange(nextDate: string) {
    setAnchorTouched(true);
    setTerms({ ...termsText, anchorDate: nextDate, preservedDay: undefined });
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!valid || pending || monthlyTarget === null) return;
    const details = {
      name: name.trim(), monthlyTarget, scheduledEndDate: termsText.endDate || null,
      ...(recalculate ? { terms: recalculate } : {}),
    };
    if (loan && revision !== undefined) {
      update.mutate({
        ...details, revision, ...(startDateDirty ? { startDate } : {}), ...(reviewed ? { confirmReview: true } : {}),
      }, { onSuccess: () => saved(loan.id) });
    } else if (!loan && openingPrincipal !== null) {
      create.mutate(
        {
          ...details, openingDate: startDate, openingPrincipal, rows: [],
          ...(openingWalletId ? { openingWalletId } : {}),
        },
        { onSuccess: (result) => saved(result.loan.id) },
      );
    }
  }

  return (
    <Screen title={title} back={back} barAboveKeyboard bottomBar={
      <Button type="submit" form="manual-loan-form" block disabled={!valid || pending} loading={pending}>
        {loan ? t('personalEntry.save') : t('loanManual.create')}
      </Button>
    }>
      <form id="manual-loan-form" onSubmit={submit} className="flex min-w-0 flex-col gap-4">
        <div className="grid min-w-0 gap-4 rounded-xl bg-card p-4">
          <Label className="grid gap-1 text-sm font-semibold">
            {t('loanManual.name')}
            <Input value={name} onChange={(event) => setName(event.target.value)} maxLength={40} required />
          </Label>
          <Label className="grid min-w-0 gap-1 text-sm font-semibold">
            {t('loanManual.startDate')}
            <Input
              type="date"
              value={startDate}
              max={loan ? undefined : vnDate(new Date())}
              onChange={(event) => setStartDate(event.target.value)}
              required
            />
          </Label>
          {!loan && (
            <>
              <LoanMoneyField label={t('loanManual.openingPrincipal')} value={principal} onChange={setPrincipal} required />
              <button
                type="button"
                data-testid="loan-opening-wallet-row"
                aria-haspopup="dialog"
                aria-expanded={walletPickerOpen}
                disabled={wallets.isPending}
                onClick={() => setWalletPickerOpen(true)}
                className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-3 rounded-xl border-0 bg-transparent px-4 py-2 text-left hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
              >
                <span className="text-sm font-medium text-muted-foreground">{t('loanManual.openingWallet')}</span>
                <span className="flex min-w-0 items-center gap-2 text-base font-medium text-foreground">
                  <span className="truncate">{openingWallet?.name ?? t(fromTransfer ? 'personalEntry.pickWallet' : 'loanManual.openingWalletNone')}</span>
                  <Icon name="chevronRight" size={18} className="shrink-0 text-muted-foreground" />
                </span>
              </button>
              {wallets.error && <InlineError error={wallets.error} onRetry={() => { void wallets.refetch(); }} />}
            </>
          )}
          <LoanTermsFields
            value={termsText}
            onChange={setTerms}
            onPeriodChange={handlePeriodChange}
            onAnchorDateChange={handleAnchorDateChange}
            isEdit={Boolean(loan)}
            error={termsError}
            nextInterests={nextInterests}
            unlinkedInterestWarning={unlinkedInterestWarning}
          />
          {loan?.needsReview && (
            <div className="rounded-lg bg-warning-soft p-3 text-sm text-warning-foreground">
              <LoanMigrationReview history={loan.history} />
              {opening && (
                <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-2">
                  <span>{t('loanManual.cutover')} · <time dateTime={opening.date}>{loanDateLabel(opening.date)}</time></span>
                  <Amount value={opening.principal} size="sm" />
                </div>
              )}
              <Label htmlFor={reviewId} className="mt-2 flex min-h-11 items-center gap-2 font-normal">
                <Checkbox id={reviewId} checked={reviewed} onCheckedChange={(checked) => setReviewedRevision(checked === true ? revision : undefined)} />
                {t('loanManual.confirmReview')}
              </Label>
            </div>
          )}
        </div>
        <LoanTargetFields value={target} onChange={setTarget} readiness={readiness} />
        {mutationError && (
          <InlineError
            error={mutationError.status === 409 ? ownLoadError(t('loanManual.reloadConflict')) : mutationError}
            onRetry={mutationError.status === 409 ? refresh : undefined}
          />
        )}
        {refreshError && <InlineError error={refreshError} onRetry={refresh} />}
        <LoanReconfirmation review={review} disabled={Boolean(refreshError || refreshing || pending)} />
      </form>
      {!loan && (
        <WalletPickerSheet
          open={walletPickerOpen}
          onClose={() => setWalletPickerOpen(false)}
          wallets={availableWallets}
          selectedId={openingWalletId ?? null}
          onPick={pickOpeningWallet}
          noneOption={fromTransfer ? undefined : {
            label: t('loanManual.openingWalletNone'),
            selected: !openingWalletId,
            onPick: () => pickOpeningWallet(''),
          }}
        />
      )}
    </Screen>
  );
}
