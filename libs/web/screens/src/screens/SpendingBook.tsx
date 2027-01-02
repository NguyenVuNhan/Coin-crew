import { useMe } from "@cc/web-data-access/hooks";
import { preloadWhenIdle } from "@cc/web-util/preloadWhenIdle";
import { lazy, Suspense, useState, useEffect, useMemo, type JSX } from "react";
import { Link } from "react-router";
import {
  compareRecentRows,
  foldDepositReturns,
  formatMoney,
  formatVnd,
  isReviewItem,
  reviewCount,
  type BookRow,
  type EntryView,
  type GroupRow,
  type GroupSettingsView,
} from "@cc/core";
import { currentMonthLocal } from "@cc/web-util/localDate";
import { useIsWide } from "@cc/web-util/media";
import { useT } from '../copy';
import {
  useAssets,
  useCategories,
  useGroupSettings,
  usePersonalList,
  usePersonalSummary,
  useWalletDetails,
} from "@cc/web-data-access/personalMoney";
import { useCurrentMonthReportTotals } from "@cc/web-data-access/reports";
import { useDeposits } from "@cc/web-loans/data/termDeposits";
import { upcomingTotals, usePlannedItems, useRecurringRules } from "@cc/web-data-access/recurring";
import {
  upcomingOccurrences,
  vnDate,
  type TermDepositView,
  type WalletDetailView,
} from "@cc/core";
import { EmptyState } from "@cc/web-ui/components/EmptyState";
import { Button } from "@cc/web-ui/components/Button";
import { Card } from "@cc/web-ui/components/ui/card";
import { Avatar } from "@cc/web-ui/components/Avatar";
import { Amount } from "@cc/web-ui/components/Amount";
import { Pill } from "@cc/web-ui/components/Pill";
import { Icon } from "@cc/web-ui/components/icons";
import { Sheet } from "@cc/web-ui/components/Sheet";
import { Skeleton, SkeletonList } from "@cc/web-ui/components/Skeleton";
import { InlineError } from "@cc/web-ui/components/InlineError";
import { GroupedList } from '@cc/web-ui/components/GroupedList';
import { cn } from "@cc/web-ui/lib/utils";
import { Home } from "@cc/web-groups/screens/Home";
import { TransactionDetailContent } from "./TransactionDetail";
import { usePeopleTotals } from "@cc/web-groups/components/PeopleSummary";
import { FirstWalletSheet } from "../components/FirstWalletSheet";
import { GroupRowSheet } from "@cc/web-shared/components/GroupRowSheet";
import { TransactionRow } from "@cc/web-shared/components/TransactionRow";
import { WalletPie } from "@cc/web-reports/components/WalletPie";
import { PersonalSettingsMenu } from "../components/PersonalSettingsMenu";
import { BookBudgets } from "@cc/web-budgets/components/BookBudgets";
import { BookEventRow } from "@cc/web-events/components/BookEventRow";
import { EventShareSync } from "@cc/web-events/components/EventShareSync";
import { activeDepositsTotal } from "@cc/web-loans/components/DepositList";
import { DepositSheet } from "@cc/web-loans/components/DepositSheet";

const ToUpdateRow = lazy(() => import("@cc/web-capture/components/ToUpdateRow").then((m) => ({ default: m.ToUpdateRow })));

const DEFAULT_GROUP_SETTINGS: GroupSettingsView = {
  defaultGroupCategoryId: null,
  countLoans: false,
};

