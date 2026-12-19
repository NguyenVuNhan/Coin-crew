import { NativeSelect, NativeSelectOption } from '@cc/web-ui/components/ui/native-select';
import { useEffect, useMemo, useState, type FormEvent, type JSX } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import {
  daysInMonth,
  vnDate,
  type ContractLoanInput,
  type LoanInterestSchedule,
  type LoanPrincipalMode,
} from '@cc/core';
import { useLang, useT } from '@cc/web-i18n';
import {
  useDeleteLoan,
  useLoan,
  useSaveLoan,
} from '@cc/web-data-access/contractLoans';
import { useCategories, useCreateEntry, useWalletDetails } from '@cc/web-data-access/personalMoney';
import { Button } from '@cc/web-ui/components/Button';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { Modal } from '@cc/web-ui/components/Modal';
import { SkeletonList } from '@cc/web-ui/components/Skeleton';
import { Icon } from '@cc/web-ui/components/icons';
import { Input } from '@cc/web-ui/components/ui/input';
import { Label } from '@cc/web-ui/components/ui/label';
import { Switch } from '@cc/web-ui/components/ui/switch';
import { AmountField, evaluateAmountExpression, formatKeypadValue } from '../components/AmountField';
import { Screen } from '../components/Screen';
import { showUndo } from '../components/UndoSnackbarHost';
import { WalletForm } from '../components/WalletForm';
import { WalletPickerSheet } from '../components/WalletPickerSheet';
import { microToInput, parsePctToMicro } from '../components/loans/loanRates';
import { SegmentedRadioGroup } from '../components/loans/SegmentedRadioGroup';

type IntervalKind = LoanInterestSchedule['kind'];

function isValidYearlyMmdd(mmdd: string): boolean {
  const match = /^(\d{2})-(\d{2})$/.exec(mmdd);
  if (!match) return false;
  const month = Number(match[1]);
  const day = Number(match[2]);
  if (month < 1 || month > 12) return false;
  return day >= 1 && day <= daysInMonth(2024, month);
}

function isValidIsoDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12) return false;
  return day >= 1 && day <= daysInMonth(year, month);
}

