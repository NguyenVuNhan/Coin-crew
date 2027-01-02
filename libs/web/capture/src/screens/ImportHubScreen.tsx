import { useEffect, useState, type JSX, type ReactNode } from 'react';
import { Link } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { useMe } from '@cc/web-data-access/hooks';
import { Screen } from '@cc/web-shared/components/Screen';
import { Button } from '@cc/web-ui/components/Button';
import { GroupedList } from '@cc/web-ui/components/GroupedList';
import { Icon, type IconName } from '@cc/web-ui/components/icons';
import { Item, ItemContent, ItemDescription, ItemMedia, ItemTitle } from '@cc/web-ui/components/ui/item';
import { formatDayMonthYear, todayLocal } from '@cc/web-util/localDate';
import { ImportHistoryList } from '../components/import/ImportHistoryList';
import { DeleteCheckModal } from '../components/pictures/DeleteCheckModal';
import { ToUpdateRow } from '../components/ToUpdateRow';
import { useT } from '../copy';
import { clearPictureCaches } from '../data/bankImports';
import { useCaptureKeys } from '../data/captureKeys';
import { useImports } from '../data/imports';

function ImportSection({ heading, children }: { heading: string; children: ReactNode }): JSX.Element {
  return (
    <section>
      <h2 className="mb-2 px-1 text-sm font-semibold text-muted-foreground">{heading}</h2>
      <GroupedList>{children}</GroupedList>
    </section>
  );
}

function ImportMethod({
  title, description, icon, to, testId,
}: {
  title: string;
  description?: string;
  icon: IconName;
  to: string;
  testId: string;
}): JSX.Element {
  return (
    <Item asChild className="min-h-11 flex-nowrap gap-3 rounded-none border-0 py-3 hover:bg-accent focus-visible:ring-inset">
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
  );
}

export function ImportHubScreen(): JSX.Element {
  const t = useT();
  const client = useQueryClient();
  const me = useMe();
  const imports = useImports();
  const keys = useCaptureKeys();
  const [deletingAll, setDeletingAll] = useState(false);
  const accessOff = Boolean(me.data?.user && !me.data.pictureImport);
  useEffect(() => {
    if (accessOff) clearPictureCaches(client);
  }, [accessOff, client]);
  // A check is kept while anything of it is left.
  const history = (imports.data?.imports ?? []).filter((i) => !i.check || me.data?.pictureImport);
  const kept = history.some((i) => i.check && !(i.check.removed && i.check.read === 0));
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
        <ImportSection heading={t('importHub.catchUp')}>
          {me.data?.pictureImport && (
            <ImportMethod
              title={t('pictures.row')}
              description={t('pictures.rowBody')}
              icon="camera"
              to="/import/pictures"
              testId="import-hub-pictures"
            />
          )}
          <ImportMethod
            title={t('importHub.sheet')}
            description={t('importHub.sheetBody')}
            icon="file-spreadsheet"
            to="/inbox/import"
            testId="import-hub-sheet"
          />
          <ToUpdateRow inHub />
        </ImportSection>
        <ImportSection heading={t('importHub.fromNow')}>
          <ImportMethod
            title={t('importHub.auto')}
            description={autoState}
            icon="zap"
            to="/settings/capture"
            testId="import-hub-auto"
          />
        </ImportSection>
        <ImportHistoryList imports={history} />
        {kept && (
          <Button variant="ghost" className="min-h-11 self-start text-danger" onClick={() => setDeletingAll(true)}>
            {t('pictures.deleteAll')}
          </Button>
        )}
        <DeleteCheckModal importId={deletingAll ? 'all' : null} onClose={() => setDeletingAll(false)} />
      </div>
    </Screen>
  );
}

export default ImportHubScreen;
