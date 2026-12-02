import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type JSX } from 'react';
import {
  CURRENCIES,
  convertForeignToVnd,
  deriveRateFromVndTotal,
  evaluateVndExpression,
  formatExchangeRate,
  formatMoneyCode,
  formatVnd,
  isForeignCurrencyCode,
  parseExchangeRate,
  parseMoney,
  type CurrencyCode,
  type ForeignCurrencyCode,
  type FxRateMode,
  type FxRateSource,
  type TripFxContext,
} from '@cc/core';
import { useLang, useT } from '@cc/web-i18n';
import { fetchExchangeRate } from '@cc/web-data-access/exchangeRate';
import { Sheet } from '@cc/web-ui/components/Sheet';
import { Button } from '@cc/web-ui/components/Button';
import { Pill } from '@cc/web-ui/components/Pill';
import { Icon } from '@cc/web-ui/components/icons';
import { Input } from '@cc/web-ui/components/ui/input';
import { Label } from '@cc/web-ui/components/ui/label';
import { cn } from '@cc/web-ui/lib/utils';
import { CurrencyPickerList } from './CurrencyPickerSheet';
import { evaluateAmountExpression } from './AmountField';

export interface CurrencyRateResult {
  currency: CurrencyCode;
  rate: number;
  rateMode: FxRateMode;
  rateSource: FxRateSource;
  lockedVndTotal: number | null;
}

export interface CurrencyRateSheetProps {
  open: boolean;
  initialStep: 'currency' | 'rate';
  onClose: () => void;
  tripId: string;
  currency: CurrencyCode;
  foreignMinor: number | null;
  /**
   * The amount box's text. When set, the sheet reads it in the currency being edited (so "120" typed in VND is
   * 120 CNY once CNY is picked, and "185" is 185 JPY, not 18.500), and `foreignMinor` is ignored.
   */
  amountText?: string;
  rate: number | null;
  rateMode: FxRateMode;
  rateSource: FxRateSource;
  lockedVndTotal: number | null;
  fxContext?: TripFxContext;
  /** True when editing an existing foreign expense after the group's switch was turned off: allows editing rate or switching to VND, hides picking other foreign currencies. */
  lockedToExistingCurrency?: boolean;
  onApply: (next: CurrencyRateResult) => void;
}

type OnlineState = { status: 'idle' | 'loading' | 'ok' | 'unavailable'; stale: boolean };

const IDLE: OnlineState = { status: 'idle', stale: false };
const VND_RESULT: Omit<CurrencyRateResult, 'currency'> = {
  rate: 1,
  rateMode: 'rate',
  rateSource: 'manual',
  lockedVndTotal: null,
};

/** A rate as typed in the field: `3.613,24` (Vietnamese grouping, at most 2 decimals). */
function rateInputText(rate: number | null): string {
  return rate === null ? '' : formatExchangeRate(rate).replace('₫', '');
}

/** A VND total as typed in the field: `668.450`. */
function vndInputText(vnd: number | null): string {
  return vnd === null ? '' : formatVnd(vnd).replace('₫', '');
}

/**
 * One sheet with two steps: pick a currency (group currencies pinned first), then set its rate
 * with two synced fields — the unit rate, or the exact VND total from the bank.
 */
