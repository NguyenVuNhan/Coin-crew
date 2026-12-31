import type { JSX } from 'react';
import { Link } from 'react-router';
import { Screen } from '@cc/web-shared/components/Screen';
import { GroupedList } from '@cc/web-ui/components/GroupedList';
import { Icon, type IconName } from '@cc/web-ui/components/icons';
import { Item, ItemContent, ItemDescription, ItemMedia, ItemTitle } from '@cc/web-ui/components/ui/item';
import { formatDayMonthYear, todayLocal } from '@cc/web-util/localDate';
import { ImportHistoryList } from '../components/import/ImportHistoryList';
import { useT } from '../copy';
import { useCaptureKeys } from '../data/captureKeys';
import { useImports } from '../data/imports';

function ImportMethod({
  heading, title, description, icon, to, testId,
}: {
  heading: string;
  title: string;
  description?: string;
  icon: IconName;
  to: string;
  testId: string;
}): JSX.Element {
  return (
    <section>
      <h2 className="mb-2 px-1 text-sm font-semibold text-muted-foreground">{heading}</h2>
      <GroupedList>
        <Item asChild className="min-h-11 flex-nowrap gap-3 py-3 hover:bg-accent focus-visible:ring-inset">
          <Link to={to} data-testid={testId}>
            <ItemMedia className="size-10 self-center rounded-xl bg-secondary text-secondary-foreground group-has-data-[slot=item-description]/item:self-center group-has-data-[slot=item-description]/item:translate-y-0">
              <Icon name={icon} size={20} />
            </ItemMedia>
            <ItemContent className="min-w-0">
              <ItemTitle className="font-semibold">{title}</ItemTitle>
              {description && <ItemDescription>{description}</ItemDescription>}
            </ItemContent>
            <Icon name="chevronRight" size={16} className="shrink-0 text-muted-foreground" />
          </Link>
        </Item>
      </GroupedList>
    </section>
  );
}

export function ImportHubScreen(): JSX.Element {
  const t = useT();
  const imports = useImports();
  const keys = useCaptureKeys();
  let autoState: string | undefined;

  if (keys.isSuccess) {
    const latest = keys.data.keys.reduce<string | null>((last, key) => {
      if (key.lastUsedAt && (!last || key.lastUsedAt > last)) return key.lastUsedAt;
      return last;
    }, null);

    if (latest) {
      const usedAt = new Date(latest);
      const usedDay = todayLocal(usedAt);
      const when = usedDay === todayLocal()
        ? `${t('inbox.today').toLowerCase()}, ${usedAt.toTimeString().slice(0, 5)}`
        : formatDayMonthYear(usedDay);
      autoState = t('importHub.autoLast', { when });
    } else {
      autoState = t(keys.data.keys.length ? 'importHub.autoOn' : 'importHub.autoOff');
    }
  }

  return (
    <Screen title={t('importHub.title')} back="/trips">
      <div className="flex flex-col gap-5">
        <ImportMethod
          heading={t('importHub.catchUp')}
          title={t('importHub.sheet')}
          description={t('importHub.sheetBody')}
          icon="file-spreadsheet"
          to="/inbox/import"
          testId="import-hub-sheet"
        />
        <ImportMethod
          heading={t('importHub.fromNow')}
          title={t('importHub.auto')}
          description={autoState}
          icon="zap"
          to="/settings/capture"
          testId="import-hub-auto"
        />
        <ImportHistoryList imports={imports.data?.imports ?? []} />
      </div>
    </Screen>
  );
}

export default ImportHubScreen;
