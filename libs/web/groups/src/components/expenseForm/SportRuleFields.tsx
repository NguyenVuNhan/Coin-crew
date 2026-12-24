import type { Dispatch, JSX, SetStateAction } from 'react';
import { formatVnd } from '@cc/core';
import type { SportSplitResult } from '@cc/core-groups';
import { ChoiceGroup, ChoiceItem } from '@cc/web-ui/components/ChoiceGroup';
import { Icon } from '@cc/web-ui/components/icons';
import { Input } from '@cc/web-ui/components/ui/input';
import { Label } from '@cc/web-ui/components/ui/label';
import { cn } from '@cc/web-ui/lib/utils';
import { useT } from '../../copy';

export interface SportRuleFieldsProps {
  ruleKind: 'equal' | 'discount' | 'ratio';
  setRuleKind: Dispatch<SetStateAction<'equal' | 'discount' | 'ratio'>>;
  discountText: string;
  setDiscountText: Dispatch<SetStateAction<string>>;
  maleWeightText: string;
  setMaleWeightText: Dispatch<SetStateAction<string>>;
  femaleWeightText: string;
  setFemaleWeightText: Dispatch<SetStateAction<string>>;
  sportResult: SportSplitResult | null;
}

/** How a sport session is shared: equally, a discount for women, or weights. */
export function SportRuleFields({
  ruleKind,
  setRuleKind,
  discountText,
  setDiscountText,
  maleWeightText,
  setMaleWeightText,
  femaleWeightText,
  setFemaleWeightText,
  sportResult,
}: SportRuleFieldsProps): JSX.Element {
  const t = useT();
  return (
    <div className={cn('fsl-sport-rule-section flex flex-col gap-2 mt-2')}>
      <ChoiceGroup
        value={ruleKind}
        onValueChange={(next) => setRuleKind(next as typeof ruleKind)}
        aria-label={t('sport.ruleTitle')}
        className={cn('fsl-sport-rule-picker flex bg-muted rounded-xl p-1 gap-1')}
      >
        <ChoiceItem
          value="equal"
          className={cn(
            'fsl-sport-rule-btn flex-1 min-w-0 min-h-11 inline-flex items-center justify-center gap-1.5 rounded-lg text-sm transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer',
            ruleKind === 'equal'
              ? 'fsl-sport-rule-btn--active bg-card text-foreground font-semibold shadow-xs'
              : 'text-muted-foreground hover:text-foreground',
          )}
        >
          <span aria-hidden="true">=</span>
          <span>{t('sport.ruleEqual')}</span>
        </ChoiceItem>
        <ChoiceItem
          value="discount"
          className={cn(
            'fsl-sport-rule-btn flex-1 min-w-0 min-h-11 inline-flex items-center justify-center gap-1.5 rounded-lg text-sm transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer',
            ruleKind === 'discount'
              ? 'fsl-sport-rule-btn--active bg-card text-foreground font-semibold shadow-xs'
              : 'text-muted-foreground hover:text-foreground',
          )}
        >
          <span aria-hidden="true">+/−</span>
          <span>{t('sport.ruleDiscount')}</span>
        </ChoiceItem>
        <ChoiceItem
          value="ratio"
          className={cn(
            'fsl-sport-rule-btn flex-1 min-w-0 min-h-11 inline-flex items-center justify-center gap-1.5 rounded-lg text-sm transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer',
            ruleKind === 'ratio'
              ? 'fsl-sport-rule-btn--active bg-card text-foreground font-semibold shadow-xs'
              : 'text-muted-foreground hover:text-foreground',
          )}
        >
          <Icon name="pie" size={16} />
          <span>{t('sport.ruleRatio')}</span>
        </ChoiceItem>
      </ChoiceGroup>

      {ruleKind === 'discount' && (
        <div className={cn('fsl-sport-rule-input-row flex items-center gap-2 mt-1')}>
          <Icon name="venus" size={16} className={cn('fsl-sport-rule-icon--female text-muted-foreground shrink-0')} />
          <Label htmlFor="sport-female-discount" className={cn('fsl-sport-rule-label text-foreground')}>
            {t('sport.femaleDiscountLabel')}
          </Label>
          <Input
            id="sport-female-discount"
            type="text"
            inputMode="decimal"
            placeholder="15k"
            className="fsl-input fsl-input--discount w-[120px] tabular-nums"
            value={discountText}
            onChange={(e) => setDiscountText(e.target.value)}
          />
        </div>
      )}

      {ruleKind === 'ratio' && (
        <div className={cn('fsl-sport-rule-input-row flex items-center gap-2 mt-1')}>
          <Icon name="mars" size={16} className={cn('fsl-sport-rule-icon--male text-muted-foreground shrink-0')} />
          <Input
            type="text"
            inputMode="decimal"
            aria-label={t('sport.maleWeightLabel')}
            className="fsl-input fsl-input--ratio w-20 px-2 text-center tabular-nums"
            value={maleWeightText}
            onChange={(e) => setMaleWeightText(e.target.value)}
          />
          <span aria-hidden="true">:</span>
          <Icon name="venus" size={16} className={cn('fsl-sport-rule-icon--female text-muted-foreground shrink-0')} />
          <Input
            type="text"
            inputMode="decimal"
            aria-label={t('sport.femaleWeightLabel')}
            className="fsl-input fsl-input--ratio w-20 px-2 text-center tabular-nums"
            value={femaleWeightText}
            onChange={(e) => setFemaleWeightText(e.target.value)}
          />
        </div>
      )}

      <div className={cn('fsl-sport-slot-summary text-sm text-muted-foreground tabular-nums mt-1')}>
        {t('sport.slotSummary', {
          m: formatVnd(sportResult?.ok ? sportResult.maleSlotRate : 0),
          f: formatVnd(sportResult?.ok ? sportResult.femaleSlotRate : 0),
        })}
      </div>
    </div>
  );
}
