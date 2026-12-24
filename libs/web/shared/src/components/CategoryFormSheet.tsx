import { useMemo, useState, type JSX } from 'react';
import { isCategoryVisibleIn, type CategoryView } from '@cc/core';
import { useT } from '@cc/web-i18n';
import {
  useCreateCategory,
  useUpdateCategory,
  useWalletDetails,
  type UpdateCategoryInput,
} from '@cc/web-data-access/personalMoney';
import { Button } from '@cc/web-ui/components/Button';
import { Icon, type IconName } from '@cc/web-ui/components/icons';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { Pill } from '@cc/web-ui/components/Pill';
import { Sheet } from '@cc/web-ui/components/Sheet';
import { Input } from '@cc/web-ui/components/ui/input';
import { Label } from '@cc/web-ui/components/ui/label';
import { cn } from '@cc/web-ui/lib/utils';
import { categoryIconName, filterCategoryIcons } from '../lib/categoryIcon';
import { ItemWalletsRow } from './ItemWalletsRow';

export interface CategoryFormSheetProps {
  open: boolean;
  onClose(): void;
  type: 'expense' | 'income';
  editing: CategoryView | null;
  parents: CategoryView[];
  allCategories: CategoryView[];
  editingChildCount: number;
  onSaved?: (toastMessage?: string) => void;
  /** Parent preselected when creating (e.g. the "Đầu tư" parent from the allocation plan editor). */
  defaultParentId?: string | null;
  /** Called with the new category's id after a create. */
  onCreated?: (categoryId: string) => void;
  onMerge?: () => void;
  onDelete?: () => void;
}

