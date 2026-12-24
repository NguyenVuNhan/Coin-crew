import { useState, useEffect, useRef } from 'react';
import { Link, useSearchParams } from 'react-router';
import type { TripView } from '@cc/core';
import { useT } from '@cc/web-i18n';
import { useTrip } from '@cc/web-shared/lib/tripBase';
import { apiSend, ApiClientError } from '@cc/web-data-access/client';
import { useQueryClient } from '@tanstack/react-query';
import { acceptProposal } from '@cc/web-data-access/people';
import { Button } from '@cc/web-ui/components/Button';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { useIsWide } from '@cc/web-util/media';
import { fundOf } from '../lib/fund';
import { nameOf } from '@cc/web-util/tripText';
import { useEntryState } from '@cc/web-shared/lib/navHistory';
import { Screen } from '@cc/web-shared/components/Screen';
import { LanguageButton } from '@cc/web-ui/components/LanguageButton';
import { BalanceCard, guestPayTarget } from '../components/BalanceCard';
import { FundPill } from '../components/FundPill';
import { LeaderboardWidget } from '../components/LeaderboardWidget';
import { TransfersSnackbar, YourTransfers, useTransfersState } from '../components/YourTransfers';
import { PaymentsList } from '../components/PaymentsList';
import { ExpenseList } from '../components/ExpenseList';
import { TripLayout } from '../components/TripLayout';
import { MyBankRow } from '../components/MyBankRow';
import type { Selection } from './TripRoute';
import { DetailsPanel, useDetailsSelection } from './DetailsPanel';
import { UpdatedTransactionsBanner } from '../components/UpdatedTransactionsBanner';
import { TripTabs } from '../components/TripTabs';
import { SignInButtons } from '@cc/web-shared/components/SignInButtons';
import { buttonVariants } from '@cc/web-ui/components/ui/button';
import { cn } from '@cc/web-ui/lib/utils';
import { FeedbackButton } from '@cc/web-shared/components/FeedbackButton';
import { DeletePendingBanner } from '../components/DeletePendingBanner';

