import { useCallback, useReducer } from 'react';
import {
  convertFx,
  isCurrencyCode,
  type CurrencyCode,
  type EntryFx,
  type EntryView,
  type FxRateMode,
  type FxRateSource,
} from '@cc/core';
import type { CurrencyRateResult } from '@cc/web-shared/components/CurrencyRateSheet';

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

interface EntryFxReducerState {
  state: EntryFxState;
  sheet: EntryFxSheetStep;
  sheetEverOpened: boolean;
  lockReleased: boolean;
}

const INITIAL_REDUCER_STATE: EntryFxReducerState = {
  state: INITIAL_FX_STATE,
  sheet: null,
  sheetEverOpened: false,
  lockReleased: false,
};

type EntryFxAction =
  | { type: 'openSheet'; step: 'currency' | 'rate' }
  | { type: 'closeSheet' }
  | { type: 'reset' }
  | { type: 'apply'; result: CurrencyRateResult; walletCurrency: CurrencyCode }
  | { type: 'onAmountEdited' }
  | { type: 'onWalletCurrencyChange'; nextWalletCurrency: CurrencyCode }
  | { type: 'fromEntry'; entry: EntryView }
  | {
      type: 'fromCapture';
      draft: { currency?: string | null; amount?: number | null };
      wallet: { currency: CurrencyCode } | undefined;
    };

function entryFxReducer(prev: EntryFxReducerState, action: EntryFxAction): EntryFxReducerState {
  switch (action.type) {
    case 'openSheet':
      return { ...prev, sheet: action.step, sheetEverOpened: true };
    case 'closeSheet':
      return { ...prev, sheet: null };
    case 'reset':
      return { ...prev, state: INITIAL_FX_STATE, sheet: null, lockReleased: false };
    case 'apply': {
      const { result, walletCurrency } = action;
      if (result.currency === walletCurrency) {
        return { ...prev, state: INITIAL_FX_STATE, lockReleased: false };
      }
      const lockedTotal =
        result.rateMode === 'total'
          ? (result.lockedTargetTotal ?? result.lockedVndTotal ?? null)
          : null;
      return {
        ...prev,
        lockReleased: false,
        state: {
          currency: result.currency,
          rate: result.rate,
          rateMode: result.rateMode,
          rateSource: result.rateSource,
          lockedTotal,
        },
      };
    }
    case 'onAmountEdited': {
      if (prev.state.rateMode !== 'total') return prev;
      return {
        ...prev,
        lockReleased: prev.state.currency !== null ? true : prev.lockReleased,
        state: {
          ...prev.state,
          rateMode: 'rate',
          lockedTotal: null,
        },
      };
    }
    case 'onWalletCurrencyChange': {
      if (prev.state.currency === null) return prev;
      if (prev.state.currency === action.nextWalletCurrency) {
        return { ...prev, state: INITIAL_FX_STATE, sheet: null, lockReleased: false };
      }
      return {
        state: {
          currency: prev.state.currency,
          rate: null,
          rateMode: 'rate',
          rateSource: 'manual',
          lockedTotal: null,
        },
        lockReleased: false,
        sheet: 'rate',
        sheetEverOpened: true,
      };
    }
    case 'fromEntry': {
      const e = action.entry;
      if (!e.fx) {
        return { ...prev, state: INITIAL_FX_STATE, sheet: null, lockReleased: false };
      }
      return {
        state: {
          currency: e.fx.currency,
          rate: e.fx.rate,
          rateMode: e.fx.rateMode,
          rateSource: e.fx.rateSource,
          lockedTotal: e.fx.rateMode === 'total' ? e.amount : null,
        },
        sheet: null,
        lockReleased: false,
        sheetEverOpened: true,
      };
    }
    case 'fromCapture': {
      const { draft, wallet } = action;
      if (
        !draft.currency ||
        !isCurrencyCode(draft.currency) ||
        !wallet ||
        draft.currency === wallet.currency
      ) {
        return { ...prev, state: INITIAL_FX_STATE, sheet: null, lockReleased: false };
      }
      return {
        state: {
          currency: draft.currency,
          rate: null,
          rateMode: 'rate',
          rateSource: 'manual',
          lockedTotal: null,
        },
        lockReleased: false,
        sheet: 'rate',
        sheetEverOpened: true,
      };
    }
  }
}

/**
 * Foreign-currency state for `EntryPage` (expense/income only).
 * Tracks the paid currency, rate/mode/source, locked target total, and `CurrencyRateSheet` open state.
 */
export function useEntryFx() {
  const [{ state, sheet, sheetEverOpened, lockReleased }, dispatch] = useReducer(
    entryFxReducer,
    INITIAL_REDUCER_STATE,
  );

  const openSheet = useCallback((step: 'currency' | 'rate') => {
    dispatch({ type: 'openSheet', step });
  }, []);

  const closeSheet = useCallback(() => {
    dispatch({ type: 'closeSheet' });
  }, []);

  const reset = useCallback(() => {
    dispatch({ type: 'reset' });
  }, []);

  const apply = useCallback(
    (result: CurrencyRateResult, walletCurrency: CurrencyCode): { switchedToWallet: boolean } => {
      dispatch({ type: 'apply', result, walletCurrency });
      return { switchedToWallet: result.currency === walletCurrency };
    },
    [],
  );

  const onAmountEdited = useCallback(() => {
    dispatch({ type: 'onAmountEdited' });
  }, []);

  const onWalletCurrencyChange = useCallback((nextWalletCurrency: CurrencyCode) => {
    dispatch({ type: 'onWalletCurrencyChange', nextWalletCurrency });
  }, []);

  const fromEntry = useCallback((e: EntryView) => {
    dispatch({ type: 'fromEntry', entry: e });
  }, []);

  const fromCapture = useCallback(
    (
      draft: { currency?: string | null; amount?: number | null },
      wallet: { currency: CurrencyCode } | undefined,
    ) => {
      dispatch({ type: 'fromCapture', draft, wallet });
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