export function LoanFormScreen(): JSX.Element {
  const { id } = useParams<{ id?: string }>();
  const isEdit = Boolean(id);
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const t = useT();
  const [lang] = useLang();

  const loanQuery = useLoan(id, { enabled: isEdit });
  const walletsQuery = useWalletDetails();
  const categoriesQuery = useCategories({ enabled: !isEdit });
  const saveLoan = useSaveLoan();
  const createEntry = useCreateEntry();
  const deleteLoan = useDeleteLoan();

  const wallets = useMemo(
    () => (walletsQuery.data?.wallets ?? []).filter((w) => !w.archived),
    [walletsQuery.data?.wallets],
  );
  const walletById = useMemo(() => new Map(wallets.map((w) => [w.id, w])), [wallets]);
  /** The fund picker offers saving wallets without an amount goal (spec §18.1). */
  const savingWallets = useMemo(
    () => wallets.filter((w) => w.kind === 'saving' && w.savingGoal == null),
    [wallets],
  );

  const [name, setName] = useState('');
  const [lender, setLender] = useState('');
  const [principalText, setPrincipalText] = useState(() => {
    if (isEdit) return '';
    const raw = searchParams.get('amount')?.trim() ?? '';
    if (!/^\d+$/.test(raw)) return '';
    const parsed = evaluateAmountExpression(raw, 'VND');
    return parsed !== null ? formatKeypadValue(parsed, 'VND') : '';
  });
  const [startDate, setStartDate] = useState(() => {
    if (!isEdit) {
      const rawDate = searchParams.get('date')?.trim() ?? '';
      if (isValidIsoDate(rawDate)) return rawDate;
    }
    return vnDate(new Date());
  });
  const [endDate, setEndDate] = useState('');
  const [intervalKind, setIntervalKind] = useState<IntervalKind>('monthly');
  const [intervalEvery, setIntervalEvery] = useState('1');
  const [weeklyDay, setWeeklyDay] = useState('1');
  const [monthlyDay, setMonthlyDay] = useState('');
  const [yearlyMmdd, setYearlyMmdd] = useState('');
  const [customDates, setCustomDates] = useState('');
  const [principalMode, setPrincipalMode] = useState<LoanPrincipalMode>('free');
  const [partAText, setPartAText] = useState('');
  const [partBText, setPartBText] = useState('');
  const [fundWalletId, setFundWalletId] = useState<string | null>(null);
  const [walletPrefilled, setWalletPrefilled] = useState(false);
  const [disburse, setDisburse] = useState(() => !isEdit && searchParams.get('disburse') === '1');
  const [walletPickerOpen, setWalletPickerOpen] = useState(false);
  const [paidByOther, setPaidByOther] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [graceEnd, setGraceEnd] = useState('');
  // Not in the form since spec §18.5: new loans shorten and count skip_first; edits keep the stored values.
  const [shortenOnPrepay, setShortenOnPrepay] = useState(true);
  const [dayCount, setDayCount] = useState<'skip_first' | 'skip_last'>('skip_first');
  const [minPrincipalText, setMinPrincipalText] = useState('');
  const [walletFormOpen, setWalletFormOpen] = useState(false);
  const [feeFreeText, setFeeFreeText] = useState('');
  const [minPrepayText, setMinPrepayText] = useState('');
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [hydratedId, setHydratedId] = useState<string | null>(null);

  const walletParam = !isEdit ? searchParams.get('wallet')?.trim() ?? null : null;

  useEffect(() => {
    if (isEdit || walletPrefilled || !walletParam || !walletsQuery.data) return;
    setWalletPrefilled(true);
    const match = wallets.find((w) => w.id === walletParam && w.currency === 'VND');
    if (match) {
      setFundWalletId(match.id);
    }
  }, [isEdit, walletPrefilled, walletParam, walletsQuery.data, wallets]);

  useEffect(() => {
    const loan = loanQuery.data?.loan;
    if (!isEdit || !loan || hydratedId === loan.id) return;
    setHydratedId(loan.id);
    setName(loan.name);
    setLender(loan.lender);
    setPrincipalText(String(loan.principal));
    setStartDate(loan.startDate);
    setEndDate(loan.endDate);
    setIntervalKind(loan.interest.kind);
    if (loan.interest.kind === 'weekly') setWeeklyDay(String(loan.interest.weekday));
    if (loan.interest.kind === 'monthly') {
      setMonthlyDay(String(loan.interest.day));
      setIntervalEvery(String(loan.interest.every ?? 1));
    }
    if (loan.interest.kind === 'yearly') {
      setYearlyMmdd(loan.interest.mmdd);
      setIntervalEvery(String(loan.interest.every ?? 1));
    }
    if (loan.interest.kind === 'dates') setCustomDates(loan.interest.dates.join(', '));
    setPrincipalMode(loan.principalMode);
    const firstRate = loan.rates[0];
    if (firstRate) {
      setPartAText(microToInput(firstRate.partAMicro, lang));
      setPartBText(microToInput(firstRate.partBMicro, lang));
    }
    setFundWalletId(loan.fundWalletId);
    setPaidByOther(loan.paidBy === 'other');
    setGraceEnd(loan.graceEnd ?? '');
    setShortenOnPrepay(loan.shortenOnPrepay);
    setDayCount(loan.dayCount);
    setFeeFreeText(loan.feeFreePerYear > 0 ? String(loan.feeFreePerYear) : '');
    setMinPrepayText(loan.minPrepay > 0 ? String(loan.minPrepay) : '');
    setMinPrincipalText(loan.minPrincipalPerYear > 0 ? String(loan.minPrincipalPerYear) : '');
  }, [isEdit, loanQuery.data?.loan, hydratedId]);

  const parsedPrincipal = evaluateAmountExpression(principalText.trim(), 'VND');
  const partAMicro = parsePctToMicro(partAText);
  const partBMicro = parsePctToMicro(partBText);

  const buildInterestSchedule = (): LoanInterestSchedule | null => {
    if (intervalKind === 'weekly') {
      const d = Number(weeklyDay);
      if (!Number.isInteger(d) || d < 0 || d > 6) return null;
      return { kind: 'weekly', weekday: d as 0 | 1 | 2 | 3 | 4 | 5 | 6 };
    }
    if (intervalKind === 'monthly') {
      const d = Number(monthlyDay);
      if (!Number.isInteger(d) || d < 1 || d > 31) return null;
      const every = Number(intervalEvery);
      if (!Number.isInteger(every) || every < 1 || every > 12) return null;
      return every > 1 ? { kind: 'monthly', day: d, every } : { kind: 'monthly', day: d };
    }
    if (intervalKind === 'yearly') {
      const mmdd = yearlyMmdd.trim();
      if (!isValidYearlyMmdd(mmdd)) return null;
      const every = Number(intervalEvery);
      if (!Number.isInteger(every) || every < 1 || every > 5) return null;
      return every > 1 ? { kind: 'yearly', mmdd, every } : { kind: 'yearly', mmdd };
    }
    const dates = customDates
      .split(',')
      .map((s) => s.trim())
      .filter((s) => /^\d{4}-\d{2}-\d{2}$/.test(s))
      .sort();
    if (dates.length === 0) return null;
    return { kind: 'dates', dates };
  };

  const interestSchedule = buildInterestSchedule();
  const yearlyInvalid =
    intervalKind === 'yearly' &&
    yearlyMmdd.trim().length > 0 &&
    !isValidYearlyMmdd(yearlyMmdd.trim());
  const hasRateInput = isEdit || partAText.trim().length > 0 || partBText.trim().length > 0;
  const rateValid = hasRateInput && partAMicro !== null && partBMicro !== null;
  const canSave =
    name.trim().length > 0 &&
    parsedPrincipal !== null &&
    parsedPrincipal > 0 &&
    Boolean(startDate) &&
    Boolean(endDate) &&
    endDate > startDate &&
    interestSchedule !== null &&
    rateValid;

  const saveDisabledReason = (() => {
    if (canSave) return null;
    if (name.trim().length === 0) return t('loans.formSaveReasonName');
    if (parsedPrincipal === null || parsedPrincipal <= 0) return t('loans.formSaveReasonPrincipal');
    if (!startDate || !endDate || endDate <= startDate) return t('loans.formSaveReasonEndDate');
    if (interestSchedule === null) return t('loans.formSaveReasonInterest');
    if (!rateValid) return t('loans.formSaveReasonRate');
    return null;
  })();

  const isSaving = saveLoan.isPending || createEntry.isPending;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (
      isSaving ||
      !canSave ||
      parsedPrincipal === null ||
      !interestSchedule ||
      partAMicro === null ||
      partBMicro === null
    ) {
      return;
    }

    const feeFree = feeFreeText.trim()
      ? (evaluateAmountExpression(feeFreeText.trim(), 'VND') ?? 0)
      : 0;
    const minPrepay = minPrepayText.trim()
      ? (evaluateAmountExpression(minPrepayText.trim(), 'VND') ?? 0)
      : 0;

    const minPrincipal = minPrincipalText.trim()
      ? (evaluateAmountExpression(minPrincipalText.trim(), 'VND') ?? 0)
      : 0;

    const input: ContractLoanInput = {
      name: name.trim(),
      lender: lender.trim(),
      principal: parsedPrincipal,
      startDate,
      endDate,
      interest: interestSchedule,
      principalMode,
      graceEnd: graceEnd.trim() || null,
      shortenOnPrepay,
      dayCount,
      feeFreePerYear: Math.max(0, feeFree),
      minPrepay: Math.max(0, minPrepay),
      minPrincipalPerYear: Math.max(0, minPrincipal),
      paidBy: paidByOther ? 'other' : 'owner',
      fundWalletId: paidByOther ? null : fundWalletId,
      ...(isEdit
        ? {}
        : {
            rates: [{ fromDate: startDate, partAMicro, partBMicro }],
          }),
    };

    const shouldDisburse = !isEdit && disburse && !paidByOther && Boolean(fundWalletId);
    const targetFundWalletId = fundWalletId;

    saveLoan.mutate(
      { id: isEdit ? id : undefined, input },
      {
        onSuccess: async (res) => {
          const loanUrl = `/loans/${encodeURIComponent(res.loan.id)}`;
          if (shouldDisburse && targetFundWalletId) {
            const borrowCategory = categoriesQuery.data?.categories.find(
              (c) => c.systemKey === 'borrow',
            );
            if (!borrowCategory) {
              showUndo({ message: t('loans.disburseFailed') });
              navigate(loanUrl, { replace: true });
              return;
            }
            try {
              await createEntry.mutateAsync({
                type: 'income',
                walletId: targetFundWalletId,
                amount: parsedPrincipal,
                categoryId: borrowCategory.id,
                date: startDate,
                note: name.trim() || t('loans.disburseNote'),
                tags: [],
                excludeFromReports: false,
              });
            } catch {
              showUndo({ message: t('loans.disburseFailed') });
            }
          }
          navigate(loanUrl, { replace: true });
        },
      },
    );
  };

  const handleDelete = () => {
    if (!id || deleteLoan.isPending) return;
    deleteLoan.mutate(id, {
      onSuccess: () => {
        navigate('/recurring', { replace: true });
      },
    });
  };

  if (isEdit && loanQuery.isPending) {
    return (
      <Screen title={t('loans.formEditTitle')} back="/recurring">
        <SkeletonList rows={5} />
      </Screen>
    );
  }

  const fundWallet = fundWalletId ? walletById.get(fundWalletId) : undefined;

  return (
    <Screen
      title={isEdit ? t('loans.formEditTitle') : t('loans.formAddTitle')}
      back={isEdit && id ? `/loans/${encodeURIComponent(id)}` : '/recurring'}
      bottomBar={
        <div className="flex flex-col gap-1.5 w-full">
          {saveDisabledReason && !isSaving && (
            <p
              data-testid="loan-form-save-reason"
              className="m-0 text-center text-xs text-muted-foreground"
            >
              {saveDisabledReason}
            </p>
          )}
          <Button
            type="submit"
            form="loan-form"
            variant="primary"
            block
            data-testid="loan-form-save"
            loading={isSaving}
            disabled={!canSave || isSaving}
          >
            {t('loans.formSave')}
          </Button>
        </div>
      }
    >
      <form
        id="loan-form"
        data-testid="loan-form"
        onSubmit={handleSubmit}
        className="flex flex-col gap-4 w-full pb-4"
      >
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="loan-name">{t('loans.formName')}</Label>
          <Input
            id="loan-name"
            data-testid="loan-form-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="text-base min-h-11 rounded-xl"
            required
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="loan-lender">{t('loans.formLender')}</Label>
          <Input
            id="loan-lender"
            data-testid="loan-form-lender"
            value={lender}
            onChange={(e) => setLender(e.target.value)}
            className="text-base min-h-11 rounded-xl"
          />
        </div>

        <AmountField
          label={t('loans.formPrincipal')}
          testId="loan-form-principal"
          currency="VND"
          value={principalText}
          onChange={setPrincipalText}
        />

        <div className="grid grid-cols-2 gap-2">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="loan-start-date">{t('loans.formStartDate')}</Label>
            <Input
              id="loan-start-date"
              data-testid="loan-form-start-date"
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="text-base min-h-11 rounded-xl"
              required
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="loan-end-date">{t('loans.formEndDate')}</Label>
            <Input
              id="loan-end-date"
              data-testid="loan-form-end-date"
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="text-base min-h-11 rounded-xl"
              required
            />
          </div>
        </div>

        {/* Interest schedule */}
        <div className="flex flex-col gap-2">
          <span
            id="loan-interest-schedule-label"
            className="text-sm font-medium leading-none text-foreground"
          >
            {t('loans.formInterestSchedule')}
          </span>
          <SegmentedRadioGroup
            ariaLabelledBy="loan-interest-schedule-label"
            testId="loan-interest-schedule-group"
            value={intervalKind}
            onChange={(nextKind) => {
              setIntervalKind(nextKind);
              setIntervalEvery('1');
            }}
            options={[
              { value: 'weekly', label: t('loans.formIntervalWeekly') },
              { value: 'monthly', label: t('loans.formIntervalMonthly') },
              { value: 'yearly', label: t('loans.formIntervalYearly') },
              { value: 'dates', label: t('loans.formIntervalCustom') },
            ]}
          />
          {intervalKind === 'weekly' && (
            <div className="flex flex-col gap-1">
              <Label htmlFor="loan-weekly-day" className="text-xs text-muted-foreground">
                {t('loans.formInterestWeekday')}
              </Label>
              <Input
                id="loan-weekly-day"
                type="number"
                min={0}
                max={6}
                value={weeklyDay}
                onChange={(e) => setWeeklyDay(e.target.value)}
                className="text-base min-h-11 rounded-xl tabular-nums"
              />
            </div>
          )}
          {intervalKind === 'monthly' && (
            <div className="grid grid-cols-2 gap-2 items-end">
              <div className="flex flex-col gap-1">
                <Label htmlFor="loan-monthly-day" className="text-xs text-muted-foreground">
                  {t('loans.formInterestDay')}
                </Label>
                <Input
                  id="loan-monthly-day"
                  type="number"
                  min={1}
                  max={31}
                  placeholder="1–31"
                  value={monthlyDay}
                  onChange={(e) => setMonthlyDay(e.target.value)}
                  className="text-base min-h-11 rounded-xl tabular-nums"
                />
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="loan-interest-every" className="text-xs text-muted-foreground">
                  {t('loans.formInterestEvery')}
                </Label>
                <NativeSelect
                  id="loan-interest-every"
                  data-testid="loan-interest-every"
                  value={intervalEvery}
                  onChange={(e) => setIntervalEvery(e.target.value)}
                  className="text-base tabular-nums"
                >
                  {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((n) => (
                    <NativeSelectOption key={n} value={String(n)}>
                      {t('loans.intervalEveryMonths', { n: String(n) })}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </div>
            </div>
          )}
          {intervalKind === 'yearly' && (
            <div className="flex flex-col gap-1">
              <div className="grid grid-cols-2 gap-2 items-end">
                <div className="flex flex-col gap-1">
                  <Label htmlFor="loan-yearly-mmdd" className="text-xs text-muted-foreground">
                    {t('loans.formInterestYearly')}
                  </Label>
                  <Input
                    id="loan-yearly-mmdd"
                    data-testid="loan-yearly-mmdd"
                    value={yearlyMmdd}
                    onChange={(e) => setYearlyMmdd(e.target.value)}
                    placeholder="12-25"
                    aria-invalid={yearlyInvalid}
                    className="text-base min-h-11 rounded-xl tabular-nums"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <Label htmlFor="loan-interest-every" className="text-xs text-muted-foreground">
                    {t('loans.formInterestEvery')}
                  </Label>
                  <NativeSelect
                    id="loan-interest-every"
                    data-testid="loan-interest-every"
                    value={intervalEvery}
                    onChange={(e) => setIntervalEvery(e.target.value)}
                    className="text-base tabular-nums"
                  >
                    {[1, 2, 3, 4, 5].map((n) => (
                      <NativeSelectOption key={n} value={String(n)}>
                        {t('loans.intervalEveryYears', { n: String(n) })}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                </div>
              </div>
              {yearlyInvalid && (
                <p
                  role="alert"
                  data-testid="loan-yearly-error"
                  className="m-0 text-xs text-danger"
                >
                  {t('loans.formInterestYearlyInvalid')}
                </p>
              )}
            </div>
          )}
          {intervalKind === 'dates' && (
            <div className="flex flex-col gap-1">
              <Label htmlFor="loan-custom-dates" className="text-xs text-muted-foreground">
                {t('loans.formInterestDates')}
              </Label>
              <Input
                id="loan-custom-dates"
                value={customDates}
                onChange={(e) => setCustomDates(e.target.value)}
                placeholder="2026-06-25, 2026-12-25"
                className="text-base min-h-11 rounded-xl tabular-nums"
              />
            </div>
          )}
        </div>

        {/* Principal mode */}
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="loan-principal-mode">{t('loans.formPrincipalMode')}</Label>
          <NativeSelect
            id="loan-principal-mode"
            data-testid="loan-form-principal-mode"
            value={principalMode}
            onChange={(e) => setPrincipalMode(e.target.value as LoanPrincipalMode)}
            className="text-base"
          >
            <NativeSelectOption value="free">{t('loans.formModeFree')}</NativeSelectOption>
            <NativeSelectOption value="equal">{t('loans.formModeEqual')}</NativeSelectOption>
            <NativeSelectOption value="annuity">{t('loans.formModeAnnuity')}</NativeSelectOption>
          </NativeSelect>
        </div>

        <AmountField
          label={t('loans.formMinPrincipalPerYear')}
          testId="loan-form-min-principal"
          currency="VND"
          value={minPrincipalText}
          onChange={setMinPrincipalText}
        />

        {/* First rate entry (new loan) */}
        {!isEdit && (
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-medium leading-none text-foreground">
              {t('loans.formRateLabel')}
            </span>
            <div className="grid grid-cols-2 gap-2">
              <div className="flex flex-col gap-1">
                <Label htmlFor="loan-rate-a" className="text-xs text-muted-foreground">
                  {t('loans.formRatePartA')}
                </Label>
                <Input
                  id="loan-rate-a"
                  data-testid="loan-form-rate-a"
                  type="text"
                  inputMode="decimal"
                  placeholder={lang === 'vi' ? '7,0' : '7.0'}
                  value={partAText}
                  onChange={(e) => setPartAText(e.target.value)}
                  className="text-base min-h-11 rounded-xl tabular-nums"
                />
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="loan-rate-b" className="text-xs text-muted-foreground">
                  {t('loans.formRatePartB')}
                </Label>
                <Input
                  id="loan-rate-b"
                  data-testid="loan-form-rate-b"
                  type="text"
                  inputMode="decimal"
                  placeholder={lang === 'vi' ? '2,5' : '2.5'}
                  value={partBText}
                  onChange={(e) => setPartBText(e.target.value)}
                  className="text-base min-h-11 rounded-xl tabular-nums"
                />
              </div>
            </div>
          </div>
        )}

        {/* House fund wallet */}
        {!paidByOther && (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="loan-form-fund-wallet-btn">{t('loans.formFundWallet')}</Label>
            <div className="rounded-xl bg-card overflow-hidden border border-input">
              <button
                id="loan-form-fund-wallet-btn"
                type="button"
                data-testid="loan-form-fund-wallet"
                onClick={() => setWalletPickerOpen(true)}
                className="flex items-center justify-between gap-2 w-full min-h-11 px-3 py-2 text-left bg-transparent border-0 text-base text-foreground cursor-pointer"
              >
                <span className={fundWallet ? 'text-foreground' : 'text-muted-foreground'}>
                  {fundWallet ? fundWallet.name : t('loans.formNoFundWallet')}
                </span>
                <Icon name="chevronRight" size={16} className="text-muted-foreground shrink-0" />
              </button>
            </div>
            {savingWallets.length === 0 && (
              <p className="m-0 text-xs text-muted-foreground">{t('loans.formNoSavingWallets')}</p>
            )}
            <button
              type="button"
              data-testid="loan-form-create-saving-wallet"
              onClick={() => setWalletFormOpen(true)}
              className="inline-flex items-center gap-1.5 self-start min-h-11 px-1 text-sm font-semibold text-primary bg-transparent border-0 cursor-pointer rounded-lg hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Icon name="plus" size={16} />
              {t('loans.formCreateSavingWallet')}
            </button>
          </div>
        )}

        {/* Disbursement + Paid by someone else + Advanced */}
        <div className="rounded-xl bg-card divide-y divide-border overflow-hidden">
          {!isEdit && !paidByOther && Boolean(fundWalletId) && (
            <div className="flex items-center justify-between gap-3 min-h-11">
              <Label
                htmlFor="loan-disburse-switch"
                className="flex-1 min-w-0 min-h-11 pl-4 py-3 flex flex-col items-start justify-center gap-0.5 cursor-pointer"
              >
                <span className="font-semibold text-sm text-foreground">
                  {t('loans.disburseLabel')}
                </span>
                <span className="text-xs font-normal text-muted-foreground">
                  {t('loans.disburseHint')}
                </span>
              </Label>
              <div className="pr-4 flex items-center">
                <Switch
                  id="loan-disburse-switch"
                  checked={disburse}
                  onCheckedChange={setDisburse}
                  aria-label={t('loans.disburseLabel')}
                  data-testid="loan-disburse-switch"
                />
              </div>
            </div>
          )}

          <div className="flex items-center justify-between gap-3 min-h-14">
            <Label
              htmlFor="loan-form-paid-by-other"
              className="flex-1 min-w-0 min-h-14 pl-4 py-3 flex flex-col items-start justify-center gap-0.5 cursor-pointer"
            >
              <span className="font-semibold text-sm text-foreground">
                {t('loans.formOtherPayerTitle')}
              </span>
              <span className="text-xs font-normal text-muted-foreground">
                {t('loans.formOtherPayerSub')}
              </span>
            </Label>
            <div className="pr-4 flex items-center">
              <Switch
                id="loan-form-paid-by-other"
                checked={paidByOther}
                onCheckedChange={setPaidByOther}
                aria-label={t('loans.formOtherPayerTitle')}
                data-testid="loan-form-paid-by-other"
              />
            </div>
          </div>

          <button
            type="button"
            aria-expanded={advancedOpen}
            aria-controls="loan-advanced-panel"
            onClick={() => setAdvancedOpen((v) => !v)}
            className="flex items-center justify-between gap-3 w-full px-4 py-3 min-h-14 text-left bg-transparent border-0 hover:bg-accent cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <div className="flex-1 min-w-0">
              <div className="font-semibold text-sm text-foreground">
                {t('loans.formAdvancedTitle')}
              </div>
              <div className="text-xs text-muted-foreground">{t('loans.formAdvancedSub')}</div>
            </div>
            <Icon
              name={advancedOpen ? 'chevronUp' : 'chevronDown'}
              size={16}
              className="text-muted-foreground shrink-0"
            />
          </button>
        </div>

        {advancedOpen && (
          <div id="loan-advanced-panel" className="rounded-xl bg-card p-4 flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="loan-grace-end">{t('loans.formGraceEnd')}</Label>
              <Input
                id="loan-grace-end"
                type="date"
                value={graceEnd}
                onChange={(e) => setGraceEnd(e.target.value)}
                className="text-base min-h-11 rounded-xl"
              />
            </div>
          </div>
        )}

        {saveLoan.error && <InlineError error={saveLoan.error} />}
        {deleteLoan.error && <InlineError error={deleteLoan.error} />}

        {isEdit && (
          <Button
            type="button"
            variant="ghost"
            block
            data-testid="loan-form-delete"
            className="text-danger border border-danger/25 hover:bg-danger-soft"
            onClick={() => setDeleteConfirmOpen(true)}
          >
            {t('loans.formDelete')}
          </Button>
        )}
      </form>

      <Modal
        open={deleteConfirmOpen}
        onClose={() => setDeleteConfirmOpen(false)}
        title={t('loans.formDelete')}
        describedBy="loan-delete-modal-desc"
      >
        <div data-testid="loan-delete-modal" className="flex flex-col gap-4">
          <p id="loan-delete-modal-desc" className="m-0 text-sm text-muted-foreground">
            {t('loans.formDeleteConfirm')}
          </p>
          {deleteLoan.error && <InlineError error={deleteLoan.error} />}
          <div className="flex flex-col gap-2">
            <Button
              type="button"
              variant="danger"
              block
              data-testid="loan-form-delete-confirm"
              loading={deleteLoan.isPending}
              onClick={handleDelete}
            >
              {t('loans.formDelete')}
            </Button>
            <Button
              type="button"
              variant="ghost"
              block
              data-testid="loan-form-delete-cancel"
              onClick={() => setDeleteConfirmOpen(false)}
            >
              {t('loans.adoptConfirmCancel')}
            </Button>
          </div>
        </div>
      </Modal>

      <WalletPickerSheet
        open={walletPickerOpen}
        onClose={() => setWalletPickerOpen(false)}
        wallets={savingWallets}
        selectedId={fundWalletId}
        onPick={(wid) => {
          setFundWalletId(wid);
          setWalletPickerOpen(false);
        }}
      />

      <WalletForm
        open={walletFormOpen}
        onClose={() => setWalletFormOpen(false)}
        initialKind="saving"
        linkToNewLoan
        onCreated={(wid) => setFundWalletId(wid)}
      />
    </Screen>
  );
}
