import type { Dispatch, JSX, SetStateAction } from 'react';
import { Link } from 'react-router';
import type { PersonView } from '@cc/core';
import { Avatar } from '@cc/web-ui/components/Avatar';
import { Pill } from '@cc/web-ui/components/Pill';
import { Icon } from '@cc/web-ui/components/icons';
import { Input } from '@cc/web-ui/components/ui/input';
import { Label } from '@cc/web-ui/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@cc/web-ui/components/ui/popover';
import { cn } from '@cc/web-ui/lib/utils';
import { useT } from '../../copy';
import type { SportGuestState } from './sportInputs';

export interface SportPersonRowProps {
  person: PersonView;
  me: string | null;
  isPlanningMode: boolean;
  backIds: Set<string>;
  href: (path?: string) => string;
  isAdminOrOrganiser: boolean;
  genderPopoverId: string | null;
  setGenderPopoverId: Dispatch<SetStateAction<string | null>>;
  badgeText: string;
  handleUpdateGender: (personId: string, gender: 'M' | 'F') => Promise<void>;
  openDrawerId: string | null;
  setOpenDrawerId: Dispatch<SetStateAction<string | null>>;
  displayShare: (amt: number | undefined) => string;
  shareAmount: number | undefined;
  guest: SportGuestState;
  setSportGuests: Dispatch<SetStateAction<Record<string, SportGuestState>>>;
}

