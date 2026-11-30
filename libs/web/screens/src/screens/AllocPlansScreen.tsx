import { useEffect, useMemo, useRef, useState, type JSX, type ReactNode } from 'react';
import {
  formatMoney,
  INVEST_CATEGORY_KEY,
  isCategoryVisibleIn,
  type AllocPlanInput,
  type AllocPlanView,
  type LeanPreset,
  walletsHoldingKind,
} from '@cc/core';
import { useT } from '@cc/web-i18n';
import {
  useAllocPlans,
  useDeleteAllocPlan,
  useSaveAllocPlan,
  useSetCurrentPlan,
} from '@cc/web-data-access/allocation';
import { useCategories, useWalletDetails } from '@cc/web-data-access/personalMoney';
import { useRecurringRules } from '@cc/web-data-access/recurring';
import { Button } from '@cc/web-ui/components/Button';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { Sheet } from '@cc/web-ui/components/Sheet';
import { SkeletonList } from '@cc/web-ui/components/Skeleton';
import { Icon } from '@cc/web-ui/components/icons';
import { Input } from '@cc/web-ui/components/ui/input';
import { Label } from '@cc/web-ui/components/ui/label';
import { cn } from '@cc/web-ui/lib/utils';
import { AmountField, evaluateAmountExpression } from '../components/AmountField';
import { CategoryPicker } from '../components/CategoryPicker';
import { categoryIconName } from '../components/categoryIcon';
import { Screen } from '../components/Screen';
import { WalletIcon } from '../components/WalletIcon';
import { WalletPickerSheet } from '../components/WalletPickerSheet';
import { CategoryFormSheet } from './CategoriesScreen';
import { showUndo } from '../components/UndoSnackbarHost';

interface ServiceDraft {
  walletId: string;
  pctText: string;
}

interface KindDraft {
  kindId: string;
  pctText: string;
  services: ServiceDraft[];
}

interface FixedDraft {
  key: string;
  kindId: string | null;
  walletId: string;
  ruleId: string | null;
  amount: number | null;
}

