import { useId, useState, type FormEvent } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { isValidAmount, vnDate, type LoanHistoryView, type LoanObligationView, type ObligationInput } from '@cc/core';
import { useT } from '@cc/web-i18n';
import {
  useCreateManualLoan, useLoan, useLoanHistory, useLoanReadiness, useSaveLoanObligations, useUpdateManualLoan,
} from '@cc/web-data-access/contractLoans';
import { useWalletDetails } from '@cc/web-data-access/personalMoney';
import { Amount } from '@cc/web-ui/components/Amount';
import { Button } from '@cc/web-ui/components/Button';
import { Icon } from '@cc/web-ui/components/icons';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { SkeletonList } from '@cc/web-ui/components/Skeleton';
import { Checkbox } from '@cc/web-ui/components/ui/checkbox';
import { Input } from '@cc/web-ui/components/ui/input';
import { Label } from '@cc/web-ui/components/ui/label';
import { AmountField } from '@cc/web-shared/components/AmountField';
import { Screen } from '@cc/web-shared/components/Screen';
import { WalletPickerSheet } from '@cc/web-shared/components/WalletPickerSheet';
import { LoanMigrationReview } from '../components/loans/LoanMigrationReview';
import { LoanReconfirmation, loanBaseline, parseLoanAmount, useLoanReconfirmation } from '../components/loans/ManualLoanFields';
import { loanDateLabel } from '../components/loans/LoanReadinessCards';
import { dueKey, ScheduleEditor, validSchedule } from '../components/loans/ScheduleEditor';

export function LoanFormScreen() {
  const { id } = useParams();
  const t = useT();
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

  return <ManualLoanForm key={id} title={title} back={back} loan={{
    id, name: loan.data.loan.name, startDate: loan.data.loan.startDate,
    history: history.data, target: readiness.data.monthlyTarget, endDate: readiness.data.scheduledEndDate,
    needsReview: readiness.data.needsReview || history.data.needsReview,
    obligations: readiness.data.obligations,
    outstandingPrincipal: readiness.data.outstandingPrincipal,
  }} refreshError={error} refreshing={loan.isFetching || history.isFetching || readiness.isFetching}
    refresh={() => { void loan.refetch(); void history.refetch(); void readiness.refetch(); }} />;
}

interface EditableLoan {
  id: string;
  name: string;
  startDate: string;
  history: LoanHistoryView;
  target: number | null;
  endDate: string | null;
  needsReview: boolean;
  obligations: LoanObligationView[];
  outstandingPrincipal: number;
}

function toObligationInput(row: LoanObligationView): ObligationInput {
  return { type: row.type, date: row.date, principal: row.principal, interest: row.interest };
}

type ScheduleSnapshot = { revision: number; rows: LoanObligationView[] };

