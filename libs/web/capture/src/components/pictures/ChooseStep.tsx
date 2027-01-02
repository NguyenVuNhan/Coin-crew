import type { JSX } from 'react';
import { useWalletDetails } from '@cc/web-data-access/personalMoney';
import { formatDayMonth } from '@cc/web-shared/lib/scheduleWords';
import { Button } from '@cc/web-ui/components/Button';
import { InlineError, ownError, ownLoadError } from '@cc/web-ui/components/InlineError';
import { Skeleton } from '@cc/web-ui/components/Skeleton';
import { cn } from '@cc/web-ui/lib/utils';
import { useT } from '../../copy';
import { useCheckedUpTo } from '../../data/bankImports';
import { UnreadMessages } from './UnreadMessages';
import type { PictureImport } from '../../lib/pictureImport';

/** What happened the last time pictures were chosen. */
function Notices({ p, onStay }: { p: PictureImport; onStay?: () => void }): JSX.Element {
  const t = useT();
  return (
    <>
      {p.crashed && <InlineError error={ownError(t('pictures.crashed'))} />}
      {p.error === 'download' && (
        <InlineError error={ownLoadError(t('pictures.downloadFailed'))} onRetry={p.retryRead} />
      )}
      {p.error === 'memory' && <InlineError error={ownError(t('pictures.memory'))} />}
      {p.error === 'start' && <InlineError error={ownError(t('pictures.unsupported'))} />}
      {p.unknown.map((n) => (
        <InlineError key={n} error={ownError(t('pictures.unknown', { n }))} />
      ))}
      {p.unknown.length > 0 && p.progress.done === p.progress.total && p.progress.found === 0 && (
        <p role="status" className="m-0 text-sm">{t('pictures.noneFound')}</p>
      )}
      {p.unread > 0 && <UnreadMessages count={p.unread} messages={p.skippedDetails} onStay={onStay} />}
    </>
  );
}

/** How far back the next pictures need to go, for each wallet that was checked before. */
function CheckedUpTo(): JSX.Element | null {
  const t = useT();
  const marks = useCheckedUpTo(true).data?.marks ?? [];
  const wallets = useWalletDetails({ enabled: marks.length > 1 }).data?.wallets;
  if (!marks.length) return null;
  return (
    <div className="flex flex-col gap-1 rounded-xl bg-card p-4 text-sm tabular-nums" data-testid="pictures-checked-up-to">
      {marks.map(({ walletId, at }) => {
        const when = `${formatDayMonth(at.slice(0, 10))}, ${at.slice(11, 16)}`;
        const wallet = marks.length > 1 ? wallets?.find((w) => w.id === walletId)?.name : undefined;
        return (
          <p key={walletId} className="m-0">
            {wallet ? t('pictures.onlyBackWallet', { wallet, when }) : t('pictures.onlyBack', { when })}
          </p>
        );
      })}
    </div>
  );
}

/** The chooser, with what is kept said above the button every time. `adding`: to a check that is open. */
export function ChooseStep({ p, adding = false, onStay }: { p: PictureImport; adding?: boolean; onStay?: () => void }): JSX.Element {
  const t = useT();
  const { support } = p;

  if (!support) return <Skeleton className="h-40 rounded-xl" />;

  const showPrivate = !adding || p.joined === null;
  const kept = (
    <p className={cn('m-0 px-1 text-muted-foreground', adding ? 'text-xs' : 'text-sm')} data-testid="pictures-private">
      {t('pictures.private')}
    </p>
  );

  return (
    <div className="flex flex-col gap-3">
      <Notices p={p} onStay={onStay} />
      {!support.ok ? (
        <p className="m-0 rounded-xl bg-card p-4 text-sm" data-testid="pictures-unsupported">
          {t('pictures.unsupported')}
        </p>
      ) : (
        <>
          {!adding && <p className="m-0 px-1 text-base" data-testid="pictures-how">{t('pictures.howTo')}</p>}
          {!adding && <CheckedUpTo />}
          {!adding && kept}
          {!support.downloaded && (
            <p className="m-0 px-1 text-sm font-semibold tabular-nums" data-testid="pictures-download">
              {t('pictures.download', { size: Math.round(support.downloadBytes / 1_000_000) })}
            </p>
          )}
          <Button
            variant={adding ? 'secondary' : 'primary'}
            block
            data-testid="pictures-choose"
            onClick={() => void p.choose()}
          >
            {t(!support.downloaded ? 'pictures.start' : adding ? 'pictures.add' : 'pictures.choose')}
          </Button>
          {/* On a result opened later or on another device, what is kept stands below the button. */}
          {adding && showPrivate && kept}
          {!adding && <a
            href="/reader/v1/LICENSES.txt"
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-h-11 items-center self-center rounded-full px-3 text-sm text-muted-foreground underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {t('pictures.licences')}
          </a>}
        </>
      )}
    </div>
  );
}
