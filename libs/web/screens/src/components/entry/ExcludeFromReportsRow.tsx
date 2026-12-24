import type { Dispatch, JSX, SetStateAction } from 'react';
import { Label } from '@cc/web-ui/components/ui/label';
import { Switch } from '@cc/web-ui/components/ui/switch';
import { useT } from '../../copy';

export interface ExcludeFromReportsRowProps {
  excludeFromReports: boolean;
  setExcludeFromReports: Dispatch<SetStateAction<boolean>>;
  setExcludeTouched: Dispatch<SetStateAction<boolean>>;
}

/** The switch that keeps this entry out of reports. */
export function ExcludeFromReportsRow({
  excludeFromReports,
  setExcludeFromReports,
  setExcludeTouched,
}: ExcludeFromReportsRowProps): JSX.Element {
  const t = useT();
  return (
    <div className="w-full min-h-11 flex items-center justify-between gap-3">
      <Label
        htmlFor="entry-exclude-switch"
        className="flex-1 min-h-11 pl-4 py-3 flex flex-col items-start justify-center gap-0.5 cursor-pointer"
      >
        <span className="text-sm font-medium text-foreground">
          {t('personalEntry.excludeFromReports')}
        </span>
        <span className="text-xs font-normal text-muted-foreground">
          {t('personalEntry.excludeFromReportsHint')}
        </span>
      </Label>
      <div className="pr-4 flex items-center">
        <Switch
          id="entry-exclude-switch"
          checked={excludeFromReports}
          onCheckedChange={(checked) => {
            setExcludeFromReports(checked);
            setExcludeTouched(true);
          }}
          aria-label={t('personalEntry.excludeFromReports')}
          data-testid="entry-exclude-switch"
        />
      </div>
    </div>
  );
}
