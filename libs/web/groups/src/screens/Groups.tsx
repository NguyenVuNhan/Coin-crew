import type { JSX } from 'react';
import { useT } from '@cc/web-i18n';
import { useMe } from '@cc/web-data-access/hooks';
import { useLedger } from '@cc/web-data-access/people';
import { Screen } from '@cc/web-shared/components/Screen';
import { AccountMenu } from '@cc/web-shared/components/AccountMenu';
import { FeedbackButton } from '@cc/web-shared/components/FeedbackButton';
import { InstallPill } from '@cc/web-shared/components/InstallPill';
import { MyTrips } from './MyTrips';

export function Groups(): JSX.Element {
  const t = useT();
  const meQuery = useMe();
  const user = meQuery.data?.user;
  const { ledger } = useLedger({ enabled: Boolean(user) });

  const addHref = ledger ? `/t/${ledger.tripId}/expenses/new` : '/trips';

  return (
    <Screen
      title={t('trips.title')}
      right={
        user ? (
          <>
            <FeedbackButton signedIn />
            <AccountMenu user={user} />
          </>
        ) : undefined
      }
      // Signed-out visitors get no nav: MyTrips sends them to the start page.
      nav={user ? { section: 'groups', addHref } : undefined}
    >
      <InstallPill />
      <MyTrips embedded />
    </Screen>
  );
}