function BookTotal(): JSX.Element {
  const t = useT();
  const wallets = useWalletDetails();
  const list = wallets.data?.wallets;
  const hasWallet = (list?.length ?? 0) > 0;
  useEffect(() => {
    if (hasWallet) return preloadWhenIdle(() => import("./EntryPage"));
  }, [hasWallet]);
  const currentMonth = currentMonthLocal();
  const summary = usePersonalSummary(currentMonth, {
    enabled: wallets.isPending || hasWallet,
  });
  const monthTotals = useCurrentMonthReportTotals({ enabled: hasWallet });
  const hasSavingWallet = (list ?? []).some(
    (w) => w.kind === "saving" && !w.archived && !w.excludeFromReports,
  );
  const depositsQuery = useDeposits(undefined, { enabled: hasSavingWallet });
  // Same wallets as the total: archived and excluded ones are out of both.
  const lockedTotal = useMemo(() => {
    const liveIds = new Set(
      (list ?? []).filter((w) => !w.archived && !w.excludeFromReports).map((w) => w.id),
    );
    return activeDepositsTotal(
      (depositsQuery.data?.deposits ?? []).filter((d) => liveIds.has(d.walletId)),
    );
  }, [depositsQuery.data, list]);

  const [sheetOpen, setSheetOpen] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if (wallets.isSuccess && !hasWallet && !dismissed) {
      setSheetOpen(true);
    }
  }, [wallets.isSuccess, hasWallet, dismissed]);

  const closeSheet = () => {
    setSheetOpen(false);
    setDismissed(true);
  };

  const countedWallets = list ? list.filter((w) => !w.archived && !w.excludeFromReports) : [];
  const fallbackTotal = countedWallets.reduce(
    (sum, w) =>
      sum +
      (w.vndValue !== undefined
        ? (w.vndValue ?? 0)
        : w.currency === "VND"
          ? w.balance
          : 0),
    0,
  );
  const fallbackCash = countedWallets.reduce(
    (sum, w) => sum + (w.currency === "VND" ? w.balance : (w.vndValue ?? 0)),
    0,
  );
  const totalVnd = summary.data ? summary.data.totalVnd : fallbackTotal;
  const cashVnd = summary.data
    ? (summary.data.cashVnd ?? summary.data.totalVnd)
    : fallbackCash;
  const unratedIds = summary.data?.unratedWalletIds;
  const unvaluedWallets = countedWallets.filter((w) => unratedIds
    ? unratedIds.includes(w.id)
    : w.currency !== "VND" && w.vndValue == null && w.balance !== 0);
  const approximate = summary.data?.approximate ?? countedWallets.some((w) => w.currency !== "VND");
  const pieSlices = countedWallets.map((w) => ({
    id: w.id,
    name: w.name,
    vndValue:
      w.vndValue !== undefined
        ? (w.vndValue ?? 0)
        : w.currency === "VND"
          ? w.balance
          : 0,
    approximate: w.currency !== "VND",
  }));

  const monthNet = monthTotals.income - monthTotals.spent;
  const monthNetSign = monthNet > 0 ? "+" : monthNet < 0 ? "−" : "";
  const monthNetColorClass =
    monthNet > 0
      ? "text-success"
      : monthNet < 0
        ? "text-danger"
        : "text-foreground";
  const monthApprox = monthTotals.approximate ? "≈ " : "";

  return (
    <>
      {wallets.isPending ? (
        <SkeletonList rows={1} />
      ) : wallets.error ? (
        <InlineError error={wallets.error} onRetry={() => wallets.refetch()} />
      ) : hasWallet ? (
        <Card
          data-testid="book-total"
          className="fsl-book__total rounded-xl bg-card p-5 border border-border shadow-none ring-0 flex flex-col items-start gap-1 w-full text-card-foreground"
        >
          <div className="flex items-center justify-between w-full gap-2">
            <p className="fsl-book__total-label m-0 text-sm font-medium text-muted-foreground">
              {t("book.total")}
            </p>
            <Link
              to="/wallets"
              data-testid="book-wallets-link"
              className="fsl-book__wallets-link inline-flex min-h-11 items-center gap-0.5 text-sm font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-md px-2 -my-2 -mr-2"
            >
              <span>{t("wallets.viewAll")}</span>
              <Icon name="chevronRight" size={16} />
            </Link>
          </div>
          <Amount
            value={cashVnd}
            approximate={approximate}
            tone="neutral"
            size="xl"
          />
          {lockedTotal > 0 && (
            <p
              data-testid="book-locked-line"
              className="m-0 text-sm text-muted-foreground tabular-nums"
            >
              {t("overview.lockedLine", { amount: formatVnd(lockedTotal) })}
            </p>
          )}
          {unvaluedWallets.length > 0 && (
            <p className="m-0 text-sm text-muted-foreground break-words">
              {t('book.partialBalance', { wallets: unvaluedWallets.map((wallet) => wallet.name).join(', ') })}
            </p>
          )}
          {totalVnd !== cashVnd && (
            <p
              data-testid="wallets-total-with-assets"
              className="m-0 text-sm text-muted-foreground tabular-nums"
            >
              {t("wallets.totalWithAssets", {
                total: formatMoney(totalVnd, "VND"),
              })}
            </p>
          )}
          {monthTotals.pending ? (
            <div
              data-testid="book-month-totals-skeleton"
              className="w-full py-2"
              aria-busy="true"
            >
              <Skeleton width="80%" height={20} radius="sm" />
            </div>
          ) : monthTotals.ready ? (
            <Link
              to="/reports"
              data-testid="book-month-totals"
              className="fsl-book__month-totals w-full min-h-11 py-1.5 px-2 -mx-2 rounded-lg text-sm text-muted-foreground tabular-nums flex items-center justify-between gap-2 no-underline hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring transition-colors motion-reduce:transition-none"
            >
              <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 min-w-0">
                <span>
                  {t('book.monthSpent')}{' '}
                  <span className="font-semibold text-danger">
                    {monthApprox}
                    {formatMoney(monthTotals.spent, 'VND')}
                  </span>
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  {t('book.monthIncome')}{' '}
                  <span className="font-semibold text-success">
                    {monthApprox}
                    {formatMoney(monthTotals.income, 'VND')}
                  </span>
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  {t('book.monthNet')}{' '}
                  <span className={cn('font-semibold', monthNetColorClass)}>
                    {monthApprox}
                    {monthNetSign}
                    {formatMoney(Math.abs(monthNet), 'VND')}
                  </span>
                </span>
              </span>
              <Icon name="chevronRight" size={16} className="text-muted-foreground shrink-0" />
            </Link>
          ) : null}
          <WalletPie slices={pieSlices} showAmounts={false} />
        </Card>
      ) : (
        <div data-testid="book-empty" className="fsl-book__empty">
          <EmptyState
            icon="wallet"
            title={t("book.emptyTitle")}
            body={t("book.emptyBody")}
            action={
              <Button
                variant="primary"
                block
                data-testid="book-create-wallet"
                onClick={() => setSheetOpen(true)}
              >
                {t("book.createWallet")}
              </Button>
            }
          />
        </div>
      )}

      <FirstWalletSheet open={sheetOpen} onClose={closeSheet} />
    </>
  );
}

