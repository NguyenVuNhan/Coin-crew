import { useMemo } from 'react';
import { formatMoney, type ReportQuery } from '@cc/core';
import {
  goalPaydayState,
  type AllocPlanView,
  type GoalFacts,
  type GoalPaydayState,
  type GoalWalletRate,
} from '@cc/core-allocation';
import { useRecurringRules } from '@cc/web-data-access/recurring';
import { usePersonalReport } from '@cc/web-data-access/reports';
import { currentMonthLocal, formatDayMonthYear, todayLocal } from '@cc/web-util/localDate';
import { useT, type TranslateFn } from '../copy';
import { useAllocPlans } from './allocation';

export interface GoalPaydayLine {
  state: GoalPaydayState;
  text: string;
  needsPlan: boolean;
}

function pickCurrentPlan(plans: AllocPlanView[] | undefined): AllocPlanView | null {
  if (!plans || plans.length === 0) return null;
  return plans.find((plan) => plan.isCurrent) ?? plans[0] ?? null;
}

function formatGoalLineText(state: GoalPaydayState, t: TranslateFn): string {
  switch (state.kind) {
    case 'dated':
      return t('alloc.goalLine.dated', {
        amount: formatMoney(state.amount, 'VND'),
        date: formatDayMonthYear(state.date),
      });
    case 'in_plan':
      return t('alloc.goalLine.in_plan');
    case 'not_in_plan':
      return t('alloc.goalLine.not_in_plan');
    case 'no_plan':
      return t('alloc.goalLine.no_plan');
    case 'date_passed':
      return t('alloc.goalLine.date_passed');
    case 'finished':
      return t('alloc.goalLine.finished');
    case 'full':
      return t('alloc.goalLine.full');
    case 'no_rate':
      return t('alloc.goalLine.no_rate');
  }
}

export function useGoalPaydayLine(p: {
  walletId: string | null;
  goal: GoalFacts | null;
  rate: GoalWalletRate;
}): GoalPaydayLine | null {
  const t = useT();
  const hasGoal = p.goal !== null;
  const plansQuery = useAllocPlans({ enabled: hasGoal });
  const currentPlan = pickCurrentPlan(plansQuery.data?.plans);
  const triggerRuleId = currentPlan?.trigger.ruleId ?? null;
  const needsRules = hasGoal && triggerRuleId !== null;
  const rulesQuery = useRecurringRules({ enabled: needsRules });

  if (p.goal === null) return null;
  if (plansQuery.isPending || plansQuery.isError || !plansQuery.data) return null;
  if (needsRules && (rulesQuery.isPending || rulesQuery.isError || !rulesQuery.data)) {
    return null;
  }

  const activeRuleSchedule =
    triggerRuleId !== null
      ? (rulesQuery.data?.rules.find(
          (rule) => rule.id === triggerRuleId && rule.status === 'active',
        )?.schedule ?? null)
      : null;

  const plan =
    currentPlan === null
      ? null
      : {
          roundStep: currentPlan.roundStep,
          trigger: {
            schedule: activeRuleSchedule,
            dayOfMonth: currentPlan.trigger.dayOfMonth ?? null,
          },
          includesWallet:
            p.walletId !== null && (currentPlan.walletIds?.includes(p.walletId) ?? false),
        };

  const state = goalPaydayState({
    goal: p.goal,
    rate: p.rate,
    today: todayLocal(),
    plan,
  });

  const needsPlan = state.kind === 'no_plan' || state.kind === 'not_in_plan';

  return {
    state,
    text: formatGoalLineText(state, t),
    needsPlan,
  };
}

export function useSixMonthsSpending(enabled: boolean): number | null {
  const reportQuery = useMemo<ReportQuery>(
    () => ({
      mode: 'month',
      month: currentMonthLocal(),
      includeGroups: true,
    }),
    [],
  );

  const report = usePersonalReport(reportQuery, {
    enabled,
    retryOnFallback: false,
    skipWalletsIfCached: true,
  });
  const plansQuery = useAllocPlans({ enabled });

  if (!enabled || report.isPending || report.error || !report.data) return null;

  const r = report.data;
  const average =
    r.baseline3m && r.baseline3m.previousSpent > 0
      ? r.baseline3m.previousSpent
      : r.previousDelta && r.previousDelta.previousSpent > 0
        ? r.previousDelta.previousSpent
        : r.totals.spent > 0
          ? r.totals.spent
          : 0;

  if (average <= 0) return null;

  const currentPlan = pickCurrentPlan(plansQuery.data?.plans);
  const rawStep = currentPlan?.roundStep ?? 10_000;
  const step = rawStep > 0 ? rawStep : 10_000;
  return Math.round((average * 6) / step) * step;
}
