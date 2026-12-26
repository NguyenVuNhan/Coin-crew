import { useEffect, useMemo, useState, type JSX } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import {
  compareBookRows,
  createGroupWalletResolver,
  groupRowEffect,
  type BookRow,
  type EntryView,
  type GroupRow,
  type GroupSettingsView,
  type TermDepositView,
} from '@cc/core';
import { currentMonthLocal } from '@cc/web-util/localDate';
import { useT } from '../copy';
import { useMe } from '@cc/web-data-access/hooks';
import {
  useAssets,
  useCategories,
  useDeleteWallet,
  useGroupSettings,
  useHoldings,
  usePersonalList,
  useUpdateWallet,
  useWalletDetails,
} from '@cc/web-data-access/personalMoney';
import { useLoans } from '@cc/web-data-access/contractLoans';
import { useDeposits } from '@cc/web-loans/data/termDeposits';
import { useReservations } from '@cc/web-loans/data/reservations';
import type { RowAction } from '@cc/web-ui/components/ActionRow';
import { ActionSheet } from '@cc/web-ui/components/ActionSheet';
import { Button } from '@cc/web-ui/components/Button';
import { EmptyState } from '@cc/web-ui/components/EmptyState';
import { Icon } from '@cc/web-ui/components/icons';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { Modal } from '@cc/web-ui/components/Modal';
import { Sheet } from '@cc/web-ui/components/Sheet';
import { SkeletonList } from '@cc/web-ui/components/Skeleton';
import { GroupedList } from '@cc/web-ui/components/GroupedList';
import { GroupRowSheet } from '@cc/web-shared/components/GroupRowSheet';
import { Screen } from '@cc/web-shared/components/Screen';
import { TransactionRow } from '@cc/web-shared/components/TransactionRow';
import { WalletForm } from '../components/WalletForm';
import { NewGoalSheet } from '../components/NewGoalSheet';
import { HoldingsPie } from '@cc/web-reports/components/HoldingsPie';
import { WalletSummary } from '../components/WalletSummary';
import { SavingGoalCard } from '@cc/web-loans/components/SavingGoalCard';
import { useGoalPaydayLine } from '@cc/web-allocation/data/goalPayday';
import { BalanceCheckPrompt } from '../components/BalanceCheckPrompt';
import { CreditCheckPrompt } from '@cc/web-capture/components/inbox/CreditCheckPrompt';
import { TransactionDetailContent } from './TransactionDetail';
import { WalletVisibilitySheet } from '@cc/web-shared/components/WalletVisibilitySheet';
import {
  activeDepositsTotal,
  DepositList,
  DepositLockedLine,
} from '@cc/web-loans/components/DepositList';
import { DepositSheet } from '@cc/web-loans/components/DepositSheet';
import { WalletReservations } from '@cc/web-loans/components/WalletReservations';

const DEFAULT_GROUP_SETTINGS: GroupSettingsView = {
  defaultGroupCategoryId: null,
  countLoans: false,
};

