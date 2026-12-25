import { useId, useRef, useState, type JSX } from 'react';
import {
  formatVnd,
  type CurrencyCode,
  type WalletSavingGoal,
  type WalletSavingGoalInput,
} from '@cc/core';
import type { GoalFacts, GoalWalletRate } from '@cc/core-allocation';
import { useGoalPaydayLine, useSixMonthsSpending } from '@cc/web-allocation/data/goalPayday';
import { AmountField, evaluateAmountExpression, formatKeypadValue } from '@cc/web-shared/components/AmountField';
import { Button } from '@cc/web-ui/components/Button';
import { Icon } from '@cc/web-ui/components/icons';
import { Button as UiButton } from '@cc/web-ui/components/ui/button';
import { Input } from '@cc/web-ui/components/ui/input';
import { Label } from '@cc/web-ui/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@cc/web-ui/components/ui/popover';
import { Switch } from '@cc/web-ui/components/ui/switch';
import { useT } from '../copy';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export interface GoalDraft {
  enabled: boolean;
  amountText: string;
  date: string; // '' = no date
}

export function goalDraftFrom(
  goal: WalletSavingGoal | null | undefined,
  currency: CurrencyCode,
): GoalDraft {
  return {
    enabled: Boolean(goal),
    amountText: goal ? formatKeypadValue(goal.targetAmount, currency) : '',
    date: goal?.targetDate ?? '',
  };
}

export function readGoalDraft(
  d: GoalDraft,
  currency: CurrencyCode,
): { valid: boolean; input: WalletSavingGoalInput | null } {
  if (!d.enabled) return { valid: true, input: null };
  const trimmedAmount = d.amountText.trim();
  const amount = trimmedAmount ? evaluateAmountExpression(trimmedAmount, currency) : null;
  if (amount === null || amount <= 0) return { valid: false, input: null };
  if (d.date !== '' && !DATE_RE.test(d.date)) return { valid: false, input: null };
  return {
    valid: true,
    input: {
      targetAmount: amount,
      targetDate: d.date === '' ? null : d.date,
    },
  };
}

function GoalTipsPopover(): JSX.Element {
  const t = useT();
  const [open, setOpen] = useState(false);
  const sixMonths = useSixMonthsSpending(open);

  const emergencyBody =
    sixMonths !== null
      ? t('walletForm.goalTipEmergencyBodyAmount', { amount: formatVnd(sixMonths) })
      : t('walletForm.goalTipEmergencyBody');

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <UiButton
          type="button"
          variant="ghost"
          size="icon"
          data-testid="wallet-form-goal-tips"
          aria-label={t('walletForm.goalTips')}
          title={t('walletForm.goalTips')}
        >
          <Icon name="info" size={18} />
        </UiButton>
      </PopoverTrigger>
      <PopoverContent
        collisionPadding={16}
        aria-label={t('walletForm.goalTips')}
        className="w-[min(calc(100vw-2rem),18rem)] gap-3 p-4"
      >
        <ul className="m-0 flex list-none flex-col gap-2.5 p-0 text-sm leading-snug text-popover-foreground">
          <li>
            <strong className="font-semibold">{t('walletForm.goalTipBuyTitle')}</strong>{' '}
            <span className="text-muted-foreground">{t('walletForm.goalTipBuyBody')}</span>
          </li>
          <li>
            <strong className="font-semibold">{t('walletForm.goalTipEmergencyTitle')}</strong>{' '}
            <span className="text-muted-foreground tabular-nums">{emergencyBody}</span>
          </li>
          <li>
            <strong className="font-semibold">{t('walletForm.goalTipInvestTitle')}</strong>{' '}
            <span className="text-muted-foreground">{t('walletForm.goalTipInvestBody')}</span>
          </li>
          <li>
            <strong className="font-semibold">{t('walletForm.goalTipLoanTitle')}</strong>{' '}
            <span className="text-muted-foreground">{t('walletForm.goalTipLoanBody')}</span>
          </li>
        </ul>
      </PopoverContent>
    </Popover>
  );
}

export function SavingGoalFields(p: {
  draft: GoalDraft;
  onChange: (d: GoalDraft) => void;
  currency: CurrencyCode;
  walletId: string | null;
  saved: number;
  reached: boolean;
  rate: GoalWalletRate;
  hideSwitch?: boolean;
}): JSX.Element {
  const { draft, onChange, currency, walletId, saved, reached, rate, hideSwitch } = p;
  const t = useT();
  const goalToggleId = useId();
  const goalDateId = useId();
  const dateRef = useRef<HTMLInputElement>(null);

  const parsed = readGoalDraft(draft, currency);
  const goalFacts: GoalFacts | null =
    parsed.valid && parsed.input !== null
      ? {
          targetAmount: parsed.input.targetAmount,
          targetDate: parsed.input.targetDate,
          reached,
          saved,
        }
      : null;

  const paydayLine = useGoalPaydayLine({
    walletId,
    goal: goalFacts,
    rate,
  });

  const showFields = Boolean(hideSwitch || draft.enabled);

  return (
    <div className="fsl-field flex flex-col gap-1.5" data-testid="wallet-form-goal">
      <div className="flex min-h-11 items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-1">
          <Label htmlFor={hideSwitch ? undefined : goalToggleId}>
            {hideSwitch ? t('walletForm.goalTips') : t('walletForm.goalTarget')}
          </Label>
          <GoalTipsPopover />
        </div>
        {!hideSwitch && (
          <Switch
            id={goalToggleId}
            data-testid="wallet-form-goal-target"
            checked={draft.enabled}
            onCheckedChange={(enabled) => onChange({ ...draft, enabled })}
          />
        )}
      </div>
      {showFields && (
        <div className="flex flex-col gap-3 pt-1">
          {/* Stacked, so eight digits fit on a phone; outlined, because the sheet is white like the field. */}
          <div className="rounded-xl border border-border">
            <AmountField
              stacked
              label={t('walletForm.goalAmount')}
              testId="wallet-form-goal-amount"
              inputTestId="wallet-form-goal-amount-input"
              currency={currency}
              value={draft.amountText}
              onChange={(amountText) => onChange({ ...draft, amountText })}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={goalDateId}>{t('walletForm.goalDate')}</Label>
            <div className="flex items-center gap-2">
              <Input
                id={goalDateId}
                ref={dateRef}
                data-testid="wallet-form-goal-date"
                type="date"
                className="fsl-input flex-1 text-base min-h-11 tabular-nums"
                value={draft.date}
                onChange={(e) => onChange({ ...draft, date: e.target.value })}
              />
              {draft.date !== '' && (
                <Button
                  type="button"
                  variant="ghost"
                  data-testid="wallet-form-goal-clear-date"
                  className="shrink-0"
                  onClick={() => {
                    onChange({ ...draft, date: '' });
                    // The button is about to disappear; keep the keyboard where it was working.
                    dateRef.current?.focus();
                  }}
                >
                  {t('walletForm.goalClearDate')}
                </Button>
              )}
            </div>
          </div>
          {paydayLine && (
            <p
              data-testid="wallet-form-goal-payday"
              className="m-0 text-sm text-muted-foreground tabular-nums"
            >
              {paydayLine.text}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
