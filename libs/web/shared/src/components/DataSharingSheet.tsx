import { useEffect, useId, useRef, type JSX } from 'react';
import { useSharing, useSetSharing } from '@cc/web-data-access/sharing';
import { useT } from '@cc/web-i18n';
import { Sheet } from '@cc/web-ui/components/Sheet';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { GroupedList } from '@cc/web-ui/components/GroupedList';
import { Item } from '@cc/web-ui/components/ui/item';
import { Label } from '@cc/web-ui/components/ui/label';
import { Switch } from '@cc/web-ui/components/ui/switch';

const rows = [
  ['messages', 'messages', 'sharing-messages'],
  ['bookingPictures', 'pictures', 'sharing-booking-pictures'],
  ['samples', 'samples', 'sharing-samples'],
] as const;

export function DataSharingSheet({ open, onClose }: { open: boolean; onClose: () => void }): JSX.Element {
  const t = useT();
  const id = useId();
  const sharing = useSharing({ enabled: open });
  const save = useSetSharing();
  const saving = useRef(false);
  const pending = save.isPending ? save.variables : null;
  // A disabled switch loses keyboard focus, so give it back once the save ends.
  const used = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    if (save.isPending) return;
    const active = document.activeElement;
    if (active === document.body || active?.getAttribute('role') === 'dialog') used.current?.focus();
    used.current = null;
  }, [save.isPending]);

  const close = () => {
    save.reset();
    onClose();
  };

  return (
    <Sheet open={open} onClose={close} title={t('dataSharing.title')}>
      <div data-testid="data-sharing-sheet" className="flex flex-col gap-3">
        <p>{t('dataSharing.intro')}</p>
        <GroupedList bordered>
          {rows.map(([purpose, key, testId]) => {
            const field = `${id}-${purpose}`;
            const checked = pending?.purpose === purpose
              ? pending.choice === 'yes'
              : sharing.data?.answers[purpose] === 'yes';
            return (
              <Item key={purpose} className="rounded-none border-0 border-border not-last:border-b gap-x-3 gap-y-1 px-4 pt-3 pb-4">
                <Label htmlFor={field} className="flex-1 text-base font-semibold leading-snug">
                  {t(`dataSharing.${key}Title`)}
                </Label>
                <Switch
                  id={field}
                  data-testid={testId}
                  aria-describedby={`${field}-body`}
                  className="after:-inset-y-3"
                  checked={checked}
                  disabled={!sharing.data || sharing.isError || save.isPending}
                  onClick={(event) => { used.current = event.currentTarget; }}
                  onCheckedChange={(on) => {
                    if (saving.current) return;
                    saving.current = true;
                    save.mutate({ purpose, choice: on ? 'yes' : 'no' }, {
                      onSettled: () => { saving.current = false; },
                    });
                  }}
                />
                <div id={`${field}-body`} className="w-full space-y-1 text-sm text-muted-foreground">
                  <p>{t(`dataSharing.${key}Body`)}</p>
                  {sharing.data?.available[purpose] === false && (
                    <p className="font-medium">{t('dataSharing.notInUse')}</p>
                  )}
                </div>
              </Item>
            );
          })}
        </GroupedList>
        {sharing.error && <InlineError error={sharing.error} onRetry={() => void sharing.refetch()} />}
        {save.error && <InlineError error={save.error} />}
        <div className="space-y-2 text-sm text-muted-foreground">
          <p>{t('dataSharing.noTraining')}</p>
          <p>{t('dataSharing.never')}</p>
          <p>{t('dataSharing.notCovered')}</p>
        </div>
      </div>
    </Sheet>
  );
}
