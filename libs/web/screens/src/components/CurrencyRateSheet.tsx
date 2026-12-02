import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type JSX } from 'react';
import {
  CURRENCIES,
  convertForeignToVnd,
  convertFx,
  deriveFxRate,
  deriveRateFromVndTotal,
  evaluateVndExpression,
  formatExchangeRate,
  formatMoney,
  formatMoneyCode,
  formatVnd,
  fxDisplayLeft,
  fxRateDisplay,
  isCurrencyCode,
  isForeignCurrencyCode,
  parseExchangeRate,
  parseMoney,
  rateFromDisplay,
  type CurrencyCode,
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
import { evaluateAmountExpression, formatKeypadValue } from './AmountField';

export interface CurrencyRateProvider {
  remembered: Record<string, { rate: number; label?: string }>;
  pinned: CurrencyCode[];
  rememberedSource: 'group' | 'last';
  pinnedHeading?: string;
  fetchOnline: (from: CurrencyCode) => Promise<{ rate: number | null; stale: boolean }>;
}

export interface CurrencyRateResult {
  currency: CurrencyCode;
  rate: number;
  rateMode: FxRateMode;
  rateSource: FxRateSource;
  lockedVndTotal: number | null;
  /** Set when the sheet was opened with `targetCurrency` or `rateProvider` (personal entries); the group form reads `lockedVndTotal`. */
  lockedTargetTotal?: number | null;
}

export interface CurrencyRateSheetProps {
  open: boolean;
  initialStep: 'currency' | 'rate';
  onClose: () => void;
  tripId?: string;
  targetCurrency?: CurrencyCode;
  rateProvider?: CurrencyRateProvider;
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
  lockedVndTotal?: number | null;
  lockedTargetTotal?: number | null;
  fxContext?: TripFxContext;
  /** True when editing an existing foreign expense after the group's switch was turned off: allows editing rate or switching to the target currency, hides picking other currencies. */
  lockedToExistingCurrency?: boolean;
  onApply: (next: CurrencyRateResult) => void;
}

type OnlineState = { status: 'idle' | 'loading' | 'ok' | 'unavailable'; stale: boolean };

const IDLE: OnlineState = { status: 'idle', stale: false };
const TARGET_CURRENCY_RESULT: Omit<CurrencyRateResult, 'currency' | 'lockedTargetTotal'> = {
  rate: 1,
  rateMode: 'rate',
  rateSource: 'manual',
  lockedVndTotal: null,
};

function buildResult(
  fields: Omit<CurrencyRateResult, 'lockedTargetTotal'>,
  includeTargetTotal: boolean,
): CurrencyRateResult {
  return includeTargetTotal ? { ...fields, lockedTargetTotal: fields.lockedVndTotal } : { ...fields };
}

function evaluatePairTotal(raw: string, target: CurrencyCode): number | null {
  const compact = raw.replace(/\s+/g, '');
  if (!compact) return null;
  if (CURRENCIES[target].decimals > 0) {
    const normalized = compact.replace(/(\d)\.(\d{1,2})(?=$|[+\-\u2212])/g, '$1,$2');
    return evaluateAmountExpression(normalized, target);
  }
  return evaluateAmountExpression(compact, target);
}

/**
 * One sheet with two steps: pick a currency (remembered currencies pinned first), then set its rate
 * with two synced fields — the unit rate, or the exact total charged in the target currency.
 */
export function CurrencyRateSheet({
  open,
  initialStep,
  onClose,
  tripId,
  targetCurrency = 'VND',
  rateProvider,
  currency,
  foreignMinor,
  amountText,
  rate,
  rateMode,
  rateSource,
  lockedVndTotal = null,
  lockedTargetTotal,
  fxContext,
  lockedToExistingCurrency = false,
  onApply,
}: CurrencyRateSheetProps): JSX.Element {
  const t = useT();
  const [lang] = useLang();
  const rateId = useId();
  const vndId = useId();
  const vndHintId = useId();

  const isVndTarget = targetCurrency === 'VND';
  const includeEnumerableTargetTotal = rateProvider !== undefined || !isVndTarget;
  const initialLockedTotal = lockedTargetTotal ?? lockedVndTotal ?? null;

  const [step, setStep] = useState<'currency' | 'rate'>(initialStep);
  const [code, setCode] = useState<CurrencyCode | null>(null);
  const [displayLeft, setDisplayLeft] = useState<CurrencyCode | null>(null);
  const [rateText, setRateText] = useState('');
  const [rateValue, setRateValue] = useState<number | null>(null);
  const [vndText, setVndText] = useState('');
  const [mode, setMode] = useState<FxRateMode>('rate');
  const [source, setSource] = useState<FxRateSource>('manual');
  const [locked, setLocked] = useState<number | null>(null);
  const [online, setOnline] = useState<OnlineState>(IDLE);
  const [onlineRate, setOnlineRate] = useState<number | null>(null);

  const requestRef = useRef(0);
  const focusRateRef = useRef(false);
  const skipNextVndSelectRef = useRef(false);
  const pendingVndCaretRef = useRef<number | null>(null);
  const rateInputRef = useRef<HTMLInputElement>(null);
  const vndInputRef = useRef<HTMLInputElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);

  const provider = useMemo<CurrencyRateProvider>(() => {
    if (rateProvider) return rateProvider;
    const rates = fxContext?.rates ?? {};
    const remembered: Record<string, { rate: number; label?: string }> = {};
    const codes: CurrencyCode[] = [];
    for (const [k, entry] of Object.entries(rates)) {
      if (isCurrencyCode(k) && k !== targetCurrency) {
        remembered[k] = { rate: entry.rate, label: entry.updatedByName };
        codes.push(k);
      }
    }
    codes.sort((a, b) => {
      if (a === fxContext?.lastCurrency) return -1;
      if (b === fxContext?.lastCurrency) return 1;
      return (rates[b]?.updatedAt ?? '').localeCompare(rates[a]?.updatedAt ?? '');
    });
    return {
      remembered,
      pinned: codes,
      rememberedSource: 'group',
      pinnedHeading: t('fx.usedInGroup'),
      fetchOnline: (from) =>
        tripId && isForeignCurrencyCode(from)
          ? fetchExchangeRate(tripId, from).then((r) => ({ rate: r.rate, stale: r.stale }))
          : Promise.resolve({ rate: null, stale: false }),
    };
  }, [rateProvider, fxContext, targetCurrency, tripId, t]);

  const formatRateForInput = (r: number | null, from: CurrencyCode): string => {
    if (r === null) return '';
    if (isVndTarget) return formatExchangeRate(r).replace('₫', '');
    return fxRateDisplay(r, from, targetCurrency).text;
  };

  const formatTotalForInput = (total: number | null): string => {
    if (total === null) return '';
    if (isVndTarget) return formatVnd(total).replace('₫', '');
    return formatKeypadValue(total, targetCurrency);
  };

  const evaluateTotal = (text: string): number | null =>
    isVndTarget ? evaluateVndExpression(text) : evaluatePairTotal(text, targetCurrency);

  /** The amount in `c`'s minor units: the typed text read in `c` when given, else the caller's number. */
  const minorFor = (c: CurrencyCode): number | null => {
    if (amountText === undefined) return foreignMinor;
    const text = amountText.trim();
    if (text === '') return null;
    return parseMoney(text, c) ?? evaluateAmountExpression(text, c);
  };

  const convert = (c: CurrencyCode, r: number | null): number | null => {
    const minor = minorFor(c);
    if (r === null || minor === null) return null;
    if (isVndTarget) return isForeignCurrencyCode(c) ? convertForeignToVnd(minor, c, r) : null;
    return convertFx(minor, c, targetCurrency, r);
  };

  const deriveRate = (total: number, minor: number, c: CurrencyCode): number | null => {
    if (!rateProvider && isVndTarget) {
      return isForeignCurrencyCode(c) ? deriveRateFromVndTotal(total, minor, c) : null;
    }
    return deriveFxRate(total, minor, c, targetCurrency);
  };

  /** Puts a unit rate in the editor: the target total follows it. */
  const fillRate = (c: CurrencyCode, r: number | null, src: FxRateSource) => {
    setDisplayLeft(isVndTarget ? c : fxDisplayLeft(c, targetCurrency));
    setRateValue(r);
    setRateText(formatRateForInput(r, c));
    setMode('rate');
    setSource(src);
    setLocked(null);
    setVndText(formatTotalForInput(convert(c, r)));
  };

  const cancelFetch = () => {
    requestRef.current += 1;
    setOnline(IDLE);
  };

  const fetchOnline = (c: CurrencyCode) => {
    const id = ++requestRef.current;
    setOnline({ status: 'loading', stale: false });
    provider.fetchOnline(c).then(
      (res) => {
        if (id !== requestRef.current) return;
        if (res.rate !== null) {
          setOnlineRate(res.rate);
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

  /** Opens the rate step for `c`: the entry's own rate, else the remembered rate, else the online rate. */
  const enterRate = (c: CurrencyCode) => {
    cancelFetch();
    setOnlineRate(null);
    setCode(c);
    setStep('rate');
    const rememberedEntry = provider.remembered[c];
    if (c === currency && rate !== null) {
      setDisplayLeft(isVndTarget ? c : fxDisplayLeft(c, targetCurrency));
      setRateValue(rate);
      setRateText(formatRateForInput(rate, c));
      setMode(rateMode);
      setSource(rateSource);
      const total = rateMode === 'total' ? initialLockedTotal : null;
      setLocked(total);
      setVndText(formatTotalForInput(total ?? convert(c, rate)));
    } else if (rememberedEntry) {
      fillRate(c, rememberedEntry.rate, provider.rememberedSource);
    } else {
      fillRate(c, null, 'online');
      fetchOnline(c);
    }
  };

  // Each time the sheet opens, start from the caller's state.
  const prevOpenRef = useRef(false);
  useEffect(() => {
    if (open && !prevOpenRef.current) {
      const startOnRate = (initialStep === 'rate' || lockedToExistingCurrency) && currency !== targetCurrency;
      if (startOnRate) {
        enterRate(currency);
      } else {
        cancelFetch();
        setCode(null);
        setDisplayLeft(null);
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

  const pinnedCodes = useMemo(
    () => provider.pinned.filter((c) => c !== targetCurrency),
    [provider.pinned, targetCurrency],
  );

  const pinnedTitle =
    provider.pinnedHeading ??
    (provider.rememberedSource === 'last' ? t('fx.usedBefore') : t('fx.usedInGroup'));

  const codeMeta = useMemo(() => {
    const meta: Partial<Record<CurrencyCode, string>> = {};
    for (const c of pinnedCodes) {
      const entry = provider.remembered[c];
      if (!entry) continue;
      if (isVndTarget) {
        meta[c] = t('fx.lastRateMeta', { rate: formatExchangeRate(entry.rate) });
      } else {
        const display = fxRateDisplay(entry.rate, c, targetCurrency);
        meta[c] = t('fx.lastRateMeta', {
          rate: t('fx.ratePairSummary', { left: display.left, rate: display.text, right: display.right }),
        });
      }
    }
    return meta;
  }, [pinnedCodes, provider.remembered, isVndTarget, targetCurrency, t]);

  const applyTargetCurrency = () => {
    onApply(buildResult({ currency: targetCurrency, ...TARGET_CURRENCY_RESULT }, includeEnumerableTargetTotal));
    onClose();
  };

  const onPick = (picked: CurrencyCode) => {
    if (picked === targetCurrency) {
      applyTargetCurrency();
      return;
    }
    focusRateRef.current = true;
    enterRate(picked);
  };

  const onRateChange = (raw: string) => {
    if (!code) return;
    const text = raw.replace(/[^0-9.,]/g, '');
    cancelFetch();
    const parsed = parseExchangeRate(text);
    const stored =
      parsed === null
        ? null
        : isVndTarget
          ? parsed
          : rateFromDisplay(parsed, displayLeft ?? code, code, targetCurrency);
    const r = stored !== null && stored > 0 ? stored : null;
    setRateText(text);
    setRateValue(r);
    setMode('rate');
    setSource('manual');
    setLocked(null);
    setVndText(formatTotalForInput(convert(code, r)));
  };

  const onVndChange = (raw: string) => {
    if (!code) return;
    const text = isVndTarget
      ? raw.replace(/[^0-9.,+\-−ktrKTR ]/g, '')
      : CURRENCIES[targetCurrency].decimals > 0
        ? raw.replace(/[^0-9.,+\-− ]/g, '')
        : raw.replace(/[^0-9+\-− ]/g, '');
    setVndText(text);
    const total = evaluateTotal(text);
    const minor = minorFor(code);
    const derived = total !== null && minor !== null ? deriveRate(total, minor, code) : null;
    if (total !== null && derived !== null) {
      cancelFetch();
      if (!isVndTarget) {
        setDisplayLeft(fxDisplayLeft(code, targetCurrency));
      }
      setRateValue(derived);
      setRateText(formatRateForInput(derived, code));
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
    // A rate that converts the amount past the target limit can't be applied (the status line says why).
    !(mode === 'rate' && minorFor(code) !== null && convert(code, rateValue) === null);
  const apply = () => {
    if (!canApply || code === null || rateValue === null) return;
    const lockedTotal = mode === 'total' ? locked : null;
    onApply(
      buildResult(
        {
          currency: code,
          rate: rateValue,
          rateMode: mode,
          rateSource: source,
          lockedVndTotal: lockedTotal,
        },
        includeEnumerableTargetTotal,
      ),
    );
    onClose();
  };

  const showRate = step === 'rate' && code !== null;
  const info = code ? CURRENCIES[code] : null;
  const name = info ? (lang === 'vi' ? info.nameVi : info.nameEn) : '';
  const title = showRate ? t('fx.rateTitle', { name }) : t('fx.pickCurrency');

  const origin = (() => {
    if (rateValue === null || !code) return null;
    if (mode === 'total') return t('fx.originBankTotal');
    if (source === 'last') {
      const age = provider.remembered[code]?.label;
      return age ? `${t('fx.originLast')} · ${age}` : t('fx.originLast');
    }
    if (source === 'group') {
      const by = provider.remembered[code]?.label;
      return by ? t('fx.originGroup', { name: by }) : t('fx.originManual');
    }
    if (source === 'online') return online.stale ? t('fx.originOnlineStale') : t('fx.originOnline');
    return t('fx.originManual');
  })();

  const activeLeft =
    displayLeft ?? (code ? (isVndTarget ? code : fxDisplayLeft(code, targetCurrency)) : targetCurrency);
  const activeRight = code ? (activeLeft === code ? targetCurrency : code) : targetCurrency;
  const unitRateLabelText = isVndTarget
    ? t('fx.unitRateLabel', { code: code ?? '' })
    : t('fx.unitRatePairLabel', { left: activeLeft, right: activeRight });
  const unitRateSuffix = isVndTarget ? '₫' : activeRight;

  const vndTotal = evaluateTotal(vndText);
  const vndInvalid = vndText.trim() !== '' && vndTotal === null;
  const vndIsExpression = isVndTarget ? /[+\-−a-z]/i.test(vndText) : /[+\-−]/.test(vndText);
  const rateInvalid = rateText !== '' && rateValue === null;
  const amountMinor = code ? minorFor(code) : foreignMinor;
  const noAmount = amountMinor === null;
  const loading = online.status === 'loading';
  /** A rate and an amount that convert to more target currency than the app allows. */
  const overLimit =
    code !== null && mode === 'rate' && rateValue !== null && amountMinor !== null && convert(code, rateValue) === null;
  const referenceRate = code ? (onlineRate ?? provider.remembered[code]?.rate ?? null) : null;
  const rateFarOff = (() => {
    if (
      !rateProvider ||
      !code ||
      mode !== 'rate' ||
      source !== 'manual' ||
      rateValue === null ||
      referenceRate === null ||
      referenceRate <= 0
    ) {
      return false;
    }
    const left = isVndTarget ? code : activeLeft;
    const typedDisplay = left === code ? rateValue : 1 / rateValue;
    const refDisplay = left === code ? referenceRate : 1 / referenceRate;
    return Math.abs(typedDisplay - refDisplay) / refDisplay > 0.3;
  })();
  const referenceRateLabel =
    code && referenceRate !== null
      ? isVndTarget
        ? formatExchangeRate(referenceRate)
        : (() => {
            const d = fxRateDisplay(referenceRate, code, targetCurrency);
            return t('fx.ratePairSummary', { left: d.left, rate: d.text, right: d.right });
          })()
      : '';
  const expressionResult =
    vndIsExpression && vndTotal !== null
      ? `= ${isVndTarget ? formatVnd(vndTotal) : formatMoney(vndTotal, targetCurrency)}`
      : null;
  // One polite live region: loading, the over-limit warning, "unavailable", far-off rate warning, then the expression result (spoken only).
  const statusText = loading
    ? t('fx.form.loadingRate')
    : overLimit
      ? isVndTarget
        ? t('fx.form.overLimit')
        : t('fx.overLimitPair', { code: targetCurrency })
      : online.status === 'unavailable'
        ? t('fx.onlineUnavailable')
        : rateFarOff
          ? t('fx.rateFarOff', { rate: referenceRateLabel })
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
            pinnedTitle={pinnedTitle}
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
                {unitRateLabelText}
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
              <span aria-hidden="true" className="text-base font-semibold text-muted-foreground">
                {unitRateSuffix}
              </span>
            </div>
            <p
              data-testid="fx-rate-status"
              role="status"
              aria-live="polite"
              aria-atomic="true"
              className={cn(
                statusText ? 'm-0 text-sm' : 'sr-only',
                overLimit ? 'text-danger' : rateFarOff ? 'text-warning-foreground' : 'text-muted-foreground',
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
              {isVndTarget ? t('fx.vndTotalLabel') : t('fx.totalPairLabel', { code: targetCurrency })}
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
                placeholder={isVndTarget ? t('fx.form.vndTotalPlaceholder') : t('fx.totalPairPlaceholder')}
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
            <Button variant="ghost" onClick={applyTargetCurrency} className="self-center min-h-11">
              {isVndTarget ? t('fx.switchToVnd') : t('fx.switchToWallet', { code: targetCurrency })}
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
