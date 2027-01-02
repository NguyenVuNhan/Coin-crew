import { useState, type JSX, type ReactNode } from 'react';
import type { CurrencyCode } from '@cc/core';
import type { CheckedLine } from '@cc/core-capture';
import { AmountField, evaluateAmountExpression, formatKeypadValue } from '@cc/web-shared/components/AmountField';
import { DateTimePickerSheet } from '@cc/web-shared/components/DateTimePickerSheet';
import { Button } from '@cc/web-ui/components/Button';
import { ChoiceGroup, ChoiceItem } from '@cc/web-ui/components/ChoiceGroup';
import { Icon } from '@cc/web-ui/components/icons';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { Input } from '@cc/web-ui/components/ui/input';
import { Label } from '@cc/web-ui/components/ui/label';
import { formatDayMonthYear } from '@cc/web-util/localDate';
import { useT } from '../../copy';
import type { PictureImport } from '../../lib/pictureImport';
import { PictureCrop } from './PictureCrop';

function Block({ id, title, children }: { id: string; title: string; children: ReactNode }): JSX.Element {
  return (
    <div role="group" aria-label={title} data-testid={`doubt-${id}`} className="flex flex-col gap-2 rounded-xl bg-warning-soft p-3">
      <span className="text-sm font-semibold text-warning-foreground">{title}</span>
      {children}
    </div>
  );
}

const CHOICE = 'flex-1 rounded-full border border-border bg-card px-3 text-sm font-semibold data-checked:border-primary data-checked:bg-secondary';

/**
 * One block for each open doubt of a line. What was read is filled in, so a right value takes one tap.
 * `onDrop` is the answer that removes the line: the parent sends it, after its Undo has passed.
 */
export function DoubtFields({
  p, line, onDrop,
}: {
  p: PictureImport;
  line: CheckedLine;
  onDrop: (doubt: 'overlap' | 'partial') => void;
}): JSX.Element | null {
  const t = useT();
  const currency = line.currency as CurrencyCode;
  const [amount, setAmount] = useState(() => formatKeypadValue(line.amount, currency));
  const [direction, setDirection] = useState<string>(line.direction ?? '');
  const [moment, setMoment] = useState({ date: line.date, time: line.time });
  const [picking, setPicking] = useState(false);
  const [last4, setLast4] = useState(line.last4 ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  if (!line.doubts.length) return null;

  const send = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };
  const value = evaluateAmountExpression(amount, currency);
  const confirm = (label: string, disabled: boolean, work: () => Promise<void>, testId: string) => (
    <Button variant="secondary" block disabled={busy || disabled} data-testid={testId} onClick={() => void send(work)}>
      {label}
    </Button>
  );

  return (
    <div className="flex flex-col gap-2">
      {line.doubts.includes('amount') && (
        <Block id="amount" title={t('pictures.doubtAmount')}>
          <PictureCrop crop={p.crop} refKey={line.refKey} />
          <AmountField label={t('pictures.amountLabel')} value={amount} currency={currency} onChange={setAmount} inputTestId="doubt-amount-input" />
          {confirm(t('pictures.amountOk'), !value || value <= 0, () => p.setAmount(line.id, value!), 'doubt-amount-ok')}
        </Block>
      )}
      {line.doubts.includes('direction') && (
        <Block id="direction" title={t('pictures.doubtDirection')}>
          <ChoiceGroup aria-label={t('pictures.directionLabel')} value={direction} onValueChange={setDirection} className="flex gap-2">
            <ChoiceItem value="in" className={CHOICE}>{t('pictures.moneyIn')}</ChoiceItem>
            <ChoiceItem value="out" className={CHOICE}>{t('pictures.moneyOut')}</ChoiceItem>
          </ChoiceGroup>
          {confirm(
            t('pictures.directionOk'),
            !direction,
            () => p.decide({ action: 'direction', lineId: line.id, direction: direction as 'in' | 'out' }),
            'doubt-direction-ok',
          )}
        </Block>
      )}
      {line.doubts.includes('moment') && (
        <Block id="moment" title={t('pictures.doubtMoment')}>
          <Button variant="secondary" block aria-haspopup="dialog" aria-label={`${t('pictures.momentLabel')}: ${formatDayMonthYear(moment.date)} ${moment.time.slice(0, 5)}`} data-testid="doubt-moment-pick" onClick={() => setPicking(true)} className="justify-between border border-input bg-card text-base font-normal text-foreground hover:bg-accent">
            <span className="tabular-nums">{`${formatDayMonthYear(moment.date)} ${moment.time.slice(0, 5)}`}</span>
            <Icon name="calendar" size={18} className="text-muted-foreground" />
          </Button>
          <DateTimePickerSheet
            value={{ date: moment.date, time: moment.time.slice(0, 5) }}
            timeAuto={false}
            open={picking}
            onOpenChange={setPicking}
            onChange={(next) => {
              const time = next.time ?? moment.time.slice(0, 5);
              setMoment({ date: next.date, time: time === line.time.slice(0, 5) ? line.time : `${time}:00` });
            }}
          />
          {confirm(t('pictures.momentOk'), false, () => p.decide({ action: 'moment', lineId: line.id, ...moment }), 'doubt-moment-ok')}
        </Block>
      )}
      {line.doubts.includes('account') && (
        <Block id="account" title={t('pictures.doubtAccount')}>
          <Label htmlFor={`last4-${line.id}`}>{t('pictures.accountLabel')}</Label>
          <Input
            id={`last4-${line.id}`}
            inputMode="numeric"
            maxLength={4}
            value={last4}
            onChange={(e) => setLast4(e.target.value.replace(/\D/g, ''))}
            className="min-h-11 bg-card text-base tabular-nums"
          />
          {confirm(t('pictures.accountOk'), last4.length !== 4, () => p.decide({ action: 'account', lineId: line.id, last4 }), 'doubt-account-ok')}
        </Block>
      )}
      {line.doubts.includes('partial') && (
        <Block id="partial" title={t('pictures.doubtPartial')}>
          <p className="m-0 text-sm text-foreground">{t('pictures.partialLabel')}</p>
          {confirm(t('pictures.partialKeep'), false, () => p.decide({ action: 'partial', lineId: line.id, keep: true }), 'doubt-partial-keep')}
          <Button variant="secondary" block disabled={busy} data-testid="doubt-partial-drop" onClick={() => onDrop('partial')}>
            {t('pictures.partialDrop')}
          </Button>
        </Block>
      )}
      {line.doubts.includes('overlap') && (
        <Block id="overlap" title={t('pictures.doubtOverlap')}>
          <p className="m-0 text-sm text-foreground">{t('pictures.overlapLabel')}</p>
          {confirm(t('pictures.separate'), false, () => p.decide({ action: 'overlap', lineId: line.id, keep: true }), 'doubt-separate')}
          <Button variant="secondary" block disabled={busy} data-testid="doubt-copy" onClick={() => onDrop('overlap')}>
            {t('pictures.copyDrop')}
          </Button>
        </Block>
      )}
      {error !== null && <InlineError error={error} />}
    </div>
  );
}
