import type { JSX, Ref } from 'react';
import type { PersonView } from '@cc/core';
import { cn } from '@cc/web-ui/lib/utils';
import { useT } from '@cc/web-i18n';
import { Avatar } from '@cc/web-ui/components/Avatar';
import { Icon } from '@cc/web-ui/components/icons';

export interface SplitBetweenSummary {
  primary: string;
  secondary?: string | null;
  tone?: 'neutral' | 'success' | 'danger';
  secondaryTone?: 'neutral' | 'danger';
  singleLine?: boolean;
  testId?: string;
}

export interface SplitBetweenProps {
  people: readonly PersonView[];
  chosen: ReadonlySet<string>;
  me: string | null;
  onOpen(): void;
  /** Nobody chosen is allowed (the entry page's "Chia với ai?"): no error under the line. */
  optional?: boolean;
  /** Optional plain-language outcome summary to restate instead of the default label + names. */
  summary?: SplitBetweenSummary | null;
  /** Replace the "Change" text link with a 44px UserPlus icon button (whole row stays clickable). */
  useIconAction?: boolean;
  /** Section heading label used in the accessible name when a summary is displayed. */
  headingLabel?: string;
  /** Ref forwarded to the row button so callers can move focus back to it. */
  buttonRef?: Ref<HTMLButtonElement>;
}

/** The line above the split picker that says who the bill is split between; tapping it opens the sheet. */
export function SplitBetween({
  people,
  chosen,
  me,
  onOpen,
  optional = false,
  summary = null,
  useIconAction = false,
  headingLabel,
  buttonRef,
}: SplitBetweenProps): JSX.Element {
  const t = useT();
  const inGroup = people.filter((p) => chosen.has(p.id));
  const n = inGroup.length;
  const total = people.length;
  const nameList = inGroup.map((p) => (p.id === me ? t('splitBetween.you') : p.name));
  const names = nameList.join(', ');
  const spokenNames =
    nameList.length > 3
      ? `${nameList.slice(0, 3).join(', ')} ${t('splitBetween.andMore', { n: nameList.length - 3 })}`
      : names;
  const label = optional
    ? n > 0
      ? t('splitBetween.count', { n })
      : null
    : n > 0 && n === total
      ? t('splitBetween.everyone', { n })
      : t('splitBetween.label', { n, total });
  const ariaLabel = summary
    ? `${headingLabel ?? label ?? t('splitBetween.empty')}: ${summary.primary}`
    : t('splitBetween.aria', {
        label: label ?? t('splitBetween.empty'),
        names: spokenNames || t('splitBetween.none'),
      });

  const content = (
    <>
      {inGroup.length > 0 && (
        <span className={cn('fsl-split-between__avatars flex shrink-0 -space-x-2')} aria-hidden="true">
          {inGroup.slice(0, 3).map((p) => (
            <Avatar key={p.id} name={p.name} avatarUrl={p.avatarUrl} size="sm" className="ring-2 ring-card" />
          ))}
        </span>
      )}
      <span className={cn('fsl-split-between__text flex flex-col flex-1 min-w-0')}>
        {summary ? (
          <>
            <span
              data-testid={summary.testId}
              className={cn(
                'fsl-split-between__names text-base font-semibold tabular-nums leading-snug',
                summary.singleLine && 'truncate',
                summary.tone === 'success'
                  ? 'text-success'
                  : summary.tone === 'danger'
                    ? 'text-danger'
                    : 'text-foreground',
              )}
            >
              {summary.primary}
            </span>
            {summary.secondary && (
              <span
                className={cn(
                  'fsl-split-between__label text-sm tabular-nums',
                  summary.secondaryTone === 'danger' ? 'text-danger' : 'text-muted-foreground',
                )}
              >
                {summary.secondary}
              </span>
            )}
          </>
        ) : (
          <>
            {label !== null && (
              <span className={cn('fsl-split-between__label text-sm text-muted-foreground')}>{label}</span>
            )}
            <span className={cn('fsl-split-between__names text-base font-medium text-foreground truncate')}>
              {n > 0 ? names : t('splitBetween.none')}
            </span>
          </>
        )}
      </span>
    </>
  );

  return (
    <div className={cn('fsl-split-between', !optional && 'mb-3')}>
      {useIconAction ? (
        // One button for the whole row (screen readers get one named control); the round icon marks the action.
        <button
          ref={buttonRef}
          type="button"
          className={cn(
            'fsl-split-between__button flex items-center gap-3 w-full min-h-12 p-3 bg-card border border-border rounded-xl text-foreground text-left cursor-pointer hover:bg-muted/50 transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          )}
          aria-label={ariaLabel}
          onClick={onOpen}
        >
          {content}
          <span
            aria-hidden="true"
            className="fsl-split-between__action inline-flex items-center justify-center size-11 -my-1.5 -mr-1.5 shrink-0 rounded-full bg-secondary text-secondary-foreground"
          >
            <Icon name="userPlus" size={20} />
          </span>
        </button>
      ) : (
        <button
          ref={buttonRef}
          type="button"
          className={cn(
            'fsl-split-between__button flex items-center gap-3 w-full min-h-12 p-3 bg-card border border-border rounded-xl text-foreground text-left cursor-pointer hover:bg-muted/50 transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          )}
          aria-label={ariaLabel}
          onClick={onOpen}
        >
          {content}
          <span className={cn('fsl-split-between__change shrink-0 text-sm font-semibold text-primary')} aria-hidden="true">
            {t('splitBetween.change')}
          </span>
        </button>
      )}
      {n === 0 && !optional && (
        <p role="alert" className={cn('fsl-split-between__error mt-2 text-sm text-danger')}>
          {t('splitError.NO_PARTICIPANTS')}
        </p>
      )}
    </div>
  );
}
