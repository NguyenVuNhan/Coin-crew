import type { JSX } from 'react';
import type { InboxImportGroup } from '@cc/core';
import { useT } from '@cc/web-i18n';
import { Button } from '@cc/web-ui/components/Button';
import { formatDayMonth } from '../../lib/scheduleWords';

export interface ImportGroupHeaderProps {
  group: InboxImportGroup;
  fineIds: string[];
  duplicateIds: string[];
  confirming?: boolean;
  skipping?: boolean;
  disabled?: boolean;
  onConfirmFine: (ids: string[]) => void;
  onSkipDuplicates: (ids: string[]) => void;
  onUndo: (importId: string) => void;
}

function formatDateRange(
  firstDate: string | null,
  lastDate: string | null,
): string | null {
  if (!firstDate && !lastDate) return null;
  if (firstDate && lastDate && firstDate !== lastDate) {
    return `${formatDayMonth(firstDate)}–${formatDayMonth(lastDate)}`;
  }
  return formatDayMonth(firstDate ?? lastDate!);
}

export function ImportGroupHeader({
  group,
  fineIds,
  duplicateIds,
  confirming = false,
  skipping = false,
  disabled = false,
  onConfirmFine,
  onSkipDuplicates,
  onUndo,
}: ImportGroupHeaderProps): JSX.Element {
  const t = useT();
  const providerLabel =
    group.provider === 'gemini'
      ? t('import.source.gemini')
      : t('import.source.sheet');
  const range = formatDateRange(group.firstDate, group.lastDate);
  const title = range ? `${providerLabel} · ${range}` : providerLabel;

  const countText =
    group.duplicateCount > 0
      ? t('import.groupSummary', {
          count: group.waiting,
          duplicates: group.duplicateCount,
        })
      : t('import.groupCount', { count: group.waiting });

  const tagsText =
    group.tags.length > 0
      ? t('import.groupTags', {
          tags: group.tags.map((tag) => `#${tag}`).join(' '),
        })
      : null;

  const subtitle = [countText, tagsText].filter(Boolean).join(' · ');
  const busy = disabled || confirming || skipping;

  return (
    <section
      data-testid="inbox-import-header"
      data-import-id={group.id}
      className="fsl-inbox-import-header rounded-xl bg-card p-4 flex flex-col gap-3"
    >
      <div className="flex flex-col gap-0.5 min-w-0">
        <h2 className="m-0 text-sm font-semibold text-foreground truncate">
          {title}
        </h2>
        <p className="m-0 text-xs text-muted-foreground tabular-nums">
          {subtitle}
        </p>
      </div>

      {(group.fineCount > 0 || group.duplicateCount > 0) && (
        <div className="flex flex-wrap items-center gap-2">
          {group.fineCount > 0 && (
            <Button
              variant="primary"
              data-testid="inbox-import-confirm-fine"
              disabled={busy || fineIds.length === 0}
              loading={confirming}
              onClick={() => onConfirmFine(fineIds)}
              className="min-h-11 px-4 text-xs"
            >
              {t('import.confirmFine', { count: group.fineCount })}
            </Button>
          )}
          {group.duplicateCount > 0 && (
            <Button
              variant="ghost"
              data-testid="inbox-import-skip-dupes"
              disabled={busy || duplicateIds.length === 0}
              loading={skipping}
              onClick={() => onSkipDuplicates(duplicateIds)}
              className="min-h-11 px-4 text-xs bg-muted text-foreground hover:bg-accent"
            >
              {t('import.skipDuplicates', { count: group.duplicateCount })}
            </Button>
          )}
        </div>
      )}

      <div className="flex justify-end">
        <Button
          variant="ghost"
          data-testid="inbox-import-undo"
          disabled={busy}
          onClick={() => onUndo(group.id)}
          className="min-h-11 px-3 text-xs text-danger border border-danger-soft hover:bg-danger-soft/50"
        >
          {t('import.undoAction')}
        </Button>
      </div>
    </section>
  );
}