export function WalletScreen(): JSX.Element {
  const { id } = useParams<{ id: string }>();
  const t = useT();
  const navigate = useNavigate();
  const meQuery = useMe();
  const user = meQuery.data?.user;

  const walletsQuery = useWalletDetails();
  const categoriesQuery = useCategories();
  const wallet = walletsQuery.data?.wallets.find((w) => w.id === id);
  const isInvestment = wallet?.kind === 'investment';
  const holdingsQuery = useHoldings(id, { enabled: Boolean(isInvestment && id) });
  const isSaving = wallet?.kind === 'saving';
  const reservations = useReservations({ enabled: wallet?.currency === 'VND' });
  const depositsQuery = useDeposits(id, { enabled: Boolean(isSaving && id) });
  const deposits = isSaving ? (depositsQuery.data?.deposits ?? []) : [];
  const hasLinkedDeposit = deposits.some((d) => Boolean(d.loanId));
  const loansQuery = useLoans({ enabled: Boolean(isSaving && id && hasLinkedDeposit) });
  const lockedTotal = activeDepositsTotal(deposits);
  const [selectedDeposit, setSelectedDeposit] = useState<TermDepositView | null>(null);

  const currentMonth = currentMonthLocal();
  const listQuery = usePersonalList(
    { month: currentMonth, walletId: id },
    { enabled: Boolean(wallet && id), groups: true },
  );
  const hasLinkedAsset = useMemo(
    () =>
      (listQuery.data?.rows ?? []).some(
        (r) => r.kind === 'entry' && Boolean(r.entry.linkedEntry?.assetId),
      ),
    [listQuery.data?.rows],
  );
  const assetsQuery = useAssets({ enabled: isInvestment || hasLinkedAsset });
  const groupSettingsQuery = useGroupSettings({ enabled: Boolean(wallet && id) });
  const groupSettings = groupSettingsQuery.data?.settings ?? DEFAULT_GROUP_SETTINGS;

  const updateWallet = useUpdateWallet();
  const deleteWallet = useDeleteWallet();

  const [menuOpen, setMenuOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [newGoalOpen, setNewGoalOpen] = useState(false);
  const [visibilityOpen, setVisibilityOpen] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [selectedEntry, setSelectedEntry] = useState<EntryView | null>(null);
  const [selectedGroupRow, setSelectedGroupRow] = useState<GroupRow | null>(null);

  const paydayLine = useGoalPaydayLine({
    walletId: wallet?.id ?? null,
    goal: isSaving && wallet?.savingGoal ? wallet.savingGoal : null,
    rate: {
      currency: wallet?.currency ?? 'VND',
      balance: wallet?.balance ?? 0,
      vndValue: wallet?.vndValue ?? null,
    },
  });
  const payday = paydayLine
    ? {
        text: paydayLine.text,
        needsPlan: paydayLine.needsPlan,
        hasPlan: paydayLine.state.kind !== 'no_plan',
      }
    : null;

  useEffect(() => {
    if (meQuery.isSuccess && user === null) {
      navigate('/', { replace: true });
    }
  }, [meQuery.isSuccess, user, navigate]);

  const actions: RowAction[] = [];
  if (wallet) {
    actions.push({
      id: 'edit',
      label: t('wallet.edit'),
      icon: 'edit',
      onSelect: () => setEditOpen(true),
    });
    actions.push({
      id: 'visibility',
      testId: 'wallet-menu-visibility',
      label: t('visibility.walletSheetTitle'),
      icon: 'sliders',
      onSelect: () => setVisibilityOpen(true),
    });
    if (!wallet.isDefault && !wallet.archived) {
      actions.push({
        id: 'makeDefault',
        label: t('wallet.makeDefault'),
        icon: 'star',
        onSelect: () => updateWallet.mutate({ id: wallet.id, input: { isDefault: true } }),
      });
    }
    if (!wallet.archived && !wallet.isDefault) {
      actions.push({
        id: 'archive',
        label: t('wallet.archive'),
        icon: 'ban',
        onSelect: () => updateWallet.mutate({ id: wallet.id, input: { archived: true } }),
      });
    }
    if (wallet.archived) {
      actions.push({
        id: 'restore',
        label: t('wallet.restore'),
        icon: 'rotateCcw',
        onSelect: () => updateWallet.mutate({ id: wallet.id, input: { archived: false } }),
      });
    }
    if (wallet.entryCount === 0) {
      actions.push({
        id: 'delete',
        label: t('wallet.delete'),
        icon: 'trash',
        tone: 'danger',
        onSelect: () => setConfirmDeleteOpen(true),
      });
    }
  }

  const mutationError = updateWallet.error ?? deleteWallet.error;
  const wallets = walletsQuery.data?.wallets ?? [];
  const rows = useMemo<BookRow[]>(() => {
    const entryRows = listQuery.data?.rows ?? [];
    const rawGroupRows = listQuery.data?.groupRows ?? [];
    if (rawGroupRows.length === 0 || !id) return entryRows;
    const resolveWalletId = createGroupWalletResolver(wallets, null);
    const matchingGroupRows = rawGroupRows.filter(
      (r) =>
        !r.pending &&
        groupRowEffect(r, groupSettings).walletDelta !== 0 &&
        resolveWalletId(r) === id,
    );
    if (matchingGroupRows.length === 0) return entryRows;
    return [...entryRows, ...matchingGroupRows].sort(compareBookRows);
  }, [listQuery.data, wallets, id, groupSettings]);
  const assets = assetsQuery.data?.assets ?? [];
  const assetMap = new Map(assets.map((a) => [a.id, a]));
  const holdings = holdingsQuery.data?.holdings ?? [];

  return (
    <Screen
      title={wallet?.name ?? t('wallets.title')}
      back="/wallets"
      right={
        wallet ? (
          <button
            type="button"
            aria-label={t('wallet.actions')}
            data-testid="wallet-menu-btn"
            onClick={() => setMenuOpen(true)}
            className="size-11 grid place-items-center rounded-full text-foreground hover:bg-muted cursor-pointer"
          >
            <Icon name="ellipsisVertical" size={20} />
          </button>
        ) : undefined
      }
      nav={{
        section: 'home',
        // From the address, not the loaded wallet: a + tapped before it loads must still open this wallet's form.
        addHref:
          id && !wallet?.archived
            ? `/entries/new?type=expense&wallet=${encodeURIComponent(id)}`
            : '/entries/new?type=expense',
      }}
    >
      <div className="fsl-wallet flex flex-col gap-4 py-4">
        {walletsQuery.isPending ? (
          <SkeletonList rows={3} />
        ) : walletsQuery.error ? (
          <InlineError error={walletsQuery.error} onRetry={() => walletsQuery.refetch()} />
        ) : !wallet ? (
          <EmptyState icon="wallet" title={t('wallet.notFound')} body="" />
        ) : (
          <>
            <BalanceCheckPrompt walletId={wallet.id} />
            <CreditCheckPrompt wallet={wallet} />
            <WalletSummary wallet={wallet} withHoldings={Boolean(isInvestment && holdings.length > 0)} />
            {wallet.currency === 'VND' && reservations.data ? (
              <WalletReservations key={wallet.id} wallet={wallet} data={reservations.data} />
            ) : (
              <DepositLockedLine total={lockedTotal} />
            )}
            <SavingGoalCard
              wallet={wallet}
              payday={payday}
              onStartNew={() => setNewGoalOpen(true)}
            />

            {mutationError && <InlineError error={mutationError} />}

            {isSaving && (
              <DepositList
                walletId={wallet.id}
                deposits={deposits}
                loans={loansQuery.data?.loans}
                purposes={reservations.data?.reservations}
                loading={depositsQuery.isPending}
                error={depositsQuery.error}
                onRetry={() => void depositsQuery.refetch()}
                // The + button already opens a new deposit whenever the wallet isn't archived,
                // and an archived wallet takes no new ones: the empty "start" row is never needed here.
                canStart={false}
                onOpen={setSelectedDeposit}
              />
            )}

            {isInvestment && (
              <section data-testid="wallet-holdings" className="flex flex-col gap-2">
              <div className="flex flex-col gap-0.5 px-1">
                <h2 className="m-0 text-sm font-semibold text-muted-foreground">{t('wallet.holdings')}</h2>
                <p className="m-0 text-xs text-muted-foreground">{t('wallet.holdingsSubtitle')}</p>
              </div>
              {holdingsQuery.isPending ? (
                <SkeletonList rows={2} />
              ) : holdingsQuery.error ? (
                <InlineError error={holdingsQuery.error} onRetry={() => holdingsQuery.refetch()} />
              ) : holdings.length === 0 ? (
                <p className="m-0 px-1 text-sm text-muted-foreground">{t('wallet.noHoldings')}</p>
              ) : (
                <HoldingsPie holdings={holdings} assetMap={assetMap} currency={wallet.currency} cash={wallet.balance} />
              )}
            </section>
            )}

            <section className="flex flex-col gap-2">
              <div className="flex items-center justify-between px-1">
                <h2 className="m-0 text-sm font-semibold text-muted-foreground">
                  {t('wallet.entriesThisMonth')}
                </h2>
                <Link
                  to={`/transactions?walletId=${encodeURIComponent(wallet.id)}`}
                  data-testid="wallet-see-all"
                  className="inline-flex min-h-11 items-center gap-0.5 text-sm font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-md px-2 -my-2 -mr-2"
                >
                  <span>{t('wallet.seeAll')}</span>
                  <Icon name="chevronRight" size={16} />
                </Link>
              </div>

              {listQuery.isPending ? (
                <SkeletonList rows={2} />
              ) : listQuery.error ? (
                <InlineError error={listQuery.error} onRetry={() => listQuery.refetch()} />
              ) : rows.length === 0 ? (
                <p className="m-0 px-1 text-sm text-muted-foreground">{t('wallet.noEntries')}</p>
              ) : (
                <GroupedList
                  data-testid="wallet-entries"
                >
                  {rows.map((row) => (
                    <TransactionRow
                      key={
                        row.kind === 'entry'
                          ? row.entry.id
                          : row.kind === 'group'
                            ? `g-${row.id}`
                            : row.id
                      }
                      row={row}
                      wallets={wallets}
                      categories={categoriesQuery.data?.categories ?? []}
                      assets={assets}
                      settings={groupSettings}
                      showDate
                      hideWalletName
                      onOpenEntry={setSelectedEntry}
                      onOpenGroup={setSelectedGroupRow}
                    />
                  ))}
                </GroupedList>
              )}
            </section>

            <ActionSheet
              open={menuOpen}
              onClose={() => setMenuOpen(false)}
              title={t('wallet.actions')}
              actions={actions}
            />

            <WalletVisibilitySheet
              open={visibilityOpen}
              onClose={() => setVisibilityOpen(false)}
              wallet={wallet}
            />

            <WalletForm
              open={editOpen}
              onClose={() => setEditOpen(false)}
              wallet={wallet}
            />

            {isSaving && (
              <NewGoalSheet
                open={newGoalOpen}
                onClose={() => setNewGoalOpen(false)}
                wallet={wallet}
              />
            )}

            <Modal
              open={confirmDeleteOpen}
              onClose={() => setConfirmDeleteOpen(false)}
              title={t('wallet.deleteConfirmTitle')}
            >
              <div className="flex flex-col gap-4">
                <p className="m-0 text-sm text-muted-foreground">
                  {t('wallet.deleteConfirmBody', { name: wallet.name })}
                </p>
                <div className="flex gap-2 justify-end">
                  <Button
                    variant="ghost"
                    onClick={() => setConfirmDeleteOpen(false)}
                  >
                    {t('common.cancel')}
                  </Button>
                  <Button
                    variant="danger"
                    data-testid="wallet-delete-confirm"
                    loading={deleteWallet.isPending}
                    onClick={() => {
                      deleteWallet.mutate(wallet.id, {
                        onSuccess: () => {
                          setConfirmDeleteOpen(false);
                          navigate('/wallets', { replace: true });
                        },
                      });
                    }}
                  >
                    {t('wallet.delete')}
                  </Button>
                </div>
              </div>
            </Modal>
            <Sheet
              open={Boolean(selectedEntry)}
              onClose={() => setSelectedEntry(null)}
              title={t('transactions.detailTitle')}
            >
              {selectedEntry && (
                <TransactionDetailContent
                  entry={selectedEntry}
                  wallets={wallets}
                  categories={categoriesQuery.data?.categories ?? []}
                  assets={assets}
                  onDone={() => setSelectedEntry(null)}
                  onOpenDeposit={(d) => {
                    setSelectedEntry(null);
                    setSelectedDeposit(d);
                  }}
                />
              )}
            </Sheet>
            <DepositSheet
              deposit={deposits.find(({ id }) => id === selectedDeposit?.id) ?? selectedDeposit}
              open={selectedDeposit !== null}
              onClose={() => setSelectedDeposit(null)}
              walletBalance={wallet.balance}
              canAssignReservation={!wallet.archived}
            />
            <GroupRowSheet
              row={selectedGroupRow}
              open={selectedGroupRow !== null}
              onClose={() => setSelectedGroupRow(null)}
            />
          </>
        )}
      </div>
    </Screen>
  );
}
