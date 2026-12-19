import { Link, useBlocker, useLocation, useSearchParams } from 'react-router';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type JSX, type ReactNode } from 'react';
import {
  allocTargetKey,
  formatMoney,
  isCategoryVisibleIn,
  parseAllocTargetKey,
  type AllocPlanInput,
  type AllocPlanLoanMode,
  type AllocPlanView,
  type AllocTargetType,
  type AssetView,
  type CategoryView,
  type ContractLoanBase,
  type LeanPreset,
} from '@cc/core';
import { useT } from '@cc/web-i18n';
import {
  useAllocPlans,
  useDeleteAllocPlan,
  useSaveAllocPlan,
  useSetCurrentPlan,
} from '@cc/web-data-access/allocation';
import { useLoanPlanner, useLoans } from '@cc/web-data-access/contractLoans';
import {
  useAssets,
  useCategories,
  useHoldings,
  useWalletDetails,
} from '@cc/web-data-access/personalMoney';
import { useRecurringRules } from '@cc/web-data-access/recurring';
import { Button } from '@cc/web-ui/components/Button';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { Modal } from '@cc/web-ui/components/Modal';
import { Sheet } from '@cc/web-ui/components/Sheet';
import { SkeletonList } from '@cc/web-ui/components/Skeleton';
import { Icon } from '@cc/web-ui/components/icons';
import { Input } from '@cc/web-ui/components/ui/input';
import { Label } from '@cc/web-ui/components/ui/label';
import { NativeSelect, NativeSelectOption } from '@cc/web-ui/components/ui/native-select';
import { Tabs, TabsList, TabsTrigger } from '@cc/web-ui/components/ui/tabs';
import { cn } from '@cc/web-ui/lib/utils';
import {
  AllocTargetIcon,
  allocTargetName,
  type AllocTargetLookup,
} from '../components/allocation/AllocTarget';
import {
  AllocPlanLoanRow,
  formatVndGroupedInput,
  parseLoanFixedAmount,
} from '../components/allocation/AllocPlanLoanRow';
import { AmountField, evaluateAmountExpression } from '../components/AmountField';
import { AssetIcon } from '../components/AssetIcon';
import { AssetPicker } from '../components/AssetPicker';
import { CategoryPicker } from '../components/CategoryPicker';
import { categoryIconName } from '../components/categoryIcon';
import { Screen } from '../components/Screen';
import { WalletIcon } from '../components/WalletIcon';
import { WalletPickerSheet } from '../components/WalletPickerSheet';
import { CategoryFormSheet } from './CategoriesScreen';
import { showUndo } from '../components/UndoSnackbarHost';
import { formatLoanMonthYear } from '../components/loans/LoansSection';

interface ServiceDraft {
  walletId: string;
  pctText: string;
}

/** A plan line (spec §11c, B1): `key` is its target key (`category:<id>`, `asset:<id>`, `wallet:<id>`). */
interface KindDraft {
  key: string;
  pctText: string;
  services: ServiceDraft[];
}

interface FixedDraft {
  key: string;
  kindId: string | null;
  walletId: string;
  ruleId: string | null;
  amountText: string;
}

interface LoanLineDraft {
  loanId: string;
  mode: AllocPlanLoanMode;
  amountText: string;
  pctText: string;
}

interface TriggerDraft {
  ruleId: string | null;
  categoryId: string | null;
  walletId: string | null;
  dayOfMonth: number | null;
}

const LEAN_PRESETS: LeanPreset[] = ['none', 'gentle', 'normal', 'strong', 'fastest'];
const ROUND_STEPS = [1, 1_000, 10_000, 100_000] as const;

function parsePctToBps(text: string): number {
  const trimmed = text.trim().replace(',', '.');
  if (!trimmed) return 0;
  const n = Number(trimmed);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.round(n * 100);
}

function validPercent(text: string): boolean {
  // A newly added target starts empty and represents zero until an amount is entered.
  if (text === '') return true;
  const value = text.trim().replace(',', '.');
  return /^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(value) && Number(value) <= 100;
}

function splitDifference(kind: KindDraft): number {
  return kind.services.length === 0 ? 0 :
    10_000 - kind.services.reduce((sum, item) => sum + parsePctToBps(item.pctText), 0);
}

function bpsToPctText(bps: number): string {
  const pct = bps / 100;
  return Number.isInteger(pct) ? String(pct) : String(pct);
}

function formatPctDiff(diffBps: number): string {
  const pct = Math.abs(diffBps) / 100;
  return String(pct);
}

function leanPresetLabel(preset: LeanPreset, t: ReturnType<typeof useT>): string {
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

/** A tappable row in a sheet's grouped list: label on the left, current value + chevron on the right. */
function PickerRow({
  testId,
  label,
  onClick,
  disabled = false,
  children,
}: {
  testId: string;
  label: string;
  onClick(): void;
  disabled?: boolean;
  children: ReactNode;
}): JSX.Element {
  return (
    <button
      type="button"
      data-testid={testId}
      onClick={onClick}
      disabled={disabled}
      className="flex items-center justify-between gap-3 w-full min-h-12 px-4 py-3 text-left bg-transparent border-0 hover:bg-muted cursor-pointer transition-colors disabled:cursor-not-allowed disabled:hover:bg-transparent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="text-sm text-muted-foreground shrink-0">{label}</span>
      <span className="flex items-center gap-2 min-w-0">
        {children}
        <Icon name="chevronRight" size={16} className="text-muted-foreground shrink-0" />
      </span>
    </button>
  );
}

interface FixedLineDisplayItem {
  key: string;
  walletName: string;
  walletIcon?: string | null;
  amount: number;
}

function WalletSummary({ labels }: { labels: string[] }) {
  const t = useT();
  const container = useRef<HTMLSpanElement>(null);
  const measure = useRef<HTMLSpanElement>(null);
  const [compact, setCompact] = useState(false);
  const full = labels.join(' · ') || t('personalEntry.pickWallet');

  useEffect(() => {
    const box = container.current;
    const text = measure.current;
    if (!box || !text || labels.length < 2) return;
    const update = () => setCompact(text.offsetWidth > box.clientWidth);
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(update);
    observer.observe(box);
    observer.observe(text);
    return () => observer.disconnect();
  }, [full, labels.length]);

  return (
    <span ref={container} title={full} className="relative flex min-w-0 flex-1 gap-1 overflow-hidden">
      <span ref={measure} aria-hidden="true" className="invisible absolute w-max whitespace-nowrap">{full}</span>
      {compact && labels.length > 1 ? (
        <>
          <span className="truncate">{labels[0]}</span>
          <span className="shrink-0">{t('alloc.moreWallets', { count: labels.length - 1 })}</span>
        </>
      ) : <span className="truncate">{full}</span>}
    </span>
  );
}

function FixedLinesRow({
  items,
  addLabel,
  onClick,
}: {
  items: FixedLineDisplayItem[];
  addLabel: string;
  onClick(): void;
}): JSX.Element {
  if (items.length === 0) {
    return (
      <button
        type="button"
        data-testid="alloc-adv-fixed"
        onClick={onClick}
        className="flex items-center gap-2 w-full min-h-11 px-4 py-3 text-sm font-semibold text-primary bg-transparent border-0 hover:bg-muted cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Icon name="plus" size={16} />
        <span>{addLabel}</span>
      </button>
    );
  }

  return (
    <button
      type="button"
      data-testid="alloc-adv-fixed"
      onClick={onClick}
      className="flex flex-col w-full divide-y divide-border text-left bg-transparent border-0 p-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {items.map((item) => (
        <div
          key={item.key}
          className="flex items-center gap-3 w-full px-4 py-3 min-h-11 hover:bg-muted transition-colors"
        >
          <WalletIcon icon={item.walletIcon} size="sm" />
          <div className="flex-1 min-w-0 flex items-baseline justify-between gap-2">
            <span className="font-semibold text-sm text-foreground truncate">
              {item.walletName}{' '}
            </span>
            <span className="text-sm font-semibold tabular-nums text-foreground shrink-0">
              {formatMoney(item.amount, 'VND')}
            </span>
          </div>
        </div>
      ))}
      <div className="flex items-center gap-2 w-full min-h-11 px-4 py-3 text-sm font-semibold text-primary hover:bg-muted transition-colors">
        <Icon name="plus" size={16} />
        <span>{addLabel}</span>
      </div>
    </button>
  );
}

type WalletPickTarget = 'trigger' | 'fixed' | 'service' | 'addLine';
type AddTab = AllocTargetType | 'loan';
const ADD_TABS: AddTab[] = ['category', 'asset', 'wallet', 'loan'];

