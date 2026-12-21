import { useId, useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router';
import { vnDate, type LoanHistoryView, type ObligationInput } from '@cc/core';
import { useT } from '@cc/web-i18n';
import { useCreateManualLoan, useLoan, useLoanHistory, useLoanReadiness, useUpdateManualLoan } from '@cc/web-data-access/contractLoans';
import { Amount } from '@cc/web-ui/components/Amount';
import { Button } from '@cc/web-ui/components/Button';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { SkeletonList } from '@cc/web-ui/components/Skeleton';
import { Checkbox } from '@cc/web-ui/components/ui/checkbox';
import { Input } from '@cc/web-ui/components/ui/input';
import { Label } from '@cc/web-ui/components/ui/label';
import { AmountField } from '../components/AmountField';
import { Screen } from '../components/Screen';
import { LoanMigrationReview } from '../components/loans/LoanMigrationReview';
import { LoanReconfirmation, loanBaseline, parseLoanAmount, useLoanReconfirmation } from '../components/loans/ManualLoanFields';
import { loanDateLabel } from '../components/loans/LoanReadinessCards';
import { ScheduleEditor, validSchedule } from '../components/loans/ScheduleEditor';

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
}

function ManualLoanForm({ title, back, loan, refreshError, refreshing, refresh }: {
  title: string; back: string; loan?: EditableLoan; refreshError?: Error | null; refreshing?: boolean; refresh?: () => void;
}) {
  const t = useT();
  const reviewId = useId();
  const navigate = useNavigate();
  const create = useCreateManualLoan();
  const update = useUpdateManualLoan(loan?.id ?? '');
  const revision = loan?.history.revision;
  const review = useLoanReconfirmation(revision, update.error);
  const opening = loan ? loanBaseline(loan.history) : undefined;
  const [editedName, setName] = useState<string>();
  const [openingDate, setOpeningDate] = useState(opening?.date ?? loan?.startDate ?? vnDate(new Date()));
  const [principal, setPrincipal] = useState(opening ? String(opening.principal) : '');
  const [editedTarget, setTarget] = useState<string>();
  const [editedEndDate, setEndDate] = useState<string>();
  const [reviewedRevision, setReviewedRevision] = useState<number>();
  const [rows, setRows] = useState<ObligationInput[]>([]);
  const [previewPending, setPreviewPending] = useState(false);
  const name = editedName ?? loan?.name ?? '';
  const target = editedTarget ?? (loan?.target == null ? '' : String(loan.target));
  const endDate = editedEndDate ?? loan?.endDate ?? '';
  const reviewed = revision !== undefined && reviewedRevision === revision;

  const openingPrincipal = parseLoanAmount(principal);
  const monthlyTarget = parseLoanAmount(target);
  const pending = create.isPending || update.isPending;
  const valid = !previewPending && !refreshError && !refreshing && (!review.required || review.confirmed) &&
    Boolean(name.trim() && name.trim().length <= 40 && openingDate && (!endDate || endDate >= (opening?.date ?? openingDate))) &&
    monthlyTarget !== null && monthlyTarget >= 0 && (Boolean(loan) || (openingPrincipal !== null && openingPrincipal >= 0 && validSchedule(rows)));
  const saved = (id: string) => navigate(`/loans/${encodeURIComponent(id)}`, { replace: true });

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!valid || pending || monthlyTarget === null) return;
    const metadata = { name: name.trim(), monthlyTarget, scheduledEndDate: endDate || null };
    if (loan && revision !== undefined) {
      update.mutate({ ...metadata, revision, ...(reviewed ? { confirmReview: true } : {}) },
        { onSuccess: (result) => saved(result.loanId) });
    } else if (!loan && openingPrincipal !== null) {
      create.mutate({ ...metadata, openingDate, openingPrincipal, rows }, { onSuccess: (result) => saved(result.loan.id) });
    }
  }

  return (
    <Screen title={title} back={back} barAboveKeyboard bottomBar={
      <Button type="submit" form="manual-loan-form" block disabled={!valid || pending} loading={pending}>
        {loan ? t('personalEntry.save') : t('loanManual.create')}
      </Button>
    }>
      <form id="manual-loan-form" onSubmit={submit} className="flex min-w-0 flex-col gap-4">
        <div className="grid gap-4 rounded-xl bg-card p-4">
          <Label className="grid gap-1 text-sm font-semibold">
            {t('loanManual.name')}
            <Input value={name} onChange={(event) => setName(event.target.value)} maxLength={40} required />
          </Label>
          {!loan && (
            <>
              <Label className="grid min-w-0 gap-1 text-sm font-semibold">
                {t('loanManual.openingDate')}
                <Input type="date" value={openingDate} max={vnDate(new Date())} onChange={(event) => setOpeningDate(event.target.value)} required />
              </Label>
              <AmountField stacked currency="VND" label={t('loanManual.openingPrincipal')} value={principal} onChange={setPrincipal} parseValue={parseLoanAmount} required />
            </>
          )}
          <AmountField stacked currency="VND" label={t('loanManual.target')} value={target} onChange={setTarget} parseValue={parseLoanAmount} required />
          <div className="grid min-w-0 gap-1">
            <Label className="grid min-w-0 gap-1 text-sm font-semibold">
              {t('loanManual.bankEnd')}
              <Input type="date" value={endDate} min={opening?.date ?? openingDate} onChange={(event) => setEndDate(event.target.value)} />
            </Label>
            <span className="text-xs font-normal text-muted-foreground">{t('loanManual.optional')}</span>
          </div>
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
        {!loan && (
          <section className="space-y-3 rounded-xl bg-card p-4">
            <h2 className="font-semibold">{t('loanManual.schedule')}</h2>
            <ScheduleEditor rows={rows} onChange={setRows} onPreviewChange={setPreviewPending} />
          </section>
        )}
        {(create.error || update.error) && <InlineError error={create.error ?? update.error} />}
        {refreshError && <InlineError error={refreshError} onRetry={refresh} />}
        <LoanReconfirmation review={review} disabled={Boolean(refreshError || refreshing || pending)} />
      </form>
    </Screen>
  );
}