interface TriggerDraft {
  ruleId: string | null;
  categoryId: string | null;
  walletId: string | null;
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

function bpsToPctText(bps: number): string {
  const pct = bps / 100;
  return Number.isInteger(pct) ? String(pct) : String(pct);
}

function formatPctDiff(diffBps: number): string {
  const pct = Math.abs(diffBps) / 100;
  return Number.isInteger(pct) ? String(pct) : pct.toFixed(1).replace(/\.0$/, '');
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

type WalletPickTarget = 'trigger' | 'fixed' | 'service';

export function AllocPlansScreen(): JSX.Element {
  const t = useT();

  const plansQuery = useAllocPlans();
  const walletsQuery = useWalletDetails();
  // Plans are read first: that read seeds the Đầu tư categories (spec §11b, A19).
  const categoriesQuery = useCategories({ enabled: plansQuery.isSuccess });
  const rulesQuery = useRecurringRules();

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
  // Kinds are the Đầu tư sub-categories (spec §11b, A15).
  const investCategory = useMemo(
    () => allCategories.find((c) => c.systemKey === INVEST_CATEGORY_KEY && c.parentId === null) ?? null,
    [allCategories],
  );
  const allKinds = useMemo(() => {
    const invest = investCategory;
    if (!invest) return [];
    return allCategories
      .filter((c) => c.parentId === invest.id && !c.hidden)
      .sort((a, b) => a.sortOrder - b.sortOrder);
  }, [allCategories, investCategory]);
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

  const [selectedId, setSelectedId] = useState<string | 'new' | null>(null);
  const [name, setName] = useState('');
  const [leanPreset, setLeanPreset] = useState<LeanPreset>('normal');
  const [roundStep, setRoundStep] = useState<number>(10_000);
  const [priorityCapPct, setPriorityCapPct] = useState<number>(50);
  const [trigger, setTrigger] = useState<TriggerDraft>({
    ruleId: null,
    categoryId: null,
    walletId: null,
  });
  const [fixedLines, setFixedLines] = useState<FixedDraft[]>([]);
  const [kindsDraft, setKindsDraft] = useState<KindDraft[]>([]);

  // Sub-sheets
  const [metaSheetOpen, setMetaSheetOpen] = useState(false);
  const [metaNameDraft, setMetaNameDraft] = useState('');
  const [addKindSheetOpen, setAddKindSheetOpen] = useState(false);
  const [pickedKindId, setPickedKindId] = useState<string | null>(null);
  const [newKindFormOpen, setNewKindFormOpen] = useState(false);
  const [createdKindId, setCreatedKindId] = useState<string | null>(null);
  const [focusKindId, setFocusKindId] = useState<string | null>(null);
  const pctInputRefs = useRef(new Map<string, HTMLInputElement>());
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

  const loadPlanIntoDraft = (plan: AllocPlanView) => {
    setName(plan.name);
    setLeanPreset(plan.leanPreset);
    setRoundStep(plan.roundStep);
    setPriorityCapPct(plan.priorityCapPct);
    setTrigger({
      ruleId: plan.trigger.ruleId,
      categoryId: plan.trigger.categoryId,
      walletId: plan.trigger.walletId,
    });
    setFixedLines(
      plan.fixed
        .filter((f) => Boolean(f.walletId))
        .map((f, idx) => ({
          key: f.id || `fix-${idx}`,
          kindId: f.kindId,
          walletId: f.walletId!,
          ruleId: f.ruleId,
          amount: f.amount,
        })),
    );
    setKindsDraft(
      plan.kinds.map((k) => ({
        kindId: k.kindId,
        pctText: bpsToPctText(k.targetBps),
        services: k.services.map((s) => ({
          walletId: s.walletId,
          pctText: bpsToPctText(s.bps),
        })),
      })),
    );
    savePlan.reset();
  };

  const startNewPlanDraft = () => {
    setSelectedId('new');
    hydratedKeyRef.current = 'new';
    setName(t('alloc.newPlan'));
    setLeanPreset('normal');
    setRoundStep(10_000);
    setPriorityCapPct(50);
    setTrigger({ ruleId: null, categoryId: null, walletId: null });
    setFixedLines([]);
    setKindsDraft([]);
    savePlan.reset();
  };

  useEffect(() => {
    if (plansQuery.isPending) return;
    if (selectedId === 'new') return;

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

  const kindById = useMemo(() => new Map(allKinds.map((k) => [k.id, k])), [allKinds]);
  const walletById = useMemo(() => new Map(wallets.map((w) => [w.id, w])), [wallets]);
  const categoryById = useMemo(() => new Map(incomeCategories.map((c) => [c.id, c])), [incomeCategories]);
  const ruleById = useMemo(() => new Map(activeRules.map((r) => [r.id, r])), [activeRules]);

  // A kind's wallets are the wallets where its sub-category is turned on (spec §11b, A18).
  const walletsByKindId = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const k of allKinds) {
      const ids = walletsHoldingKind(k.id, k.walletOverrides, []).filter((id) => walletById.has(id));
      map.set(k.id, ids);
    }
    return map;
  }, [allKinds, walletById]);

  /** Kinds turned on in at least one wallet: the ones a plan can take. */
  const activeKinds = useMemo(
    () => allKinds.filter((k) => (walletsByKindId.get(k.id) ?? []).length > 0),
    [allKinds, walletsByKindId],
  );

  const totalKindBps = useMemo(
    () => kindsDraft.reduce((sum, k) => sum + parsePctToBps(k.pctText), 0),
    [kindsDraft],
  );

  const isTotalExact = kindsDraft.length > 0 && totalKindBps === 10_000;

  const servicesValid = useMemo(
    () =>
      kindsDraft.every((k) => {
        if (k.services.length === 0) return true;
        const sum = k.services.reduce((acc, s) => acc + parsePctToBps(s.pctText), 0);
        return sum === 10_000;
      }),
    [kindsDraft],
  );

  const canSave = name.trim().length > 0 && isTotalExact && servicesValid;

  const excludedKinds = useMemo(() => {
    const included = new Set(kindsDraft.map((k) => k.kindId));
    return activeKinds.filter((k) => !included.has(k.id));
  }, [activeKinds, kindsDraft]);

  /** Offered in the add sheet: kinds on in a wallet and not in the plan, plus one just created here. */
  const pickableKinds = useMemo(() => {
    if (!createdKindId || excludedKinds.some((k) => k.id === createdKindId)) return excludedKinds;
    if (kindsDraft.some((k) => k.kindId === createdKindId)) return excludedKinds;
    const created = allKinds.find((k) => k.id === createdKindId);
    return created ? [...excludedKinds, created] : excludedKinds;
  }, [excludedKinds, createdKindId, kindsDraft, allKinds]);

  const pickedNotOnAnywhere =
    pickedKindId !== null &&
    pickedKindId === createdKindId &&
    (walletsByKindId.get(pickedKindId) ?? []).length === 0;

  useEffect(() => {
    if (!focusKindId) return;
    const el = pctInputRefs.current.get(focusKindId);
    if (el) {
      el.focus();
      setFocusKindId(null);
    }
  }, [focusKindId, kindsDraft]);

  const handleSelectPlan = (plan: AllocPlanView) => {
    setSelectedId(plan.id);
    hydratedKeyRef.current = plan.id;
    loadPlanIntoDraft(plan);
  };

  const handleKindPctChange = (kindId: string, value: string) => {
    setKindsDraft((prev) =>
      prev.map((k) => (k.kindId === kindId ? { ...k, pctText: value } : k)),
    );
  };

  const handleRemoveKind = (kindId: string) => {
    setKindsDraft((prev) => prev.filter((k) => k.kindId !== kindId));
  };

  const openNewKindCategory = () => {
    setNewKindFormOpen(true);
  };

  const openAddKindSheet = () => {
    newKindPctRef.current = null;
    setPickedKindId(null);
    setAddKindSheetOpen(true);
  };

  /** Adds the picked kind with an empty, focused percentage (spec §11b, A18). */
  const handleAddPickedKind = () => {
    const kindId = pickedKindId;
    if (!kindId || kindsDraft.some((k) => k.kindId === kindId)) return;
    setKindsDraft((prev) => [...prev, { kindId, pctText: '', services: [] }]);
    setAddKindSheetOpen(false);
    setPickedKindId(null);
    setFocusKindId(kindId);
  };

  const openServiceSheet = (kind: KindDraft) => {
    setServiceKindId(kind.kindId);
    if (kind.services.length > 0) {
      setServiceDraft(kind.services.map((s) => ({ ...s })));
    } else {
      const linked = walletsByKindId.get(kind.kindId) ?? [];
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
  const serviceTotalExact = serviceDraft.length === 0 || totalServiceBps === 10_000;

  const commitServiceDraft = () => {
    if (!serviceKindId || !serviceTotalExact) return;
    setKindsDraft((prev) =>
      prev.map((k) =>
        k.kindId === serviceKindId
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
        amount: ruleId ? null : parsedAmount,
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
        };
      });
    } else if (walletPickTarget === 'fixed') {
      setNewFixedWalletId(walletId);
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
    return wallets;
  }, [walletPickTarget, wallets, serviceDraft]);

  const walletPickSelectedId =
    walletPickTarget === 'trigger'
      ? trigger.walletId
      : walletPickTarget === 'fixed'
        ? newFixedWalletId || null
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
      },
      fixed: fixedLines.map((f) => ({
        kindId: f.kindId,
        walletId: f.walletId,
        ruleId: f.ruleId,
        amount: f.amount,
      })),
      kinds: kindsDraft.map((k) => ({
        kindId: k.kindId,
        targetBps: parsePctToBps(k.pctText),
        services: k.services.map((s) => ({
          walletId: s.walletId,
          bps: parsePctToBps(s.pctText),
        })),
      })),
    };

    savePlan.mutate(
      { id: activePlan?.id, input },
      {
        onSuccess: (res) => {
          setSelectedId(res.plan.id);
          hydratedKeyRef.current = res.plan.id;
          loadPlanIntoDraft(res.plan);
          showUndo({
            message: t('personalEntry.saved'),
            actionLabel: t('common.close'),
            onAction: () => {},
          });
        },
      },
    );
  };

  const handleDeleteCurrentPlan = () => {
    if (!activePlan) return;
    deletePlan.mutate(activePlan.id, {
      onSuccess: () => {
        setMetaSheetOpen(false);
        hydratedKeyRef.current = null;
        setSelectedId(null);
      },
    });
  };

  const handleSetCurrent = () => {
    if (!activePlan || activePlan.isCurrent) return;
    setCurrentPlan.mutate(activePlan.id, {
      onSuccess: () => {
        setMetaSheetOpen(false);
      },
    });
  };

  // Summary strings for "Nâng cao" rows
  const fixedSummary = useMemo(() => {
    if (fixedLines.length === 0) return '—';
    return fixedLines
      .map((f) => {
        const wName = walletById.get(f.walletId)?.name ?? f.walletId;
        const amt =
          f.ruleId && ruleById.get(f.ruleId)
            ? ruleById.get(f.ruleId)!.draft.amount
            : (f.amount ?? 0);
        return `${wName} ${formatMoney(amt, 'VND')}`;
      })
      .join(' · ');
  }, [fixedLines, walletById, ruleById]);

  const leanSummary = useMemo(() => {
    const normalDesc = t('alloc.leanNormalDesc');
    if (leanPreset === 'normal') return normalDesc;
    const sepIdx = normalDesc.indexOf('·');
    const explanation = sepIdx >= 0 ? normalDesc.slice(sepIdx + 1).trim() : normalDesc;
    return `${leanPresetLabel(leanPreset, t)} · ${explanation}`;
  }, [leanPreset, t]);

  const triggerSummary = useMemo(() => {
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

  const kindServiceMeta = (kind: KindDraft): string => {
    if (kind.services.length > 1) {
      return kind.services
        .map((s) => `${walletById.get(s.walletId)?.name ?? s.walletId} ${s.pctText || '0'}%`)
        .join(' · ');
    }
    if (kind.services.length === 1) {
      const s = kind.services[0]!;
      return walletById.get(s.walletId)?.name ?? s.walletId;
    }
    const linked = walletsByKindId.get(kind.kindId) ?? [];
    if (linked.length > 0) {
      return linked.map((id) => walletById.get(id)?.name ?? id).join(', ');
    }
    return t('personalEntry.pickWallet');
  };

  if (plansQuery.isPending && plans.length === 0) {
    return (
      <Screen title={t('alloc.plansTitle')} back="/reports?view=alloc">
        <SkeletonList rows={5} />
      </Screen>
    );
  }

  if (plansQuery.error && plans.length === 0) {
    return (
      <Screen title={t('alloc.plansTitle')} back="/reports?view=alloc">
        <InlineError error={plansQuery.error} onRetry={plansQuery.refetch} />
      </Screen>
    );
  }

  return (
    <Screen
      title={name.trim() || t('alloc.plansTitle')}
      back="/reports?view=alloc"
      right={
        <button
          type="button"
          data-testid="alloc-plan-edit-meta"
          aria-label={t('alloc.renamePlan')}
          title={t('alloc.renamePlan')}
          onClick={() => {
            setMetaNameDraft(name);
            setMetaSheetOpen(true);
          }}
          className="inline-flex items-center justify-center size-11 rounded-full text-muted-foreground hover:bg-muted bg-transparent border-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Icon name="edit" size={18} />
        </button>
      }
      bottomBar={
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
      }
    >
      <div className="flex flex-col gap-4 w-full pb-4">
        {/* Plan chips */}
        <div
          data-testid="alloc-plan-chips"
          className="flex items-center gap-2 overflow-x-auto pb-1 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden"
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
                  p.isCurrent
                    ? 'bg-secondary text-secondary-foreground border border-transparent'
                    : isSelected
                      ? 'bg-primary text-primary-foreground border border-transparent'
                      : 'bg-card text-foreground border border-border hover:bg-muted',
                )}
              >
                {p.isCurrent ? `${p.name} ✓` : p.name}
              </button>
            );
          })}
          <button
            type="button"
            data-testid="alloc-plan-add"
            aria-label={t('alloc.newPlan')}
            onClick={startNewPlanDraft}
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

        {/* Target percentages header + running total */}
        <div className="flex flex-col gap-2">
          <div className="flex items-baseline justify-between gap-2 px-1">
            <h2 className="m-0 text-sm font-semibold text-muted-foreground">
              {t('alloc.targetPctSection')}
            </h2>
            <span
              data-testid="alloc-plan-total"
              className={cn(
                'text-sm tabular-nums',
                isTotalExact ? 'text-success font-semibold' : 'text-muted-foreground font-medium',
              )}
            >
              {isTotalExact
                ? t('alloc.pctExact')
                : totalKindBps < 10_000
                  ? t('alloc.pctRemaining', { pct: formatPctDiff(10_000 - totalKindBps) })
                  : t('alloc.pctOver', { pct: formatPctDiff(totalKindBps - 10_000) })}
            </span>
          </div>

          {/* Kinds grouped list */}
          <div className="rounded-xl bg-card divide-y divide-border overflow-hidden">
            {kindsDraft.map((item) => {
              const kind = kindById.get(item.kindId);
              const kindName = kind?.name ?? item.kindId;
              return (
                <div
                  key={item.kindId}
                  data-testid={`alloc-plan-kind-${item.kindId}`}
                  className="flex items-center gap-3 px-4 py-2.5 min-h-14"
                >
                  <button
                    type="button"
                    data-testid={`alloc-plan-kind-services-${item.kindId}`}
                    onClick={() => openServiceSheet(item)}
                    className="flex-1 min-w-0 text-left bg-transparent border-0 p-0 min-h-11 flex flex-col justify-center cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-lg"
                  >
                    <span className="font-semibold text-sm text-foreground truncate">
                      {kindName}
                    </span>
                    <span className="text-xs text-muted-foreground truncate flex items-center gap-1">
                      <span className="truncate">{kindServiceMeta(item)}</span>
                      <Icon name="chevronRight" size={14} className="shrink-0" />
                    </span>
                  </button>
                  <div className="flex items-center gap-1 shrink-0">
                    <Input
                      ref={(el) => {
                        if (el) pctInputRefs.current.set(item.kindId, el);
                        else pctInputRefs.current.delete(item.kindId);
                        if (el && item.kindId === focusKindId) newKindPctRef.current = el;
                      }}
                      data-testid={`alloc-plan-kind-pct-${item.kindId}`}
                      type="text"
                      inputMode="decimal"
                      aria-label={kindName}
                      value={item.pctText}
                      onChange={(e) => handleKindPctChange(item.kindId, e.target.value)}
                      className="w-20 min-h-11 rounded-xl text-base font-semibold tabular-nums text-right px-3"
                    />
                    <span className="text-sm text-muted-foreground">%</span>
                  </div>
                </div>
              );
            })}

            <button
              type="button"
              data-testid="alloc-plan-add-kind"
              onClick={openAddKindSheet}
              className="flex items-center gap-2 w-full min-h-11 px-4 py-3 text-sm font-semibold text-primary bg-transparent border-0 hover:bg-muted cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Icon name="plus" size={16} />
              <span>{t('alloc.addKind')}</span>
            </button>
          </div>

          {excludedKinds.length > 0 && (
            <p
              data-testid="alloc-plan-excluded-note"
              className="m-0 px-1 text-xs text-muted-foreground leading-relaxed"
            >
              {t('alloc.excludedKindNote', {
                names: excludedKinds.map((k) => k.name).join(', '),
              })}
            </p>
          )}
        </div>

        {/* Advanced section */}
        <div className="flex flex-col gap-2">
          <h2 className="m-0 px-1 text-sm font-semibold text-muted-foreground">
            {t('alloc.advancedSection')}
          </h2>
          <div className="rounded-xl bg-card divide-y divide-border overflow-hidden">
            <button
              type="button"
              data-testid="alloc-adv-fixed"
              onClick={() => setFixedSheetOpen(true)}
              className="flex items-center justify-between gap-3 w-full min-h-12 px-4 py-3 text-left bg-transparent border-0 hover:bg-muted cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <div className="flex-1 min-w-0">
                <div className="font-semibold text-sm text-foreground">
                  {t('alloc.fixedLinesTitle')}
                </div>
                <div className="text-xs text-muted-foreground truncate tabular-nums">
                  {fixedSummary}
                </div>
              </div>
              <Icon name="chevronRight" size={16} className="text-muted-foreground shrink-0" />
            </button>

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
        title={t('alloc.renamePlan')}
      >
        <div data-testid="alloc-meta-sheet" className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="alloc-plan-name-input">{t('alloc.plansTitle')}</Label>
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
              onClick={handleSetCurrent}
            >
              {`${activePlan.name} ✓`}
            </Button>
          )}
          {activePlan && (
            <Button
              type="button"
              variant="danger"
              block
              data-testid="alloc-plan-delete"
              loading={deletePlan.isPending}
              onClick={handleDeleteCurrentPlan}
            >
              {t('alloc.deletePlan')}
            </Button>
          )}
        </div>
      </Sheet>

      {/* Add Kind Sheet */}
      <Sheet
        open={addKindSheetOpen}
        onClose={() => setAddKindSheetOpen(false)}
        title={t('alloc.addKind')}
        finalFocusRef={newKindPctRef}
      >
        <div data-testid="alloc-add-kind-sheet" className="flex flex-col gap-4">
          <CategoryPicker
            type="expense"
            categories={pickableKinds}
            recentIds={[]}
            value={pickedKindId}
            onChange={setPickedKindId}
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
          <Button
            type="button"
            variant="primary"
            block
            data-testid="alloc-add-kind-confirm"
            disabled={!pickedKindId}
            onClick={handleAddPickedKind}
          >
            {t('alloc.addKindToPlan')}
          </Button>
        </div>
      </Sheet>

      {/* "+": the existing new-category form, parent Đầu tư (spec §11b, A18) */}
      {newKindFormOpen && (
        <CategoryFormSheet
          open={newKindFormOpen}
          onClose={() => setNewKindFormOpen(false)}
          type="expense"
          editing={null}
          parents={expenseParents}
          allCategories={allCategories}
          editingChildCount={0}
          defaultParentId={investCategory?.id ?? null}
          onCreated={(id) => {
            setCreatedKindId(id);
            setPickedKindId(id);
          }}
        />
      )}

      {/* Per-kind Service Split Sheet */}
      <Sheet
        open={serviceKindId !== null}
        onClose={() => setServiceKindId(null)}
        title={serviceKindId ? (kindById.get(serviceKindId)?.name ?? '') : ''}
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
                    aria-label={wName}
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
                    aria-label={t('transactions.delete')}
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
          {fixedLines.length > 0 && (
            <div className="rounded-xl bg-background divide-y divide-border overflow-hidden">
              {fixedLines.map((f) => {
                const wName = walletById.get(f.walletId)?.name ?? f.walletId;
                const amt =
                  f.ruleId && ruleById.get(f.ruleId)
                    ? ruleById.get(f.ruleId)!.draft.amount
                    : (f.amount ?? 0);
                return (
                  <div key={f.key} className="flex items-center gap-3 px-4 py-2.5 min-h-12">
                    <div className="flex-1 min-w-0">
                      <div className="font-semibold text-sm text-foreground truncate">{wName}</div>
                      <div className="text-xs text-muted-foreground tabular-nums">
                        {formatMoney(amt, 'VND')}
                      </div>
                    </div>
                    <button
                      type="button"
                      aria-label={t('transactions.delete')}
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
                <span className="text-sm text-muted-foreground">{t('personalEntry.pickWallet')}</span>
              )}
            </PickerRow>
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
    </Screen>
  );
}
