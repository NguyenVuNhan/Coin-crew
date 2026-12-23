import type { JSX } from 'react';
import { useState } from 'react';
import { Link } from 'react-router';
import { formatMoneyCode, type BookActivityItem } from '@cc/core';
import { useT } from '@cc/web-i18n';
import { bookActivityLine, bookActivityMeta, bookChangeLines } from '@cc/web-util/activityText';
import { Button } from '@cc/web-ui/components/Button';
import { Icon, type IconName } from '@cc/web-ui/components/icons';
import { Pill } from '@cc/web-ui/components/Pill';
import { cn } from '@cc/web-ui/lib/utils';

const LINKABLE_ACTIONS = new Set<BookActivityItem['action']>([
  'entry_added',
  'entry_edited',
  'entry_restored',
  'entry_auto_added',
]);

function leadingIcon(item: BookActivityItem): { name: IconName; className: string } {
  const isDeleted = item.action === 'entry_deleted';
  const isUndone = item.action === 'batch_undone';
  const isImport = item.action === 'batch_added' && item.origin === 'import';
  const isAuto = item.action === 'entry_auto_added';

  if (isDeleted) {
    return { name: 'book-open', className: 'bg-muted text-muted-foreground' };
  }
  if (isUndone) {
    return { name: 'rotateCcw', className: 'bg-secondary text-secondary-foreground' };
  }
  if (isImport) {
    return { name: 'download', className: 'bg-secondary text-secondary-foreground' };
  }
  if (isAuto) {
    return { name: 'repeat', className: 'bg-secondary text-secondary-foreground' };
  }
  return { name: 'book-open', className: 'bg-secondary text-secondary-foreground' };
}

export interface BookActivityRowProps {
  item: BookActivityItem;
  today: string;
}

export function BookActivityRow({ item, today }: BookActivityRowProps): JSX.Element {
  const t = useT();
  const [expanded, setExpanded] = useState(false);

  const isDeleted = item.action === 'entry_deleted';
  const isAuto = item.action === 'entry_auto_added';
  const batch = item.details.batch;
  const changes = bookChangeLines(item, t);
  const icon = leadingIcon(item);

  const href =
    LINKABLE_ACTIONS.has(item.action) && item.exists && item.transactionId
      ? `/entries/${item.transactionId}`
      : undefined;

  const line = bookActivityLine(item, t);
  const meta = bookActivityMeta(item, t, today);

  const body = (
    <div className="flex min-w-0 flex-1 items-start gap-3">
      <span
        className={cn(
          'mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full',
          icon.className,
        )}
      >
        <Icon name={icon.name} size={16} />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={cn(
              'fsl-activity__line text-base font-medium [overflow-wrap:anywhere]',
              isDeleted ? 'text-muted-foreground line-through' : 'text-foreground',
            )}
          >
            {line}
          </span>
          {isDeleted && (
            <Pill tone="danger" className="shrink-0">
              {t('activity.book.deletedTag')}
            </Pill>
          )}
          {isAuto && (
            <Pill tone="accent" className="shrink-0">
              {t('activity.book.autoTag')}
            </Pill>
          )}
        </div>

        {changes.length > 0 && (
          <div className="flex flex-col gap-0.5">
            {changes.map((c, idx) => (
              <div
                key={`${c.label}-${idx}`}
                className="fsl-activity__change text-sm tabular-nums text-foreground [overflow-wrap:anywhere]"
              >
                <span className="text-muted-foreground">{c.label}: </span>
                {c.from !== null && (
                  <>
                    <span className="sr-only">{t('activity.book.srBefore')} </span>
                    <s>{c.from}</s>
                  </>
                )}
                {c.from !== null && c.to !== null && <span className="text-muted-foreground"> → </span>}
                {c.to !== null && (
                  <>
                    <span className="sr-only">{t('activity.book.srAfter')} </span>
                    <span className="font-semibold">{c.to}</span>
                  </>
                )}
              </div>
            ))}
          </div>
        )}

        <div className="fsl-activity__meta text-sm tabular-nums text-muted-foreground">
          {meta}
        </div>
      </div>
    </div>
  );

  return (
    <li className={cn('fsl-activity__row', !href && 'flex flex-col gap-1 px-4 py-3 min-h-11')}>
      {href ? (
        <Link
          to={href}
          className="flex min-h-11 items-center gap-3 px-4 py-3 text-foreground no-underline transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring motion-reduce:transition-none"
        >
          {body}
          <Icon name="chevronRight" size={18} className="shrink-0 text-muted-foreground" />
        </Link>
      ) : (
        <div className="flex items-start justify-between gap-2">
          {body}
          {batch && (
            <Button
              variant="ghost"
              aria-expanded={expanded}
              aria-label={t('activity.book.showEntries')}
              onClick={() => setExpanded((prev) => !prev)}
              className="min-h-11 min-w-11 shrink-0 p-0"
            >
              <Icon name={expanded ? 'chevronUp' : 'chevronDown'} size={18} />
            </Button>
          )}
        </div>
      )}

      {batch && expanded && (
        <div className="fsl-activity__batch ml-11 mt-1 flex flex-col gap-1.5 border-t border-border pt-2">
          {batch.preview.slice(0, 3).map((preview) => (
            <div
              key={preview.transactionId}
              className="flex items-center justify-between gap-3 text-sm"
            >
              <span className="truncate text-foreground">{preview.note?.trim() ? preview.note : t('activity.book.entryFallback')}</span>
              <span className="shrink-0 font-semibold tabular-nums text-foreground">
                {formatMoneyCode(preview.amount, preview.currency)}
              </span>
            </div>
          ))}
          <Link
            to="/transactions"
            className="mt-1 inline-flex min-h-11 items-center text-sm font-semibold text-primary no-underline hover:underline"
          >
            {t('activity.book.seeAll', { count: batch.count })}
          </Link>
        </div>
      )}
    </li>
  );
}