function BookPeople({
  hasWallet = false,
  wallets = [],
}: {
  hasWallet?: boolean;
  wallets?: WalletDetailView[];
}): JSX.Element {
  const t = useT();
  const me = useMe({ enabled: false });
  const {
    owedToYou,
    youOwe,
    sumPositive,
    sumNegative,
    hasData,
    isLoading,
    error,
    refetch,
  } = usePeopleTotals();

  const owePlaces = useMemo(() => {
    const places = new Map<string, string>();
    for (const person of youOwe) {
      if (person.total >= 0) continue;
      for (const item of person.items) {
        if (item.amount < 0) {
          const key = item.kind === "direct" ? "__direct__" : item.tripId;
          const name = item.kind === "direct" ? t("people.quickLedger") : item.tripName;
          if (!places.has(key)) {
            places.set(key, name);
          }
        }
      }
    }
    return [...places.values()];
  }, [youOwe, t]);

  const oweText =
    sumNegative > 0
      ? owePlaces.length === 1
        ? t("book.peopleOweIn", { amount: formatVnd(sumNegative), group: owePlaces[0]! })
        : owePlaces.length > 1
          ? t("book.peopleOweInMany", { amount: formatVnd(sumNegative), count: owePlaces.length })
          : t("home.totalOwe", { amount: formatVnd(sumNegative) })
      : null;

  // Read out as one sentence, with each amount next to what it means.
  const owedLine = `${t("book.peopleOwe")}: ${formatVnd(sumPositive)}`;
  const peopleRowName = oweText ? `${owedLine}. ${oweText}` : owedLine;

  if (isLoading || !hasData) {
    return <SkeletonList rows={1} />;
  }
  if (error) {
    return <InlineError error={error} onRetry={refetch} />;
  }

  return (
    <GroupedList className="fsl-book__list">
      {hasWallet && <BookInboxRow />}
      {hasWallet && me.data?.pictureImport && <Suspense fallback={null}><ToUpdateRow /></Suspense>}
      <Link
        to="/people"
        data-testid="book-people-row"
        aria-label={peopleRowName}
        className="fsl-book__people flex items-center gap-3 min-h-14 px-4 py-3 text-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset transition-colors motion-reduce:transition-none"
      >
        {owedToYou.length > 0 && (
          <div className="flex shrink-0 items-center -space-x-2.5">
            {owedToYou.slice(0, 3).map((person) => (
              <Avatar
                key={person.key}
                name={person.name}
                size="sm"
                className="ring-2 ring-card"
              />
            ))}
          </div>
        )}
        <div className="flex-1 flex flex-col min-w-0">
          <span className="text-sm font-semibold text-foreground leading-snug">
            {t("book.peopleOwe")}
          </span>
          {oweText && (
            <span className="text-xs text-muted-foreground tabular-nums leading-snug line-clamp-2">
              {oweText}
            </span>
          )}
        </div>
        <Amount
          value={sumPositive}
          tone={sumPositive > 0 ? "success" : "neutral"}
        />
        <Icon name="chevronRight" className="text-muted-foreground shrink-0" />
      </Link>
      {hasWallet && (
        <>
          <Link
            to="/reports"
            data-testid="book-reports-row"
            className="fsl-book__reports flex items-center gap-3 min-h-14 px-4 py-3 text-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset transition-colors motion-reduce:transition-none no-underline"
          >
            <span
              aria-hidden="true"
              className="size-9 rounded-full bg-secondary text-secondary-foreground grid place-items-center shrink-0"
            >
              <Icon name="pie-chart" size={18} />
            </span>
            <div className="flex-1 flex flex-col min-w-0">
              <span className="text-sm font-semibold text-foreground leading-snug">
                {t('book.reportsTitle')}
              </span>
              <span className="text-xs text-muted-foreground leading-snug truncate">
                {t('book.reportsDesc')}
              </span>
            </div>
            <Icon name="chevronRight" className="text-muted-foreground shrink-0" />
          </Link>
          <BookEventRow />
        </>
      )}
      {hasWallet && <BookRecurringRow wallets={wallets} />}
    </GroupedList>
  );
}

