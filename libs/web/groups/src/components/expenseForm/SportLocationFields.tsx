import type { Dispatch, JSX, RefObject, SetStateAction } from 'react';
import { Input } from '@cc/web-ui/components/ui/input';
import { Label } from '@cc/web-ui/components/ui/label';
import { useT } from '../../copy';

export interface SportLocationFieldsProps {
  sportLocNameRef: RefObject<HTMLInputElement | null>;
  locName: string;
  setLocName: Dispatch<SetStateAction<string>>;
  sportLocAddressRef: RefObject<HTMLInputElement | null>;
  locAddress: string;
  setLocAddress: Dispatch<SetStateAction<string>>;
  locPhone: string;
  setLocPhone: Dispatch<SetStateAction<string>>;
  locMapUrl: string;
  setLocMapUrl: Dispatch<SetStateAction<string>>;
}

/** A new playing place: its name, address, phone and map link. */
export function SportLocationFields({
  sportLocNameRef,
  locName,
  setLocName,
  sportLocAddressRef,
  locAddress,
  setLocAddress,
  locPhone,
  setLocPhone,
  locMapUrl,
  setLocMapUrl,
}: SportLocationFieldsProps): JSX.Element {
  const t = useT();
  return (
    <div className="flex flex-col gap-3 pt-1 border-t border-border">
      <div className="fsl-field flex flex-col gap-1.5">
        <Label htmlFor="sport-loc-name" className="fsl-field-label text-foreground">
          {t('sport.locationName')}
        </Label>
        <Input
          ref={sportLocNameRef}
          id="sport-loc-name"
          type="text"
          className="fsl-input"
          maxLength={120}
          value={locName}
          onChange={(e) => setLocName(e.target.value)}
        />
      </div>
      <div className="fsl-field flex flex-col gap-1.5">
        <Label htmlFor="sport-loc-address" className="fsl-field-label text-foreground">
          {t('sport.locationAddress')}
        </Label>
        <Input
          ref={sportLocAddressRef}
          id="sport-loc-address"
          type="text"
          className="fsl-input"
          maxLength={200}
          value={locAddress}
          onChange={(e) => setLocAddress(e.target.value)}
        />
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="fsl-field flex flex-col gap-1.5">
          <Label htmlFor="sport-loc-phone" className="fsl-field-label text-foreground">
            {t('sport.locationPhone')}
          </Label>
          <Input
            id="sport-loc-phone"
            type="tel"
            className="fsl-input"
            maxLength={30}
            value={locPhone}
            onChange={(e) => setLocPhone(e.target.value)}
          />
        </div>
        <div className="fsl-field flex flex-col gap-1.5">
          <Label htmlFor="sport-loc-map" className="fsl-field-label text-foreground">
            {t('sport.locationMapUrl')}
          </Label>
          <Input
            id="sport-loc-map"
            type="url"
            className="fsl-input"
            maxLength={500}
            value={locMapUrl}
            onChange={(e) => setLocMapUrl(e.target.value)}
          />
        </div>
      </div>
    </div>
  );
}
