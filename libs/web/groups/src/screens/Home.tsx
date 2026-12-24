import type { JSX, ReactNode } from 'react';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useT } from '@cc/web-i18n';
import { useMe, useTripView } from '@cc/web-data-access/hooks';
import { useMyGroups } from '@cc/web-data-access/groups';
import { useLedger } from '@cc/web-data-access/people';
import { useIsWide } from '@cc/web-util/media';
import { homeDetailsFrom, ledgerDetailsPath, useOpenDetails, type HomeDetailKind } from '@cc/web-shared/lib/detailsNav';
import { useBack, useEntryState, useNavEntry } from '@cc/web-shared/lib/navHistory';
import { Screen } from '@cc/web-shared/components/Screen';
import { AccountMenu } from '@cc/web-shared/components/AccountMenu';
import { FeedbackButton } from '@cc/web-shared/components/FeedbackButton';
import { InstallPill } from '@cc/web-shared/components/InstallPill';
import { PushPill } from '../components/PushPill';
import { DeleteAccountPendingBanner } from '@cc/web-shared/components/DeleteAccountPendingBanner';
import { MergeRequestBanner } from '@cc/web-shared/components/MergeRequestBanner';
import { ProposalBanner } from '../components/ProposalBanner';
import { Button } from '@cc/web-ui/components/Button';
import { Card } from '@cc/web-ui/components/ui/card';
import { SkeletonList } from '@cc/web-ui/components/Skeleton';
import { Snackbar } from '@cc/web-ui/components/Snackbar';
import { TripTabs } from '../components/TripTabs';
import { ExpenseList } from '../components/ExpenseList';
import { PaymentsList } from '../components/PaymentsList';
import { TripLayout } from '../components/TripLayout';
import type { Selection } from './TripRoute';
import { DetailsPanel } from './DetailsPanel';
import { PeopleBalances, PeopleTotalCard } from '../components/PeopleSummary';

export interface HomeProps {
  title?: string;
  summary?: ReactNode;
  wideMain?: ReactNode;
  rightExtra?: ReactNode;
  book?: boolean;
}

