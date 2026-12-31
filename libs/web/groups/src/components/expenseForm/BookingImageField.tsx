import type { ChangeEvent, Dispatch, JSX, RefObject, SetStateAction } from 'react';
import type { TripView } from '@cc/core';
import { Button } from '@cc/web-ui/components/Button';
import { Icon } from '@cc/web-ui/components/icons';
import { useT } from '../../copy';

export interface BookingImageFieldProps {
  fileInputRef: RefObject<HTMLInputElement | null>;
  handleBookingImageSelect: (ev: ChangeEvent<HTMLInputElement>) => Promise<void>;
  isExtracting: boolean;
  view: TripView;
  bookingImageDataUrl: string | null;
  setBookingImageDataUrl: Dispatch<SetStateAction<string | null>>;
}

/** The booking screenshot: pick one, read the courts from it, or remove it. */
export function BookingImageField({
  fileInputRef,
  handleBookingImageSelect,
  isExtracting,
  view,
  bookingImageDataUrl,
  setBookingImageDataUrl,
}: BookingImageFieldProps): JSX.Element {
  const t = useT();
  return (
    <div className="flex items-center gap-2 flex-wrap">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(ev) => void handleBookingImageSelect(ev)}
      />
      <Button
        type="button"
        variant="secondary"
        loading={isExtracting}
        disabled={isExtracting}
        onClick={() => fileInputRef.current?.click()}
        className="rounded-xl"
      >
        <Icon name="camera" size={18} />
        <span>
          {isExtracting
            ? t('sport.extracting')
            : view.aiBookingExtract || view.aiBookingAsk
              ? t('sport.extractFromImage')
              : t('sport.includeProofImage')}
        </span>
      </Button>
      {bookingImageDataUrl && (
        <div className="inline-flex items-center gap-1.5 min-h-11 px-3 rounded-xl bg-secondary text-secondary-foreground text-sm font-medium">
          <Icon name="check" size={16} />
          <span>{t('sport.includeProofImage')}</span>
          <button
            type="button"
            aria-label={t('common.cancel')}
            className="inline-flex items-center justify-center size-11 min-h-11 min-w-11 rounded-full bg-transparent border-0 text-secondary-foreground hover:opacity-80 cursor-pointer p-0"
            onClick={() => setBookingImageDataUrl(null)}
          >
            <Icon name="x" size={14} />
          </button>
        </div>
      )}
    </div>
  );
}