/** One person in a sport session: their gender, guests and share. */
export function SportPersonRow({
  person,
  me,
  isPlanningMode,
  backIds,
  href,
  isAdminOrOrganiser,
  genderPopoverId,
  setGenderPopoverId,
  badgeText,
  handleUpdateGender,
  openDrawerId,
  setOpenDrawerId,
  displayShare,
  shareAmount,
  guest,
  setSportGuests,
}: SportPersonRowProps): JSX.Element {
  const t = useT();
  return (
    <div
      className={cn(
        'fsl-split-row fsl-split-row--sport flex flex-col items-stretch gap-3 px-4 py-2 border-b border-border last:border-b-0 min-h-[52px]',
      )}
      data-testid={`split-row-${person.name}`}
    >
      <div className={cn('fsl-split-row__main flex items-center gap-3 min-h-[52px] w-full')}>
        <Avatar name={person.name} avatarUrl={person.avatarUrl} size="sm" />
        <span className={cn('fsl-split-row__name flex-1 min-w-0 font-semibold text-base text-foreground truncate')}>
          {person.id === me
            ? t('expenseForm.me', { name: person.name })
            : person.name}
        </span>
        {person.status === 'left' && <Pill tone="neutral">{t('people.leftBadge')}</Pill>}
        {isPlanningMode && backIds.has(person.id) && (
          <Link
            to={href('/awards')}
            className="fsl-back-pill inline-flex min-h-11 items-center shrink-0 animate-[fsl-tap-pop_260ms_ease-out] motion-reduce:animate-none"
            data-testid={`back-pill-${person.id}`}
          >
            <Pill tone="success">{t('turnout.back')}</Pill>
          </Link>
        )}

        {isAdminOrOrganiser ? (
          <Popover
            open={genderPopoverId === person.id}
            onOpenChange={(open) => setGenderPopoverId(open ? person.id : null)}
          >
            {/* Gender pill look (DESIGN.md); the label leads with the visible slots so a screen reader says them too. */}
            <PopoverTrigger asChild>
            <button
              type="button"
              className={cn(
                // The gender pill's look (DESIGN.md): a 28px Muted Fill pill whose invisible ::after makes the tap area 44px.
                'fsl-sport-badge fsl-sport-badge--interactive relative inline-flex items-center h-7 px-2.5 rounded-full border-0 bg-muted text-foreground text-sm font-semibold tabular-nums shrink-0 cursor-pointer select-none after:absolute after:-inset-x-1 after:-inset-y-2 after:content-[\'\'] outline-none focus-visible:ring-2 focus-visible:ring-ring',
              )}
              data-testid={`gender-badge-${person.id}`}
              aria-label={`${badgeText} · ${t('sport.editGender')}`}
            >
              {badgeText}
            </button>
            </PopoverTrigger>
              <PopoverContent
                align="start"
                collisionPadding={8}
                className={cn('fsl-gender-popover w-auto flex-row gap-1 p-1 rounded-xl')}
                aria-label={t('sport.editGender')}
              >
                <button
                  type="button"
                  className={cn(
                    'fsl-gender-popover__btn inline-flex items-center gap-1.5 px-3 py-1 min-h-11 bg-transparent border border-border rounded-lg text-sm font-medium text-foreground cursor-pointer hover:bg-muted transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  )}
                  onClick={() => handleUpdateGender(person.id, 'M')}
                >
                  <Icon name="mars" size={14} />
                  <span>{t('people.genderMale')}</span>
                </button>
                <button
                  type="button"
                  className={cn(
                    'fsl-gender-popover__btn inline-flex items-center gap-1.5 px-3 py-1 min-h-11 bg-transparent border border-border rounded-lg text-sm font-medium text-foreground cursor-pointer hover:bg-muted transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  )}
                  onClick={() => handleUpdateGender(person.id, 'F')}
                >
                  <Icon name="venus" size={14} />
                  <span>{t('people.genderFemale')}</span>
                </button>
              </PopoverContent>
          </Popover>
        ) : (
          <span className={cn('fsl-sport-badge inline-flex items-center px-2 py-0.5 rounded-full bg-muted text-muted-foreground text-xs font-medium tabular-nums shrink-0')}>{badgeText}</span>
        )}

        <button
          type="button"
          className={cn(
            'fsl-sport-share-btn inline-flex items-center gap-1.5 min-h-11 px-3 py-1 bg-transparent border border-border rounded-xl text-base font-semibold tabular-nums text-foreground cursor-pointer shrink-0 hover:bg-muted transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring',
          )}
          data-testid={`sport-share-btn-${person.id}`}
          aria-expanded={openDrawerId === person.id}
          onClick={() =>
            setOpenDrawerId(openDrawerId === person.id ? null : person.id)
          }
        >
          {!isPlanningMode && <span>{displayShare(shareAmount ?? 0)}</span>}
          <Icon name="edit" size={14} />
        </button>
      </div>

      {openDrawerId === person.id && (
        <div className={cn('fsl-sport-drawer flex flex-col gap-3 p-3 bg-muted rounded-xl mt-2 w-full')}>
          <div className={cn('fsl-sport-drawer__guest-section flex flex-col gap-2', !isPlanningMode && 'pb-2 border-b border-border')}>
            <div className={cn('fsl-sport-drawer__title text-sm font-semibold text-foreground mb-1')}>{t('sport.bringsGuest')}</div>
            <div className={cn('fsl-sport-drawer__stepper-row flex items-center justify-between gap-2')}>
              <div className={cn('fsl-sport-drawer__stepper-label flex items-center gap-2 text-sm text-foreground')}>
                <Icon name="venus" size={16} className={cn('fsl-sport-rule-icon--female text-muted-foreground shrink-0')} />
                <span>{t('sport.femaleGuest')}</span>
              </div>
              <div className={cn('fsl-sport-drawer__stepper inline-flex items-center gap-2')}>
                <button
                  type="button"
                  className={cn(
                    'fsl-stepper-btn flex items-center justify-center size-11 border border-border bg-card rounded-xl text-base font-semibold text-foreground cursor-pointer p-0 disabled:opacity-40 disabled:cursor-not-allowed outline-none focus-visible:ring-2 focus-visible:ring-ring hover:not-disabled:bg-accent transition-colors',
                  )}
                  aria-label={`Decrease female guest for ${person.name}`}
                  disabled={guest.guestFemaleSlots <= 0}
                  onClick={() => {
                    setSportGuests((prev) => ({
                      ...prev,
                      [person.id]: {
                        ...prev[person.id]!,
                        guestFemaleSlots: Math.max(0, prev[person.id]!.guestFemaleSlots - 1),
                      },
                    }));
                  }}
                >
                  −
                </button>
                <span className={cn('fsl-stepper-count text-base font-semibold tabular-nums min-w-6 text-center text-foreground')} data-testid={`guest-f-${person.id}`}>
                  {guest.guestFemaleSlots}
                </span>
                <button
                  type="button"
                  className={cn(
                    'fsl-stepper-btn flex items-center justify-center size-11 border border-border bg-card rounded-xl text-base font-semibold text-foreground cursor-pointer p-0 disabled:opacity-40 disabled:cursor-not-allowed outline-none focus-visible:ring-2 focus-visible:ring-ring hover:not-disabled:bg-accent transition-colors',
                  )}
                  aria-label={`Increase female guest for ${person.name}`}
                  disabled={guest.guestFemaleSlots >= 20}
                  onClick={() => {
                    setSportGuests((prev) => ({
                      ...prev,
                      [person.id]: {
                        ...prev[person.id]!,
                        guestFemaleSlots: Math.min(20, prev[person.id]!.guestFemaleSlots + 1),
                      },
                    }));
                  }}
                >
                  +
                </button>
              </div>
            </div>

            <div className={cn('fsl-sport-drawer__stepper-row flex items-center justify-between gap-2')}>
              <div className={cn('fsl-sport-drawer__stepper-label flex items-center gap-2 text-sm text-foreground')}>
                <Icon name="mars" size={16} className={cn('fsl-sport-rule-icon--male text-muted-foreground shrink-0')} />
                <span>{t('sport.maleGuest')}</span>
              </div>
              <div className={cn('fsl-sport-drawer__stepper inline-flex items-center gap-2')}>
                <button
                  type="button"
                  className={cn(
                    'fsl-stepper-btn flex items-center justify-center size-11 border border-border bg-card rounded-xl text-base font-semibold text-foreground cursor-pointer p-0 disabled:opacity-40 disabled:cursor-not-allowed outline-none focus-visible:ring-2 focus-visible:ring-ring hover:not-disabled:bg-accent transition-colors',
                  )}
                  aria-label={`Decrease male guest for ${person.name}`}
                  disabled={guest.guestMaleSlots <= 0}
                  onClick={() => {
                    setSportGuests((prev) => ({
                      ...prev,
                      [person.id]: {
                        ...prev[person.id]!,
                        guestMaleSlots: Math.max(0, prev[person.id]!.guestMaleSlots - 1),
                      },
                    }));
                  }}
                >
                  −
                </button>
                <span className={cn('fsl-stepper-count text-base font-semibold tabular-nums min-w-6 text-center text-foreground')} data-testid={`guest-m-${person.id}`}>
                  {guest.guestMaleSlots}
                </span>
                <button
                  type="button"
                  className={cn(
                    'fsl-stepper-btn flex items-center justify-center size-11 border border-border bg-card rounded-xl text-base font-semibold text-foreground cursor-pointer p-0 disabled:opacity-40 disabled:cursor-not-allowed outline-none focus-visible:ring-2 focus-visible:ring-ring hover:not-disabled:bg-accent transition-colors',
                  )}
                  aria-label={`Increase male guest for ${person.name}`}
                  disabled={guest.guestMaleSlots >= 20}
                  onClick={() => {
                    setSportGuests((prev) => ({
                      ...prev,
                      [person.id]: {
                        ...prev[person.id]!,
                        guestMaleSlots: Math.min(20, prev[person.id]!.guestMaleSlots + 1),
                      },
                    }));
                  }}
                >
                  +
                </button>
              </div>
            </div>
          </div>

          {!isPlanningMode && (
            <div className={cn('fsl-sport-drawer__fixed-section flex flex-col gap-1')}>
              <Label htmlFor={`sport-fixed-${person.id}`} className={cn('fsl-sport-drawer__subtitle block text-xs font-semibold text-muted-foreground mb-1')}>
                {t('sport.orFixedAmount', { name: person.name })}
              </Label>
              <div className={cn('fsl-sport-drawer__fixed-row flex items-center gap-2')}>
                <Input
                  id={`sport-fixed-${person.id}`}
                  type="text"
                  inputMode="decimal"
                  aria-label={t('sport.orFixedAmount', { name: person.name })}
                  placeholder={t('sport.fixedFor', { name: person.name })}
                  className="fsl-input fsl-input--fixed flex-1 tabular-nums"
                  value={guest.fixedText}
                  onChange={(e) => {
                    const val = e.target.value;
                    setSportGuests((prev) => ({
                      ...prev,
                      [person.id]: { ...prev[person.id]!, fixedText: val },
                    }));
                  }}
                />
                {guest.fixedText !== '' && (
                  <button
                    type="button"
                    className={cn(
                      'fsl-sport-drawer__clear-btn flex items-center justify-center size-11 bg-transparent border-0 rounded-lg text-muted-foreground hover:text-foreground cursor-pointer p-0 outline-none focus-visible:ring-2 focus-visible:ring-ring transition-colors',
                    )}
                    aria-label={t('sport.clearFixed', { name: person.name })}
                    onClick={() => {
                      setSportGuests((prev) => ({
                        ...prev,
                        [person.id]: { ...prev[person.id]!, fixedText: '' },
                      }));
                    }}
                  >
                    <Icon name="x" size={16} />
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
