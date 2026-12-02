import { useCallback, useState } from 'react';
import {
  convertFx,
  isCurrencyCode,
  type CurrencyCode,
  type EntryFx,
  type EntryView,
  type FxRateMode,
  type FxRateSource,
} from '@cc/core';
import type { CurrencyRateResult } from '../../components/CurrencyRateSheet';

export interface EntryFxState {
  currency: CurrencyCode | null;
  rate: number | null;
  rateMode: FxRateMode;
  rateSource: FxRateSource;
  lockedTotal: number | null;
}

export type EntryFxSheetStep = 'currency' | 'rate' | null;

const INITIAL_FX_STATE: EntryFxState = {
  currency: null,
  rate: null,
  rateMode: 'rate',
  rateSource: 'manual',
  lockedTotal: null,
};

/**
 * Foreign-currency state for `EntryPage` (expense/income only).
 * Tracks the paid currency, rate/mode/source, locked target total, and `CurrencyRateSheet` open state.
 */
export function useEntryFx() {
  const [state, setState] = useState<EntryFxState>(INITIAL_FX_STATE);
  const [sheet, setSheet] = useState<EntryFxSheetStep>(null);
  const [sheetEverOpened, setSheetEverOpened] = useState(false);
  const [lockReleased, setLockReleased] = useState(false);

  const openSheet = useCallback((step: 'currency' | 'rate') => {
    setSheet(step);
    setSheetEverOpened(true);
  }, []);

  const closeSheet = useCallback(() => {
    setSheet(null);
  }, []);

  const reset = useCallback(() => {
    setState(INITIAL_FX_STATE);
    setSheet(null);
    setLockReleased(false);
  }, []);

  const apply = useCallback(
    (result: CurrencyRateResult, walletCurrency: CurrencyCode): { switchedToWallet: boolean } => {
      setLockReleased(false);
      if (result.currency === walletCurrency) {
        setState(INITIAL_FX_STATE);
        return { switchedToWallet: true };
      }
      const lockedTotal =
        result.rateMode === 'total'
          ? (result.lockedTargetTotal ?? result.lockedVndTotal ?? null)
          : null;
      setState({
        currency: result.currency,
        rate: result.rate,
        rateMode: result.rateMode,
        rateSource: result.rateSource,
        lockedTotal,
      });
      return { switchedToWallet: false };
    },
    [],
  );

  const onAmountEdited = useCallback(() => {
    setState((prev) => {
      if (prev.rateMode !== 'total') return prev;
      if (prev.currency !== null) {
        setLockReleased(true);
      }
      return {
        ...prev,
        rateMode: 'rate',
        lockedTotal: null,
      };
    });
  }, []);

  const onWalletCurrencyChange = useCallback((nextWalletCurrency: CurrencyCode) => {
    setState((prev) => {
      if (prev.currency === null) return prev;
      if (prev.currency === nextWalletCurrency) {
        setSheet(null);
        setLockReleased(false);
        return INITIAL_FX_STATE;
      }
      setLockReleased(false);
      setSheet('rate');
      setSheetEverOpened(true);
      return {
        currency: prev.currency,
        rate: null,
        rateMode: 'rate',
        rateSource: 'manual',
        lockedTotal: null,
      };
    });
  }, []);

  const fromEntry = useCallback((e: EntryView) => {
    if (!e.fx) {
      setState(INITIAL_FX_STATE);
      setSheet(null);
      setLockReleased(false);
      return;
    }
    setState({
      currency: e.fx.currency,
      rate: e.fx.rate,
      rateMode: e.fx.rateMode,
      rateSource: e.fx.rateSource,
      lockedTotal: e.fx.rateMode === 'total' ? e.amount : null,
    });
    setSheet(null);
    setLockReleased(false);
    setSheetEverOpened(true);
  }, []);

  const fromCapture = useCallback(
    (
      draft: { currency?: string | null; amount?: number | null },
      wallet: { currency: CurrencyCode } | undefined,
    ) => {
      if (!draft.currency || !isCurrencyCode(draft.currency) || !wallet || draft.currency === wallet.currency) {
        setState(INITIAL_FX_STATE);
        setSheet(null);
        setLockReleased(false);
        return;
      }
      setState({
        currency: draft.currency,
        rate: null,
        rateMode: 'rate',
        rateSource: 'manual',
        lockedTotal: null,
      });
      setLockReleased(false);
      setSheet('rate');
      setSheetEverOpened(true);
    },
    [],
  );

  const convert = useCallback(
    (foreignMinor: number | null, walletCurrency: CurrencyCode): number | null => {
      if (!state.currency || state.currency === walletCurrency || foreignMinor === null) {
        return null;
      }
      if (state.rateMode === 'total' && state.lockedTotal !== null) {
        return state.lockedTotal;
      }
      if (state.rate === null) {
        return null;
      }
      return convertFx(foreignMinor, state.currency, walletCurrency, state.rate);
    },
    [state.currency, state.rate, state.rateMode, state.lockedTotal],
  );

  const toInput = useCallback(
    (foreignMinor: number | null): EntryFx | null => {
      if (!state.currency || state.rate === null || foreignMinor === null || foreignMinor <= 0) {
        return null;
      }
      return {
        currency: state.currency,
        amount: foreignMinor,
        rate: state.rate,
        rateMode: state.rateMode,
        rateSource: state.rateSource,
      };
    },
    [state.currency, state.rate, state.rateMode, state.rateSource],
  );

  return {
    ...state,
    sheet,
    sheetEverOpened,
    lockReleased,
    openSheet,
    closeSheet,
    apply,
    onAmountEdited,
    onWalletCurrencyChange,
    convert,
    toInput,
    reset,
    fromEntry,
    fromCapture,
  };
}