export function AllocPlansScreen(): JSX.Element {
  const t = useT();

  const plansQuery = useAllocPlans();
  const walletsQuery = useWalletDetails();
  const categoriesQuery = useCategories();
  const assetsQuery = useAssets();
  const holdingsQuery = useHoldings();
  const rulesQuery = useRecurringRules();
  const loansQuery = useLoans();

  const savePlan = useSaveAllocPlan();
  const setCurrentPlan = useSetCurrentPlan();
  const deletePlan = useDeleteAllocPlan();

  const plans = plansQuery.data?.plans ?? [];
  const wallets = useMemo(
    () => (walletsQuery.data?.wallets ?? []).filter((w) => !w.archived),
    [walletsQuery.data?.wallets],
  );
  const allCategories = useMemo(
    () => categoriesQuery.data?.categories ?? [],
    [categoriesQuery.data?.categories],
  );
  const recentCategoryIds = useMemo(
    () => categoriesQuery.data?.recentIds ?? [],
    [categoriesQuery.data?.recentIds],
  );
  const assets = useMemo(() => assetsQuery.data?.assets ?? [], [assetsQuery.data?.assets]);
  const holdings = useMemo(
    () => holdingsQuery.data?.holdings ?? [],
    [holdingsQuery.data?.holdings],
  );
  const expenseParents = useMemo(
    () => allCategories.filter((c) => c.type === 'expense' && c.parentId === null && !c.hidden),
    [allCategories],
  );
  const incomeCategories = useMemo(
    () => allCategories.filter((c) => c.type === 'income' && !c.hidden),
    [allCategories],
  );
  const activeRules = useMemo(
    () => (rulesQuery.data?.rules ?? []).filter((r) => r.status === 'active'),
    [rulesQuery.data?.rules],
  );

  const [params] = useSearchParams();
  const [selectedId, setSelectedId] = useState<string | null>(() => params.get('plan'));
  // Opened from the Recurring page (B5) it goes back there; from Reports, as before.
  const location = useLocation();
  const backHref = (location.state as { from?: string } | null)?.from === '/recurring' ? '/recurring' : '/reports?view=alloc';
  const [name, setName] = useState('');
  const [leanPreset, setLeanPreset] = useState<LeanPreset>('normal');
  const [roundStep, setRoundStep] = useState<number>(10_000);
  const [priorityCapPct, setPriorityCapPct] = useState<number>(50);
  const [trigger, setTrigger] = useState<TriggerDraft>({
    ruleId: null,
    categoryId: null,
    walletId: null,
    dayOfMonth: null,
  });
  const [fixedLines, setFixedLines] = useState<FixedDraft[]>([]);
  const [kindsDraft, setKindsDraft] = useState<KindDraft[]>([]);
  const [loanLines, setLoanLines] = useState<LoanLineDraft[]>([]);

  const plannerQuery = useLoanPlanner({ enabled: loanLines.length > 0 });
  const loans = useMemo(() => loansQuery.data?.loans ?? [], [loansQuery.data?.loans]);
  const loanById = useMemo(() => new Map(loans.map((l) => [l.id, l])), [loans]);
  const plannerLoanById = useMemo(
    () => new Map((plannerQuery.data?.loans ?? []).map((l) => [l.id, l])),
    [plannerQuery.data?.loans],
  );

  // Sub-sheets
  const [metaSheetOpen, setMetaSheetOpen] = useState(false);
  const [metaNameDraft, setMetaNameDraft] = useState('');
  const [addKindSheetOpen, setAddKindSheetOpen] = useState(false);
  const [addTab, setAddTab] = useState<AddTab>('category');
  const [pickedCategoryId, setPickedCategoryId] = useState<string | null>(null);
  const [pickedAssetId, setPickedAssetId] = useState<string | null>(null);
  const [pickedWalletId, setPickedWalletId] = useState<string | null>(null);
  const [pickedLoanId, setPickedLoanId] = useState<string | null>(null);
  const [assetPickerOpen, setAssetPickerOpen] = useState(false);
  const [newKindFormOpen, setNewKindFormOpen] = useState(false);
  const [createdKindId, setCreatedKindId] = useState<string | null>(null);
  const [focusKindId, setFocusKindId] = useState<string | null>(null);
  const [focusLoanId, setFocusLoanId] = useState<string | null>(() => params.get('loan'));
  const pctInputRefs = useRef(new Map<string, HTMLInputElement>());
  const loanInputRefs = useRef(new Map<string, HTMLInputElement>());
  /** The add-kind sheet hands focus to the new line's % field when it closes. */
  const newKindPctRef = useRef<HTMLElement | null>(null);
  const [serviceKindId, setServiceKindId] = useState<string | null>(null);
  const [serviceDraft, setServiceDraft] = useState<ServiceDraft[]>([]);
  const [fixedSheetOpen, setFixedSheetOpen] = useState(false);
  const [newFixedWalletId, setNewFixedWalletId] = useState('');
  const [newFixedAmountText, setNewFixedAmountText] = useState('');
  const [newFixedRuleId, setNewFixedRuleId] = useState('');
  const [leanSheetOpen, setLeanSheetOpen] = useState(false);
  const [triggerSheetOpen, setTriggerSheetOpen] = useState(false);
  const [triggerCategorySheetOpen, setTriggerCategorySheetOpen] = useState(false);
  const [walletPickTarget, setWalletPickTarget] = useState<WalletPickTarget | null>(null);
  const [roundingSheetOpen, setRoundingSheetOpen] = useState(false);

  const hydratedKeyRef = useRef<string | null>(null);

  const loansLoaded = loansQuery.data !== undefined;
  const isPlanLoanEligible = (loan: ContractLoanBase | undefined): boolean =>
    Boolean(loan && loan.paidBy === 'owner' && !loan.archivedAt);

  const draftFromPlan = (plan?: AllocPlanView) => ({
    name: plan?.name ?? t('alloc.newPlan'),
    leanPreset: plan?.leanPreset ?? 'normal',
    roundStep: plan?.roundStep ?? 10_000,
    priorityCapPct: plan?.priorityCapPct ?? 50,
    trigger: {
      ruleId: plan?.trigger.ruleId ?? null,
      categoryId: plan?.trigger.categoryId ?? null,
      walletId: plan?.trigger.walletId ?? null,
      dayOfMonth: plan?.trigger.dayOfMonth ?? null,
    },
    fixedLines: (plan?.fixed ?? [])
        .filter((f) => Boolean(f.walletId))
        .map((f, idx) => ({
          key: f.id || `fix-${idx}`,
          kindId: f.kindId,
          walletId: f.walletId!,
          ruleId: f.ruleId,
          amountText: f.amount === null ? '' : formatVndGroupedInput(String(f.amount)),
        })),
    kindsDraft: (plan?.kinds ?? []).map((k) => ({
        key: allocTargetKey({ type: k.targetType, id: k.targetId }),
        pctText: bpsToPctText(k.targetBps),
        services: k.services.map((s) => ({
          walletId: s.walletId,
          pctText: bpsToPctText(s.bps),
        })),
      })),
    loanLines: (plan?.loans ?? [])
        .filter((l) => !loansLoaded || isPlanLoanEligible(loanById.get(l.loanId)))
        .map((l) => ({
          loanId: l.loanId,
          mode: l.mode,
          amountText: l.mode === 'fixed' && l.amount !== null ? formatVndGroupedInput(String(l.amount)) : '',
          pctText: l.mode === 'percent' && l.bps !== null ? bpsToPctText(l.bps) : '',
        })),
  });

  const baseline = useRef<ReturnType<typeof draftFromPlan> | null>(null);
  const loadPlanIntoDraft = (plan?: AllocPlanView) => {
    const draft = draftFromPlan(plan);
    baseline.current = draft;
    setName(draft.name);
    setLeanPreset(draft.leanPreset);
    setRoundStep(draft.roundStep);
    setPriorityCapPct(draft.priorityCapPct);
    setTrigger(draft.trigger);
    setFixedLines(draft.fixedLines);
    setKindsDraft(draft.kindsDraft);
    setLoanLines(draft.loanLines);
    savePlan.reset();
  };

  useEffect(() => {
    if (!loansLoaded) return;
    if (baseline.current) {
      baseline.current.loanLines = baseline.current.loanLines.filter((l) => isPlanLoanEligible(loanById.get(l.loanId)));
    }
    setLoanLines((prev) => {
      const next = prev.filter((l) => isPlanLoanEligible(loanById.get(l.loanId)));
      return next.length === prev.length ? prev : next;
    });
  }, [loansLoaded, loanById]);

  const startNewPlanDraft = () => {
    setSelectedId('new');
    hydratedKeyRef.current = 'new';
    loadPlanIntoDraft();
  };

  useEffect(() => {
    if (plansQuery.isPending) return;
    if (selectedId === 'new') {
      if (hydratedKeyRef.current !== 'new') {
        startNewPlanDraft();
      }
      return;
    }

    const current = plans.find((p) => p.isCurrent) ?? plans[0] ?? null;
    if (!current) {
      if (hydratedKeyRef.current !== 'new') {
        startNewPlanDraft();
      }
      return;
    }

    const targetId = selectedId && plans.some((p) => p.id === selectedId) ? selectedId : current.id;
    const targetPlan = plans.find((p) => p.id === targetId);
    if (targetPlan && hydratedKeyRef.current !== targetPlan.id) {
      setSelectedId(targetPlan.id);
      hydratedKeyRef.current = targetPlan.id;
      loadPlanIntoDraft(targetPlan);
    }
  }, [plansQuery.isPending, plans, selectedId]);

  const activePlan = useMemo(
    () => (selectedId && selectedId !== 'new' ? plans.find((p) => p.id === selectedId) ?? null : null),
    [plans, selectedId],
  );

  const walletById = useMemo(() => new Map(wallets.map((w) => [w.id, w])), [wallets]);
  const categoryById = useMemo(() => new Map(incomeCategories.map((c) => [c.id, c])), [incomeCategories]);
  const ruleById = useMemo(() => new Map(activeRules.map((r) => [r.id, r])), [activeRules]);
  const targetLookup = useMemo<AllocTargetLookup>(
    () => ({
      categoriesById: new Map(allCategories.map((c) => [c.id, c])),
      assetsById: new Map(assets.map((a) => [a.id, a])),
      walletsById: walletById,
    }),
    [allCategories, assets, walletById],
  );

  /** Wallets where each category is turned on (default per-wallet visibility counts). */
  const walletsByCategoryId = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const cat of allCategories) {
      map.set(
        cat.id,
        wallets
          .filter((w) => isCategoryVisibleIn(cat, allCategories, { id: w.id, kind: w.kind }))
          .map((w) => w.id),
      );
    }
    return map;
  }, [wallets, allCategories]);

  /** Wallets holding each asset (quantity above zero). */
  const walletsByAssetId = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const h of holdings) {
      if (h.quantity <= 0 || !walletById.has(h.walletId)) continue;
      const ids = map.get(h.assetId) ?? [];
      if (!ids.includes(h.walletId)) ids.push(h.walletId);
      map.set(h.assetId, ids);
    }
    return map;
  }, [holdings, walletById]);

  /** A line's wallet split by default (spec §11c, B3): the wallets that use its target. */
  const walletsForKey = (key: string): string[] => {
    const target = parseAllocTargetKey(key);
    if (!target) return [];
    if (target.type === 'wallet') return walletById.has(target.id) ? [target.id] : [];
    if (target.type === 'asset') return walletsByAssetId.get(target.id) ?? [];
    return walletsByCategoryId.get(target.id) ?? [];
  };

  const lineKeys = useMemo(() => new Set(kindsDraft.map((k) => k.key)), [kindsDraft]);
  const fixedLoanLines = useMemo(
    () => loanLines.filter((l) => l.mode === 'fixed'),
    [loanLines],
  );
  const percentLoanLines = useMemo(
    () => loanLines.filter((l) => l.mode === 'percent'),
    [loanLines],
  );
  const hasAnyFixed = fixedLoanLines.length > 0 || fixedLines.length > 0;

  const totalTargetBps = useMemo(
    () =>
      kindsDraft.reduce((sum, k) => sum + parsePctToBps(k.pctText), 0) +
      percentLoanLines.reduce((sum, l) => sum + parsePctToBps(l.pctText), 0),
    [kindsDraft, percentLoanLines],
  );

  const invalidTarget = kindsDraft.find((kind) => !validPercent(kind.pctText));
  const hasInvalidPercentLoanText = percentLoanLines.some((line) => !validPercent(line.pctText));
  const hasPercentLines = kindsDraft.length > 0 || percentLoanLines.length > 0;
  const isTotalExact =
    !invalidTarget && !hasInvalidPercentLoanText && hasPercentLines && totalTargetBps === 10_000;

  const invalidSplit = useMemo(
    () =>
      kindsDraft.find((kind) => splitDifference(kind) !== 0 ||
        kind.services.some((item) => !validPercent(item.pctText))),
    [kindsDraft],
  );

  const invalidLoanIds = new Set(loanLines.filter((line) => {
    if (line.mode === 'percent') return !validPercent(line.pctText) || parsePctToBps(line.pctText) < 1;
    const amount = parseLoanFixedAmount(line.amountText);
    return amount === null || amount < 0 || !Number.isSafeInteger(amount);
  }).map((line) => line.loanId));
  const invalidLoan = loanLines.find((line) => invalidLoanIds.has(line.loanId));
  const invalidFixed = fixedLines.find((line) =>
    !line.ruleId && !Number.isSafeInteger(parseLoanFixedAmount(line.amountText)),
  );

  const canSave = name.trim().length > 0 && isTotalExact && !invalidSplit && !invalidLoan && !invalidFixed;

  /** Held assets the plan leaves out (not a line, and not inside a wallet line). */
  const excludedAssets = useMemo(() => {
    const out: AssetView[] = [];
    for (const [assetId, walletIds] of walletsByAssetId) {
      if (lineKeys.has(allocTargetKey({ type: 'asset', id: assetId }))) continue;
      if (walletIds.every((id) => lineKeys.has(allocTargetKey({ type: 'wallet', id })))) continue;
      const asset = targetLookup.assetsById.get(assetId);
      if (asset) out.push(asset);
    }
    return out;
  }, [walletsByAssetId, lineKeys, targetLookup]);

  /** "Danh mục" tab: categories on in at least one wallet and not in the plan, plus one just created here. */
  const pickableCategories = useMemo(
    () =>
      allCategories.filter(
        (c) =>
          !lineKeys.has(allocTargetKey({ type: 'category', id: c.id })) &&
          (c.id === createdKindId || (walletsByCategoryId.get(c.id) ?? []).length > 0),
      ),
    [allCategories, lineKeys, createdKindId, walletsByCategoryId],
  );
  const pickableAssets = useMemo(
    () => assets.filter((a) => !lineKeys.has(allocTargetKey({ type: 'asset', id: a.id }))),
    [assets, lineKeys],
  );
  const pickableWallets = useMemo(
    () => wallets.filter((w) => !lineKeys.has(allocTargetKey({ type: 'wallet', id: w.id }))),
    [wallets, lineKeys],
  );
  const eligibleLoans = useMemo(
    () => loans.filter((l) => l.paidBy === 'owner' && !l.archivedAt && !l.state.paidOff),
    [loans],
  );
  const loanModeById = useMemo(
    () => new Map(loanLines.map((l) => [l.loanId, l.mode])),
    [loanLines],
  );
  /** Loans the percent list can add: not yet percent; a fixed one is offered as a move (spec §18.6). */
  const percentPickableLoans = useMemo(
    () => eligibleLoans.filter((l) => loanModeById.get(l.id) !== 'percent'),
    [eligibleLoans, loanModeById],
  );
  /** Loans the fixed-line sheet can add: not yet fixed; a percent one is offered as a move. */
  const fixedPickableLoans = useMemo(
    () => eligibleLoans.filter((l) => loanModeById.get(l.id) !== 'fixed'),
    [eligibleLoans, loanModeById],
  );

  const pickedNotOnAnywhere =
    pickedCategoryId !== null &&
    pickedCategoryId === createdKindId &&
    (walletsByCategoryId.get(pickedCategoryId) ?? []).length === 0;
  const pickedAsset = pickedAssetId ? targetLookup.assetsById.get(pickedAssetId) : undefined;
  const pickedWallet = pickedWalletId ? walletById.get(pickedWalletId) : undefined;
  const pickedId =
    addTab === 'category'
      ? pickedCategoryId
      : addTab === 'asset'
        ? pickedAssetId
        : addTab === 'wallet'
          ? pickedWalletId
          : null;
  const pickedKey =
    pickedId && addTab !== 'loan' ? allocTargetKey({ type: addTab, id: pickedId }) : null;

  useEffect(() => {
    if (!focusKindId) return;
    const el = pctInputRefs.current.get(focusKindId);
    if (el) {
      el.focus();
      setFocusKindId(null);
    }
  }, [focusKindId, kindsDraft]);

  useEffect(() => {
    if (!focusLoanId) return;
    const el = loanInputRefs.current.get(focusLoanId);
    if (el) {
      el.focus();
      setFocusLoanId(null);
    }
  }, [focusLoanId, loanLines]);

  const draft = { name, leanPreset, roundStep, priorityCapPct, trigger, fixedLines, kindsDraft, loanLines };
  const draftSnapshot = JSON.stringify(draft);
  const latestDraftSnapshot = useRef(draftSnapshot);
  useLayoutEffect(() => {
    latestDraftSnapshot.current = draftSnapshot;
  }, [draftSnapshot]);

  const dirty = baseline.current !== null && draftSnapshot !== JSON.stringify(baseline.current);
  const discardPrompt = t('alloc.discardPrompt');

  const [pendingSelectPlan, setPendingSelectPlan] = useState<{ plan?: AllocPlanView } | null>(null);
  const [deletePlanConfirmOpen, setDeletePlanConfirmOpen] = useState(false);

  const blocker = useBlocker(({ currentLocation, nextLocation }) =>
    dirty && currentLocation.pathname !== nextLocation.pathname,
  );
  const discardModalOpen = blocker.state === 'blocked' || pendingSelectPlan !== null;

  useEffect(() => {
    if (!dirty) return;
    const beforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', beforeUnload);
    return () => window.removeEventListener('beforeunload', beforeUnload);
  }, [dirty]);

  const applySelectPlan = (plan?: AllocPlanView) => {
    if (!plan) {
      startNewPlanDraft();
      return;
    }
    setSelectedId(plan.id);
    hydratedKeyRef.current = plan.id;
    loadPlanIntoDraft(plan);
  };

  const handleSelectPlan = (plan?: AllocPlanView) => {
    if ((plan?.id ?? 'new') === selectedId || savePlan.isPending) return;
    if (dirty) {
      setPendingSelectPlan({ plan });
      return;
    }
    applySelectPlan(plan);
  };

  const handleCancelDiscard = () => {
    if (blocker.state === 'blocked') blocker.reset();
    setPendingSelectPlan(null);
  };

  const handleConfirmDiscard = () => {
    if (blocker.state === 'blocked') {
      blocker.proceed();
      return;
    }
    if (pendingSelectPlan !== null) {
      const { plan } = pendingSelectPlan;
      setPendingSelectPlan(null);
      applySelectPlan(plan);
    }
  };

  const handleKindPctChange = (key: string, value: string) => {
    setKindsDraft((prev) => prev.map((k) => (k.key === key ? { ...k, pctText: value } : k)));
  };

  const handleRemoveKind = (key: string) => {
    setKindsDraft((prev) => prev.filter((k) => k.key !== key));
  };

  const handleLoanAmountChange = (loanId: string, value: string) => {
    setLoanLines((prev) =>
      prev.map((l) => (l.loanId === loanId ? { ...l, amountText: value } : l)),
    );
  };

  const handleLoanPctChange = (loanId: string, value: string) => {
    setLoanLines((prev) =>
      prev.map((l) => (l.loanId === loanId ? { ...l, pctText: value } : l)),
    );
  };

  const handleRemoveLoan = (loanId: string) => {
    setLoanLines((prev) => prev.filter((l) => l.loanId !== loanId));
  };

  const bindLoanInputRef = (loanId: string) => (el: HTMLInputElement | null) => {
    if (el) loanInputRefs.current.set(loanId, el);
    else loanInputRefs.current.delete(loanId);
    if (el && loanId === focusLoanId) newKindPctRef.current = el;
  };

  const openNewKindCategory = () => {
    setNewKindFormOpen(true);
  };

  const openAddKindSheet = () => {
    newKindPctRef.current = null;
    setPickedCategoryId(null);
    setPickedAssetId(null);
    setPickedWalletId(null);
    setPickedLoanId(null);
    setAddKindSheetOpen(true);
  };

  /** Adds the picked category, asset or wallet with an empty, focused percentage (spec §11c). */
  const handleAddPickedKind = () => {
    const key = pickedKey;
    if (!key || lineKeys.has(key)) return;
    setKindsDraft((prev) => [...prev, { key, pctText: '', services: [] }]);
    setAddKindSheetOpen(false);
    setPickedCategoryId(null);
    setPickedAssetId(null);
    setPickedWalletId(null);
    setFocusKindId(key);
  };

  /**
   * Puts a loan in the given section with an empty, focused amount or percentage. A loan sits in one
   * section only (spec §17.1), so a loan already in the other section moves (spec §18.6).
   */
  const placeLoan = (loanId: string, mode: AllocPlanLoanMode) => {
    setLoanLines((prev) =>
      prev.some((l) => l.loanId === loanId)
        ? prev.map((l) =>
            l.loanId === loanId ? { loanId, mode, amountText: '', pctText: '' } : l,
          )
        : [...prev, { loanId, mode, amountText: '', pctText: '' }],
    );
    setFocusLoanId(loanId);
  };

  /** The add sheet's loan tab adds as a percent line, with no mode toggle (spec §18.6). */
  const handleAddPickedLoan = () => {
    if (!pickedLoanId || loanModeById.get(pickedLoanId) === 'percent') return;
    placeLoan(pickedLoanId, 'percent');
    setAddKindSheetOpen(false);
    setPickedLoanId(null);
  };

  const openServiceSheet = (kind: KindDraft) => {
    setServiceKindId(kind.key);
    if (kind.services.length > 0) {
      setServiceDraft(kind.services.map((s) => ({ ...s })));
    } else {
      const linked = walletsForKey(kind.key);
      if (linked.length === 1) {
        setServiceDraft([{ walletId: linked[0]!, pctText: '100' }]);
      } else if (linked.length > 1) {
        const each = Math.floor(100 / linked.length);
        const rem = 100 - each * linked.length;
        setServiceDraft(
          linked.map((wid, idx) => ({
            walletId: wid,
            pctText: String(each + (idx === 0 ? rem : 0)),
          })),
        );
      } else {
        setServiceDraft([]);
      }
    }
  };

  const totalServiceBps = useMemo(
    () => serviceDraft.reduce((sum, s) => sum + parsePctToBps(s.pctText), 0),
    [serviceDraft],
  );
  const serviceTotalExact = serviceDraft.length === 0 || (totalServiceBps === 10_000 && serviceDraft.every((item) => validPercent(item.pctText)));

  const commitServiceDraft = () => {
    if (!serviceKindId || !serviceTotalExact) return;
    setKindsDraft((prev) =>
      prev.map((k) =>
        k.key === serviceKindId
          ? { ...k, services: serviceDraft.map((s) => ({ ...s })) }
          : k,
      ),
    );
    setServiceKindId(null);
  };

  const handleAddFixedLine = () => {
    if (!newFixedWalletId) return;
    const ruleId = newFixedRuleId || null;
    const parsedAmount = evaluateAmountExpression(newFixedAmountText.trim(), 'VND');
    if (!ruleId && parsedAmount === null) return;

    setFixedLines((prev) => [
      ...prev,
      {
        key: `fix-${Date.now()}-${prev.length}`,
        kindId: null,
        walletId: newFixedWalletId,
        ruleId,
        amountText: parsedAmount === null || ruleId ? '' : formatVndGroupedInput(String(parsedAmount)),
      },
    ]);
    setNewFixedWalletId('');
    setNewFixedAmountText('');
    setNewFixedRuleId('');
  };

  const handleWalletPick = (walletId: string) => {
    if (walletPickTarget === 'trigger') {
      const picked = walletById.get(walletId);
      setTrigger((prev) => {
        const cat = prev.categoryId ? allCategories.find((c) => c.id === prev.categoryId) : undefined;
        const keepCategory =
          !cat || !picked || isCategoryVisibleIn(cat, allCategories, { id: picked.id, kind: picked.kind });
        return {
          ruleId: null,
          walletId,
          categoryId: keepCategory ? prev.categoryId : null,
          dayOfMonth: prev.dayOfMonth,
        };
      });
    } else if (walletPickTarget === 'fixed') {
      setNewFixedWalletId(walletId);
    } else if (walletPickTarget === 'addLine') {
      setPickedWalletId(walletId);
    } else if (walletPickTarget === 'service') {
      const rem = Math.max(0, Math.round((10_000 - totalServiceBps) / 100));
      setServiceDraft((prev) =>
        prev.some((s) => s.walletId === walletId)
          ? prev
          : [...prev, { walletId, pctText: String(rem) }],
      );
    }
    setWalletPickTarget(null);
  };

  const walletPickList = useMemo(() => {
    if (walletPickTarget === 'service') {
      return wallets.filter((w) => !serviceDraft.some((s) => s.walletId === w.id));
    }
    if (walletPickTarget === 'addLine') return pickableWallets;
    return wallets;
  }, [walletPickTarget, wallets, serviceDraft, pickableWallets]);

  const walletPickSelectedId =
    walletPickTarget === 'trigger'
      ? trigger.walletId
      : walletPickTarget === 'fixed'
        ? newFixedWalletId || null
        : walletPickTarget === 'addLine'
          ? pickedWalletId
          : null;

  const triggerWallet = trigger.walletId ? walletById.get(trigger.walletId) : undefined;
  const triggerCategory = trigger.categoryId
    ? allCategories.find((c) => c.id === trigger.categoryId)
    : undefined;
  const newFixedWallet = newFixedWalletId ? walletById.get(newFixedWalletId) : undefined;

  const handleSave = () => {
    if (!canSave || savePlan.isPending) return;
    const input: AllocPlanInput = {
      name: name.trim(),
      leanPreset,
      roundStep,
      priorityCapPct,
      trigger: {
        ruleId: trigger.ruleId,
        categoryId: trigger.categoryId,
        walletId: trigger.walletId,
        ...(trigger.dayOfMonth !== null || activePlan?.trigger.dayOfMonth
          ? { dayOfMonth: trigger.dayOfMonth }
          : {}),
      },
      fixed: fixedLines.map((f) => ({
        kindId: f.kindId,
        walletId: f.walletId,
        ruleId: f.ruleId,
        amount: parseLoanFixedAmount(f.amountText),
      })),
      kinds: kindsDraft.flatMap((k) => {
        const target = parseAllocTargetKey(k.key);
        if (!target) return [];
        return [
          {
            targetType: target.type,
            targetId: target.id,
            targetBps: parsePctToBps(k.pctText),
            services: k.services.map((s) => ({
              walletId: s.walletId,
              bps: parsePctToBps(s.pctText),
            })),
          },
        ];
      }),
      loans: loanLines
        .filter((l) => !loansLoaded || isPlanLoanEligible(loanById.get(l.loanId)))
        .map((l) =>
          l.mode === 'fixed'
            ? {
                loanId: l.loanId,
                mode: 'fixed' as const,
                amount: parseLoanFixedAmount(l.amountText) ?? 0,
                bps: null,
              }
            : {
                loanId: l.loanId,
                mode: 'percent' as const,
                amount: null,
                bps: parsePctToBps(l.pctText),
              },
        ),
    };

    savePlan.mutate(
      { id: activePlan?.id, input },
      {
        onSuccess: (res) => {
          setSelectedId(res.plan.id);
          hydratedKeyRef.current = res.plan.id;
          const editedDuringSave = latestDraftSnapshot.current !== draftSnapshot;
          if (editedDuringSave) {
            // Keep local row keys and input formatting when comparing subsequent edits.
            baseline.current = draft;
          } else {
            loadPlanIntoDraft(res.plan);
          }
          showUndo({
            message: t(editedDuringSave ? 'alloc.savedWithNewEdits' : 'personalEntry.saved'),
            actionLabel: t('common.close'),
            onAction: () => {},
          });
        },
      },
    );
  };

  const getDeletePlanQuestion = () => {
    if (!activePlan) return '';
    // The plans query uses the same sort order and creation-time tie-break as deletion.
    const successor = plans.find((plan) => plan.id !== activePlan.id && (activePlan.isCurrent || plan.isCurrent));
    return successor
      ? t(activePlan.isCurrent ? 'alloc.deleteSuccessor' : 'alloc.deleteInactive', { name: activePlan.name, next: successor.name })
      : t('alloc.deleteLast', { name: activePlan.name });
  };

  const handleDeleteCurrentPlan = () => {
    if (!activePlan) return;
    setDeletePlanConfirmOpen(true);
  };

  const executeDeleteCurrentPlan = () => {
    if (!activePlan) return;
    setDeletePlanConfirmOpen(false);
    deletePlan.mutate(activePlan.id, {
      onSuccess: () => {
        setMetaSheetOpen(false);
        hydratedKeyRef.current = null;
        setSelectedId(null);
      },
    });
  };

  const activationNeedsSave = dirty || (metaSheetOpen && metaNameDraft.trim() !== name);
  const handleSetCurrent = () => {
    if (!activePlan || activePlan.isCurrent || activationNeedsSave || savePlan.isPending) return;
    setCurrentPlan.mutate(activePlan.id, {
      onSuccess: () => {
        setMetaSheetOpen(false);
      },
    });
  };

  // Display rows & total for "Số cố định mong muốn"
  const fixedDisplayItems = useMemo<FixedLineDisplayItem[]>(
    () =>
      fixedLines.map((f) => {
        const wallet = walletById.get(f.walletId);
        const amt =
          f.ruleId && ruleById.get(f.ruleId)
            ? ruleById.get(f.ruleId)!.draft.amount
            : (parseLoanFixedAmount(f.amountText) ?? 0);
        return {
          key: f.key,
          walletName: wallet?.name ?? f.walletId,
          walletIcon: wallet?.icon ?? null,
          amount: amt,
        };
      }),
    [fixedLines, walletById, ruleById],
  );

  const fixedSectionTotal = useMemo(() => {
    const loansSum = fixedLoanLines.reduce(
      (sum, l) => sum + (parseLoanFixedAmount(l.amountText) ?? 0),
      0,
    );
    const walletsSum = fixedDisplayItems.reduce((sum, item) => sum + item.amount, 0);
    return loansSum + walletsSum;
  }, [fixedLoanLines, fixedDisplayItems]);

  const leanSummary = useMemo(() => {
    const normalDesc = t('alloc.leanNormalDesc');
    if (leanPreset === 'normal') return normalDesc;
    const sepIdx = normalDesc.indexOf('·');
    const explanation = sepIdx >= 0 ? normalDesc.slice(sepIdx + 1).trim() : normalDesc;
    return `${leanPresetLabel(leanPreset, t)} · ${explanation}`;
  }, [leanPreset, t]);

  const triggerSummary = useMemo(() => {
    if (trigger.dayOfMonth !== null) {
      return t('alloc.triggerDayDesc', { day: String(trigger.dayOfMonth) });
    }
    if (trigger.categoryId && trigger.walletId) {
      const cat = categoryById.get(trigger.categoryId)?.name ?? trigger.categoryId;
      const wal = walletById.get(trigger.walletId)?.name ?? trigger.walletId;
      return t('alloc.triggerDesc', { category: cat, wallet: wal });
    }
    if (trigger.ruleId) {
      const r = ruleById.get(trigger.ruleId);
      return r?.draft.note || t('recurring.typeIncome');
    }
    return '—';
  }, [trigger, categoryById, walletById, ruleById, t]);

  const walletLabels = (kind: KindDraft): string[] => {
    if (kind.services.length) return kind.services.map((service) => {
      const wallet = walletById.get(service.walletId)?.name ?? service.walletId;
      return kind.services.length > 1 ? `${wallet} ${service.pctText || '0'}%` : wallet;
    });
    return walletsForKey(kind.key).map((id) => walletById.get(id)?.name ?? id);
  };

  const saveBlocker = (() => {
    if (invalidFixed) return {
      label: t('alloc.fixLoanAmount', { name: walletById.get(invalidFixed.walletId)?.name ?? invalidFixed.walletId }),
      fix: () => setFixedSheetOpen(true),
    };
    if (invalidTarget) return {
      label: t('alloc.fixTarget', { name: allocTargetName(invalidTarget.key, targetLookup) }),
      fix: () => pctInputRefs.current.get(invalidTarget.key)?.focus(),
    };
    if (invalidLoan) {
      const label = loanById.get(invalidLoan.loanId)?.name || t('alloc.loanSummary.unknownLoan');
      return {
        label: t(invalidLoan.mode === 'fixed' ? 'alloc.fixLoanAmount' : 'alloc.fixLoanPercent', { name: label }),
        fix: () => loanInputRefs.current.get(invalidLoan.loanId)?.focus(),
      };
    }
    if (invalidSplit) return {
      label: t('alloc.fixSplit', { name: allocTargetName(invalidSplit.key, targetLookup) }),
      fix: () => openServiceSheet(invalidSplit),
    };
    if (!isTotalExact) return {
      label: hasPercentLines ? t('alloc.fixTotal') : t('alloc.addKindToPlan'),
      fix: () =>
        kindsDraft.length
          ? pctInputRefs.current.get(kindsDraft[0]!.key)?.focus()
          : percentLoanLines.length
            ? loanInputRefs.current.get(percentLoanLines[0]!.loanId)?.focus()
            : openAddKindSheet(),
    };
    return null;
  })();

  if (plansQuery.isPending && plans.length === 0) {
    return (
      <Screen title={t('alloc.plansTitle')} back={backHref}>
        <SkeletonList rows={5} />
      </Screen>
    );
  }

  if (plansQuery.error && plans.length === 0) {
    return (
      <Screen title={t('alloc.plansTitle')} back={backHref}>
        <InlineError error={plansQuery.error} onRetry={plansQuery.refetch} />
      </Screen>
    );
  }

  return (
    <Screen
      title={name.trim() || t('alloc.plansTitle')}
      back={backHref}
      right={
        <button
          type="button"
          data-testid="alloc-plan-edit-meta"
          aria-label={t('alloc.planOptions')}
          title={t('alloc.planOptions')}
          onClick={() => {
            deletePlan.reset();
            setCurrentPlan.reset();
            setMetaNameDraft(name);
            setMetaSheetOpen(true);
          }}
          className="inline-flex items-center justify-center size-11 rounded-full text-muted-foreground hover:bg-muted bg-transparent border-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Icon name="ellipsis" size={18} />
        </button>
      }
      bottomBar={
        <div className="w-full">
          {saveBlocker && (
            <button type="button" onClick={saveBlocker.fix} className="min-h-11 w-full text-sm font-medium text-primary underline">
              {saveBlocker.label}
            </button>
          )}
          <Button
            type="button"
            variant="primary"
            block
            data-testid="alloc-plan-save"
            loading={savePlan.isPending}
            disabled={!canSave || savePlan.isPending}
            onClick={handleSave}
          >
            {t('alloc.savePlan')}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-4 w-full pb-4">
        {/* Distribution plan section label + Plan chips */}
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <h2 className="m-0 px-1 text-sm font-semibold text-muted-foreground">
              {t('alloc.plansSectionTitle')}
            </h2>
            {plans.length > 1 && (
              <div className="relative flex items-center gap-1 px-2 min-h-11 rounded-lg focus-within:ring-2 focus-within:ring-ring text-sm font-semibold text-primary">
                {t('alloc.allPlans', { count: plans.length })}
                <Icon name="chevronDown" size={16} />
                <NativeSelect
                  aria-label={t('alloc.allPlans', { count: plans.length })}
                  className="absolute inset-0 w-full opacity-0 [&_select]:cursor-pointer"
                  value={selectedId ?? ''}
                  onChange={(event) => handleSelectPlan(plans.find((plan) => plan.id === event.target.value))}
                >
                  {selectedId === 'new' && <NativeSelectOption value="new">{t('alloc.newPlan')}</NativeSelectOption>}
                  {plans.map((plan) => <NativeSelectOption key={plan.id} value={plan.id}>{plan.name}</NativeSelectOption>)}
                </NativeSelect>
              </div>
            )}
          </div>
          <div className="flex items-center gap-2">
            <div
              data-testid="alloc-plan-chips"
              className="flex min-w-0 items-center gap-2 overflow-x-auto py-1 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden"
            >
              {plans.map((p) => {
                const isSelected = selectedId === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    data-testid={`alloc-plan-chip-${p.id}`}
                    aria-pressed={isSelected}
                    onClick={() => handleSelectPlan(p)}
                    className={cn(
                      'shrink-0 min-h-11 rounded-full px-4 text-sm font-semibold whitespace-nowrap transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      isSelected
                          ? 'bg-primary text-primary-foreground border border-transparent'
                          : 'bg-card text-foreground border border-border hover:bg-muted',
                    )}
                  >
                    {p.name}{p.isCurrent && <span className="ml-2 text-xs">{t('alloc.inUse')}</span>}
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              data-testid="alloc-plan-add"
              aria-label={t('alloc.newPlan')}
              onClick={() => handleSelectPlan()}
              className={cn(
                'shrink-0 size-11 rounded-full grid place-items-center border transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                selectedId === 'new'
                  ? 'bg-secondary text-secondary-foreground border-primary'
                  : 'bg-card text-foreground border-border hover:bg-muted',
              )}
            >
              <Icon name="plus" size={18} />
            </button>
          </div>
        </div>

        {/* Target fixed amounts section (renders above percentages when there is any fixed line) */}
        {hasAnyFixed && (
          <div className="flex flex-col gap-2">
            <div className="flex items-baseline justify-between gap-2 px-1">
              <h2 className="m-0 text-sm font-semibold text-muted-foreground">
                {t('alloc.fixedSection')}
              </h2>
              <span
                data-testid="alloc-fixed-total"
                className="text-sm font-medium text-muted-foreground tabular-nums"
              >
                {t('alloc.fixedSectionTotal', {
                  amount: formatMoney(fixedSectionTotal, 'VND'),
                })}
              </span>
            </div>
            <div
              data-testid="alloc-fixed-section"
              className="rounded-xl bg-card divide-y divide-border overflow-hidden"
            >
              {fixedLoanLines.map((line) => {
                const loan = loanById.get(line.loanId);
                const projectedEnd = plannerLoanById.get(line.loanId)?.result?.endDate ?? null;
                return (
                  <AllocPlanLoanRow
                    key={line.loanId}
                    loanId={line.loanId}
                    invalid={invalidLoanIds.has(line.loanId)}
                    name={loan?.name ?? t('alloc.loanSummary.unknownLoan')}
                    mode="fixed"
                    value={line.amountText}
                    projectedEnd={projectedEnd}
                    minPrincipalPerYear={loan?.minPrincipalPerYear ?? 0}
                    onChange={(val) => handleLoanAmountChange(line.loanId, val)}
                    onRemove={() => handleRemoveLoan(line.loanId)}
                    inputRef={bindLoanInputRef(line.loanId)}
                  />
                );
              })}

              <FixedLinesRow
                items={fixedDisplayItems}
                addLabel={t('alloc.addFixedRow')}
                onClick={() => setFixedSheetOpen(true)}
              />
            </div>
          </div>
        )}

        {/* Target percentages header + running total */}
        <div className="flex flex-col gap-2">
          <div className="flex items-baseline justify-between gap-2 px-1">
            <h2 className="m-0 text-sm font-semibold text-muted-foreground">
              {t('alloc.targetPctSection')}
            </h2>
            <span
              id="alloc-target-total"
              data-testid="alloc-plan-total"
              className={cn(
                'text-sm tabular-nums',
                isTotalExact ? 'text-success font-semibold' : 'text-muted-foreground font-medium',
              )}
            >
              {invalidTarget || hasInvalidPercentLoanText ? t('alloc.invalidPct') : isTotalExact
                ? t('alloc.pctExact')
                : totalTargetBps < 10_000
                  ? t('alloc.pctRemaining', { pct: formatPctDiff(10_000 - totalTargetBps) })
                  : t('alloc.pctOver', { pct: formatPctDiff(totalTargetBps - 10_000) })}
            </span>
          </div>

          {/* Kinds grouped list */}
          <div className="rounded-xl bg-card divide-y divide-border overflow-hidden">
            {kindsDraft.map((item) => {
              const kindName = allocTargetName(item.key, targetLookup);
              const diff = splitDifference(item);
              return (
                <div
                  key={item.key}
                  data-testid={`alloc-plan-kind-${item.key}`}
                  className="flex items-center gap-3 px-4 py-2.5 min-h-14"
                >
                  <AllocTargetIcon targetKey={item.key} lookup={targetLookup} />
                  <button
                    type="button"
                    data-testid={`alloc-plan-kind-services-${item.key}`}
                    onClick={() => openServiceSheet(item)}
                    className="flex-1 min-w-0 text-left bg-transparent border-0 p-0 min-h-11 flex flex-col justify-center cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-lg"
                  >
                    <span className="font-semibold text-sm text-foreground truncate">
                      {kindName}
                    </span>
                    <span className="w-full text-xs text-muted-foreground flex items-center gap-1">
                      <WalletSummary labels={walletLabels(item)} />
                      <Icon name="chevronRight" size={14} className="shrink-0" />
                    </span>
                    {diff !== 0 && (
                      <span className="text-xs font-medium text-destructive">
                        {t(diff > 0 ? 'alloc.pctRemaining' : 'alloc.pctOver', { pct: formatPctDiff(diff) })}
                      </span>
                    )}
                    {!validPercent(item.pctText) && (
                      <span id={`pct-error-${item.key}`} className="text-xs text-destructive">{t('alloc.invalidPct')}</span>
                    )}
                  </button>
                  <div className="flex items-center gap-1 shrink-0">
                    <Input
                      ref={(el) => {
                        if (el) pctInputRefs.current.set(item.key, el);
                        else pctInputRefs.current.delete(item.key);
                        if (el && item.key === focusKindId) newKindPctRef.current = el;
                      }}
                      data-testid={`alloc-plan-kind-pct-${item.key}`}
                      type="text"
                      inputMode="decimal"
                      placeholder="0"
                      aria-label={t('alloc.targetPctLabel', { name: kindName })}
                      aria-invalid={!validPercent(item.pctText)}
                      aria-describedby={validPercent(item.pctText) ? 'alloc-target-total' : `pct-error-${item.key}`}
                      value={item.pctText}
                      onChange={(e) => handleKindPctChange(item.key, e.target.value)}
                      className="w-20 min-h-11 rounded-xl text-base font-semibold tabular-nums text-right px-3"
                    />
                    <span className="text-sm text-muted-foreground">%</span>
                  </div>
                </div>
              );
            })}

            {percentLoanLines.map((line) => {
              const loan = loanById.get(line.loanId);
              return (
                <AllocPlanLoanRow
                  key={line.loanId}
                  loanId={line.loanId}
                  invalid={invalidLoanIds.has(line.loanId)}
                  name={loan?.name ?? t('alloc.loanSummary.unknownLoan')}
                  mode="percent"
                  value={line.pctText}
                  projectedEnd={null}
                  minPrincipalPerYear={loan?.minPrincipalPerYear ?? 0}
                  onChange={(val) => handleLoanPctChange(line.loanId, val)}
                  onRemove={() => handleRemoveLoan(line.loanId)}
                  inputRef={bindLoanInputRef(line.loanId)}
                />
              );
            })}

            <button
              type="button"
              data-testid="alloc-plan-add-kind"
              onClick={openAddKindSheet}
              className="flex items-center gap-2 w-full min-h-11 px-4 py-3 text-sm font-semibold text-primary bg-transparent border-0 hover:bg-muted cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Icon name="plus" size={16} />
              <span>{t('alloc.addKindToPlan')}</span>
            </button>
          </div>

          {excludedAssets.length > 0 && (
            <p
              data-testid="alloc-plan-excluded-note"
              className="m-0 px-1 text-xs text-muted-foreground leading-relaxed"
            >
              {t('alloc.excludedKindNote', {
                names: excludedAssets.map((a) => a.name).join(', '),
              })}
            </p>
          )}
        </div>

        {!hasAnyFixed && (
          <div className="rounded-xl bg-card overflow-hidden">
            <FixedLinesRow
              items={fixedDisplayItems}
              addLabel={t('alloc.addFixedRow')}
              onClick={() => setFixedSheetOpen(true)}
            />
          </div>
        )}

        {/* Advanced section */}
        <div className="flex flex-col gap-2">
          <h2 className="m-0 px-1 text-sm font-semibold text-muted-foreground">
            {t('alloc.advancedSection')}
          </h2>
          <div className="rounded-xl bg-card divide-y divide-border overflow-hidden">
            <button
              type="button"
              data-testid="alloc-adv-lean"
              onClick={() => setLeanSheetOpen(true)}
              className="flex items-center justify-between gap-3 w-full min-h-12 px-4 py-3 text-left bg-transparent border-0 hover:bg-muted cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <div className="flex-1 min-w-0">
                <div className="font-semibold text-sm text-foreground">
                  {t('alloc.leanTitle')}
                </div>
                <div className="text-xs text-muted-foreground leading-snug">
                  {leanSummary}
                </div>
              </div>
              <Icon name="chevronRight" size={16} className="text-muted-foreground shrink-0" />
            </button>

            <button
              type="button"
              data-testid="alloc-adv-trigger"
              onClick={() => setTriggerSheetOpen(true)}
              className="flex items-center justify-between gap-3 w-full min-h-12 px-4 py-3 text-left bg-transparent border-0 hover:bg-muted cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <div className="flex-1 min-w-0">
                <div className="font-semibold text-sm text-foreground">
                  {t('alloc.triggerTitle')}
                </div>
                <div className="text-xs text-muted-foreground truncate">
                  {triggerSummary}
                </div>
              </div>
              <Icon name="chevronRight" size={16} className="text-muted-foreground shrink-0" />
            </button>

            <button
              type="button"
              data-testid="alloc-adv-rounding"
              onClick={() => setRoundingSheetOpen(true)}
              className="flex items-center justify-between gap-3 w-full min-h-12 px-4 py-3 text-left bg-transparent border-0 hover:bg-muted cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <div className="flex-1 min-w-0">
                <div className="font-semibold text-sm text-foreground">
                  {t('alloc.roundingTitle')}
                </div>
                <div className="text-xs text-muted-foreground tabular-nums">
                  {formatMoney(roundStep, 'VND')}
                </div>
              </div>
              <Icon name="chevronRight" size={16} className="text-muted-foreground shrink-0" />
            </button>
          </div>
        </div>

        {savePlan.error && <InlineError error={savePlan.error} />}
      </div>

      {/* Rename / Delete / Set Current Sheet */}
      <Sheet
        open={metaSheetOpen}
        onClose={() => setMetaSheetOpen(false)}
        title={t('alloc.planOptions')}
      >
        <div data-testid="alloc-meta-sheet" className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="alloc-plan-name-input">{t('alloc.planName')}</Label>
            <Input
              id="alloc-plan-name-input"
              data-testid="alloc-plan-name-input"
              maxLength={40}
              value={metaNameDraft}
              onChange={(e) => setMetaNameDraft(e.target.value)}
              className="text-base min-h-11 rounded-xl"
            />
          </div>
          <Button
            type="button"
            variant="primary"
            block
            disabled={metaNameDraft.trim().length === 0}
            onClick={() => {
              setName(metaNameDraft.trim());
              setMetaSheetOpen(false);
            }}
          >
            {t('recurring.done')}
          </Button>
          {activePlan && !activePlan.isCurrent && (
            <Button
              type="button"
              variant="secondary"
              block
              loading={setCurrentPlan.isPending}
              disabled={deletePlan.isPending || savePlan.isPending || activationNeedsSave}
              aria-describedby={activationNeedsSave ? 'alloc-activation-hint' : undefined}
              onClick={handleSetCurrent}
            >
              {t('alloc.makeCurrent')}
            </Button>
          )}
          {activePlan && !activePlan.isCurrent && activationNeedsSave && (
            <p id="alloc-activation-hint" className="m-0 text-sm text-muted-foreground">{t('alloc.saveBeforeActivate')}</p>
          )}
          {setCurrentPlan.error && (
            <div role="alert">
              <p className="text-sm font-semibold">{t('alloc.activateFailed')}</p>
              <InlineError error={setCurrentPlan.error} onRetry={handleSetCurrent} />
            </div>
          )}
          {activePlan && (
            <Button
              type="button"
              variant="danger"
              block
              data-testid="alloc-plan-delete"
              loading={deletePlan.isPending}
              disabled={setCurrentPlan.isPending}
              onClick={handleDeleteCurrentPlan}
            >
              {t('alloc.deletePlan')}
            </Button>
          )}
          {deletePlan.error && (
            <div role="alert">
              <p className="text-sm font-semibold">{t('alloc.deleteFailed')}</p>
              <InlineError error={deletePlan.error} onRetry={executeDeleteCurrentPlan} />
            </div>
          )}
        </div>
      </Sheet>

      {/* "Thêm vào kế hoạch": a category, an asset or a whole wallet (spec §11c, B4) */}
      <Sheet
        open={addKindSheetOpen}
        onClose={() => setAddKindSheetOpen(false)}
        title={t('alloc.addKindToPlan')}
        finalFocusRef={newKindPctRef}
      >
        <div data-testid="alloc-add-kind-sheet" className="flex flex-col gap-4">
          <Tabs value={addTab} onValueChange={(next) => setAddTab(next as AddTab)}>
            <TabsList
              data-testid="alloc-add-tabs"
              aria-label={t('alloc.addKindToPlan')}
              className="grid w-full grid-cols-4 h-auto group-data-horizontal/tabs:h-auto"
            >
              {ADD_TABS.map((tab) => (
                <TabsTrigger
                  key={tab}
                  value={tab}
                  data-testid={`alloc-add-tab-${tab}`}
                  className="min-h-11 text-sm font-semibold"
                >
                  {tab === 'category'
                    ? t('alloc.addTabCategory')
                    : tab === 'asset'
                      ? t('alloc.addTabAsset')
                      : tab === 'wallet'
                        ? t('alloc.addTabWallet')
                        : t('alloc.addTabLoan')}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>

          {addTab === 'category' && (
            <>
              <CategoryPicker
                type="expense"
                categories={pickableCategories}
                recentIds={[]}
                value={pickedCategoryId}
                onChange={setPickedCategoryId}
              />
              <Button
                type="button"
                variant="ghost"
                block
                data-testid="alloc-new-kind-category"
                onClick={openNewKindCategory}
              >
                <Icon name="plus" size={18} />
                {t('alloc.newKindCategory')}
              </Button>
              {pickedNotOnAnywhere && (
                <p
                  data-testid="alloc-new-kind-not-on"
                  className="m-0 text-xs text-muted-foreground leading-relaxed"
                >
                  {t('alloc.newKindNotOnHint')}
                </p>
              )}
            </>
          )}

          {addTab === 'asset' && (
            <div className="rounded-xl bg-background divide-y divide-border overflow-hidden">
              <PickerRow
                testId="alloc-add-asset-row"
                label={t('alloc.addTabAsset')}
                onClick={() => setAssetPickerOpen(true)}
              >
                {pickedAsset ? (
                  <>
                    <AssetIcon asset={pickedAsset} size="xs" />
                    <span className="text-sm font-semibold text-foreground truncate">
                      {pickedAsset.name}
                    </span>
                  </>
                ) : (
                  <span className="text-sm text-muted-foreground">
                    {t('personalEntry.pickAsset')}
                  </span>
                )}
              </PickerRow>
            </div>
          )}

          {addTab === 'wallet' && (
            <div className="rounded-xl bg-background divide-y divide-border overflow-hidden">
              <PickerRow
                testId="alloc-add-wallet-row"
                label={t('alloc.addTabWallet')}
                onClick={() => setWalletPickTarget('addLine')}
              >
                {pickedWallet ? (
                  <>
                    <WalletIcon icon={pickedWallet.icon} size="xs" />
                    <span className="text-sm font-semibold text-foreground truncate">
                      {pickedWallet.name}
                    </span>
                  </>
                ) : (
                  <span className="text-sm text-muted-foreground">
                    {t('personalEntry.pickWallet')}
                  </span>
                )}
              </PickerRow>
            </div>
          )}

          {addTab === 'loan' && (
            <div className="flex flex-col gap-3">
              {percentPickableLoans.length === 0 ? (
                <p className="m-0 text-sm text-muted-foreground px-1">
                  {eligibleLoans.length > 0 ? t('alloc.addLoanNoneLeft') : t('loans.emptyBody')}
                </p>
              ) : (
                <div className="rounded-xl bg-background divide-y divide-border overflow-hidden">
                  {percentPickableLoans.map((loan) => {
                    const selected = pickedLoanId === loan.id;
                    const isFixed = loanModeById.get(loan.id) === 'fixed';
                    return (
                      <button
                        key={loan.id}
                        type="button"
                        data-testid={`alloc-add-loan-${loan.id}`}
                        aria-pressed={selected}
                        onClick={() => setPickedLoanId(loan.id)}
                        className="flex items-center gap-3 w-full min-h-14 px-4 py-2.5 text-left bg-transparent border-0 hover:bg-muted cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <span className="size-9 rounded-full bg-secondary text-secondary-foreground grid place-items-center shrink-0">
                          <Icon name="house" size={18} />
                        </span>
                        <div className="flex-1 min-w-0">
                          <div className="font-semibold text-sm text-foreground truncate">
                            {loan.name}
                          </div>
                          <div className="text-xs text-muted-foreground truncate tabular-nums">
                            {isFixed
                              ? t('alloc.loanMoveToPercent')
                              : formatLoanMonthYear(loan.endDate)}
                          </div>
                        </div>
                        {selected && (
                          <Icon name="check" size={18} className="text-primary shrink-0" />
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

            </div>
          )}

          <Button
            type="button"
            variant="primary"
            block
            data-testid="alloc-add-kind-confirm"
            disabled={addTab === 'loan' ? !pickedLoanId : !pickedKey}
            onClick={addTab === 'loan' ? handleAddPickedLoan : handleAddPickedKind}
          >
            {t('alloc.addKindToPlan')}
          </Button>
        </div>
      </Sheet>

      {/* "Tài sản" tab: the shared asset picker, assets not in the plan */}
      <AssetPicker
        open={assetPickerOpen}
        onClose={() => setAssetPickerOpen(false)}
        assets={pickableAssets}
        value={pickedAssetId}
        onSelect={(asset) => setPickedAssetId(asset.id)}
      />

      {/* "+": the existing new-category form, no preset parent (spec §11c) */}
      {newKindFormOpen && (
        <CategoryFormSheet
          open={newKindFormOpen}
          onClose={() => setNewKindFormOpen(false)}
          type="expense"
          editing={null}
          parents={expenseParents}
          allCategories={allCategories}
          editingChildCount={0}
          defaultParentId={null}
          onCreated={(id) => {
            setCreatedKindId(id);
            setPickedCategoryId(id);
          }}
        />
      )}

      {/* Per-kind Service Split Sheet */}
      <Sheet
        open={serviceKindId !== null}
        onClose={() => setServiceKindId(null)}
        title={serviceKindId ? allocTargetName(serviceKindId, targetLookup) : ''}
      >
        <div data-testid="alloc-service-sheet" className="flex flex-col gap-4">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-sm font-semibold text-muted-foreground">
              {t('alloc.byWallet')}
            </span>
            <span
              data-testid="alloc-service-total"
              className={cn(
                'text-sm tabular-nums',
                serviceTotalExact
                  ? 'text-success font-semibold'
                  : 'text-muted-foreground font-medium',
              )}
            >
              {serviceDraft.length === 0
                ? '—'
                : serviceDraft.some((item) => !validPercent(item.pctText)) ? t('alloc.invalidPct')
                : totalServiceBps === 10_000
                  ? t('alloc.pctExact')
                  : totalServiceBps < 10_000
                    ? t('alloc.pctRemaining', { pct: formatPctDiff(10_000 - totalServiceBps) })
                    : t('alloc.pctOver', { pct: formatPctDiff(totalServiceBps - 10_000) })}
            </span>
          </div>

          <div className="rounded-xl bg-background divide-y divide-border overflow-hidden">
            {serviceDraft.map((s) => {
              const wName = walletById.get(s.walletId)?.name ?? s.walletId;
              return (
                <div
                  key={s.walletId}
                  className="flex items-center gap-2 px-3 py-2 min-h-14"
                >
                  <span className="flex-1 text-sm font-semibold text-foreground truncate">
                    {wName}
                  </span>
                  <Input
                    data-testid={`alloc-service-pct-${s.walletId}`}
                    type="text"
                    inputMode="decimal"
                    placeholder="0"
                    aria-label={t('alloc.walletPctLabel', { name: wName })}
                    aria-invalid={!validPercent(s.pctText)}
                    value={s.pctText}
                    onChange={(e) =>
                      setServiceDraft((prev) =>
                        prev.map((item) =>
                          item.walletId === s.walletId
                            ? { ...item, pctText: e.target.value }
                            : item,
                        ),
                      )
                    }
                    className="w-20 min-h-11 rounded-xl text-base font-semibold tabular-nums text-right px-3"
                  />
                  <span className="text-sm text-muted-foreground">%</span>
                  <button
                    type="button"
                    aria-label={`${t('transactions.delete')} ${wName}`}
                    onClick={() =>
                      setServiceDraft((prev) => prev.filter((item) => item.walletId !== s.walletId))
                    }
                    className="inline-flex items-center justify-center size-11 rounded-full text-muted-foreground hover:bg-muted bg-transparent border-0 cursor-pointer"
                  >
                    <Icon name="x" size={16} />
                  </button>
                </div>
              );
            })}
            {/* Add wallet to this kind's services */}
            {wallets.some((w) => !serviceDraft.some((s) => s.walletId === w.id)) && (
              <button
                type="button"
                data-testid="alloc-service-add-wallet"
                onClick={() => setWalletPickTarget('service')}
                className="flex items-center gap-2 w-full min-h-11 px-4 py-3 text-sm font-semibold text-primary bg-transparent border-0 hover:bg-muted cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Icon name="plus" size={16} />
                <span>{t('alloc.addServiceWallet')}</span>
              </button>
            )}
          </div>

          <div className="flex flex-col gap-2">
            <Button
              type="button"
              variant="primary"
              block
              data-testid="alloc-service-done"
              disabled={!serviceTotalExact}
              onClick={commitServiceDraft}
            >
              {t('recurring.done')}
            </Button>
            {serviceKindId && (
              <Button
                type="button"
                variant="ghost"
                block
                onClick={() => {
                  handleRemoveKind(serviceKindId);
                  setServiceKindId(null);
                }}
              >
                {t('transactions.delete')}
              </Button>
            )}
          </div>
        </div>
      </Sheet>

      {/* Fixed Lines Sheet */}
      <Sheet
        open={fixedSheetOpen}
        onClose={() => setFixedSheetOpen(false)}
        title={t('alloc.fixedLinesTitle')}
      >
        <div data-testid="alloc-fixed-sheet" className="flex flex-col gap-4">
          {fixedPickableLoans.length > 0 && (
            <div data-testid="alloc-fixed-loans" className="flex flex-col gap-2">
              <h3 className="m-0 px-1 text-sm font-semibold text-muted-foreground">
                {t('alloc.addTabLoan')}
              </h3>
              <div className="rounded-xl bg-background divide-y divide-border overflow-hidden">
                {fixedPickableLoans.map((loan) => {
                  const isPercent = loanModeById.get(loan.id) === 'percent';
                  return (
                    <button
                      key={loan.id}
                      type="button"
                      data-testid={`alloc-fixed-loan-${loan.id}`}
                      onClick={() => {
                        placeLoan(loan.id, 'fixed');
                        setFixedSheetOpen(false);
                      }}
                      className="flex items-center gap-3 w-full min-h-14 px-4 py-2.5 text-left bg-transparent border-0 hover:bg-muted cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <span className="size-9 rounded-full bg-secondary text-secondary-foreground grid place-items-center shrink-0">
                        <Icon name="house" size={18} />
                      </span>
                      <div className="flex-1 min-w-0">
                        <div className="font-semibold text-sm text-foreground truncate">
                          {loan.name}
                        </div>
                        <div className="text-xs text-muted-foreground truncate tabular-nums">
                          {isPercent
                            ? t('alloc.loanMoveToFixed')
                            : formatLoanMonthYear(loan.endDate)}
                        </div>
                      </div>
                      <Icon name="plus" size={16} className="text-primary shrink-0" />
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {fixedLines.length > 0 && (
            <div className="rounded-xl bg-background divide-y divide-border overflow-hidden">
              {fixedLines.map((f) => {
                const wName = walletById.get(f.walletId)?.name ?? f.walletId;
                const amt =
                  f.ruleId && ruleById.get(f.ruleId)
                    ? ruleById.get(f.ruleId)!.draft.amount
                    : (parseLoanFixedAmount(f.amountText) ?? 0);
                return (
                  <div key={f.key} className="flex items-center gap-3 px-4 py-2.5 min-h-12">
                    <div className="flex-1 min-w-0">
                      <div className="font-semibold text-sm text-foreground truncate">{wName}</div>
                      {f.ruleId ? (
                        <Link to={`/recurring/${encodeURIComponent(f.ruleId)}`}
                          className="inline-flex items-center min-h-11 gap-1 text-sm text-primary underline">
                          {formatMoney(amt, 'VND')} · {ruleById.get(f.ruleId)?.draft.note || t('alloc.amountRule')}
                        </Link>
                      ) : (
                        <div className="inline-flex items-center gap-2">
                          <Input type="text" inputMode="numeric" value={f.amountText}
                            aria-label={t('alloc.fixedAmountFor', { name: wName })}
                            aria-invalid={!Number.isSafeInteger(parseLoanFixedAmount(f.amountText))}
                            onChange={(event) => {
                              const amountText = formatVndGroupedInput(event.target.value);
                              setFixedLines((lines) => lines.map((line) => line.key === f.key ? { ...line, amountText } : line));
                            }}
                            className="min-h-11 w-36 text-right tabular-nums" />
                          <span aria-hidden="true">₫</span>
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      aria-label={`${t('transactions.delete')} ${wName}`}
                      onClick={() =>
                        setFixedLines((prev) => prev.filter((item) => item.key !== f.key))
                      }
                      className="inline-flex items-center justify-center size-11 rounded-full text-muted-foreground hover:bg-muted bg-transparent border-0 cursor-pointer"
                    >
                      <Icon name="x" size={16} />
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          <div className="flex flex-col gap-3">
            <div className="rounded-xl bg-background divide-y divide-border overflow-hidden">
              <PickerRow
                testId="alloc-fixed-wallet"
                label={t('personalEntry.toWallet')}
                onClick={() => setWalletPickTarget('fixed')}
              >
                {newFixedWallet ? (
                  <>
                    <WalletIcon icon={newFixedWallet.icon} size="xs" />
                    <span className="text-sm font-semibold text-foreground truncate">
                      {newFixedWallet.name}
                    </span>
                  </>
                ) : (
                  <span className="text-sm text-muted-foreground">{t('personalEntry.pickWallet')}</span>
                )}
              </PickerRow>
            </div>

            <AmountField
              label={t('personalEntry.amountBoxLabel')}
              value={newFixedAmountText}
              currency="VND"
              onChange={setNewFixedAmountText}
              testId="alloc-fixed-amount"
              inputTestId="alloc-fixed-amount-input"
            />

            <Button
              type="button"
              variant="secondary"
              block
              data-testid="alloc-fixed-add"
              disabled={
                !newFixedWalletId ||
                (!newFixedRuleId && evaluateAmountExpression(newFixedAmountText.trim(), 'VND') === null)
              }
              onClick={handleAddFixedLine}
            >
              {t('alloc.addFixedLine')}
            </Button>
          </div>

          <Button
            type="button"
            variant="primary"
            block
            data-testid="alloc-sheet-done"
            onClick={() => setFixedSheetOpen(false)}
          >
            {t('recurring.done')}
          </Button>
        </div>
      </Sheet>

      {/* Lean Preset Sheet */}
      <Sheet
        open={leanSheetOpen}
        onClose={() => setLeanSheetOpen(false)}
        title={t('alloc.leanTitle')}
      >
        <div data-testid="alloc-lean-sheet" className="flex flex-col gap-3">
          <p className="m-0 text-xs text-muted-foreground leading-relaxed">
            {t('alloc.leanNormalDesc')}
          </p>
          <div className="rounded-xl bg-background divide-y divide-border overflow-hidden">
            {LEAN_PRESETS.map((preset) => {
              const selected = leanPreset === preset;
              return (
                <button
                  key={preset}
                  type="button"
                  data-testid={`alloc-lean-option-${preset}`}
                  onClick={() => {
                    setLeanPreset(preset);
                    setLeanSheetOpen(false);
                  }}
                  className="flex items-center justify-between gap-3 w-full min-h-12 px-4 py-3 text-left text-sm font-semibold text-foreground bg-transparent border-0 hover:bg-muted cursor-pointer"
                >
                  <span>{leanPresetLabel(preset, t)}</span>
                  {selected && <Icon name="check" size={18} className="text-primary" />}
                </button>
              );
            })}
          </div>
        </div>
      </Sheet>

      {/* Trigger Sheet */}
      <Sheet
        open={triggerSheetOpen}
        onClose={() => setTriggerSheetOpen(false)}
        title={t('alloc.triggerTitle')}
      >
        <div data-testid="alloc-trigger-sheet" className="flex flex-col gap-4">
          <Tabs
            value={trigger.dayOfMonth !== null ? 'day' : 'income'}
            onValueChange={(next) => {
              if (next === 'day') {
                setTrigger((prev) => ({
                  ...prev,
                  ruleId: null,
                  categoryId: null,
                  dayOfMonth: prev.dayOfMonth ?? 1,
                }));
              } else {
                setTrigger((prev) => ({
                  ...prev,
                  dayOfMonth: null,
                }));
              }
            }}
          >
            <TabsList
              aria-label={t('alloc.triggerTitle')}
              className="grid w-full grid-cols-2 h-auto group-data-horizontal/tabs:h-auto"
            >
              <TabsTrigger
                value="income"
                data-testid="alloc-trigger-mode-income"
                className="min-h-11 text-sm font-semibold"
              >
                {t('alloc.triggerModeIncome')}
              </TabsTrigger>
              <TabsTrigger
                value="day"
                data-testid="alloc-trigger-mode-day"
                className="min-h-11 text-sm font-semibold"
              >
                {t('alloc.triggerModeDay')}
              </TabsTrigger>
            </TabsList>
          </Tabs>

          {trigger.dayOfMonth !== null && (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="alloc-trigger-day-select">{t('alloc.triggerDayLabel')}</Label>
              <NativeSelect
                id="alloc-trigger-day-select"
                data-testid="alloc-trigger-day-select"
                value={String(trigger.dayOfMonth)}
                onChange={(e) => {
                  const day = Number(e.target.value);
                  setTrigger((prev) => ({
                    ...prev,
                    ruleId: null,
                    categoryId: null,
                    dayOfMonth: Number.isInteger(day) && day >= 1 && day <= 28 ? day : 1,
                  }));
                }}
              >
                {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => (
                  <NativeSelectOption key={d} value={String(d)}>
                    {String(d)}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </div>
          )}

          <div className="rounded-xl bg-background divide-y divide-border overflow-hidden">
            <PickerRow
              testId="alloc-trigger-wallet"
              label={t('alloc.triggerWallet')}
              onClick={() => setWalletPickTarget('trigger')}
            >
              {triggerWallet ? (
                <>
                  <WalletIcon icon={triggerWallet.icon} size="xs" />
                  <span className="text-sm font-semibold text-foreground truncate">
                    {triggerWallet.name}
                  </span>
                </>
              ) : (
                <span className="text-sm text-muted-foreground">
                  {t('personalEntry.pickWallet')}
                </span>
              )}
            </PickerRow>
            {trigger.dayOfMonth === null && (
              <PickerRow
                testId="alloc-trigger-category"
                label={t('personalEntry.categoryLine')}
                disabled={!triggerWallet}
                onClick={() => setTriggerCategorySheetOpen(true)}
              >
                {!triggerWallet ? (
                  <span
                    data-testid="alloc-trigger-category-hint"
                    className="text-sm text-muted-foreground"
                  >
                    {t('alloc.pickWalletFirst')}
                  </span>
                ) : triggerCategory ? (
                  <>
                    <Icon
                      name={categoryIconName(triggerCategory.icon, 'income')}
                      size={16}
                      className="text-muted-foreground shrink-0"
                    />
                    <span className="text-sm font-semibold text-foreground truncate">
                      {triggerCategory.name}
                    </span>
                  </>
                ) : (
                  <span className="text-sm text-muted-foreground">{t('inbox.pickCategory')}</span>
                )}
              </PickerRow>
            )}
          </div>

          <Button
            type="button"
            variant="primary"
            block
            data-testid="alloc-sheet-done"
            onClick={() => setTriggerSheetOpen(false)}
          >
            {t('recurring.done')}
          </Button>
        </div>
      </Sheet>

      {/* Trigger category picker (same CategoryPicker as the inbox / entry screens) */}
      <Sheet
        open={triggerCategorySheetOpen}
        onClose={() => setTriggerCategorySheetOpen(false)}
        title={t('personalEntry.pickCategory')}
      >
        <CategoryPicker
          type="income"
          categories={allCategories}
          recentIds={recentCategoryIds}
          wallet={triggerWallet ? { id: triggerWallet.id, kind: triggerWallet.kind } : undefined}
          value={trigger.categoryId}
          onChange={(cid) => {
            setTrigger((prev) => ({ ...prev, ruleId: null, categoryId: cid }));
            setTriggerCategorySheetOpen(false);
          }}
        />
      </Sheet>

      {/* Shared wallet picker for the trigger, fixed-line and service-split sheets */}
      <WalletPickerSheet
        open={walletPickTarget !== null}
        onClose={() => setWalletPickTarget(null)}
        wallets={walletPickList}
        selectedId={walletPickSelectedId}
        onPick={handleWalletPick}
      />

      {/* Rounding Sheet */}
      <Sheet
        open={roundingSheetOpen}
        onClose={() => setRoundingSheetOpen(false)}
        title={t('alloc.roundingTitle')}
      >
        <div data-testid="alloc-rounding-sheet" className="flex flex-col gap-3">
          <div className="rounded-xl bg-background divide-y divide-border overflow-hidden">
            {ROUND_STEPS.map((step) => {
              const selected = roundStep === step;
              return (
                <button
                  key={step}
                  type="button"
                  data-testid={`alloc-round-option-${step}`}
                  onClick={() => {
                    setRoundStep(step);
                    setRoundingSheetOpen(false);
                  }}
                  className="flex items-center justify-between gap-3 w-full min-h-12 px-4 py-3 text-left text-sm font-semibold text-foreground tabular-nums bg-transparent border-0 hover:bg-muted cursor-pointer"
                >
                  <span>{formatMoney(step, 'VND')}</span>
                  {selected && <Icon name="check" size={18} className="text-primary" />}
                </button>
              );
            })}
          </div>
        </div>
      </Sheet>

      <Modal
        open={discardModalOpen}
        onClose={handleCancelDiscard}
        title={discardPrompt}
      >
        <div className="flex flex-col gap-4">
          <div className="mt-1 flex flex-col gap-2">
            <Button variant="danger" block data-testid="alloc-discard-confirm" onClick={handleConfirmDiscard}>
              {t('common.continue')}
            </Button>
            <Button variant="ghost" block onClick={handleCancelDiscard}>
              {t('common.cancel')}
            </Button>
          </div>
        </div>
      </Modal>

      <Modal
        open={deletePlanConfirmOpen}
        onClose={() => setDeletePlanConfirmOpen(false)}
        title={t('alloc.deletePlan')}
      >
        <div className="flex flex-col gap-4">
          <p className="m-0 text-sm text-muted-foreground">{getDeletePlanQuestion()}</p>
          <div className="mt-1 flex flex-col gap-2">
            <Button variant="danger" block data-testid="alloc-plan-delete-confirm" onClick={executeDeleteCurrentPlan}>
              {t('alloc.deletePlan')}
            </Button>
            <Button variant="ghost" block onClick={() => setDeletePlanConfirmOpen(false)}>
              {t('common.cancel')}
            </Button>
          </div>
        </div>
      </Modal>
    </Screen>
  );
}
