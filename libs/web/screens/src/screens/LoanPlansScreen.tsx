import { useEffect, useMemo, useRef, useState, type JSX, type KeyboardEvent } from 'react';
import { formatMoney, parseVnd, type LoanInterestSchedule, type LoanPlanKey } from '@cc/core';
import { useT } from '@cc/web-i18n';
import { useAllocPlans } from '@cc/web-data-access/allocation';
import {
  useAdoptLoanPlan,
  useLoanFund,
  useLoanPlanner,
  useLoans,
  useSaveLoanPlanner,
} from '@cc/web-data-access/contractLoans';
import { Button } from '@cc/web-ui/components/Button';
import { EmptyState } from '@cc/web-ui/components/EmptyState';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { Modal } from '@cc/web-ui/components/Modal';
import { Pill } from '@cc/web-ui/components/Pill';
import { Sheet } from '@cc/web-ui/components/Sheet';
import { SkeletonList } from '@cc/web-ui/components/Skeleton';
import { Snackbar } from '@cc/web-ui/components/Snackbar';
import { Icon } from '@cc/web-ui/components/icons';
import { Input } from '@cc/web-ui/components/ui/input';
import { Label } from '@cc/web-ui/components/ui/label';
import { Switch } from '@cc/web-ui/components/ui/switch';
import { Screen } from '../components/Screen';
import { formatLoanMonthYear } from '../components/loans/LoansSection';
import { formatVndDots } from '../components/loans/loanRates';
import { PlanCard, loanPlanName } from '../components/loans/PlanCard';

function interestDayForMonth(schedule: LoanInterestSchedule | undefined, ym: string): string | null {
  if (!schedule) return null;
  const [, m] = ym.split('-');
  if (!m) return null;
  if (schedule.kind === 'yearly') {
    const [sm, sd] = schedule.mmdd.split('-');
    if (sm === m && sd) return `${sd}/${sm}`;
    return null;
  }
  if (schedule.kind === 'monthly') {
    return `${String(schedule.day).padStart(2, '0')}/${m}`;
  }
  if (schedule.kind === 'dates') {
    const match = schedule.dates.find((d) => d.startsWith(`${ym}-`));
    if (match) {
      const [, dm, dd] = match.split('-');
      if (dm && dd) return `${dd}/${dm}`;
    }
  }
  return null;
}

