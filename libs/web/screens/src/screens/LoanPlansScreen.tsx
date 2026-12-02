import { useEffect, useMemo, useState, type JSX } from 'react';
import { formatMoney, parseVnd, type LoanPlanKey } from '@cc/core';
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
import { Input } from '@cc/web-ui/components/ui/input';
import { Label } from '@cc/web-ui/components/ui/label';
import { Screen } from '../components/Screen';
import { PlanCard, loanPlanName } from '../components/loans/PlanCard';

function formatMonthLabel(ym: string): string {
  const parts = ym.split('-');
  return parts[1] ?? ym;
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
    if (selectedKey && planner.plans.some((p) => p.key === selectedKey)) return;
    if (planner.adopted && planner.plans.some((p) => p.key === planner.adopted)) {
      setSelectedKey(planner.adopted);
      return;
    }
    const comfy = planner.plans.find((p) => p.key === 'comfortable');
    setSelectedKey(comfy?.key ?? planner.plans[0]?.key ?? null);
  }, [planner, selectedKey]);

  const openSpareSheet = () => {
    if (!planner) return;
    setExcludedDraft(planner.settings.excludedMonths);
    setMarginText(String(planner.settings.margin));
    setOverrideText(
      planner.settings.spareOverride !== null ? String(planner.settings.spareOverride) : '',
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
  const canAdopt = Boolean(selectedPlan && !isAlreadyAdopted && !isWeakWithoutOverride);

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
            {isAlreadyAdopted
              ? t('loans.adoptedButton', { plan: loanPlanName(selectedPlan.key, t) })
              : t('loans.adoptButton', { plan: loanPlanName(selectedPlan.key, t) })}
          </Button>
        ) : undefined
      }
    >
      <div className="flex flex-col gap-4 w-full pb-4">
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
              onClick={openSpareSheet}
              className="text-sm font-semibold text-primary bg-transparent border-0 px-2 min-h-11 inline-flex items-center cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-lg"
            >
              {t('loans.spareEdit')}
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
            <h2 className="m-0 px-1 text-sm font-semibold text-muted-foreground">
              {t('loans.compareSection')}
            </h2>
            {planner.plans.map((plan) => (
              <PlanCard
                key={plan.key}
                plan={plan}
                selected={selectedKey === plan.key}
                adopted={planner.adopted === plan.key}
                available={planner.available}
                onSelect={() => setSelectedKey(plan.key)}
              />
            ))}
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
      >
        <div data-testid="loan-spare-sheet" className="flex flex-col gap-4">
          {planner.spare.months.length > 0 && (
            <div className="rounded-xl bg-background divide-y divide-border overflow-hidden">
              {planner.spare.months.map((m) => {
                const excluded = excludedDraft.includes(m.month);
                const net = m.income - m.spending;
                return (
                  <button
                    key={m.month}
                    type="button"
                    data-testid={`loan-spare-month-${m.month}`}
                    onClick={() => toggleExcludedMonth(m.month)}
                    className="flex items-center justify-between gap-3 w-full min-h-12 px-4 py-2.5 text-left bg-transparent border-0 hover:bg-muted cursor-pointer"
                  >
                    <span className="text-sm font-semibold text-foreground">
                      {t('loans.spareSheetMonth', { month: formatMonthLabel(m.month) })}
                    </span>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-foreground tabular-nums">
                        {formatMoney(net, 'VND')}
                      </span>
                      <Pill tone={excluded ? 'neutral' : 'accent'}>
                        {excluded ? t('loans.spareSheetExclude') : t('loans.spareSheetInclude')}
                      </Pill>
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="loan-spare-margin">{t('loans.spareSheetMargin')}</Label>
            <Input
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
      >
        <div data-testid="loan-adopt-modal" className="flex flex-col gap-4">
          {selectedPlan && (
            <div className="rounded-xl bg-background divide-y divide-border overflow-hidden">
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

          <p className="m-0 text-xs text-muted-foreground leading-relaxed">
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
