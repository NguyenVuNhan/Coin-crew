import type { JSX } from 'react';
import { Button } from '@cc/web-ui/components/Button';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { Sheet } from '@cc/web-ui/components/Sheet';
import { useT } from '../../copy';

export interface BookingPictureAskProps {
  open: boolean;
  saving: boolean;
  error: unknown;
  onAllow(): void;
  onAttachOnly(): void;
  onClose(): void;
}

/** Asked before the first booking picture leaves for Google. */
export function BookingPictureAsk({
  open,
  saving,
  error,
  onAllow,
  onAttachOnly,
  onClose,
}: BookingPictureAskProps): JSX.Element {
  const t = useT();
  return (
    <Sheet
      open={open}
      // An answer on its way decides; closing now would leave it unclear what was stored.
      onClose={() => {
        if (!saving) onClose();
      }}
      title={t('dataSharing.askTitle')}
    >
      <div data-testid="booking-picture-ask" className="flex flex-col gap-3">
        <p className="m-0">{t('dataSharing.picturesBody')}</p>
        <p className="m-0 text-sm text-muted-foreground">{t('dataSharing.never')}</p>
        {error ? <InlineError error={error} /> : null}
        <Button type="button" variant="primary" block disabled={saving} onClick={onAllow}>
          {t('dataSharing.askAllow')}
        </Button>
        <Button type="button" variant="secondary" block disabled={saving} onClick={onAttachOnly}>
          {t('dataSharing.askAttach')}
        </Button>
      </div>
    </Sheet>
  );
}
