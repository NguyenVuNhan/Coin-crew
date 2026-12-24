import { useId, type JSX } from 'react';
import { useT } from '@cc/web-i18n';
import { Avatar } from '@cc/web-ui/components/Avatar';
import { Icon } from '@cc/web-ui/components/icons';
import { Sheet } from '@cc/web-ui/components/Sheet';
import { cn } from '@cc/web-ui/lib/utils';

export type ChoAiDestination =
  | { kind: 'me' }
  | { kind: 'group'; tripId: string }
  | { kind: 'person'; key: string; name: string };

export interface ChoAiGroupOption {
  tripId: string;
  name: string;
  /** 'trip' | 'sport' | other preset; shown as the second line. */
  kindLabel: string;
  peopleCount: number | null;
  multiCurrency: boolean;
}

export interface ChoAiPersonOption {
  key: string;
  name: string;
  avatarUrl?: string | null;
}

export interface ChoAiPickerProps {
  open: boolean;
  onOpenChange(open: boolean): void;
  value: ChoAiDestination;
  onPick(next: ChoAiDestination): void;
  /** Book on: offer "Chỉ mình tôi". Book off and guests: false. */
  allowMe: boolean;
  groups: readonly ChoAiGroupOption[];
  people: readonly ChoAiPersonOption[];
  /** Thu tab: only "me" and people, no groups. */
  incomeOnly?: boolean;
  /** Book off: show the turn-on-the-Book line at the end. */
  showTurnOnBook?: boolean;
  onAddPerson?(): void;
}

const ROW_BASE =
  'min-h-14 w-full rounded-xl px-2 flex items-center gap-3 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

function groupInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return words
    .slice(0, 2)
    .map((w) => Array.from(w)[0] ?? '')
    .join('')
    .toUpperCase();
}

export function ChoAiPicker({
  open,
  onOpenChange,
  value,
  onPick,
  allowMe,
  groups,
  people,
  incomeOnly = false,
  showTurnOnBook = false,
  onAddPerson,
}: ChoAiPickerProps): JSX.Element {
  const t = useT();
  const groupsHeadingId = useId();
  const peopleHeadingId = useId();
  const visibleGroups = incomeOnly ? [] : groups;
  const hasPeopleSection = people.length > 0 || Boolean(onAddPerson);

  const pick = (next: ChoAiDestination) => {
    onPick(next);
    onOpenChange(false);
  };

  return (
    <Sheet open={open} onClose={() => onOpenChange(false)} title={t('choAi.title')}>
      <div className="flex flex-col gap-1">
        {allowMe && (
          <button
            type="button"
            data-testid="choai-me"
            aria-current={value.kind === 'me' ? 'true' : undefined}
            onClick={() => pick({ kind: 'me' })}
            className={cn(ROW_BASE, value.kind === 'me' ? 'bg-secondary' : 'hover:bg-muted')}
          >
            <span
              className="size-9 shrink-0 rounded-xl bg-muted text-foreground inline-flex items-center justify-center text-xs font-semibold"
              aria-hidden="true"
            >
              {t('trip.you')}
            </span>
            <span className="flex flex-col min-w-0">
              <span className="text-base font-semibold text-foreground truncate">{t('choAi.me')}</span>
              <span className="text-xs text-muted-foreground truncate">{t('choAi.meHint')}</span>
            </span>
          </button>
        )}

        {visibleGroups.length > 0 && (
          <div role="group" aria-labelledby={groupsHeadingId}>
            <div id={groupsHeadingId} className="px-1 pt-3 pb-1 text-xs font-semibold text-muted-foreground">
              {t('choAi.groups')}
            </div>
            {visibleGroups.map((g) => {
              const selected = value.kind === 'group' && value.tripId === g.tripId;
              const metaParts = [g.kindLabel];
              if (g.peopleCount !== null && g.peopleCount > 0) {
                metaParts.push(t('choAi.people', { n: g.peopleCount }));
              }
              if (g.multiCurrency) {
                metaParts.push(t('choAi.multiCurrency'));
              }
              const meta = metaParts.join(' · ');
              return (
                <button
                  key={g.tripId}
                  type="button"
                  data-testid={`choai-group-${g.tripId}`}
                  aria-current={selected ? 'true' : undefined}
                  onClick={() => pick({ kind: 'group', tripId: g.tripId })}
                  className={cn(ROW_BASE, selected ? 'bg-secondary' : 'hover:bg-muted')}
                >
                  <span
                    className="size-9 shrink-0 rounded-xl bg-secondary text-secondary-foreground inline-flex items-center justify-center text-xs font-semibold"
                    aria-hidden="true"
                  >
                    {groupInitials(g.name)}
                  </span>
                  <span className="flex flex-col min-w-0">
                    <span className="text-base font-semibold text-foreground truncate">{g.name}</span>
                    <span className="text-xs text-muted-foreground truncate">{meta}</span>
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {hasPeopleSection && (
          <div role="group" aria-labelledby={peopleHeadingId}>
            <div id={peopleHeadingId} className="px-1 pt-3 pb-1 text-xs font-semibold text-muted-foreground">
              {t('choAi.onePerson')}
            </div>
            {people.map((p) => {
              const selected = value.kind === 'person' && value.key === p.key;
              return (
                <button
                  key={p.key}
                  type="button"
                  data-testid={`choai-person-${p.key}`}
                  aria-current={selected ? 'true' : undefined}
                  onClick={() => pick({ kind: 'person', key: p.key, name: p.name })}
                  className={cn(ROW_BASE, selected ? 'bg-secondary' : 'hover:bg-muted')}
                >
                  <Avatar name={p.name} avatarUrl={p.avatarUrl} className="rounded-xl" />
                  <span className="flex flex-col min-w-0">
                    <span className="text-base font-semibold text-foreground truncate">{p.name}</span>
                    <span className="text-xs text-muted-foreground truncate">{t('choAi.quickLedger')}</span>
                  </span>
                </button>
              );
            })}
            {onAddPerson && (
              <button
                type="button"
                data-testid="choai-other-person"
                onClick={() => {
                  onAddPerson();
                  onOpenChange(false);
                }}
                className={cn(ROW_BASE, 'hover:bg-muted')}
              >
                <span
                  className="size-9 shrink-0 rounded-xl bg-muted text-muted-foreground inline-flex items-center justify-center"
                  aria-hidden="true"
                >
                  <Icon name="plus" size={18} />
                </span>
                <span className="text-base font-semibold text-foreground truncate">
                  {t('choAi.otherPerson')}
                </span>
              </button>
            )}
          </div>
        )}

        {visibleGroups.length === 0 && people.length === 0 && (
          <p className="px-1 pt-3 text-sm text-muted-foreground">{t('choAi.empty')}</p>
        )}

        {showTurnOnBook && (
          <p className="text-sm text-muted-foreground px-1 pt-3">{t('choAi.turnOnBook')}</p>
        )}
      </div>
    </Sheet>
  );
}