function BookInboxRow(): JSX.Element | null {
  const t = useT();
  const plannedQuery = usePlannedItems();
  const today = vnDate(new Date());
  const items = plannedQuery.data?.items;
  const counts = useMemo(() => reviewCount(items ?? []), [items]);
  if (counts.total === 0) return null;

  const todayMs = Date.parse(`${today}T00:00:00Z`);
  const hasOld = (items ?? []).some((item) => {
    if (!isReviewItem(item)) return false;
    const createdMs = Date.parse(`${item.createdOn}T00:00:00Z`);
    return !Number.isNaN(createdMs) && !Number.isNaN(todayMs) && Math.floor((todayMs - createdMs) / 86_400_000) > 3;
  });

  const subParts: string[] = [];
  if (counts.captures > 0) {
    subParts.push(t('book.reviewCaptures', { count: counts.captures }));
  }
  if (counts.planned > 0) {
    subParts.push(t('book.reviewPlanned', { count: counts.planned }));
  }
  const subLine = subParts.join(' · ');

  const inboxRowName = t('book.inboxRowAria', { count: counts.total });

  return (
    <Link
      to="/inbox"
      data-testid="book-inbox-row"
      aria-label={inboxRowName}
      className="fsl-book__inbox flex items-center gap-3 min-h-14 px-4 py-3 text-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset transition-colors motion-reduce:transition-none no-underline"
    >
      <span
        aria-hidden="true"
        className="size-9 rounded-full bg-secondary text-secondary-foreground grid place-items-center shrink-0"
      >
        <Icon name="receipt" size={18} />
      </span>
      <div className="flex-1 flex flex-col min-w-0">
        <span className="text-sm font-semibold text-foreground leading-snug">
          {t('book.inboxRow')}
        </span>
        {subLine && (
          <span className="text-xs text-muted-foreground leading-snug truncate tabular-nums">
            {subLine}
          </span>
        )}
      </div>
      <Pill
        tone={hasOld ? 'warning' : 'neutral'}
        data-testid="book-inbox-count"
        className="shrink-0 tabular-nums"
      >
        {t('recurring.homeWaitingPill', { count: counts.total })}
      </Pill>
      <Icon name="chevronRight" className="text-muted-foreground shrink-0" />
    </Link>
  );
}