export function Home({
  title,
  summary = (
    <>
      <PeopleTotalCard />
      <PeopleBalances />
    </>
  ),
  wideMain,
  rightExtra,
  book = false,
}: HomeProps = {}): JSX.Element {
  const t = useT();
  const navigate = useNavigate();
  const wide = useIsWide();
  const { depth, openedAs } = useNavEntry();
  const { goBack } = useBack('/trips');
  const meQuery = useMe();
  const user = meQuery.data?.user;

  const { ledger, isLoading: ledgerLoading } = useLedger({ enabled: !book });
  const { view: ledgerView, isLoading: ledgerViewLoading } = useTripView(book ? '' : (ledger?.tripId ?? ''), 0);
  const groupsQuery = useMyGroups({ enabled: !book && Boolean(user) });
  const [acceptedJoin, setAcceptedJoin] = useState(false);

  useEffect(() => {
    if (!acceptedJoin) return;
    const id = setTimeout(() => setAcceptedJoin(false), 4000);
    return () => clearTimeout(id);
  }, [acceptedJoin]);

  const [activeTab, setActiveTab] = useEntryState<'expenses' | 'payments'>('tab', 'expenses');
  // From 1024px the open transaction lives in the search params (`/trips?expense=<id>`), so Activity, an edit's
  // return and a deep link to a ledger item all land here with it open.
  const [searchParams, setSearchParams] = useSearchParams();
  const fromSearch = homeDetailsFrom(searchParams);
  const selection: Selection | null = wide ? fromSearch : null;
  const openDetails = useOpenDetails(ledger?.tripId ?? '');

  const select = useCallback(
    (kind: HomeDetailKind, id: string) => setSearchParams({ [kind]: id }, { replace: true }),
    [setSearchParams],
  );
  // Closing clears the main screen's own selection: no detour through the ledger's address.
  const closeDetails = useCallback(() => {
    const openedParams = openedAs ? new URL(openedAs, 'http://x').searchParams : null;
    const hasItemParam =
      openedParams !== null &&
      (openedParams.has('expense') || openedParams.has('payment') || openedParams.has('income'));
    if (depth > 0 && hasItemParam) {
      goBack();
      return;
    }
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const kind of ['expense', 'payment', 'income']) next.delete(kind);
        return next;
      },
      { replace: true },
    );
  }, [depth, openedAs, goBack, setSearchParams]);

  useEffect(() => {
    if (meQuery.isSuccess && user === null) {
      navigate('/', { replace: true });
    }
  }, [meQuery.isSuccess, user, navigate]);

  // Phones show details as a page of their own.
  const phoneDetail =
    !book && !wide && fromSearch && ledger
      ? ledgerDetailsPath(ledger.tripId, fromSearch.kind, fromSearch.id)
      : null;
  useEffect(() => {
    if (phoneDetail) navigate(phoneDetail, { replace: true });
  }, [phoneDetail, navigate]);

  const handleOpen = (kind: HomeDetailKind) => (id: string) => {
    if (wide && ledgerView) select(kind, id);
    else if (ledger) openDetails(kind, id);
  };
  const handleOpenExpense = handleOpen('expense');
  const handleOpenPayment = handleOpen('payment');
  const handleOpenIncome = handleOpen('income');

  const navProps = book
    ? { section: 'home' as const, addHref: '/entries/new?type=expense' }
    : ledger
      ? { section: 'home' as const, addHref: `/t/${ledger.tripId}/expenses/new` }
      : undefined;

  const incomingMerge = meQuery.data?.mergeRequests?.incoming?.[0];
  const joiningMerges = meQuery.data?.mergeRequests?.joining ?? [];
  const accountDeleteBanner = user?.deleteAfter ? (
    <DeleteAccountPendingBanner deleteAfter={user.deleteAfter} />
  ) : null;
  const banners = !book ? (
    <>
      {incomingMerge && <MergeRequestBanner key={incomingMerge.id} request={incomingMerge} />}
      {joiningMerges.map((req) => (
        <MergeRequestBanner
          key={req.id}
          request={req}
          onAccepted={() => setAcceptedJoin(true)}
        />
      ))}
      <ProposalBanner />
    </>
  ) : null;

  const hasNoGroups =
    groupsQuery.isSuccess &&
    groupsQuery.data.items.length === 0 &&
    groupsQuery.data.archivedCount === 0;
  const hasNoQuickExpenses =
    ledgerView !== undefined &&
    ledgerView.expenses.length === 0 &&
    ledgerView.payments.length === 0;
  const startGroupCard =
    !book && hasNoGroups && hasNoQuickExpenses ? (
      <Card
        data-testid="home-start-group"
        className="fsl-home__start-group rounded-xl bg-card p-5 border border-border shadow-none ring-0 flex flex-col items-start gap-3 text-left w-full text-card-foreground"
      >
        <div className="flex flex-col gap-1">
          <h2 className="fsl-home__start-group-title m-0 text-base font-semibold text-foreground">
            {t('home.startGroupTitle')}
          </h2>
          <p className="fsl-home__start-group-body m-0 text-sm text-muted-foreground">
            {t('home.startGroupBody')}
          </p>
        </div>
        <Button variant="primary" block href="/trips/new">
          {t('home.startGroupCta')}
        </Button>
      </Card>
    ) : null;

  const groupLists = book ? null : (
    ledgerLoading || ledgerViewLoading ? (
      <SkeletonList rows={4} />
    ) : ledgerView ? (
      <>
        <ExpenseList
          view={ledgerView}
          selectedId={selection?.kind === 'expense' ? selection.id : undefined}
          onOpen={handleOpenExpense}
          onOpenIncome={handleOpenIncome}
          hintable={true}
        />
        <PaymentsList
          view={ledgerView}
          selectedId={selection?.kind === 'payment' ? selection.id : undefined}
          onOpen={handleOpenPayment}
          hintable={false}
        />
      </>
    ) : null
  );

  return (
    <Screen
      title={title ?? t('home.title')}
      right={
        user ? (
          <>
            {rightExtra}
            <FeedbackButton signedIn />
            <AccountMenu user={user} />
          </>
        ) : undefined
      }
      wide
      nav={navProps}
    >
      {wide ? (
        <div className="fsl-home flex flex-col gap-4 py-4">
          <InstallPill />
          <PushPill />
          {accountDeleteBanner}
          {banners}
          <TripLayout
            left={
              wideMain !== undefined ? (
                wideMain
              ) : (
                <>
                  {startGroupCard}
                  {groupLists}
                </>
              )
            }
            right={
              selection && ledgerView ? (
                <DetailsPanel view={ledgerView} selection={selection} onClose={closeDetails} />
              ) : wideMain !== undefined && !book ? (
                <>
                  {summary}
                  {groupLists}
                </>
              ) : (
                summary
              )
            }
          />
        </div>
      ) : (
        <div className="fsl-home flex flex-col gap-4 py-4">
          <InstallPill />
          <PushPill />
          {accountDeleteBanner}
          {banners}
          {startGroupCard}
          {summary}
          {!book && (
            <>
              <TripTabs activeTab={activeTab} onChange={setActiveTab} />
              {ledgerLoading || ledgerViewLoading ? (
                <SkeletonList rows={3} />
              ) : ledgerView ? (
                activeTab === 'expenses' ? (
                  <ExpenseList
                    view={ledgerView}
                    onOpen={handleOpenExpense}
                    onOpenIncome={handleOpenIncome}
                    hintable={true}
                  />
                ) : (
                  <PaymentsList
                    view={ledgerView}
                    onOpen={handleOpenPayment}
                    hintable={true}
                  />
                )
              ) : null}
            </>
          )}
        </div>
      )}
      {!book && acceptedJoin && <Snackbar message={t('join.accepted')} />}
    </Screen>
  );
}
