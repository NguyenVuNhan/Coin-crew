import { useEffect, useMemo, useState, type FormEvent, type JSX } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { Lock } from 'lucide-react';
import {
  formatMoney,
  parseVnd,
  type AcceptLineInput,
  type AllocLoanSummary,
  type AllocLoanSummaryItem,
  type AllocPlanView,
  type LeanPreset,
  type RecurringRuleView,
  type SuggestLine,
  type SuggestRequest,
  type SuggestResponse,
  type WalletDetailView,
} from '@cc/core';
import { useLang, useT } from '@cc/web-i18n';
import {
  useAcceptSuggestion,
  useAllocPlans,
  useSuggestion,
} from '@cc/web-data-access/allocation';
import { ApiClientError } from '@cc/web-data-access/client';
import { useLoanPlanner } from '@cc/web-data-access/contractLoans';
import { useAssets, useCategories, useWalletDetails } from '@cc/web-data-access/personalMoney';
import { usePlannedItems, useRecurringRules } from '@cc/web-data-access/recurring';
import { Button } from '@cc/web-ui/components/Button';
import { EmptyState } from '@cc/web-ui/components/EmptyState';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { Pill } from '@cc/web-ui/components/Pill';
import { Sheet } from '@cc/web-ui/components/Sheet';
import { SkeletonList } from '@cc/web-ui/components/Skeleton';
import { Icon } from '@cc/web-ui/components/icons';
import { Input } from '@cc/web-ui/components/ui/input';
import { allocTargetName, type AllocTargetLookup } from '../components/allocation/AllocTarget';
import { allocGroupKey } from '../components/allocation/allocTransferGroups';
import { formatLoanRatePct } from '../components/loans/loanRates';
import { Screen } from '../components/Screen';
import { showUndo } from '../components/UndoSnackbarHost';
import { formatDayMonth, type TranslateFn } from '../lib/scheduleWords';

function leanPresetLabel(preset: LeanPreset, t: TranslateFn): string {
  switch (preset) {
    case 'none':
      return t('alloc.leanNone');
    case 'gentle':
      return t('alloc.leanGentle');
    case 'strong':
      return t('alloc.leanStrong');
    case 'fastest':
      return t('alloc.leanFastest');
    default:
      return t('alloc.leanNormal');
  }
}

function reasonText(line: SuggestLine, billsWindowEnd: string, t: TranslateFn): string {
  switch (line.reason) {
    case 'fixed':
      return t('alloc.reason.fixed');
    case 'fixed_rule':
      return t('alloc.reason.fixed_rule');
    case 'bill':
      return t('alloc.reason.bill', { date: formatDayMonth(billsWindowEnd) });
    case 'priority_fund':
      return t('alloc.reason.priority_fund');
    case 'on_target':
      return t('alloc.reason.on_target');
    case 'under':
      return t('alloc.reason.under', { pct: line.pctOff ?? 0 });
    case 'over':
      return t('alloc.reason.over', { pct: line.pctOff ?? 0 });
    case 'recurring':
      return t('alloc.reason.recurring');
    case 'not_in_plan':
      return t('alloc.reason.not_in_plan');
    case 'short':
      return t('alloc.reason.short');
  }
}