/** Takes the wallets from the parent: a second wallets observer here would refetch them on mount. */
function BookRecurringRow({ wallets }: { wallets: WalletDetailView[] }): JSX.Element {
  const t = useT();
  const rulesQuery = useRecurringRules();
  const today = vnDate(new Date());
  const rules = rulesQuery.data?.rules;
  const vndOut = useMemo(
    () => (rules ? upcomingTotals(upcomingOccurrences(rules, today, 30), wallets).vndOut : 0),
    [rules, today, wallets],
  );

  const ruleCount = rulesQuery.data?.rules.length ?? 0;
  const subLine =
    ruleCount > 0
      ? t('recurring.homeDesc', {
          count: ruleCount,
          amount: formatMoney(vndOut, 'VND'),
        })
      : t('recurring.homeEmptyDesc');

  return (
    <Link
      to="/recurring"
      data-testid="book-recurring-row"
      className="fsl-book__recurring flex items-center gap-3 min-h-14 px-4 py-3 text-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset transition-colors motion-reduce:transition-none no-underline"
    >
      <span
        aria-hidden="true"
        className="size-9 rounded-full bg-secondary text-secondary-foreground grid place-items-center shrink-0"
      >
        <Icon name="repeat" size={18} />
      </span>
      <div className="flex-1 flex flex-col min-w-0">
        <span className="text-sm font-semibold text-foreground leading-snug">
          {t('recurring.homeTitle')}
        </span>
        <span className="text-xs text-muted-foreground leading-snug line-clamp-2 tabular-nums">
          {subLine}
        </span>
      </div>
      <Icon name="chevronRight" className="text-muted-foreground shrink-0" />
    </Link>
  );
}