function rebaseSchedule(draft: ObligationInput[], base: ScheduleSnapshot, current: ScheduleSnapshot): ObligationInput[] {
  if (base.revision === current.revision) return draft;
  const original = new Map(base.rows.map((row) => [dueKey(row), row]));
  const changed = new Set(draft.map(dueKey));
  const merged = new Map<string, ObligationInput>(current.rows.map((row) => [dueKey(row), toObligationInput(row)]));
  for (const key of original.keys()) {
    if (!changed.has(key)) merged.delete(key);
  }
  const seen = new Set<string>();
  const duplicates: ObligationInput[] = [];
  for (const row of draft) {
    const key = dueKey(row);
    const old = original.get(key);
    const latest = merged.get(key);
    if (seen.has(key)) duplicates.push(row);
    else if (!old || row.principal !== old.principal || row.interest !== old.interest) {
      merged.set(key, {
        ...row,
        principal: old && latest && row.principal === old.principal ? latest.principal : row.principal,
        interest: old && latest && row.interest === old.interest ? latest.interest : row.interest,
      });
    }
    seen.add(key);
  }
  return [...merged.values(), ...duplicates].sort((a, b) => dueKey(a).localeCompare(dueKey(b)));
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
  const saveSchedule = useSaveLoanObligations(loan?.id ?? '');
  const revision = loan?.history.revision;
  const mutationError = create.error ?? update.error ?? saveSchedule.error;
  const review = useLoanReconfirmation(revision, update.error ?? saveSchedule.error);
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
  const [editedRows, setEditedRows] = useState<{ base: ScheduleSnapshot; rows: ObligationInput[] }>();
  const [previewPending, setPreviewPending] = useState(false);
  const name = editedName ?? loan?.name ?? '';
  const startDate = editedStartDate ?? loan?.startDate ?? opening?.date ?? vnDate(new Date());
  const target = editedTarget ?? (loan?.target == null ? '' : String(loan.target));
  const reviewed = revision !== undefined && reviewedRevision === revision;
  const currentSchedule: ScheduleSnapshot | undefined = loan && revision !== undefined
    ? { revision, rows: loan.obligations } : undefined;
  const rows = editedRows
    ? (currentSchedule ? rebaseSchedule(editedRows.rows, editedRows.base, currentSchedule) : editedRows.rows)
    : (loan ? loan.obligations.map(toObligationInput) : []);
  const scheduleDirty = editedRows !== undefined;
  const startDateDirty = Boolean(loan && startDate !== loan.startDate);
  const metadataDirty = Boolean(
    loan && (
      name.trim() !== loan.name ||
      parseLoanAmount(target) !== loan.target ||
      startDateDirty ||
      reviewed
    ),
  );

  const openingPrincipal = parseLoanAmount(principal);
  const availableWallets = wallets.data?.wallets.filter((wallet) => !wallet.archived && wallet.currency === 'VND') ?? [];
  const openingWallet = availableWallets.find((wallet) => wallet.id === walletId);
  const openingWalletId = openingWallet?.id;
  const monthlyTarget = parseLoanAmount(target);
  const pending = create.isPending || update.isPending || saveSchedule.isPending;
  const scheduleOk = validSchedule(rows, loan?.obligations ?? []);
  const valid = !previewPending && !refreshError && !refreshing && (!review.required || review.confirmed) &&
    Boolean(name.trim() && name.trim().length <= 40 && startDate) &&
    monthlyTarget !== null && monthlyTarget >= 0 && scheduleOk &&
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

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!valid || pending || monthlyTarget === null) return;
    if (loan && revision !== undefined) {
      const metadata = {
        name: name.trim(),
        monthlyTarget,
        scheduledEndDate: loan.endDate ?? null,
        ...(startDateDirty ? { startDate } : {}),
      };
      try {
        let nextRevision = revision;
        if (metadataDirty || !scheduleDirty) {
          const result = await update.mutateAsync({ ...metadata, revision, ...(reviewed ? { confirmReview: true } : {}) });
          nextRevision = result.revision;
        }
        if (scheduleDirty) {
          await saveSchedule.mutateAsync({
            rows: rows.map(({ type, date, principal: p, interest }) => ({ type, date, principal: p, interest })),
            revision: nextRevision,
          });
        }
        saved(loan.id);
      } catch {
        // Error is surfaced by update.error / saveSchedule.error
      }
    } else if (!loan && openingPrincipal !== null) {
      create.mutate(
        {
          name: name.trim(), monthlyTarget, scheduledEndDate: null, openingDate: startDate, openingPrincipal, rows,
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
      <form id="manual-loan-form" onSubmit={(event) => { void submit(event); }} className="flex min-w-0 flex-col gap-4">
        <div className="grid gap-4 rounded-xl bg-card p-4">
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
              <AmountField stacked currency="VND" label={t('loanManual.openingPrincipal')} value={principal} onChange={setPrincipal} parseValue={parseLoanAmount} required />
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
          <AmountField stacked currency="VND" label={t('loanManual.target')} value={target} onChange={setTarget} parseValue={parseLoanAmount} required />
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
        <section className="space-y-3 rounded-xl bg-card p-4">
          <h2 className="m-0 text-base font-semibold">{t('loanManual.schedule')}</h2>
          <ScheduleEditor
            rows={rows}
            onChange={(next) => setEditedRows({ base: currentSchedule ?? { revision: 0, rows: [] }, rows: next })}
            savedRows={loan?.obligations ?? []}
            onPreviewChange={setPreviewPending}
            startDate={startDate}
            principalBalance={loan ? loan.outstandingPrincipal : (openingPrincipal ?? 0)}
          />
        </section>
        {mutationError && <InlineError error={mutationError} />}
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