export function CategoryFormSheet({
  open,
  onClose,
  type,
  editing,
  parents,
  allCategories,
  editingChildCount,
  onSaved,
  defaultParentId,
  onCreated,
  onMerge,
  onDelete,
}: CategoryFormSheetProps): JSX.Element {
  const t = useT();
  const createCategory = useCreateCategory();
  const updateCategory = useUpdateCategory();
  const walletsQuery = useWalletDetails({ enabled: Boolean(editing) });

  const [name, setName] = useState(editing?.name ?? '');
  const [icon, setIcon] = useState<IconName>(
    editing ? categoryIconName(editing.icon, editing.type) : type === 'income' ? 'wallet' : 'receipt',
  );
  const [parentId, setParentId] = useState<string>(
    editing ? (editing.parentId ?? '') : (defaultParentId ?? ''),
  );
  const [iconSheetOpen, setIconSheetOpen] = useState(false);
  const [iconSearch, setIconSearch] = useState('');
  const [parentSheetOpen, setParentSheetOpen] = useState(false);

  const filteredIcons = useMemo(() => filterCategoryIcons(iconSearch), [iconSearch]);
  const eligibleParents = useMemo(
    () => parents.filter((p) => !editing || p.id !== editing.id),
    [parents, editing],
  );
  const selectedParent = eligibleParents.find((p) => p.id === parentId) ?? null;

  const activeWallets = useMemo(
    () => (walletsQuery.data?.wallets ?? []).filter((w) => !w.archived),
    [walletsQuery.data?.wallets],
  );

  const liveEditing = useMemo(
    () => (editing ? (allCategories.find((c) => c.id === editing.id) ?? editing) : null),
    [editing, allCategories],
  );

  const nextParentId = parentId || null;
  const parentChanged = editing !== null && nextParentId !== (editing.parentId ?? null);

  const parentLockedReason = editing
    ? editingChildCount > 0
      ? t('categories.parentLockedHasChildren', { count: editingChildCount })
      : editing.parentId === null && eligibleParents.length === 0
        ? t('categories.parentNoOtherParents')
        : null
    : null;

  const visibilityShifts = useMemo(() => {
    if (!liveEditing || editingChildCount > 0 || !parentChanged || activeWallets.length === 0) {
      return [];
    }
    const hypothetical: CategoryView = { ...liveEditing, parentId: nextParentId };
    const shifts: Array<{ walletName: string; becomesVisible: boolean }> = [];
    for (const w of activeWallets) {
      const wallet = { id: w.id, kind: w.kind };
      const before = isCategoryVisibleIn(liveEditing, allCategories, wallet);
      const after = isCategoryVisibleIn(hypothetical, allCategories, wallet);
      if (before !== after) {
        shifts.push({ walletName: w.name, becomesVisible: after });
      }
    }
    return shifts;
  }, [liveEditing, editingChildCount, parentChanged, activeWallets, allCategories, nextParentId]);

  const busy = createCategory.isPending || updateCategory.isPending;
  const error = editing ? updateCategory.error : createCategory.error;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed || busy) return;
    if (editing) {
      const input: UpdateCategoryInput = { name: trimmed, icon };
      if (parentChanged) {
        input.parentId = nextParentId;
      }
      await updateCategory.mutateAsync({
        id: editing.id,
        input,
      });
      let toastMessage: string | undefined;
      if (parentChanged) {
        toastMessage =
          nextParentId === null
            ? t('categories.promotedToast', { name: trimmed })
            : t('categories.movedToParentToast', {
                name: trimmed,
                parent: selectedParent?.name ?? '',
              });
      }
      onSaved?.(toastMessage);
    } else {
      const created = await createCategory.mutateAsync({
        type,
        name: trimmed,
        icon,
        parentId: parentId || null,
      });
      onSaved?.();
      onCreated?.(created.category.id);
    }
    onClose();
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={editing ? t('categories.editTitle') : t('categories.newTitle')}
    >
      <form onSubmit={(e) => void handleSubmit(e)} className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="category-name-input">{t('categories.name')}</Label>
          <Input
            id="category-name-input"
            type="text"
            required
            maxLength={40}
            value={name}
            onChange={(e) => setName(e.target.value)}
            data-testid="category-name-input"
            className="min-h-11 text-base"
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <span className="text-sm font-medium text-foreground">{t('categories.parent')}</span>
          {parentLockedReason ? (
            <>
              <div
                data-testid="category-parent-locked"
                aria-disabled="true"
                className="min-h-11 rounded-xl border border-border bg-muted/50 px-3 py-2 flex items-center text-base text-muted-foreground"
              >
                <span className="truncate">{t('categories.noParent')}</span>
              </div>
              <p className="m-0 text-sm text-muted-foreground">{parentLockedReason}</p>
            </>
          ) : (
            <button
              type="button"
              data-testid="category-parent-trigger"
              onClick={() => setParentSheetOpen(true)}
              className="min-h-11 rounded-xl border border-border bg-card px-3 py-2 flex items-center justify-between gap-3 text-left cursor-pointer hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="flex items-center gap-2.5 min-w-0">
                {selectedParent && (
                  <span className="size-8 rounded-lg bg-secondary text-secondary-foreground flex items-center justify-center shrink-0">
                    <Icon name={categoryIconName(selectedParent.icon, type)} size={16} />
                  </span>
                )}
                <span className="text-base text-foreground truncate">
                  {selectedParent ? selectedParent.name : t('categories.noParent')}
                </span>
              </span>
              <Icon name="chevronRight" size={18} className="text-muted-foreground shrink-0" />
            </button>
          )}
          {visibilityShifts.length > 0 && (
            <div
              data-testid="category-parent-visibility-note"
              className="rounded-xl bg-secondary px-3 py-2.5 text-sm text-secondary-foreground flex items-start gap-2"
            >
              <Icon name="info" size={16} className="shrink-0 mt-0.5" />
              <span>
                {t('categories.visibilityShiftNote', {
                  wallets: visibilityShifts
                    .map((s) =>
                      t(
                        s.becomesVisible
                          ? 'categories.visibilityShiftShow'
                          : 'categories.visibilityShiftHide',
                        { wallet: s.walletName },
                      ),
                    )
                    .join(', '),
                })}
              </span>
            </div>
          )}
        </div>

        <div className="flex flex-col gap-1.5">
          <span className="text-sm font-medium text-foreground">{t('categories.icon')}</span>
          <button
            type="button"
            data-testid="category-icon-trigger"
            onClick={() => {
              setIconSearch('');
              setIconSheetOpen(true);
            }}
            className="min-h-11 rounded-xl border border-border bg-card px-3 py-2 flex items-center justify-between gap-3 text-left cursor-pointer hover:bg-muted/50"
          >
            <span className="flex items-center gap-2.5">
              <span className="size-9 rounded-xl bg-secondary text-secondary-foreground flex items-center justify-center shrink-0">
                <Icon name={icon} size={20} />
              </span>
              <span className="text-base text-foreground">{t('categories.pickIcon')}</span>
            </span>
            <Icon name="chevronRight" size={18} className="text-muted-foreground shrink-0" />
          </button>
        </div>

        {editing && <ItemWalletsRow kind="category" item={editing} />}

        {error && <InlineError error={error} />}

        {editing && !editing.systemKey && (onMerge || onDelete) && (
          <div className="flex flex-col gap-1 border-t border-border pt-3">
            {onMerge && (
              <Button
                type="button"
                variant="ghost"
                block
                data-testid="category-form-merge"
                className="justify-start"
                onClick={onMerge}
              >
                <Icon name="merge" size={18} />
                {t('categories.mergeInto')}
              </Button>
            )}
            {onDelete && (
              <Button
                type="button"
                variant="ghost"
                block
                data-testid="category-form-delete"
                className="justify-start text-danger hover:bg-danger-soft"
                onClick={onDelete}
              >
                <Icon name="trash" size={18} />
                {t('categories.delete')}
              </Button>
            )}
          </div>
        )}

        <div className="flex gap-2 justify-end pt-1">
          <Button type="button" variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            type="submit"
            variant="primary"
            disabled={!name.trim()}
            loading={busy}
            data-testid="category-save-btn"
          >
            {t('categories.save')}
          </Button>
        </div>
      </form>

      <Sheet
        open={iconSheetOpen}
        onClose={() => setIconSheetOpen(false)}
        title={t('categories.pickIcon')}
      >
        <div className="flex flex-col gap-3">
          <Input
            type="search"
            value={iconSearch}
            onChange={(e) => setIconSearch(e.target.value)}
            placeholder={t('categories.iconSearch')}
            data-testid="category-icon-search"
            className="min-h-11 text-base"
          />
          {filteredIcons.length === 0 ? (
            <p className="m-0 py-4 text-center text-sm text-muted-foreground">
              {t('categories.noIconResults')}
            </p>
          ) : (
            <div data-testid="category-icon-grid" className="grid grid-cols-5 gap-2">
              {filteredIcons.map((iconName) => {
                const selected = icon === iconName;
                return (
                  <button
                    key={iconName}
                    type="button"
                    aria-label={iconName}
                    aria-pressed={selected}
                    data-testid={`category-icon-option-${iconName}`}
                    onClick={() => {
                      setIcon(iconName);
                      setIconSheetOpen(false);
                    }}
                    className={cn(
                      'min-h-11 rounded-xl border grid place-items-center transition-colors cursor-pointer',
                      selected
                        ? 'border-primary bg-secondary text-foreground'
                        : 'border-border bg-card text-muted-foreground hover:bg-muted',
                    )}
                  >
                    <Icon name={iconName} size={20} />
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </Sheet>

      <Sheet
        open={parentSheetOpen}
        onClose={() => setParentSheetOpen(false)}
        title={t('categories.pickParent')}
      >
        <div data-testid="category-parent-list" className="flex flex-col divide-y divide-border">
          <button
            type="button"
            data-testid="category-parent-option-none"
            onClick={() => {
              setParentId('');
              setParentSheetOpen(false);
            }}
            className={cn(
              'min-h-11 flex items-center justify-between gap-3 px-2 py-2.5 text-left text-base text-foreground hover:bg-muted rounded-xl cursor-pointer bg-transparent border-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              parentId === '' && 'font-semibold text-primary',
            )}
          >
            <span>{t('categories.noParent')}</span>
            {parentId === '' && <Icon name="check" size={18} className="text-primary shrink-0" />}
          </button>
          {eligibleParents.map((p) => {
            const selected = parentId === p.id;
            return (
              <button
                key={p.id}
                type="button"
                data-testid={`category-parent-option-${p.id}`}
                onClick={() => {
                  setParentId(p.id);
                  setParentSheetOpen(false);
                }}
                className={cn(
                  'min-h-11 flex items-center gap-3 px-2 py-2.5 text-left text-base text-foreground hover:bg-muted rounded-xl cursor-pointer bg-transparent border-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  p.hidden && 'opacity-60',
                  selected && 'font-semibold text-primary',
                )}
              >
                <span className="size-9 rounded-xl bg-secondary text-secondary-foreground flex items-center justify-center shrink-0">
                  <Icon name={categoryIconName(p.icon, type)} size={18} />
                </span>
                <span className="flex-1 truncate">{p.name}</span>
                {p.hidden && <Pill tone="neutral">{t('categories.hiddenBadge')}</Pill>}
                {selected && <Icon name="check" size={18} className="text-primary shrink-0" />}
              </button>
            );
          })}
        </div>
      </Sheet>
    </Sheet>
  );
}