function BookRecent({ limit = 5 }: { limit?: number }): JSX.Element | null {
  const t = useT();
  const wallets = useWalletDetails();
  const list = wallets.data?.wallets;
  const hasWallet = (list?.length ?? 0) > 0;
  const hasInvestmentWallet =
    list?.some((w) => w.kind === "investment") ?? false;
  const categoriesQuery = useCategories({ enabled: hasWallet });
  const assetsQuery = useAssets({ enabled: hasInvestmentWallet });
  const groupSettingsQuery = useGroupSettings({ enabled: hasWallet });
  const groupSettings =
    groupSettingsQuery.data?.settings ?? DEFAULT_GROUP_SETTINGS;
  // Newest activity first, across all months: a payment just marked paid or an entry just added sits on top.
  const recentList = usePersonalList(
    { recent: limit },
    { enabled: wallets.isPending || hasWallet, groups: true },
  );
  const [selectedEntry, setSelectedEntry] = useState<EntryView | null>(null);
  const [pickedDeposit, setSelectedDeposit] = useState<TermDepositView | null>(null);
  // The detail it was opened from already loaded these. After a conflict they hold what to edit now.
  const allDeposits = useDeposits(undefined, { status: "all", enabled: pickedDeposit !== null }).data?.deposits;
  const selectedDeposit = pickedDeposit && (allDeposits?.find((d) => d.id === pickedDeposit.id) ?? pickedDeposit);
  const [selectedGroupRow, setSelectedGroupRow] = useState<GroupRow | null>(
    null,
  );

  const mergedRows = useMemo<BookRow[]>(() => {
    if (!recentList.data) return [];
    const baseRows = recentList.data.rows;
    const grpRows = recentList.data.groupRows ?? [];
    return foldDepositReturns([...baseRows, ...grpRows].sort(compareRecentRows));
  }, [recentList.data]);

  if (!hasWallet) {
    return null;
  }

  return (
    <section
      data-testid="book-recent"
      className="fsl-book__recent flex flex-col gap-2 w-full"
    >
      <div className="flex items-center justify-between px-1">
        <h2 className="m-0 text-sm font-semibold text-muted-foreground">
          {t("transactions.recentTitle")}
        </h2>
        <Link
          to="/transactions"
          aria-label={t("book.allTransactions")}
          data-testid="book-recent-all"
          className="inline-flex min-h-11 items-center gap-0.5 text-sm font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-md px-2 -my-2 -mr-2"
        >
          <span>{t("transactions.allLink")}</span>
          <Icon name="chevronRight" size={16} />
        </Link>
      </div>
      {recentList.isPending ? (
        <SkeletonList rows={3} />
      ) : recentList.error ? (
        <InlineError
          error={recentList.error}
          onRetry={() => recentList.refetch()}
        />
      ) : mergedRows.length > 0 ? (
        <GroupedList>
          {mergedRows.slice(0, limit).map((row) => (
            <TransactionRow
              key={
                row.kind === "entry"
                  ? row.entry.id
                  : row.kind === "group"
                    ? `g-${row.id}`
                    : `person-${row.id}`
              }
              row={row}
              wallets={list ?? []}
              categories={categoriesQuery.data?.categories ?? []}
              assets={assetsQuery.data?.assets ?? []}
              settings={groupSettings}
              showDate
              onOpenEntry={setSelectedEntry}
              onOpenGroup={setSelectedGroupRow}
            />
          ))}
        </GroupedList>
      ) : (
        <EmptyState
          icon="receipt"
          title={t("transactions.emptyTitle")}
          body={t("transactions.emptyBody")}
        />
      )}
      <Sheet
        open={Boolean(selectedEntry)}
        onClose={() => setSelectedEntry(null)}
        title={t("transactions.detailTitle")}
      >
        {selectedEntry && (
          <TransactionDetailContent
            entry={selectedEntry}
            wallets={list ?? []}
            categories={categoriesQuery.data?.categories ?? []}
            assets={assetsQuery.data?.assets ?? []}
            onDone={() => setSelectedEntry(null)}
            onOpenDeposit={(d) => {
              setSelectedEntry(null);
              setSelectedDeposit(d);
            }}
          />
        )}
      </Sheet>
      <DepositSheet
        deposit={selectedDeposit}
        open={selectedDeposit !== null}
        onClose={() => setSelectedDeposit(null)}
        walletBalance={(list ?? []).find((w) => w.id === selectedDeposit?.walletId)?.balance ?? 0}
      />
      <GroupRowSheet
        row={selectedGroupRow}
        open={selectedGroupRow !== null}
        onClose={() => setSelectedGroupRow(null)}
      />
    </section>
  );
}

function BookSummary({
  hasWallet = false,
  wallets,
}: {
  hasWallet?: boolean;
  wallets?: WalletDetailView[];
}): JSX.Element {
  return (
    <>
      <BookTotal />
      <BookPeople hasWallet={hasWallet} wallets={wallets} />
      <BookBudgets show={hasWallet} />
      <BookRecent limit={5} />
    </>
  );
}

/**
 * The main screen at `/trips`: today's Home, or the spending book once the person has turned it on.
 * One component for both, so flipping the setting changes the screen in place: the account menu that holds the
 * switch stays open and keeps the focus.
 */
export function MainScreen({ book }: { book: boolean }): JSX.Element {
  const t = useT();
  const wide = useIsWide();
  // The quick-expense lists give way to "Giao dịch gần đây" once there is a wallet to show it in;
  // before the first wallet they stay, as DESIGN.md's empty state promises.
  const wallets = useWalletDetails({ enabled: book });
  const hasWallet = (wallets.data?.wallets.length ?? 0) > 0;
  return (
    <>
      {book && hasWallet && <EventShareSync />}
      <Home
        book={book && hasWallet}
        title={book ? t("book.title") : undefined}
        summary={book ? wide ? <BookPeople hasWallet={hasWallet} wallets={wallets.data?.wallets} /> : <BookSummary hasWallet={hasWallet} wallets={wallets.data?.wallets} /> : undefined}
        wideMain={
          book && wide ? (
            <>
              <BookTotal />
              <BookBudgets show={hasWallet} />
              <BookRecent limit={8} />
            </>
          ) : undefined
        }
        rightExtra={book ? <PersonalSettingsMenu /> : undefined}
      />
    </>
  );
}

export function SpendingBook(): JSX.Element {
  return <MainScreen book />;
}