export function LoanPlansScreen(): JSX.Element {
  const t = useT();
  const plannerQuery = useLoanPlanner();
  const savePlanner = useSaveLoanPlanner();
  const adoptPlan = useAdoptLoanPlan();
  const allocPlansQuery = useAllocPlans();
  const loansQuery = useLoans();

  const planner = plannerQuery.data;
  const ownerLoan = useMemo(
    () =>
      (loansQuery.data?.loans ?? []).find(
        (l) => l.paidBy === 'owner' && !l.state.paidOff && !l.archivedAt,
      ) ?? null,
    [loansQuery.data?.loans],
  );
  const fundQuery = useLoanFund(ownerLoan?.fundWalletId, {
    enabled: Boolean(ownerLoan?.fundWalletId),
  });
  const currentAllocPlan = useMemo(() => {
    const list = allocPlansQuery.data?.plans ?? [];
    return list.find((p) => p.isCurrent) ?? list[0] ?? null;
  }, [allocPlansQuery.data?.plans]);

  const [selectedKey, setSelectedKey] = useState<LoanPlanKey | null>(null);
  const [spareSheetOpen, setSpareSheetOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [customText, setCustomText] = useState('');
  const [customHydrated, setCustomHydrated] = useState(false);

  const radioRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const spareMarginInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(id);
  }, [toast]);

  // Draft state for the spare-money sheet
  const [excludedDraft, setExcludedDraft] = useState<string[]>([]);
  const [marginText, setMarginText] = useState('');
  const [overrideText, setOverrideText] = useState('');

  useEffect(() => {
    if (!planner) return;
    if (!customHydrated) {
      setCustomText(
        planner.settings.custom !== null ? formatVndDots(planner.settings.custom) : '',
      );
      setCustomHydrated(true);
    }
    if (selectedKey && planner.plans.some((p) => p.key === selectedKey)) return;
    if (planner.adopted && planner.plans.some((p) => p.key === planner.adopted)) {
      setSelectedKey(planner.adopted);
      return;
    }
    const comfy = planner.plans.find((p) => p.key === 'comfortable');
    setSelectedKey(comfy?.key ?? planner.plans[0]?.key ?? null);
  }, [planner, selectedKey, customHydrated]);

  const openSpareSheet = () => {
    if (!planner) return;
    setExcludedDraft(planner.settings.excludedMonths);
    setMarginText(formatVndDots(planner.settings.margin));
    setOverrideText(
      planner.settings.spareOverride !== null ? formatVndDots(planner.settings.spareOverride) : '',
    );
    savePlanner.reset();
    setSpareSheetOpen(true);
  };

  const toggleExcludedMonth = (month: string) => {
    setExcludedDraft((prev) =>
      prev.includes(month) ? prev.filter((m) => m !== month) : [...prev, month],
    );
  };

  const handleSaveSpare = () => {
    const trimmedMargin = marginText.trim();
    const parsedMargin = trimmedMargin === '' ? 0 : parseVnd(trimmedMargin);
    if (parsedMargin === null || parsedMargin < 0) return;

    const trimmedOverride = overrideText.trim();
    let parsedOverride: number | null = null;
    if (trimmedOverride !== '') {
      const n = parseVnd(trimmedOverride);
      if (n === null || n < 0) return;
      parsedOverride = n;
    }

    savePlanner.mutate(
      {
        excludedMonths: excludedDraft,
        margin: parsedMargin,
        spareOverride: parsedOverride,
      },
      {
        onSuccess: () => setSpareSheetOpen(false),
      },
    );
  };

  const parsedCustomAmount = useMemo(() => {
    const trimmed = customText.trim();
    if (!trimmed) return null;
    const n = parseVnd(trimmed);
    return n !== null && n > 0 ? n : null;
  }, [customText]);

  const handleSaveCustom = () => {
    if (parsedCustomAmount === null || savePlanner.isPending) return;
    savePlanner.mutate(
      { custom: parsedCustomAmount },
      {
        onSuccess: () => {
          setSelectedKey('custom');
        },
      },
    );
  };

  const backHref = ownerLoan ? `/loans/${encodeURIComponent(ownerLoan.id)}` : '/allocation/plans';

  if (plannerQuery.isPending) {
    return (
      <Screen title={t('loans.compareTitle')} back={backHref}>
        <SkeletonList rows={5} />
      </Screen>
    );
  }

  if (plannerQuery.error || !planner) {
    return (
      <Screen title={t('loans.compareTitle')} back={backHref}>
        <InlineError error={plannerQuery.error} onRetry={plannerQuery.refetch} />
      </Screen>
    );
  }

  const isWeakWithoutOverride =
    planner.spare.weak && planner.settings.spareOverride === null;
  const selectedPlan = planner.plans.find((p) => p.key === selectedKey) ?? null;
  const isAlreadyAdopted = Boolean(selectedPlan && planner.adopted === selectedPlan.key);
  const adoptedLineDiffers = Boolean(
    isAlreadyAdopted &&
      selectedPlan &&
      planner.fundingMode === 'off_top' &&
      currentAllocPlan &&
      planner.adoptedLineAmount !== undefined &&
      (selectedPlan.monthlyExtra > 0
        ? planner.adoptedLineAmount !== selectedPlan.monthlyExtra
        : planner.adoptedLineAmount !== null),
  );
  const canAdopt = Boolean(
    selectedPlan && (!isAlreadyAdopted || adoptedLineDiffers) && !isWeakWithoutOverride,
  );

  const selectedMaxShortfall = selectedPlan
    ? selectedPlan.months.reduce((max, m) => (m.short > max ? m.short : max), 0)
    : 0;

  const handlePlanKeyDown = (e: KeyboardEvent<HTMLButtonElement>, idx: number) => {
    const count = planner.plans.length;
    if (count === 0) return;
    let nextIdx: number | null = null;
    if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
      nextIdx = (idx + 1) % count;
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
      nextIdx = (idx - 1 + count) % count;
    } else if (e.key === 'Home') {
      nextIdx = 0;
    } else if (e.key === 'End') {
      nextIdx = count - 1;
    }
    if (nextIdx === null) return;
    e.preventDefault();
    const nextPlan = planner.plans[nextIdx];
    if (!nextPlan) return;
    setSelectedKey(nextPlan.key);
    radioRefs.current[nextIdx]?.focus();
  };

  const handleConfirmAdopt = () => {
    if (!selectedPlan) return;
    const planToAdopt = selectedPlan.key;
    adoptPlan.mutate(
      { plan: planToAdopt },
      {
        onSuccess: () => {
          setConfirmOpen(false);
          setToast(t('loans.adoptSuccess', { plan: loanPlanName(planToAdopt, t) }));
        },
      },
    );
  };

  const coverMonths = fundQuery.data?.coverMonths ?? 12;
  const fundingModeText =
    planner.fundingMode === 'share'
      ? t('loans.fundingModeShare')
      : t('loans.fundingModeOffTop');

  return (
    <Screen
      title={t('loans.compareTitle')}
      back={backHref}
      bottomBar={
        selectedPlan ? (
          <Button
            type="button"
            variant="primary"
            block
            data-testid="loan-plan-adopt"
            disabled={!canAdopt || adoptPlan.isPending}
            loading={adoptPlan.isPending}
            onClick={() => {
              adoptPlan.reset();
              setConfirmOpen(true);
            }}
          >
            {adoptedLineDiffers
              ? t('loans.updateAdoptedButton', { plan: loanPlanName(selectedPlan.key, t) })
              : isAlreadyAdopted
                ? t('loans.adoptedButton', { plan: loanPlanName(selectedPlan.key, t) })
                : t('loans.adoptButton', { plan: loanPlanName(selectedPlan.key, t) })}
          </Button>
        ) : undefined
      }
    >
      <div className="flex flex-col gap-4 w-full pb-24 lg:pb-4">
        {/* Spare money card */}
        <div
          data-testid="loan-spare-card"
          className="rounded-xl bg-card border border-border p-4 flex flex-col gap-2"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-medium text-muted-foreground">
              {t('loans.spareMonthly')}
            </span>
            <button
              type="button"
              data-testid="loan-spare-edit"
              aria-label={t('loans.spareEdit')}
              title={t('loans.spareEdit')}
              onClick={openSpareSheet}
              className="size-11 -mr-2 inline-flex items-center justify-center rounded-full text-muted-foreground hover:bg-muted bg-transparent border-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring shrink-0"
            >
              <Icon name="edit" size={18} />
            </button>
          </div>

          {isWeakWithoutOverride ? (
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-2">
                <Pill tone="warning">{t('loans.spareWeak')}</Pill>
              </div>
              <p className="m-0 text-xs text-muted-foreground leading-relaxed">
                {t('loans.spareWeakHint')}
              </p>
              <div>
                <Button
                  type="button"
                  variant="secondary"
                  data-testid="loan-spare-enter"
                  onClick={openSpareSheet}
                >
                  {t('loans.spareWeakEnter')}
                </Button>
              </div>
            </div>
          ) : (
            <>
              <div className="text-xl font-bold text-foreground tabular-nums">
                {formatMoney(planner.available, 'VND')}
              </div>
              <div className="text-xs text-muted-foreground tabular-nums">
                {planner.settings.spareOverride !== null
                  ? t('loans.spareOverrideSummary', {
                      margin: formatMoney(planner.margin, 'VND'),
                    })
                  : t('loans.spareSummary', {
                      count: String(planner.spare.basedOn.length),
                      margin: formatMoney(planner.margin, 'VND'),
                    })}
              </div>
            </>
          )}

          {currentAllocPlan && (
            <div className="text-xs text-muted-foreground pt-1 border-t border-border">
              {t('loans.fundingModeLine', {
                mode: fundingModeText,
                plan: currentAllocPlan.name,
              })}
            </div>
          )}
        </div>

        {/* Plans comparison */}
        {planner.plans.length === 0 ? (
          <EmptyState title={t('loans.noActiveLoans')} />
        ) : (
          <section className="flex flex-col gap-3">
            <h2
              id="loan-plans-compare-heading"
              className="m-0 px-1 text-sm font-semibold text-muted-foreground"
            >
              {t('loans.compareSection')}
            </h2>
            <div
              role="radiogroup"
              aria-labelledby="loan-plans-compare-heading"
              data-testid="loan-plans-radiogroup"
              className="flex flex-col gap-3"
            >
              {planner.plans.map((plan, idx) => (
                <PlanCard
                  key={plan.key}
                  plan={plan}
                  selected={selectedKey === plan.key}
                  adopted={planner.adopted === plan.key}
                  available={planner.available}
                  onSelect={() => setSelectedKey(plan.key)}
                  onKeyDown={(e) => handlePlanKeyDown(e, idx)}
                  radioRef={(el) => {
                    radioRefs.current[idx] = el;
                  }}
                  tabIndex={selectedKey === plan.key ? 0 : -1}
                  interestDayHint={(ym) => interestDayForMonth(ownerLoan?.interest, ym)}
                />
              ))}
            </div>

            {/* Tự đặt (Custom monthly extra) card */}
            <div
              data-testid="loan-plan-custom-card"
              className="rounded-xl bg-card border border-border p-4 flex flex-col gap-3"
            >
              <div className="flex flex-col gap-0.5">
                <Label
                  htmlFor="loan-plan-custom-input"
                  className="font-semibold text-base text-foreground"
                >
                  {t('loans.plan.custom')}
                </Label>
                <span className="text-xs text-muted-foreground">
                  {t('loans.planCustomHint')}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <Input
                  id="loan-plan-custom-input"
                  data-testid="loan-plan-custom-input"
                  type="text"
                  inputMode="numeric"
                  placeholder="10.000.000"
                  value={customText}
                  onChange={(e) => setCustomText(e.target.value)}
                  className="flex-1 text-base font-semibold tabular-nums text-right min-h-11 rounded-xl"
                />
                <Button
                  type="button"
                  variant="secondary"
                  data-testid="loan-plan-custom-save"
                  disabled={parsedCustomAmount === null || savePlanner.isPending}
                  loading={savePlanner.isPending}
                  onClick={handleSaveCustom}
                >
                  {t('loans.planCustomApply')}
                </Button>
              </div>
              {savePlanner.error && !spareSheetOpen && <InlineError error={savePlanner.error} />}
            </div>
          </section>
        )}

        {adoptPlan.error && <InlineError error={adoptPlan.error} />}
        <p className="m-0 px-1 text-xs text-muted-foreground">{t('loans.disclaimer')}</p>
      </div>

      {/* Spare money settings sheet */}
      <Sheet
        open={spareSheetOpen}
        onClose={() => setSpareSheetOpen(false)}
        title={t('loans.spareSheetTitle')}
        initialFocusRef={spareMarginInputRef}
      >
        <div data-testid="loan-spare-sheet" className="flex flex-col gap-4">
          {planner.spare.months.length > 0 && (
            <div className="rounded-xl bg-background divide-y divide-border overflow-hidden">
              {planner.spare.months.map((m) => {
                const excluded = excludedDraft.includes(m.month);
                const net = m.income - m.spending;
                const switchId = `loan-spare-month-switch-${m.month}`;
                return (
                  <div
                    key={m.month}
                    data-testid={`loan-spare-month-${m.month}`}
                    className="flex items-center justify-between gap-3 w-full min-h-12 pr-4"
                  >
                    <Label
                      htmlFor={switchId}
                      className="flex-1 min-h-12 pl-4 py-2.5 flex items-center justify-between gap-3 cursor-pointer"
                    >
                      <span className="text-sm font-semibold text-foreground tabular-nums">
                        {formatLoanMonthYear(m.month)}
                      </span>
                      <span className="text-sm font-semibold text-foreground tabular-nums">
                        {formatMoney(net, 'VND')}
                      </span>
                    </Label>
                    <Switch
                      id={switchId}
                      checked={!excluded}
                      onCheckedChange={() => toggleExcludedMonth(m.month)}
                      aria-label={formatLoanMonthYear(m.month)}
                    />
                  </div>
                );
              })}
            </div>
          )}

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="loan-spare-margin">{t('loans.spareSheetMargin')}</Label>
            <Input
              ref={spareMarginInputRef}
              id="loan-spare-margin"
              data-testid="loan-spare-margin-input"
              type="text"
              inputMode="numeric"
              value={marginText}
              onChange={(e) => setMarginText(e.target.value)}
              className="text-base font-semibold tabular-nums text-right min-h-11 rounded-xl"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="loan-spare-override">{t('loans.spareSheetOverride')}</Label>
            <Input
              id="loan-spare-override"
              data-testid="loan-spare-override-input"
              type="text"
              inputMode="numeric"
              placeholder="—"
              value={overrideText}
              onChange={(e) => setOverrideText(e.target.value)}
              className="text-base font-semibold tabular-nums text-right min-h-11 rounded-xl"
            />
          </div>

          {savePlanner.error && <InlineError error={savePlanner.error} />}

          <Button
            type="button"
            variant="primary"
            block
            data-testid="loan-spare-save"
            loading={savePlanner.isPending}
            onClick={handleSaveSpare}
          >
            {t('loans.spareSheetDone')}
          </Button>
        </div>
      </Sheet>

      {/* Adopt confirmation modal */}
      <Modal
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        title={
          selectedPlan
            ? t('loans.adoptConfirmTitle', { plan: loanPlanName(selectedPlan.key, t) })
            : ''
        }
        describedBy="loan-adopt-modal-desc"
      >
        <div data-testid="loan-adopt-modal" className="flex flex-col gap-4">
          {selectedPlan && (
            <div className="rounded-xl bg-background divide-y divide-border overflow-hidden">
              {currentAllocPlan && (
                <div className="px-4 py-3">
                  <div className="font-semibold text-sm text-foreground">
                    {t('loans.adoptConfirmPaydayTitle')}
                  </div>
                  <div className="text-xs text-muted-foreground tabular-nums mt-0.5">
                    {planner.fundingMode === 'share'
                      ? t('loans.adoptConfirmPaydayShareDesc')
                      : t('loans.adoptConfirmPaydayDesc', {
                          amount: formatMoney(selectedPlan.monthlyExtra, 'VND'),
                        })}
                  </div>
                </div>
              )}
              <div className="px-4 py-3">
                <div className="font-semibold text-sm text-foreground">
                  {t('loans.adoptConfirmFundTitle')}
                </div>
                <div className="text-xs text-muted-foreground mt-0.5">
                  {t('loans.adoptConfirmFundDesc', { months: String(coverMonths) })}
                </div>
              </div>
              <div className="px-4 py-3">
                <div className="font-semibold text-sm text-foreground">
                  {t('loans.adoptConfirmLoanTitle')}
                </div>
                <div className="text-xs text-muted-foreground mt-0.5">
                  {t('loans.adoptConfirmLoanDesc')}
                </div>
              </div>
            </div>
          )}

          {selectedMaxShortfall > 0 && (
            <div
              data-testid="loan-adopt-shortfall-warning"
              className="rounded-xl bg-warning-soft text-warning-foreground border border-warning-border px-3.5 py-2.5 text-xs tabular-nums"
            >
              {t('loans.adoptShortfallWarning', {
                amount: formatMoney(selectedMaxShortfall, 'VND'),
              })}
            </div>
          )}

          <p
            id="loan-adopt-modal-desc"
            className="m-0 text-xs text-muted-foreground leading-relaxed"
          >
            {t('loans.adoptConfirmNote')}
          </p>

          {adoptPlan.error && <InlineError error={adoptPlan.error} />}

          <div className="flex flex-col gap-2">
            <Button
              type="button"
              variant="primary"
              block
              data-testid="loan-adopt-confirm"
              loading={adoptPlan.isPending}
              onClick={handleConfirmAdopt}
            >
              {t('loans.adoptConfirmCta')}
            </Button>
            <Button
              type="button"
              variant="ghost"
              block
              onClick={() => setConfirmOpen(false)}
            >
              {t('loans.adoptConfirmCancel')}
            </Button>
          </div>
        </div>
      </Modal>

      {toast && <Snackbar message={toast} />}
    </Screen>
  );
}
