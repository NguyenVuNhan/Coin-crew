import { useEffect } from 'react';
import { Link, Navigate, useLocation, useSearchParams } from 'react-router';
import { applyInheritedLang } from '@cc/web-i18n';
import { useT } from '../copy';
import { useTripView } from '@cc/web-data-access/hooks';
import { nameOf } from '@cc/web-util/tripText';
import { useTrip } from '@cc/web-shared/lib/tripBase';
import { owedTransfers, waitingPayments } from '../lib/owe';
import { Screen } from '@cc/web-shared/components/Screen';
import { GuestSignIn } from '../components/GuestGate';
import { LanguageButton } from '@cc/web-ui/components/LanguageButton';
import { Button } from '@cc/web-ui/components/Button';
import { Amount } from '@cc/web-ui/components/Amount';
import { Avatar } from '@cc/web-ui/components/Avatar';
import { EmptyState } from '@cc/web-ui/components/EmptyState';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { Skeleton } from '@cc/web-ui/components/Skeleton';
import { Icon } from '@cc/web-ui/components/icons';
import { GroupedList } from '@cc/web-ui/components/GroupedList';

export function OweScreen() {
  const { tripId, base, viaLink, href } = useTrip();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const t = useT();

  const {
    view,
    error,
    isLoading,
    refetch,
  } = useTripView(tripId, 20000, { stopAfterMs: 15 * 60_000 });

  useEffect(() => {
    applyInheritedLang(searchParams.get('lang'), view?.trip.defaultLang);
  }, [searchParams, view?.trip.defaultLang]);

  // A guest only has their pay pages (a member on a link is moved to the trip's address), so while this page loads
  // or fails, back goes where the loaded page sends a guest: the name picker.
  const fallbackBack = viaLink || view?.me.kind === 'guest' ? href('/who') : tripId ? href() : undefined;

  if (error) {
    return (
      <Screen title={t('pay.titleGeneric')} back={fallbackBack} right={<LanguageButton />}>
        <InlineError error={error} onRetry={refetch} />
      </Screen>
    );
  }

  if (isLoading || !view) {
    return (
      <Screen title={t('pay.titleGeneric')} back={fallbackBack} right={<LanguageButton />}>
        <div className="fsl-owe__loading flex flex-col gap-4 py-2">
          <Skeleton height={80} radius="lg" />
          <Skeleton
            width={240}
            height={240}
            radius="lg"
            className="fsl-owe__skeleton-qr mx-auto"
          />
          <div className="fsl-owe__skeleton-rows flex flex-col gap-2">
            <Skeleton height={20} radius="sm" />
            <Skeleton height={20} radius="sm" />
            <Skeleton height={20} radius="sm" />
            <Skeleton height={20} radius="sm" />
          </div>
        </div>
      </Screen>
    );
  }

  // 1. Guest whose me.participantId is null, OR whose own row in view.people has status === 'left'
  if (view.me.kind === 'guest') {
    const myPerson = view.me.participantId ? view.people.find((p) => p.id === view.me.participantId) : null;
    if (view.me.participantId === null || myPerson?.status === 'left') {
      return (
        <Navigate
          replace
          to={href('/who') + '?next=' + encodeURIComponent(location.pathname + location.search)}
        />
      );
    }
  }

  // 2. Member on a link (viaLink)
  if (viaLink && view.me.kind === 'member') {
    const rest = location.pathname.slice(base.length) + location.search;
    return <Navigate replace to={`/t/${tripId}${rest}`} />;
  }

  // 3. view.trip.archived or me.kind === 'viewer'
  if (view.trip.archived || view.me.kind === 'viewer') {
    return <Navigate replace to={href()} />;
  }

  const transfers = owedTransfers(view);
  const waiting = waitingPayments(view);

  // 4. Exactly one owed transfer and no waiting payments
  if (transfers.length === 1 && waiting.length === 0) {
    const toId = transfers[0]!.toId;
    return <Navigate replace to={href(`/pay/${encodeURIComponent(toId)}`) + '?via=owe'} />;
  }

  // 5. Otherwise a Screen holding the grouped list / empty state and "See the group" button
  const myName = view.me.participantId ? nameOf(view, view.me.participantId) : '';
  const myPerson = view.me.participantId ? view.people.find((p) => p.id === view.me.participantId) : undefined;
  const guest = view.me.kind === 'guest';

  return (
    <Screen
      title={transfers.length > 0 ? t('owe.title', { name: myName }) : view.trip.name}
      // A guest only has their pay pages: back is the name picker.
      back={guest ? href('/who') : href()}
      right={<LanguageButton />}
    >
      <div className="fsl-owe flex flex-col gap-4">
        {guest && myName && (
          <div className="fsl-owe__identity flex items-center justify-between gap-3 rounded-xl bg-muted px-3.5 py-2">
            <div className="flex min-w-0 items-center gap-2.5">
              <Avatar name={myName} avatarUrl={myPerson?.avatarUrl} size="sm" />
              <span className="truncate text-sm font-medium text-foreground">
                {t('owe.viewingAs', { name: myName })}
              </span>
            </div>
            <Link
              to={href('/who')}
              className="fsl-owe__switch inline-flex min-h-11 shrink-0 items-center text-sm font-semibold text-primary no-underline hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-md px-1"
            >
              {t('owe.switch')}
            </Link>
          </div>
        )}
        {(transfers.length > 0 || waiting.length > 0) && (
          <GroupedList>
            {transfers.map((transfer, index) => {
              const toName = nameOf(view, transfer.toId);
              const toPerson = view.people.find((p) => p.id === transfer.toId);
              return (
                <div
                  key={transfer.toId}
                  className="fsl-owe__row flex min-h-11 items-center justify-between gap-3 px-4 py-3"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <Avatar name={toName} avatarUrl={toPerson?.avatarUrl} />
                    <div className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate text-base font-semibold text-foreground">
                        {toName}
                      </span>
                      <Amount value={transfer.amount} tone="danger" size="sm" />
                    </div>
                  </div>
                  <Button
                    variant={index === 0 ? 'primary' : 'secondary'}
                    href={href(`/pay/${encodeURIComponent(transfer.toId)}`)}
                    className="max-w-[45%]"
                  >
                    <span className="truncate">{t('owe.pay', { name: toName })}</span>
                  </Button>
                </div>
              );
            })}
            {waiting.map((payment) => {
              const toName = nameOf(view, payment.toId);
              return (
                <div
                  key={payment.id}
                  className="fsl-owe__waiting flex min-h-11 items-center justify-between gap-3 px-4 py-3"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <span
                      className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-warning-soft text-warning-foreground"
                      aria-hidden="true"
                    >
                      <Icon name="clock" size={20} />
                    </span>
                    <div className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate text-base font-semibold text-foreground">
                        {toName}
                      </span>
                      <span className="truncate text-sm font-medium text-warning-foreground">
                        {t('owe.waiting', { name: toName })}
                      </span>
                    </div>
                  </div>
                  <Amount value={payment.amountClaimed} className="shrink-0" />
                </div>
              );
            })}
          </GroupedList>
        )}

        {transfers.length === 0 && waiting.length === 0 && (
          <EmptyState
            className="fsl-owe__all-set"
            icon="circleCheck"
            title={t('owe.allSet')}
            body={t('owe.allSetBody', { trip: view.trip.name })}
            action={null}
          />
        )}

        {guest ? (
          <GuestSignIn pending={Boolean(view.me.hasPendingMembershipRequest)} pendingName={myName || undefined} />
        ) : (
          <Button variant="ghost" href={href()} className="fsl-owe__see-group">
            {t('owe.seeGroup')}
          </Button>
        )}
      </div>
    </Screen>
  );
}