export function CurrencyRateSheet({
  open,
  initialStep,
  onClose,
  tripId,
  currency,
  foreignMinor,
  amountText,
  rate,
  rateMode,
  rateSource,
  lockedVndTotal,
  fxContext,
  lockedToExistingCurrency = false,
  onApply,
}: CurrencyRateSheetProps): JSX.Element {
  const t = useT();
  const [lang] = useLang();
  const rateId = useId();
  const vndId = useId();
  const vndHintId = useId();

  const [step, setStep] = useState<'currency' | 'rate'>(initialStep);
  const [code, setCode] = useState<ForeignCurrencyCode | null>(null);
  const [rateText, setRateText] = useState('');
  const [rateValue, setRateValue] = useState<number | null>(null);
  const [vndText, setVndText] = useState('');
  const [mode, setMode] = useState<FxRateMode>('rate');
  const [source, setSource] = useState<FxRateSource>('manual');
  const [locked, setLocked] = useState<number | null>(null);
  const [online, setOnline] = useState<OnlineState>(IDLE);

  const requestRef = useRef(0);
  const focusRateRef = useRef(false);
  const skipNextVndSelectRef = useRef(false);
  const pendingVndCaretRef = useRef<number | null>(null);
  const rateInputRef = useRef<HTMLInputElement>(null);
  const vndInputRef = useRef<HTMLInputElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);

  /** The amount in `c`'s minor units: the typed text read in `c` when given, else the caller's number. */
  const minorFor = (c: ForeignCurrencyCode): number | null => {
    if (amountText === undefined) return foreignMinor;
    const text = amountText.trim();
    if (text === '') return null;
    return parseMoney(text, c) ?? evaluateAmountExpression(text, c);
  };

  const convert = (c: ForeignCurrencyCode, r: number | null): number | null => {
    const minor = minorFor(c);
    return r !== null && minor !== null ? convertForeignToVnd(minor, c, r) : null;
  };

  /** Puts a unit rate in the editor: the VND total follows it. */
  const fillRate = (c: ForeignCurrencyCode, r: number | null, src: FxRateSource) => {
    setRateValue(r);
    setRateText(rateInputText(r));
    setMode('rate');
    setSource(src);
    setLocked(null);
    setVndText(vndInputText(convert(c, r)));
  };

  const cancelFetch = () => {
    requestRef.current += 1;
    setOnline(IDLE);
  };

  const fetchOnline = (c: ForeignCurrencyCode) => {
    const id = ++requestRef.current;
    setOnline({ status: 'loading', stale: false });
    fetchExchangeRate(tripId, c).then(
      (res) => {
        if (id !== requestRef.current) return;
        if (res.rate !== null) {
          fillRate(c, res.rate, 'online');
          setOnline({ status: 'ok', stale: res.stale });
        } else {
          setOnline({ status: 'unavailable', stale: false });
        }
      },
      () => {
        if (id === requestRef.current) setOnline({ status: 'unavailable', stale: false });
      },
    );
  };

  /** Opens the rate step for `c`: the expense's own rate, else the group's last rate, else the online rate. */
  const enterRate = (c: ForeignCurrencyCode) => {
    cancelFetch();
    setCode(c);
    setStep('rate');
    const groupRate = fxContext?.rates[c];
    if (c === currency && rate !== null) {
      setRateValue(rate);
      setRateText(rateInputText(rate));
      setMode(rateMode);
      setSource(rateSource);
      const total = rateMode === 'total' ? lockedVndTotal : null;
      setLocked(total);
      setVndText(vndInputText(total ?? convert(c, rate)));
    } else if (groupRate) {
      fillRate(c, groupRate.rate, 'group');
    } else {
      fillRate(c, null, 'online');
      fetchOnline(c);
    }
  };

  // Each time the sheet opens, start from the caller's state.
  const prevOpenRef = useRef(false);
  useEffect(() => {
    if (open && !prevOpenRef.current) {
      const startOnRate = (initialStep === 'rate' || lockedToExistingCurrency) && isForeignCurrencyCode(currency);
      if (startOnRate) {
        enterRate(currency);
      } else {
        cancelFetch();
        setCode(null);
        setStep('currency');
        // Land in the search field rather than on Close, after the dialog's own autofocus has run.
        requestAnimationFrame(() => searchRef.current?.focus());
      }
    }
    prevOpenRef.current = open;
    // Only the open edge matters; the rest is read at that moment.
  }, [open]);

  // Move focus with the step so keyboard and screen-reader users land in the new content.
  // The rate field stays mounted while the online rate loads, so focus never falls out of the dialog.
  useEffect(() => {
    if (!focusRateRef.current) return;
    focusRateRef.current = false;
    if (step === 'rate') rateInputRef.current?.focus();
    else searchRef.current?.focus();
  }, [step]);

  const pinnedCodes = useMemo(() => {
    const rates = fxContext?.rates ?? {};
    const codes = Object.keys(rates).filter(isForeignCurrencyCode);
    return codes.sort((a, b) => {
      if (a === fxContext?.lastCurrency) return -1;
      if (b === fxContext?.lastCurrency) return 1;
      return (rates[b]?.updatedAt ?? '').localeCompare(rates[a]?.updatedAt ?? '');
    });
  }, [fxContext]);

  const codeMeta = useMemo(() => {
    const meta: Partial<Record<CurrencyCode, string>> = {};
    for (const c of pinnedCodes) {
      const entry = fxContext?.rates[c];
      if (entry) meta[c] = t('fx.lastRateMeta', { rate: formatExchangeRate(entry.rate) });
    }
    return meta;
  }, [pinnedCodes, fxContext, t]);

  const applyVnd = () => {
    onApply({ currency: 'VND', ...VND_RESULT });
    onClose();
  };

  const onPick = (picked: CurrencyCode) => {
    if (!isForeignCurrencyCode(picked)) {
      applyVnd();
      return;
    }
    focusRateRef.current = true;
    enterRate(picked);
  };

  const onRateChange = (raw: string) => {
    if (!code) return;
    const text = raw.replace(/[^0-9.,]/g, '');
    cancelFetch();
    const r = parseExchangeRate(text);
    setRateText(text);
    setRateValue(r);
    setMode('rate');
    setSource('manual');
    setLocked(null);
    setVndText(vndInputText(convert(code, r)));
  };

  const onVndChange = (raw: string) => {
    if (!code) return;
    const text = raw.replace(/[^0-9.,+\-−ktrKTR ]/g, '');
    setVndText(text);
    const total = evaluateVndExpression(text);
    const minor = minorFor(code);
    const derived = total !== null && minor !== null ? deriveRateFromVndTotal(total, minor, code) : null;
    if (total !== null && derived !== null) {
      cancelFetch();
      setRateValue(derived);
      setRateText(rateInputText(derived));
      setMode('total');
      setSource('manual');
      setLocked(total);
    } else {
      // An unfinished expression keeps the current unit rate in charge.
      setMode('rate');
      setLocked(null);
    }
  };

  const selectOnFocus = (el: HTMLInputElement) => {
    const initialValue = el.value;
    el.select();
    // Touch browsers can place the caret after focus; re-select on the next frame if still focused and unchanged.
    requestAnimationFrame(() => {
      if (document.activeElement === el && el.value === initialValue) {
        el.select();
      }
    });
  };

  const insertMinus = () => {
    const el = vndInputRef.current;
    const start = el?.selectionStart ?? vndText.length;
    const end = el?.selectionEnd ?? vndText.length;
    // Focus now (not on the next frame) so a tap on the field right after can't select-all and
    // overwrite the text; the caret lands after the minus once the new text renders (layout effect).
    skipNextVndSelectRef.current = true;
    el?.focus();
    skipNextVndSelectRef.current = false;
    pendingVndCaretRef.current = start + 1;
    onVndChange(`${vndText.slice(0, start)}-${vndText.slice(end)}`);
  };

  useLayoutEffect(() => {
    const caret = pendingVndCaretRef.current;
    if (caret === null) return;
    pendingVndCaretRef.current = null;
    vndInputRef.current?.setSelectionRange(caret, caret);
  }, [vndText]);

  const goBack = () => {
    cancelFetch();
    focusRateRef.current = true;
    setStep('currency');
  };

  const canApply =
    code !== null && rateValue !== null && (mode === 'rate' || locked !== null) &&
    // A rate that converts the amount past the VND limit can't be applied (the status line says why).
    !(mode === 'rate' && minorFor(code) !== null && convert(code, rateValue) === null);
  const apply = () => {
    if (!canApply || code === null || rateValue === null) return;
    onApply({
      currency: code,
      rate: rateValue,
      rateMode: mode,
      rateSource: source,
      lockedVndTotal: mode === 'total' ? locked : null,
    });
    onClose();
  };

  const showRate = step === 'rate' && code !== null;
  const info = code ? CURRENCIES[code] : null;
  const name = info ? (lang === 'vi' ? info.nameVi : info.nameEn) : '';
  const title = showRate ? t('fx.rateTitle', { name }) : t('fx.pickCurrency');

  const origin = (() => {
    if (rateValue === null || !code) return null;
    if (mode === 'total') return t('fx.originBankTotal');
    if (source === 'group') {
      const by = fxContext?.rates[code]?.updatedByName;
      return by ? t('fx.originGroup', { name: by }) : t('fx.originManual');
    }
    if (source === 'online') return online.stale ? t('fx.originOnlineStale') : t('fx.originOnline');
    return t('fx.originManual');
  })();

  const vndTotal = evaluateVndExpression(vndText);
  const vndInvalid = vndText.trim() !== '' && vndTotal === null;
  const vndIsExpression = /[+\-−a-z]/i.test(vndText);
  const rateInvalid = rateText !== '' && rateValue === null;
  const amountMinor = code ? minorFor(code) : foreignMinor;
  const noAmount = amountMinor === null;
  const loading = online.status === 'loading';
  /** A rate and an amount that convert to more VND than the app allows. */
  const overLimit =
    code !== null && mode === 'rate' && rateValue !== null && amountMinor !== null && convert(code, rateValue) === null;
  const expressionResult = vndIsExpression && vndTotal !== null ? `= ${formatVnd(vndTotal)}` : null;
  // One polite live region: loading, the over-limit warning, "unavailable", then the expression result (spoken only).
  const statusText = loading
    ? t('fx.form.loadingRate')
    : overLimit
      ? t('fx.form.overLimit')
      : online.status === 'unavailable'
        ? t('fx.onlineUnavailable')
        : null;

  return (
    <Sheet open={open} onClose={onClose} title={title} className="fsl-currency-rate-sheet">
      {!showRate ? (
        <div className="flex flex-col gap-2">
          {pinnedCodes.length === 0 && (
            <p className="m-0 px-1 text-sm text-muted-foreground">{t('fx.onlineOnSelect')}</p>
          )}
          <CurrencyPickerList
            value={currency}
            onSelect={onPick}
            pinnedCodes={pinnedCodes}
            pinnedTitle={t('fx.usedInGroup')}
            codeMeta={codeMeta}
            resetKey={open}
            searchRef={searchRef}
          />
        </div>
      ) : (
        <form
          className="fsl-currency-rate flex flex-col gap-4 pb-2"
          data-testid="fx-rate-step"
          onSubmit={(e) => {
            e.preventDefault();
            apply();
          }}
        >
          <div className="flex items-center gap-2 min-h-11">
            {!lockedToExistingCurrency && (
              <button
                ref={backRef}
                type="button"
                onClick={goBack}
                aria-label={t('common.back')}
                className="inline-flex items-center justify-center size-11 -ml-2 rounded-full text-foreground cursor-pointer hover:bg-muted transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Icon name="chevronLeft" size={20} />
              </button>
            )}
            <p className="m-0 text-sm text-muted-foreground tabular-nums">
              {amountMinor !== null && code
                ? t('fx.enteringAmount', { amount: formatMoneyCode(amountMinor, code) })
                : t('fx.noAmountYet')}
            </p>
          </div>

          <section className="flex flex-col gap-2 p-4 bg-card rounded-xl border border-border">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <Label htmlFor={rateId} className="text-sm font-medium text-foreground">
                {t('fx.unitRateLabel', { code: code ?? '' })}
              </Label>
              {origin && !loading && <Pill tone="neutral">{origin}</Pill>}
            </div>
            {/* The field stays mounted while loading (read-only, pulsing) so focus never leaves the dialog. */}
            <div
              className="flex items-center gap-2"
              data-testid={loading ? 'fx-rate-skeleton' : undefined}
              aria-busy={loading || undefined}
            >
              <Input
                id={rateId}
                ref={rateInputRef}
                data-testid="fx-unit-rate-input"
                type="text"
                inputMode="decimal"
                enterKeyHint="done"
                autoComplete="off"
                value={loading ? '' : rateText}
                readOnly={loading}
                placeholder={loading ? '' : '0'}
                aria-invalid={rateInvalid || overLimit || undefined}
                onFocus={(e) => selectOnFocus(e.currentTarget)}
                onChange={(e) => onRateChange(e.target.value)}
                className={cn(
                  'min-h-11 text-base tabular-nums text-right',
                  loading && 'animate-pulse motion-reduce:animate-none bg-muted',
                )}
              />
              <span aria-hidden="true" className="text-base font-semibold text-muted-foreground">₫</span>
            </div>
            <p
              data-testid="fx-rate-status"
              role="status"
              aria-live="polite"
              aria-atomic="true"
              className={cn(
                statusText ? 'm-0 text-sm' : 'sr-only',
                overLimit ? 'text-danger' : 'text-muted-foreground',
              )}
            >
              {statusText}
              {!statusText && expressionResult}
            </p>
            <Button
              variant="ghost"
              onClick={() => code && !loading && fetchOnline(code)}
              aria-disabled={loading || undefined}
              className="self-start min-h-11 -ml-2 aria-disabled:opacity-50 aria-disabled:cursor-not-allowed"
            >
              <Icon name="rotateCcw" size={16} />
              {t('fx.fetchOnline')}
            </Button>
          </section>

          <section className="flex flex-col gap-2 p-4 bg-card rounded-xl border border-border">
            <Label htmlFor={vndId} className="text-sm font-medium text-foreground">
              {t('fx.vndTotalLabel')}
            </Label>
            <div className="flex items-center gap-2">
              <Input
                id={vndId}
                ref={vndInputRef}
                data-testid="fx-vnd-total-input"
                type="text"
                inputMode="decimal"
                enterKeyHint="done"
                autoComplete="off"
                value={vndText}
                disabled={noAmount}
                placeholder={t('fx.form.vndTotalPlaceholder')}
                aria-invalid={vndInvalid || undefined}
                aria-describedby={vndHintId}
                onFocus={(e) => {
                  if (skipNextVndSelectRef.current) {
                    skipNextVndSelectRef.current = false;
                    return;
                  }
                  selectOnFocus(e.currentTarget);
                }}
                onChange={(e) => onVndChange(e.target.value)}
                className="min-h-11 text-base tabular-nums text-right"
              />
              <button
                type="button"
                onClick={insertMinus}
                disabled={noAmount}
                aria-label={t('fx.insertMinus')}
                className="inline-flex items-center justify-center size-11 shrink-0 rounded-full bg-muted text-foreground text-lg font-semibold cursor-pointer hover:bg-muted/80 transition-colors motion-reduce:transition-none disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                −
              </button>
            </div>
            {expressionResult && (
              // Spoken through the status region above; this is the visual copy.
              <p data-testid="fx-vnd-total-result" aria-hidden="true" className="m-0 text-sm font-semibold text-foreground tabular-nums text-right">
                {expressionResult}
              </p>
            )}
            <p
              id={vndHintId}
              className={cn('m-0 text-sm', vndInvalid ? 'text-danger' : 'text-muted-foreground')}
              role={vndInvalid ? 'alert' : undefined}
            >
              {noAmount ? t('fx.vndTotalNeedsAmount') : vndInvalid ? t('fx.vndTotalInvalid') : t('fx.vndTotalHint')}
            </p>
          </section>

          {lockedToExistingCurrency && (
            <Button variant="ghost" onClick={applyVnd} className="self-center min-h-11">
              {t('fx.switchToVnd')}
            </Button>
          )}

          {/* Docked footer: flush with the sheet's bottom edge on phones (the -6 offsets cancel the scroll area's pb-6, so nothing scrolls visibly under it), with a short fade where content slides beneath. */}
          <div className="fsl-currency-rate__footer sticky bottom-0 max-sm:-bottom-6 -mt-3 pt-3 max-sm:-mb-6 max-sm:pb-6 bg-popover before:pointer-events-none before:absolute before:inset-x-0 before:-top-4 before:h-4 before:bg-linear-to-t before:from-popover before:to-transparent">
            <Button variant="primary" block type="submit" disabled={!canApply}>
              {t('fx.apply')}
            </Button>
          </div>
        </form>
      )}
    </Sheet>
  );
}