export function GuestTrip({ view, selection = null }: { view: TripView; selection?: Selection | null }) {
  const t = useT();
  const wide = useIsWide();
  const { href } = useTrip(view.trip.id);
  const [activeTab, setActiveTab] = useEntryState<'expenses' | 'payments'>('tab', 'expenses');
  const { detail, open } = useDetailsSelection(view.trip.id, selection);
  // Held here, above the phone / layout A branch, so crossing 1024px keeps an open QR row and a pending tick (R-Z).
  const transfersState = useTransfersState(view);
  const hasExpenses = view.expenses.length > 0;
  // The feed is empty only with no expenses and no fund income (spec §7.4); only then does the empty state carry the add link.
  const hasFeed = hasExpenses || (fundOf(view)?.incomes.length ?? 0) > 0;
  // The API refuses every write on an archived trip, so the page offers none (no add, pay, bank prompt or membership request).
  const archived = view.trip.archived;
  const showsPay = hasExpenses && guestPayTarget(view) !== null && !(wide && detail !== null);

  const [searchParams, setSearchParams] = useSearchParams();
  const becomeMemberParam = searchParams.get('becomeMember') === '1';
  const [memberRequested, setMemberRequested] = useState(false);
  const requestedRef = useRef(false);
  // The join request failed (offline, a server fault): the banner shows the error with Try again.
  const [requestError, setRequestError] = useState<unknown>(null);
  // Someone already said this guest is the caller (a merge request): accepting it is the claim.
  const [proposal, setProposal] = useState<{ id: string; by: string } | null>(null);
  const [proposalBusy, setProposalBusy] = useState(false);
  const [proposalError, setProposalError] = useState<unknown>(null);
  const qc = useQueryClient();

  const myId = view.me.participantId;
  const myName = myId ? nameOf(view, myId) : '?';
  const myPerson = view.people.find((p) => p.id === myId);
  const myBalance = view.myBalance;
  // The server remembers a waiting claim, so the banner survives a reload.
  const isMemberRequested = memberRequested || Boolean(view.me.hasPendingMembershipRequest);

  // Shows the banner straight away and asks in the background; a failure takes the banner back down.
  const requestMembership = (participantId: string) => {
    requestedRef.current = true;
    setMemberRequested(true);
    setRequestError(null);
    apiSend(`/api/trips/${view.trip.id}/membership`, 'POST', { participantId }, view.trip.id).catch((err: unknown) => {
      if (err instanceof ApiClientError && err.code === 'PROPOSAL_PENDING' && typeof err.details.proposalId === 'string') {
        setMemberRequested(false);
        setProposal({ id: err.details.proposalId, by: typeof err.details.requestedByName === 'string' ? err.details.requestedByName : '' });
      } else if (err instanceof ApiClientError && err.code === 'ALREADY_CLAIMED') {
        setMemberRequested(true);
      } else {
        // Nothing was saved: let Try again, or opening the same link again, ask once more.
        requestedRef.current = false;
        setMemberRequested(false);
        setRequestError(err);
      }
    });
  };

  useEffect(() => {
    if (becomeMemberParam && isMemberRequested && !requestedRef.current) {
      // Already asked: drop the param without asking again.
      requestedRef.current = true;
      const nextParams = new URLSearchParams(searchParams);
      nextParams.delete('becomeMember');
      setSearchParams(nextParams, { replace: true });
      return;
    }
    if (
      becomeMemberParam &&
      !archived &&
      view.me.kind === 'guest' &&
      myId &&
      !requestedRef.current
    ) {
      const nextParams = new URLSearchParams(searchParams);
      nextParams.delete('becomeMember');
      setSearchParams(nextParams, { replace: true });
      requestMembership(myId);
    }
  }, [becomeMemberParam, isMemberRequested, archived, view.me.kind, myId, view.trip.id, searchParams, setSearchParams]);

  const addLink = (block: boolean) =>
    archived ? undefined : (
      <Link
        to={href('/expenses/new')}
        className={cn(
          'fsl-button',
          `fsl-button--${showsPay ? 'secondary' : 'primary'}`,
          block && 'fsl-button--block',
          buttonVariants({ variant: showsPay ? 'secondary' : 'default' }),
          block && 'w-full',
        )}
      >
        {t('trip.addExpense')}
      </Link>
    );

  const deleteAfter = view.trip.deleteAfter ?? null;
  const notice =
    archived && deleteAfter ? (
      <DeletePendingBanner
        tripId={view.trip.id}
        deleteAfter={deleteAfter}
        canCancel={false}
        showSpendingBookNote={false}
      />
    ) : archived ? (
      <p className="fsl-guest__notice m-0 px-4 py-3 bg-muted rounded-xl text-sm text-muted-foreground">
        {t('settings.archived')}
      </p>
    ) : null;

  const banner = (
    <div className="fsl-guest__banner bg-muted rounded-lg px-3 py-2 text-xs text-muted-foreground flex items-center gap-2">
      <span>{t('guest.viewingAs', { name: myName })}</span>
      <span className="fsl-guest__banner-dot text-muted-foreground">·</span>
      <Link
        to={href('/who')}
        className="fsl-guest__switch-link text-primary font-semibold no-underline hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm"
      >
        {t('guest.switch', { name: myName })}
      </Link>
    </div>
  );

  const balance = hasExpenses ? <BalanceCard view={view} /> : null;
  const fund = <FundPill view={view} />;

  // Always there (not only when someone owes the guest), so they can add details early; archived trips get none.
  const bankRow = <MyBankRow view={view} />;

  const transfers = hasExpenses || view.suggestions.length > 0 ? <YourTransfers view={view} state={transfersState} /> : null;

  const payments = (hintable: boolean) => (
    <PaymentsList
      view={view}
      selectedId={detail?.kind === 'payment' ? detail.id : undefined}
      onOpen={(id) => open('payment', id)}
      hintable={hintable}
    />
  );

  const expenses = (hintable: boolean, inHeading: boolean) => (
    <ExpenseList
      view={view}
      selectedId={detail?.kind === 'expense' ? detail.id : undefined}
      onOpen={(id) => open('expense', id)}
      onOpenIncome={(id) => open('income', id)}
      hintable={hintable}
      add={addLink(false)}
      addInHeading={inHeading}
    />
  );

  const footer = (
    <footer className="fsl-guest__footer flex items-center justify-center flex-wrap gap-2 mt-2 [&_.fsl-button]:px-2 [&_.fsl-button]:text-sm">
      <LanguageButton />
      {proposal ? (
        <div className="fsl-notice flex flex-col items-center gap-2 px-4 py-3 rounded-xl text-sm text-center bg-warning-soft text-warning-foreground" data-testid="proposal-claim-prompt">
          <span>{t('proposal.alreadySaid', { by: proposal.by })}</span>
          <Button
            variant="primary"
            data-testid="proposal-claim-accept"
            loading={proposalBusy}
            disabled={proposalBusy}
            onClick={async () => {
              setProposalBusy(true);
              setProposalError(null);
              try {
                await acceptProposal(proposal.id, qc);
                setProposal(null);
                setMemberRequested(true);
              } catch (err) {
                setProposalError(err);
              } finally {
                setProposalBusy(false);
              }
            }}
          >
            {t('proposal.accept')}
          </Button>
          {proposalError !== null && <InlineError error={proposalError} />}
        </div>
      ) : isMemberRequested ? (
        <div className="fsl-notice fsl-notice--accent px-4 py-3 rounded-xl text-sm text-center bg-secondary text-secondary-foreground">
          {t('guest.memberRequested')}
        </div>
      ) : requestError !== null && myId && !archived ? (
        <InlineError error={requestError} onRetry={() => requestMembership(myId)} className="fsl-member-request-error" />
      ) : (
        view.me.kind === 'guest' &&
        !archived && (
          <SignInButtons
            layout="inline"
            returnTo={href('?becomeMember=1')}
            labels={{ google: 'guest.becomeMember', zalo: 'guest.becomeMemberZalo' }}
          />
        )
      )}
    </footer>
  );

  return (
    <Screen
      title={view.trip.name}
      wide
      bottomBar={!wide && hasFeed ? addLink(true) : undefined}
      backInApp
      right={<FeedbackButton signedIn={false} testId="guest-feedback" />}
    >
      <div className="fsl-guest flex flex-col gap-4 py-4">
        {banner}
        {notice}
        <UpdatedTransactionsBanner view={view} />
        {!wide ? (
          <>
            <LeaderboardWidget view={view} />
            {balance}
            {fund}
            {bankRow}
            {transfers}
            <TripTabs activeTab={activeTab} onChange={setActiveTab} />
            {activeTab === 'expenses' ? expenses(true, false) : payments(true)}
          </>
        ) : (
          <TripLayout
            left={
              <>
                <LeaderboardWidget view={view} switching={selection !== null} />
                {fund}
                {expenses(true, true)}
                {payments(false)}
              </>
            }
            right={
              selection ? (
                <DetailsPanel view={view} selection={selection} />
              ) : (
                <>
                  {balance}
                  {bankRow}
                  {transfers}
                </>
              )
            }
          />
        )}
        {footer}
        <TransfersSnackbar view={view} state={transfersState} />
      </div>
    </Screen>
  );
}