function extractLockMismatchDiff(err: unknown): number | null {
  if (!(err instanceof ApiClientError)) return null;
  if (err.status !== 409) return null;
  if (typeof err.details?.diff === 'number' && Number.isFinite(err.details.diff)) {
    return err.details.diff;
  }
  const match = /(-?\d+)/.exec(err.message);
  if (match) {
    const parsed = Number(match[1]);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

function formatSignedVnd(diff: number): string {
  const sign = diff > 0 ? '+' : diff < 0 ? '\u2212' : '';
  return `${sign}${formatMoney(Math.abs(diff), 'VND')}`;
}

const SUMMARY_KIND_ORDER: Record<AllocLoanSummaryItem['kind'], number> = {
  interest: 0,
  principal: 1,
  cover: 2,
  assets: 3,
};

function formatYmdDmy(ymd: string): string {
  const parts = ymd.split('-');
  if (parts.length !== 3) return ymd;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function formatStressPct(micro: number, lang: string): string {
  const pct = micro / 10_000;
  if (Number.isInteger(pct)) return `${pct}%`;
  return `${formatLoanRatePct(micro, lang)}%`;
}

function LoanSummaryCard({
  summary,
  plan,
  lang,
  t,
}: {
  summary: AllocLoanSummary;
  plan: AllocPlanView;
  lang: string;
  t: TranslateFn;
}): JSX.Element {
  const isPayday = summary.basis === 'payday';
  const orderedItems = useMemo(
    () => [...summary.items].sort((a, b) => SUMMARY_KIND_ORDER[a.kind] - SUMMARY_KIND_ORDER[b.kind]),
    [summary.items],
  );

  const incomeLine =
    summary.incomeSource === 'average'
      ? t('alloc.loanSummary.incomeEstimate', {
          amount: formatMoney(summary.income, 'VND'),
        })
      : t('alloc.loanSummary.incomeActual', {
          amount: formatMoney(summary.income, 'VND'),
        });

  const badgeLabel = isPayday
    ? t('entryDate.today')
    : plan.trigger.dayOfMonth
      ? t('alloc.triggerDayDesc', { day: String(plan.trigger.dayOfMonth) })
      : null;

  const seenNoFundLoanIds = new Set<string>();
  const hasAnyShort = orderedItems.some(
    (item) => item.kind !== 'assets' && item.short > 0,
  );

  return (
    <section
      data-testid="alloc-loan-summary"
      className="rounded-xl bg-card border border-border p-4 flex flex-col gap-2"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-semibold text-foreground truncate">{plan.name}</span>
        {badgeLabel && <Pill tone={isPayday ? 'accent' : 'neutral'}>{badgeLabel}</Pill>}
      </div>
      <ul
        data-testid="alloc-loan-summary-list"
        className="m-0 pl-5 list-disc flex flex-col gap-1.5 text-sm text-foreground leading-relaxed tabular-nums"
      >
        <li>{incomeLine}</li>
        {orderedItems.map((item) => {
          if (item.kind === 'interest' || item.kind === 'principal') {
            if (item.noFund) {
              if (seenNoFundLoanIds.has(item.loanId)) return null;
              seenNoFundLoanIds.add(item.loanId);
              return (
                <li key={`no-fund:${item.loanId}`}>
                  {item.loanName && <span className="font-medium">{item.loanName}: </span>}
                  <Link
                    to={`/loans/${encodeURIComponent(item.loanId)}`}
                    className="font-semibold text-warning underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
                  >
                    {t('alloc.loanSummary.noFund')}
                  </Link>
                </li>
              );
            }
          }

          if (item.kind === 'interest') {
            return (
              <li key={`interest:${item.loanId}`}>
                {t(
                  isPayday ? 'alloc.loanSummary.paydayInterest' : 'alloc.loanSummary.estimateInterest',
                  { amount: formatMoney(item.amount, 'VND'), loan: item.loanName },
                )}
                {isPayday && item.depositBefore && (
                  <span className="text-muted-foreground">
                    {' '}
                    {t('alloc.loanSummary.depositBefore', {
                      date: formatYmdDmy(item.depositBefore),
                    })}
                  </span>
                )}
                {item.short > 0 && (
                  <span className="font-semibold text-warning">
                    {' '}
                    {t('alloc.loanSummary.shortSuffix', {
                      amount: formatMoney(item.short, 'VND'),
                    })}
                  </span>
                )}
              </li>
            );
          }

          if (item.kind === 'principal') {
            return (
              <li key={`principal:${item.loanId}`}>
                {t(
                  isPayday
                    ? 'alloc.loanSummary.paydayPrincipal'
                    : 'alloc.loanSummary.estimatePrincipal',
                  { amount: formatMoney(item.amount, 'VND'), loan: item.loanName },
                )}
                {item.short > 0 && (
                  <span className="font-semibold text-warning">
                    {' '}
                    {t('alloc.loanSummary.shortSuffix', {
                      amount: formatMoney(item.short, 'VND'),
                    })}
                  </span>
                )}
              </li>
            );
          }

          if (item.kind === 'cover') {
            const stress = formatStressPct(item.stressMicro, lang);
            return (
              <li key={`cover:${item.walletId}`}>
                {item.amount > 0 || item.short > 0
                  ? t('alloc.loanSummary.coverTopUp', {
                      wallet: item.walletName,
                      amount: formatMoney(item.amount, 'VND'),
                      months: item.coverMonths,
                      rate: `${formatLoanRatePct(item.rateMicro, lang)}%`,
                      stress,
                    })
                  : t('alloc.loanSummary.coverOk', {
                      wallet: item.walletName,
                      months: item.coverMonths,
                      stress,
                    })}
                {item.short > 0 && (
                  <span className="font-semibold text-warning">
                    {' '}
                    {t('alloc.loanSummary.shortSuffix', {
                      amount: formatMoney(item.short, 'VND'),
                    })}
                  </span>
                )}
              </li>
            );
          }

          if (item.amount === 0 && !hasAnyShort) {
            return null;
          }

          return (
            <li key="assets">
              {t(
                isPayday ? 'alloc.loanSummary.paydayAssets' : 'alloc.loanSummary.estimateAssets',
                { amount: formatMoney(item.amount, 'VND') },
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

interface SplitAmountFieldProps {
  lineKey: string;
  amount: number;
  label: string;
  locked: boolean;
  onCommit: (key: string, nextAmount: number) => void;
  onUnlock: (key: string) => void;
  t: TranslateFn;
}

function SplitAmountField({
  lineKey,
  amount,
  label,
  locked,
  onCommit,
  onUnlock,
  t,
}: SplitAmountFieldProps): JSX.Element {
  const [text, setText] = useState(String(amount));

  useEffect(() => {
    setText(String(amount));
  }, [amount]);

  const commit = () => {
    const trimmed = text.trim();
    if (trimmed === '') {
      setText(String(amount));
      return;
    }
    const parsed = parseVnd(trimmed);
    if (parsed === null || parsed < 0) {
      setText(String(amount));
      return;
    }
    if (parsed !== amount) {
      onCommit(lineKey, parsed);
    }
  };

  return (
    <div className="flex items-center gap-1.5 shrink-0">
      {locked && (
        <button
          type="button"
          data-testid={`alloc-lock-${lineKey}`}
          aria-label={t('alloc.lockAria', { name: label })}
          title={t('alloc.lockAria', { name: label })}
          onClick={() => onUnlock(lineKey)}
          className="inline-flex items-center justify-center size-11 rounded-full text-primary bg-transparent hover:bg-muted border-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Lock size={16} aria-hidden="true" />
        </button>
      )}
      <Input
        data-testid={`alloc-input-${lineKey}`}
        type="text"
        inputMode="numeric"
        aria-label={label}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            commit();
          }
        }}
        className="w-32 min-h-11 rounded-xl text-base font-semibold tabular-nums text-right px-3"
      />
    </div>
  );
}

type SplitGroup =
  | { kind: 'merged_wallet'; walletId: string; lines: SuggestLine[] }
  | { kind: 'multi_wallet_kind'; kindId: string; lines: SuggestLine[] }
  | { kind: 'single'; line: SuggestLine };

function groupSplitLines(lines: SuggestLine[]): SplitGroup[] {
  const walletCounts = new Map<string, number>();
  const kindCounts = new Map<string, number>();

  for (const l of lines) {
    if (l.walletId) {
      walletCounts.set(l.walletId, (walletCounts.get(l.walletId) ?? 0) + 1);
    }
    if (l.kindId) {
      kindCounts.set(l.kindId, (kindCounts.get(l.kindId) ?? 0) + 1);
    }
  }

  const consumed = new Set<string>();
  const groups: SplitGroup[] = [];

  for (const line of lines) {
    if (consumed.has(line.key)) continue;

    if (line.walletId && (walletCounts.get(line.walletId) ?? 0) > 1) {
      const sameWallet = lines.filter((l) => !consumed.has(l.key) && l.walletId === line.walletId);
      if (sameWallet.length > 1) {
        for (const l of sameWallet) consumed.add(l.key);
        groups.push({ kind: 'merged_wallet', walletId: line.walletId, lines: sameWallet });
        continue;
      }
    }

    if (line.kindId && (kindCounts.get(line.kindId) ?? 0) > 1) {
      const sameKind = lines.filter(
        (l) =>
          !consumed.has(l.key) &&
          l.kindId === line.kindId &&
          !(l.walletId && (walletCounts.get(l.walletId) ?? 0) > 1),
      );
      if (sameKind.length > 1) {
        for (const l of sameKind) consumed.add(l.key);
        groups.push({ kind: 'multi_wallet_kind', kindId: line.kindId, lines: sameKind });
        continue;
      }
    }

    consumed.add(line.key);
    groups.push({ kind: 'single', line });
  }

  return groups;
}

export function AllocSuggestScreen(): JSX.Element {
  const t = useT();
  const [lang] = useLang();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const amountParam = searchParams.get('amount');
  const itemIdParam = searchParams.get('itemId');
  const planIdParam = searchParams.get('planId');

  const parsedAmountParam = useMemo(() => {
    if (amountParam === null || amountParam.trim() === '') return null;
    const n = Number(amountParam);
    if (!Number.isFinite(n) || n < 0) return null;
    return Math.round(n);
  }, [amountParam]);

  const needsPlannerEstimate = !itemIdParam && parsedAmountParam === null;

  const plansQuery = useAllocPlans();
  const categoriesQuery = useCategories();
  const assetsQuery = useAssets();
  const walletsQuery = useWalletDetails();
  const rulesQuery = useRecurringRules();
  const plannedQuery = usePlannedItems({ enabled: Boolean(itemIdParam) });
  const plannerQuery = useLoanPlanner({ enabled: needsPlannerEstimate });
  const acceptMutation = useAcceptSuggestion();

  const [editedAmount, setEditedAmount] = useState<number | null>(null);
  const [editingAmount, setEditingAmount] = useState(false);
  const [amountDraft, setAmountDraft] = useState('');
  const [chosenPlanId, setChosenPlanId] = useState<string | null>(null);
  const [planSheetOpen, setPlanSheetOpen] = useState(false);
  const [locks, setLocks] = useState<Record<string, number>>({});
  const [lastSuggestion, setLastSuggestion] = useState<SuggestResponse | null>(null);
  const [acceptError, setAcceptError] = useState<unknown>(null);

  const plans = plansQuery.data?.plans ?? [];
  const wallets = walletsQuery.data?.wallets ?? [];
  const kinds = categoriesQuery.data?.categories ?? [];
  const rules = rulesQuery.data?.rules ?? [];

  const waitingItem = useMemo(() => {
    if (!itemIdParam) return null;
    return (plannedQuery.data?.items ?? []).find((item) => item.id === itemIdParam) ?? null;
  }, [itemIdParam, plannedQuery.data?.items]);

  const waitingMeta = useMemo(() => {
    if (!waitingItem?.meta || typeof waitingItem.meta !== 'object') return null;
    return waitingItem.meta as {
      planId?: unknown;
      amount?: unknown;
      sourceWalletId?: unknown;
      name?: unknown;
      label?: unknown;
    };
  }, [waitingItem]);

  const waitingForPlannedItem = Boolean(itemIdParam && parsedAmountParam === null && plannedQuery.isPending);
  const waitingForPlannerEstimate = Boolean(
    needsPlannerEstimate && editedAmount === null && plannerQuery.isPending,
  );

  const effectiveAmount = useMemo(() => {
    if (editedAmount !== null) return editedAmount;
    if (parsedAmountParam !== null) return parsedAmountParam;
    if (typeof waitingMeta?.amount === 'number' && Number.isFinite(waitingMeta.amount)) {
      return Math.max(0, Math.round(waitingMeta.amount));
    }
    const est = plannerQuery.data?.incomeEstimate.amount;
    if (typeof est === 'number' && Number.isFinite(est)) {
      return Math.max(0, Math.round(est));
    }
    return 0;
  }, [editedAmount, parsedAmountParam, waitingMeta, plannerQuery.data?.incomeEstimate.amount]);

  const basis: 'payday' | 'estimate' =
    itemIdParam || parsedAmountParam !== null ? 'payday' : 'estimate';

  const currentPlan = useMemo(
    () => plans.find((p) => p.isCurrent) ?? plans[0] ?? null,
    [plans],
  );

  const effectivePlanId = useMemo(() => {
    if (chosenPlanId) return chosenPlanId;
    if (planIdParam) return planIdParam;
    if (typeof waitingMeta?.planId === 'string' && waitingMeta.planId.trim() !== '') {
      return waitingMeta.planId.trim();
    }
    return currentPlan?.id ?? undefined;
  }, [chosenPlanId, planIdParam, waitingMeta, currentPlan]);

  const selectedPlan: AllocPlanView | null = useMemo(
    () => plans.find((p) => p.id === effectivePlanId) ?? currentPlan,
    [plans, effectivePlanId, currentPlan],
  );

  const walletsById = useMemo(() => {
    const map = new Map<string, WalletDetailView>();
    for (const w of wallets) map.set(w.id, w);
    return map;
  }, [wallets]);

  const assets = assetsQuery.data?.assets;
  /** Lines are labelled from their key type: category, asset or wallet (spec §11c). */
  const targetLookup = useMemo<AllocTargetLookup>(
    () => ({
      categoriesById: new Map(kinds.map((k) => [k.id, k])),
      assetsById: new Map((assets ?? []).map((a) => [a.id, a])),
      walletsById,
    }),
    [kinds, assets, walletsById],
  );
  const kindName = (key: string): string => allocTargetName(key, targetLookup);

  const rulesById = useMemo(() => {
    const map = new Map<string, RecurringRuleView>();
    for (const r of rules) map.set(r.id, r);
    return map;
  }, [rules]);

  const effectiveSourceWalletId = useMemo(() => {
    if (typeof waitingMeta?.sourceWalletId === 'string' && waitingMeta.sourceWalletId.trim() !== '') {
      return waitingMeta.sourceWalletId.trim();
    }
    if (selectedPlan?.trigger.walletId) return selectedPlan.trigger.walletId;
    const def = wallets.find((w) => w.isDefault && !w.archived);
    if (def) return def.id;
    return wallets.find((w) => !w.archived)?.id ?? null;
  }, [waitingMeta, selectedPlan, wallets]);

  const suggestRequest = useMemo<SuggestRequest | null>(() => {
    if (waitingForPlannedItem || waitingForPlannerEstimate) return null;
    const req: SuggestRequest = { amount: effectiveAmount, basis };
    if (effectivePlanId) req.planId = effectivePlanId;
    if (effectiveSourceWalletId) req.sourceWalletId = effectiveSourceWalletId;
    if (Object.keys(locks).length > 0) req.locks = locks;
    if (basis === 'payday' && waitingItem?.dueOn) req.paydayDate = waitingItem.dueOn;
    return req;
  }, [
    waitingForPlannedItem,
    waitingForPlannerEstimate,
    effectiveAmount,
    basis,
    effectivePlanId,
    effectiveSourceWalletId,
    locks,
    waitingItem?.dueOn,
  ]);

  const suggestionQuery = useSuggestion(suggestRequest, { enabled: suggestRequest !== null });

  useEffect(() => {
    if (suggestionQuery.data) {
      setLastSuggestion(suggestionQuery.data);
    }
  }, [suggestionQuery.data]);

  const lockMismatchDiff = useMemo(
    () => extractLockMismatchDiff(suggestionQuery.error),
    [suggestionQuery.error],
  );

  const displaySuggestion = suggestionQuery.data ?? lastSuggestion;
  const activePlan = displaySuggestion?.plan ?? selectedPlan;

  const fixedLines = useMemo(
    () => (displaySuggestion?.lines ?? []).filter((l) => l.section === 'fixed'),
    [displaySuggestion],
  );
  const billLines = useMemo(
    () => (displaySuggestion?.lines ?? []).filter((l) => l.section === 'bills'),
    [displaySuggestion],
  );
  const splitLines = useMemo(
    () => (displaySuggestion?.lines ?? []).filter((l) => l.section === 'split'),
    [displaySuggestion],
  );

  const splitGroups = useMemo(() => groupSplitLines(splitLines), [splitLines]);

  const topSubtotal = useMemo(
    () =>
      fixedLines.reduce((sum, l) => sum + l.amount, 0) +
      billLines.reduce((sum, l) => sum + l.amount, 0),
    [fixedLines, billLines],
  );

  const splitSubtotal = useMemo(
    () => splitLines.reduce((sum, l) => sum + l.amount, 0),
    [splitLines],
  );

  const transferLines = useMemo<AcceptLineInput[]>(() => {
    if (!displaySuggestion) return [];
    const decorateLine = (line: SuggestLine) => {
      const lineId = line.key.startsWith('fixed:') ? line.key.slice('fixed:'.length) : undefined;
      const reason =
        lineId !== undefined || line.reason === 'priority_fund' ? line.reason : undefined;
      return { lineId, reason };
    };

    return displaySuggestion.transfers
      .filter((tr) => tr.walletId !== effectiveSourceWalletId && tr.amount > 0)
      .map((tr) => {
        const decoratedParts: AcceptLineInput['parts'] = [];
        for (const part of tr.parts) {
          const matching = displaySuggestion.lines.filter(
            (l) => l.walletId === tr.walletId && l.kindId === part.kindId && l.amount > 0,
          );
          const hasDecorated = matching.some(
            (l) => l.key.startsWith('fixed:') || l.reason === 'priority_fund',
          );
          if (!hasDecorated) {
            decoratedParts.push({ kindId: part.kindId, amount: part.amount });
            continue;
          }
          if (matching.length === 1) {
            const { lineId, reason } = decorateLine(matching[0]!);
            decoratedParts.push({
              kindId: part.kindId,
              amount: part.amount,
              ...(lineId !== undefined ? { lineId } : {}),
              ...(reason !== undefined ? { reason } : {}),
            });
            continue;
          }
          const matchingSum = matching.reduce((sum, l) => sum + l.amount, 0);
          if (matchingSum !== part.amount) {
            decoratedParts.push({ kindId: part.kindId, amount: part.amount });
            continue;
          }
          for (const line of matching) {
            const { lineId, reason } = decorateLine(line);
            const existing = decoratedParts.find(
              (p) => p.kindId === part.kindId && p.lineId === lineId && p.reason === reason,
            );
            if (existing) {
              existing.amount += line.amount;
            } else {
              decoratedParts.push({
                kindId: part.kindId,
                amount: line.amount,
                ...(lineId !== undefined ? { lineId } : {}),
                ...(reason !== undefined ? { reason } : {}),
              });
            }
          }
        }
        return {
          walletId: tr.walletId,
          amount: tr.amount,
          parts: decoratedParts,
        };
      });
  }, [displaySuggestion, effectiveSourceWalletId]);

  const handleLockLine = (key: string, nextAmount: number) => {
    setAcceptError(null);
    setLocks((prev) => ({ ...prev, [key]: nextAmount }));
  };

  const handleUnlockLine = (key: string) => {
    setAcceptError(null);
    setLocks((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const handleStartEditAmount = () => {
    setAmountDraft(String(effectiveAmount));
    setEditingAmount(true);
  };

  const handleCommitAmount = (e?: FormEvent) => {
    e?.preventDefault();
    const parsed = parseVnd(amountDraft.trim());
    if (parsed !== null && parsed >= 0) {
      setEditedAmount(parsed);
      setLocks({});
    }
    setEditingAmount(false);
  };

  const handleSelectPlan = (planId: string) => {
    setChosenPlanId(planId);
    setLocks({});
    setPlanSheetOpen(false);
  };

  const handleAccept = async () => {
    if (!activePlan || !effectiveSourceWalletId || lockMismatchDiff !== null) return;
    setAcceptError(null);
    try {
      const res = await acceptMutation.mutateAsync({
        suggestionItemId: itemIdParam ?? null,
        amount: effectiveAmount,
        planId: activePlan.id,
        sourceWalletId: effectiveSourceWalletId,
        lines: transferLines,
      });
      showUndo({
        message: t('alloc.acceptSuccess', { count: res.created }),
        actionLabel: t('common.close'),
        onAction: () => {},
      });
      if (res.items.length > 0) {
        navigate(`/allocation/confirm/${encodeURIComponent(allocGroupKey(res.items[0]!))}`, {
          replace: true,
        });
      } else {
        navigate('/recurring', { replace: true });
      }
    } catch (err) {
      setAcceptError(err);
    }
  };

  const sourceWalletName = effectiveSourceWalletId
    ? walletsById.get(effectiveSourceWalletId)?.name ?? null
    : null;

  const sourceLine = useMemo(() => {
    if (waitingItem) {
      const name =
        typeof waitingMeta?.name === 'string' && waitingMeta.name.trim() !== ''
          ? waitingMeta.name.trim()
          : typeof waitingMeta?.label === 'string' && waitingMeta.label.trim() !== ''
            ? waitingMeta.label.trim()
            : t('alloc.plannedSuggestionTitle');
      const datePart = `${name} ${formatDayMonth(waitingItem.dueOn)}`;
      return sourceWalletName ? `${datePart} · ${sourceWalletName}` : datePart;
    }
    return sourceWalletName ?? t('alloc.freeTitle');
  }, [waitingItem, waitingMeta, sourceWalletName, t]);

  const isLoading =
    (waitingForPlannedItem ||
      waitingForPlannerEstimate ||
      (suggestionQuery.isPending && !displaySuggestion)) &&
    lockMismatchDiff === null;

  const fatalError =
    lockMismatchDiff === null && suggestionQuery.error && !displaySuggestion
      ? suggestionQuery.error
      : null;

  const noPlanError =
    fatalError instanceof ApiClientError && fatalError.status === 404 && plans.length === 0;

  const bottomBarContent =
    displaySuggestion && activePlan ? (
      <>
        {acceptError !== null && <InlineError error={acceptError} />}
        <div
          data-testid="alloc-transfers-count"
          className="text-xs text-muted-foreground text-center tabular-nums"
        >
          {t('alloc.transfersCount', { count: transferLines.length })}
        </div>
        <Button
          variant="primary"
          block
          data-testid="alloc-accept-btn"
          disabled={
            lockMismatchDiff !== null ||
            acceptMutation.isPending ||
            !effectiveSourceWalletId
          }
          loading={acceptMutation.isPending}
          onClick={handleAccept}
        >
          {t('alloc.acceptAction')}
        </Button>
      </>
    ) : undefined;

  return (
    <Screen
      title={t('alloc.suggestTitle')}
      back="/reports?view=alloc"
      bottomBar={bottomBarContent}
    >
      <div className="flex flex-col gap-4">
        {isLoading ? (
          <SkeletonList rows={4} />
        ) : noPlanError ? (
          <EmptyState
            icon="pie-chart"
            title={t('alloc.noPlanTitle')}
            action={
              <Button variant="primary" block href="/allocation/plans">
                {t('alloc.noPlanCta')}
              </Button>
            }
          />
        ) : fatalError ? (
          <InlineError error={fatalError} onRetry={() => void suggestionQuery.refetch()} />
        ) : displaySuggestion && activePlan ? (
          <>
            {/* Loan summary bullet card (v2) */}
            {displaySuggestion.loanSummary && (
              <LoanSummaryCard
                summary={displaySuggestion.loanSummary}
                plan={activePlan}
                lang={lang}
                t={t}
              />
            )}

            {/* Summary card */}
            <div className="rounded-xl bg-card border border-border p-4 flex flex-col gap-2">
              <div className="text-sm font-medium text-muted-foreground">{sourceLine}</div>

              {editingAmount ? (
                <form onSubmit={handleCommitAmount} className="flex items-center gap-2">
                  <Input
                    data-testid="alloc-amount-input"
                    type="text"
                    inputMode="numeric"
                    value={amountDraft}
                    onChange={(e) => setAmountDraft(e.target.value)}
                    aria-label={t('alloc.suggestEditAmountAria')}
                    className="flex-1 min-h-11 rounded-xl text-base font-semibold tabular-nums"
                    autoFocus
                  />
                  <Button type="submit" variant="secondary" className="min-h-11 shrink-0">
                    {t('alloc.freeAction')}
                  </Button>
                </form>
              ) : (
                <div className="flex items-center gap-2">
                  <span
                    data-testid="alloc-suggest-amount"
                    className="text-3xl font-bold tabular-nums text-foreground flex-1"
                  >
                    {formatMoney(effectiveAmount, 'VND')}
                  </span>
                  <Button
                    variant="ghost"
                    data-testid="alloc-edit-amount"
                    aria-label={t('alloc.suggestEditAmountAria')}
                    title={t('alloc.suggestEditAmountAria')}
                    className="size-11 p-0 text-muted-foreground shrink-0"
                    onClick={handleStartEditAmount}
                  >
                    <Icon name="edit" size={18} />
                  </Button>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  data-testid="alloc-plan-switch"
                  onClick={() => setPlanSheetOpen(true)}
                  className="inline-flex items-center gap-1 rounded-full bg-secondary text-secondary-foreground px-3 min-h-11 text-sm font-semibold cursor-pointer border-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span>{activePlan.name}</span>
                  <Icon name="chevronDown" size={14} />
                </button>
                <span className="text-xs text-muted-foreground">
                  {t('alloc.suggestLeanLabel', {
                    preset: leanPresetLabel(activePlan.leanPreset, t),
                  })}
                </span>
              </div>
            </div>

            {/* Lock mismatch notice (409 AllocLockError) */}
            {lockMismatchDiff !== null && (
              <div
                role="alert"
                data-testid="alloc-lock-mismatch"
                className="rounded-xl bg-card border border-border px-4 py-3 flex items-center gap-2.5 text-sm font-semibold text-foreground tabular-nums"
              >
                <Icon name="info" size={18} className="text-muted-foreground shrink-0" />
                <span>
                  {t('alloc.lockMismatch', { diff: formatSignedVnd(lockMismatchDiff) })}
                </span>
              </div>
            )}

            {/* Top section: Fixed + Bills ("Lấy ra trước") */}
            {(fixedLines.length > 0 || billLines.length > 0) && (
              <section className="flex flex-col gap-2">
                <div className="flex items-baseline justify-between gap-2 px-1">
                  <h2 className="m-0 text-sm font-semibold text-muted-foreground">
                    {t('alloc.sectionTop')}
                  </h2>
                  <span className="text-xs font-medium text-muted-foreground tabular-nums">
                    {formatMoney(topSubtotal, 'VND')}
                  </span>
                </div>
                <div className="rounded-xl bg-card divide-y divide-border overflow-hidden">
                  {fixedLines.length > 0 && (
                    <div data-testid="alloc-section-fixed" className="divide-y divide-border">
                      {fixedLines.map((line) => {
                        const walletName = line.walletId
                          ? walletsById.get(line.walletId)?.name ?? line.walletId
                          : t('alloc.reason.fixed');
                        // Fixed line keys are `fixed:<lineId>` (the API's loan lines: loan-int:/loan-prin:).
                        const fixedLineId = line.key.startsWith('fixed:')
                          ? line.key.slice('fixed:'.length)
                          : line.key;
                        const isLoanInt = fixedLineId.startsWith('loan-int:');
                        const isLoanPrin = fixedLineId.startsWith('loan-prin:');
                        const loanId = isLoanInt
                          ? fixedLineId.slice('loan-int:'.length)
                          : isLoanPrin
                            ? fixedLineId.slice('loan-prin:'.length)
                            : null;
                        const summaryItem = loanId
                          ? displaySuggestion.loanSummary?.items.find(
                              (it) =>
                                (it.kind === 'interest' || it.kind === 'principal') &&
                                it.kind === (isLoanInt ? 'interest' : 'principal') &&
                                it.loanId === loanId,
                            )
                          : undefined;
                        const loanSummaryItem =
                          summaryItem &&
                          (summaryItem.kind === 'interest' || summaryItem.kind === 'principal')
                            ? summaryItem
                            : null;
                        const rowTitle =
                          isLoanInt || isLoanPrin
                            ? t(isLoanInt ? 'alloc.confirmRowInterest' : 'alloc.confirmRowPrincipal', {
                                loan:
                                  loanSummaryItem?.loanName ?? t('alloc.loanSummary.unknownLoan'),
                              })
                            : walletName;
                        const shortAmt = loanSummaryItem?.short ?? 0;

                        return (
                          <div
                            key={line.key}
                            data-testid={`alloc-line-${line.key}`}
                            className="flex items-center gap-3 px-4 py-3 min-h-11"
                          >
                            <span className="size-9 rounded-full bg-secondary text-secondary-foreground grid place-items-center shrink-0">
                              <Icon
                                name={line.reason === 'priority_fund' ? 'piggyBank' : 'house'}
                                size={18}
                              />
                            </span>
                            <div className="flex-1 min-w-0">
                              <div className="text-sm font-semibold text-foreground truncate">
                                {rowTitle}
                              </div>
                              <div className="text-xs text-muted-foreground tabular-nums">
                                {isLoanInt || isLoanPrin ? (
                                  <>
                                    <span>{`→ ${walletName}`}</span>
                                    {shortAmt > 0 ? (
                                      <span className="font-semibold text-warning">
                                        {' '}
                                        {t('alloc.loanSummary.shortSuffix', {
                                          amount: formatMoney(shortAmt, 'VND'),
                                        })}
                                      </span>
                                    ) : line.reason === 'short' ? (
                                      <span className="font-semibold text-warning">
                                        {' · '}
                                        {reasonText(line, displaySuggestion.billsWindowEnd, t)}
                                      </span>
                                    ) : null}
                                  </>
                                ) : (
                                  reasonText(line, displaySuggestion.billsWindowEnd, t)
                                )}
                              </div>
                            </div>
                            <span className="text-sm font-semibold tabular-nums text-foreground whitespace-nowrap shrink-0">
                              {formatMoney(line.amount, 'VND')}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {billLines.length > 0 && (
                    <div data-testid="alloc-section-bills" className="divide-y divide-border">
                      {billLines.map((line) => {
                        const ruleId = line.key.startsWith('bill:') ? line.key.slice(5) : null;
                        const rule = ruleId ? rulesById.get(ruleId) : undefined;
                        const billLabel = rule?.draft.note?.trim() || null;
                        const reason = reasonText(line, displaySuggestion.billsWindowEnd, t);
                        const billTitle = t('alloc.billsToDate', {
                          date: formatDayMonth(displaySuggestion.billsWindowEnd),
                        });
                        const billSub =
                          line.reason === 'short'
                            ? billLabel
                              ? `${billLabel} · ${reason}`
                              : reason
                            : billLabel;
                        return (
                          <div
                            key={line.key}
                            data-testid={`alloc-line-${line.key}`}
                            className="flex items-center gap-3 px-4 py-3 min-h-11"
                          >
                            <span className="size-9 rounded-full bg-secondary text-secondary-foreground grid place-items-center shrink-0">
                              <Icon name="receipt" size={18} />
                            </span>
                            <div className="flex-1 min-w-0">
                              <div className="text-sm font-semibold text-foreground truncate">
                                {billTitle}
                              </div>
                              {billSub && (
                                <div className="text-xs text-muted-foreground truncate">
                                  {billSub}
                                </div>
                              )}
                            </div>
                            <span className="text-sm font-semibold tabular-nums text-foreground whitespace-nowrap shrink-0">
                              {formatMoney(line.amount, 'VND')}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </section>
            )}

            {/* Split section ("Chia theo mục tiêu") */}
            {splitLines.length > 0 && (
              <section className="flex flex-col gap-2">
                <div className="flex items-baseline justify-between gap-2 px-1">
                  <h2 className="m-0 text-sm font-semibold text-muted-foreground">
                    {t('alloc.sectionSplit')}
                  </h2>
                  <span className="text-xs font-medium text-muted-foreground tabular-nums">
                    {formatMoney(splitSubtotal, 'VND')}
                  </span>
                </div>
                <div
                  data-testid="alloc-section-split"
                  className="rounded-xl bg-card divide-y divide-border overflow-hidden"
                >
                  {splitGroups.map((group) => {
                    if (group.kind === 'merged_wallet') {
                      const walletName =
                        walletsById.get(group.walletId)?.name ?? group.walletId;
                      const kindNames = group.lines.map((l) =>
                        l.kindId ? kindName(l.kindId) : walletName,
                      );
                      const mergedTotal = group.lines.reduce((s, l) => s + l.amount, 0);
                      return (
                        <div
                          key={`wallet:${group.walletId}`}
                          className="px-4 py-3 flex flex-col gap-2"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-semibold text-foreground">
                              {t('alloc.mergedWallets', {
                                kinds: kindNames.join(' & '),
                                wallet: walletName,
                              })}
                            </span>
                            <span className="text-sm font-semibold tabular-nums text-foreground whitespace-nowrap">
                              {formatMoney(mergedTotal, 'VND')}
                            </span>
                          </div>
                          <div className="flex flex-col gap-2 pl-3 border-l-2 border-border">
                            {group.lines.map((line) => {
                              const label = line.kindId ? kindName(line.kindId) : walletName;
                              const isLocked = line.locked || line.key in locks;
                              return (
                                <div
                                  key={line.key}
                                  data-testid={`alloc-line-${line.key}`}
                                  className="flex items-center gap-2 min-h-11"
                                >
                                  <div className="flex-1 min-w-0">
                                    <div className="text-sm font-medium text-foreground truncate">
                                      {label}
                                    </div>
                                    <div className="text-xs text-muted-foreground">
                                      {reasonText(line, displaySuggestion.billsWindowEnd, t)}
                                    </div>
                                  </div>
                                  {line.reason === 'not_in_plan' ? (
                                    <span className="text-sm font-semibold tabular-nums text-muted-foreground whitespace-nowrap">
                                      {formatMoney(line.amount, 'VND')}
                                    </span>
                                  ) : (
                                    <SplitAmountField
                                      lineKey={line.key}
                                      amount={line.amount}
                                      label={label}
                                      locked={isLocked}
                                      onCommit={handleLockLine}
                                      onUnlock={handleUnlockLine}
                                      t={t}
                                    />
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      );
                    }

                    if (group.kind === 'multi_wallet_kind') {
                      const groupName = kindName(group.kindId);
                      const kindTotal = group.lines.reduce((s, l) => s + l.amount, 0);
                      const primaryLine =
                        group.lines.find((l) => l.reason !== 'not_in_plan') ?? group.lines[0]!;
                      return (
                        <div
                          key={`kind:${group.kindId}`}
                          className="px-4 py-3 flex flex-col gap-2"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-semibold text-foreground">
                              {groupName}
                            </span>
                            <span className="text-sm font-semibold tabular-nums text-foreground whitespace-nowrap">
                              {formatMoney(kindTotal, 'VND')}
                            </span>
                          </div>
                          <div className="text-xs text-muted-foreground">
                            {reasonText(primaryLine, displaySuggestion.billsWindowEnd, t)}
                          </div>
                          <div className="flex flex-col gap-2 pl-3 border-l-2 border-border">
                            {group.lines.map((line) => {
                              const walletName = line.walletId
                                ? walletsById.get(line.walletId)?.name ?? line.walletId
                                : groupName;
                              const isLocked = line.locked || line.key in locks;
                              return (
                                <div
                                  key={line.key}
                                  data-testid={`alloc-line-${line.key}`}
                                  className="flex items-center gap-2 min-h-11"
                                >
                                  <div className="flex-1 min-w-0">
                                    <span className="text-sm font-medium text-foreground">
                                      {walletName}
                                    </span>
                                    {line.reason === 'not_in_plan' && (
                                      <span className="text-xs text-muted-foreground">
                                        {' · '}
                                        {reasonText(line, displaySuggestion.billsWindowEnd, t)}
                                      </span>
                                    )}
                                  </div>
                                  {line.reason === 'not_in_plan' ? (
                                    <span className="text-sm font-semibold tabular-nums text-muted-foreground whitespace-nowrap">
                                      {formatMoney(line.amount, 'VND')}
                                    </span>
                                  ) : (
                                    <SplitAmountField
                                      lineKey={line.key}
                                      amount={line.amount}
                                      label={`${groupName} · ${walletName}`}
                                      locked={isLocked}
                                      onCommit={handleLockLine}
                                      onUnlock={handleUnlockLine}
                                      t={t}
                                    />
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      );
                    }

                    // Single line
                    const line = group.line;
                    const label = line.kindId
                      ? kindName(line.kindId)
                      : line.walletId
                        ? walletsById.get(line.walletId)?.name ?? line.walletId
                        : line.key;
                    const isLocked = line.locked || line.key in locks;
                    return (
                      <div
                        key={line.key}
                        data-testid={`alloc-line-${line.key}`}
                        className="px-4 py-3 flex flex-col gap-1.5"
                      >
                        <div className="flex items-center gap-2 min-h-11">
                          <span className="text-sm font-semibold text-foreground flex-1 min-w-0 truncate">
                            {label}
                          </span>
                          {line.reason === 'not_in_plan' ? (
                            <span className="text-sm font-semibold tabular-nums text-muted-foreground whitespace-nowrap">
                              {formatMoney(line.amount, 'VND')}
                            </span>
                          ) : (
                            <SplitAmountField
                              lineKey={line.key}
                              amount={line.amount}
                              label={label}
                              locked={isLocked}
                              onCommit={handleLockLine}
                              onUnlock={handleUnlockLine}
                              t={t}
                            />
                          )}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          {reasonText(line, displaySuggestion.billsWindowEnd, t)}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {/* Advice card — only when advice.length > 0 */}
            {displaySuggestion.advice.length > 0 && (
              <div
                data-testid="alloc-advice-card"
                className="rounded-xl bg-card p-4 flex flex-col gap-3"
              >
                {displaySuggestion.advice.map((adv) => {
                  const rule = rulesById.get(adv.ruleId);
                  const advKind = kindName(adv.kindId);
                  const ruleLabel = rule?.draft.note?.trim() || advKind;
                  return (
                    <div key={`${adv.ruleId}:${adv.kindId}`} className="flex items-start gap-3">
                      <span className="size-9 rounded-full bg-secondary text-secondary-foreground grid place-items-center shrink-0">
                        <Icon name="lightbulb" size={18} />
                      </span>
                      <div className="flex-1 text-sm text-foreground leading-relaxed tabular-nums">
                        {t('alloc.adviceBody', {
                          label: ruleLabel,
                          current: formatMoney(adv.current, 'VND'),
                          kind: advKind,
                          suggested: formatMoney(adv.suggested, 'VND'),
                        })}{' '}
                        <Link
                          to={`/recurring/${encodeURIComponent(adv.ruleId)}`}
                          className="text-primary font-semibold no-underline hover:underline"
                        >
                          {t('alloc.adviceAction')}
                        </Link>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Disclaimer — rendered once, muted */}
            <p
              data-testid="alloc-disclaimer"
              className="m-0 px-1 text-xs text-muted-foreground leading-relaxed"
            >
              {t('alloc.disclaimer')}
            </p>
          </>
        ) : null}
      </div>

      {/* Plan picker sheet */}
      <Sheet
        open={planSheetOpen}
        onClose={() => setPlanSheetOpen(false)}
        title={t('alloc.plansTitle')}
      >
        <div className="rounded-xl bg-card divide-y divide-border overflow-hidden">
          {plans.map((p) => {
            const isSelected = p.id === activePlan?.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => handleSelectPlan(p.id)}
                className="w-full flex items-center justify-between gap-3 px-4 py-3 min-h-11 bg-transparent hover:bg-accent text-left border-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-semibold text-foreground truncate">{p.name}</div>
                  <div className="text-xs text-muted-foreground">
                    {t('alloc.suggestLeanLabel', { preset: leanPresetLabel(p.leanPreset, t) })}
                  </div>
                </div>
                {isSelected && <Icon name="check" size={18} className="text-primary shrink-0" />}
              </button>
            );
          })}
        </div>
      </Sheet>
    </Screen>
  );
}
