// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement, type ReactNode } from 'react';
import type {
  ContractLoanBase,
  ContractLoanFigureInput,
  ContractLoanFigureResponse,
  ContractLoanFundInput,
  ContractLoanFundView,
  ContractLoanInput,
  ContractLoanPartDefaultsResponse,
  ContractLoanPaymentDeleteResponse,
  ContractLoanPaymentInput,
  ContractLoanPaymentResponse,
  ContractLoanPlannerResponse,
  ContractLoanRateInput,
  ContractLoanRateResponse,
  ContractLoanResponse,
  ContractLoansResponse,
  ContractLoanView,
} from '@cc/core';
import { ALLOC_PLANS_KEY, ALLOC_SUGGEST_KEY } from '../allocation';
import { WALLETS_KEY } from '../personal';
import { PERSONAL_REPORT_KEY, PERSONAL_SUMMARY_KEY } from '../personalMoney';
import {
  LOANS_KEY,
  useAddBankFigure,
  useAddLoanRate,
  useDeleteLoan,
  useDeleteLoanPayment,
  useLoan,
  useLoanFund,
  useLoanPartDefaults,
  useLoanPlanner,
  useLoans,
  useRecordLoanPayment,
  useSaveLoan,
  useSaveLoanFund,
  useSettleManualLoan,
  useUpdateManualLoan,
} from '../contractLoans';

type Handler = (init: RequestInit | undefined, url: string) => Response | Promise<Response>;

function mockApi(routes: Record<string, Handler | unknown>) {
  const calls: { method: string; path: string; url: string; body: unknown }[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const path = url.replace(/^https?:\/\/[^/]+/, '').split('?')[0]!;
    const method = (init?.method ?? 'GET').toUpperCase();
    calls.push({
      method,
      path,
      url,
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    });
    const handler = routes[`${method} ${path}`];
    if (handler === undefined) {
      return Response.json({ error: { code: 'NOT_FOUND', message: 'Not found' } }, { status: 404 });
    }
    if (typeof handler === 'function') return (handler as Handler)(init, url);
    if (handler === null) return new Response(null, { status: 204 });
    return Response.json(handler);
  });
  vi.stubGlobal('fetch', fetchMock);
  return { calls, fetchMock };
}

function makeQueryClient() {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
  client.setQueryData(['me'], { user: { id: 'owner-a' } });
  return client;
}

function makeWrapper(queryClient: QueryClient) {
  return ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client: queryClient }, children);
}

const sampleLoanBase: ContractLoanBase = {
  id: 'loan-1',
  name: 'HĐ chính',
  lender: 'Techcombank',
  principal: 2_800_000_000,
  totalDisbursed: 2_800_000_000,
  startDate: '2024-03-15',
  endDate: '2046-03-15',
  interest: { kind: 'yearly', mmdd: '12-25' },
  principalMode: 'free',
  graceEnd: null,
  shortenOnPrepay: false,
  dayCount: 'skip_first',
  feeFreePerYear: 0,
  minPrepay: 0,
  minPrincipalPerYear: 0,
  paidBy: 'owner',
  fundWalletId: 'w-house',
  archivedAt: null,
  rates: [{ id: 'rate-1', fromDate: '2026-01-01', partAMicro: 7_000_000, partBMicro: 2_500_000 }],
  fees: [],
  figures: [],
  state: {
    principalLeft: 2_600_000_000,
    interestAccrued: 0,
    interestOverdue: 0,
    lastInterestDate: null,
    nextInterestDate: '2026-12-25',
    nextInterestEstimate: 21_000_000,
    figureDiff: null,
    paidOff: false,
  },
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
};

const sampleLoanView: ContractLoanView = {
  ...sampleLoanBase,
  disbursements: [],
  upcoming: [{ kind: 'interest', date: '2026-12-25', amount: 21_000_000 }],
  schedule: [],
  payments: [],
  endLump: null,
};

const samplePlannerRes: ContractLoanPlannerResponse = {
  incomeEstimate: { amount: 50_000_000, months: ['2026-09', '2026-10', '2026-11'] },
  paydayDay: 1,
  loans: [
    {
      id: 'loan-1',
      name: 'HĐ chính',
      rateMicro: 9_500_000,
      principalLeft: 2_600_000_000,
      minPrincipalPerYear: 0,
      fundWalletId: 'w-house',
      saved: 0,
      planLine: {
        planId: 'plan-1',
        planName: 'Kế hoạch chính',
        mode: 'fixed',
        amount: 35_000_000,
        bps: null,
        perPayday: 35_000_000,
      },
      result: null,
    },
  ],
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('contractLoans data hooks', () => {
  it('updates manual loan metadata with the confirmed revision', async () => {
    const path = '/api/me/personal/loans/loan%2F1/manual';
    const response = { loanId: 'loan/1', revision: 4 };
    const { calls } = mockApi({ [`PATCH ${path}`]: response });
    const client = makeQueryClient();
    const readinessKey = [...LOANS_KEY, 'readiness', 'loan/1'];
    client.setQueryData(readinessKey, { monthlyTarget: 1_000 });
    const { result } = renderHook(() => useUpdateManualLoan('loan/1'), { wrapper: makeWrapper(client) });
    const input = {
      revision: 3, name: 'Home', monthlyTarget: 2_000, scheduledEndDate: null, confirmReview: true,
    };

    await act(async () => {
      await expect(result.current.mutateAsync(input)).resolves.toEqual(response);
    });

    expect(calls).toEqual([expect.objectContaining({
      method: 'PATCH', path, body: { ...input, requestId: expect.any(String) },
    })]);
    expect(client.getQueryState(readinessKey)?.isInvalidated).toBe(true);
  });

  it('settles a manual loan with the chosen surplus disposition', async () => {
    const path = '/api/me/personal/loans/loan%2F1/settle';
    const response = { loanId: 'loan/1', revision: 5 };
    const { calls } = mockApi({ [`POST ${path}`]: response });
    const client = makeQueryClient();
    const depositsKey = ['me', 'personal', 'deposits', 'wallet-a'];
    client.setQueryData(depositsKey, { deposits: [] });
    const { result } = renderHook(() => useSettleManualLoan('loan/1'), { wrapper: makeWrapper(client) });
    const input = {
      revision: 4, confirmSettlement: true, cancelFutureDues: true, surplus: 'release', requestId: 'settle-1',
    } as const;

    await act(async () => {
      await expect(result.current.mutateAsync(input)).resolves.toEqual(response);
    });

    expect(calls).toEqual([expect.objectContaining({ method: 'POST', path, body: input })]);
    expect(client.getQueryState(depositsKey)?.isInvalidated).toBe(true);
  });

  it('fetches loans list and single loan detail (disabled when id is null)', async () => {
    const listRes: ContractLoansResponse = { loans: [sampleLoanBase] };
    const detailRes: ContractLoanResponse = { loan: sampleLoanView };
    const { calls } = mockApi({
      'GET /api/me/personal/loans': listRes,
      'GET /api/me/personal/loans/loan-1': detailRes,
    });

    const qc = makeQueryClient();
    const wrapper = makeWrapper(qc);

    const { result: listHook } = renderHook(() => useLoans(), { wrapper });
    await waitFor(() => expect(listHook.current.isSuccess).toBe(true));
    expect(listHook.current.data).toEqual(listRes);

    const { result: idleHook } = renderHook(() => useLoan(null), { wrapper });
    expect(idleHook.current.fetchStatus).toBe('idle');

    const { result: detailHook } = renderHook(() => useLoan('loan-1'), { wrapper });
    await waitFor(() => expect(detailHook.current.isSuccess).toBe(true));
    expect(detailHook.current.data).toEqual(detailRes);
    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual([
      'GET /api/me/personal/loans',
      'GET /api/me/personal/loans/loan-1',
    ]);
  });

  it('creates, updates, and deletes a loan while invalidating LOANS_KEY', async () => {
    const loanRes: ContractLoanResponse = { loan: sampleLoanView };
    const input: ContractLoanInput = {
      name: 'HĐ chính',
      lender: 'Techcombank',
      principal: 2_800_000_000,
      startDate: '2024-03-15',
      endDate: '2046-03-15',
      interest: { kind: 'yearly', mmdd: '12-25' },
    };

    const { calls } = mockApi({
      'POST /api/me/personal/loans': loanRes,
      'PUT /api/me/personal/loans/loan-1': loanRes,
      'DELETE /api/me/personal/loans/loan-1': { ok: true },
    });

    const qc = makeQueryClient();
    const invalidateSpy = vi.spyOn(qc, 'invalidateQueries');
    const wrapper = makeWrapper(qc);

    const { result: saveHook } = renderHook(() => useSaveLoan(), { wrapper });
    await act(async () => {
      await saveHook.current.mutateAsync({ input });
      await saveHook.current.mutateAsync({ id: 'loan-1', input });
    });

    const { result: deleteHook } = renderHook(() => useDeleteLoan(), { wrapper });
    await act(async () => {
      await deleteHook.current.mutateAsync('loan-1');
    });

    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual([
      'POST /api/me/personal/loans',
      'PUT /api/me/personal/loans/loan-1',
      'DELETE /api/me/personal/loans/loan-1',
    ]);
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: LOANS_KEY });
    expect(invalidateSpy).toHaveBeenCalledTimes(3);
  });

  it('adds rate and bank figure and invalidates LOANS_KEY', async () => {
    const rateInput: ContractLoanRateInput = {
      fromDate: '2027-01-01',
      partAMicro: 7_000_000,
      partBMicro: 4_000_000,
    };
    const rateRes: ContractLoanRateResponse = {
      rate: { id: 'rate-2', ...rateInput },
      loan: sampleLoanView,
      change: {
        nextInterest: [21_000_000, 23_500_000],
        endDate: ['2039-03-15', '2039-08-15'],
        coverShort: [0, 2_000_000],
      },
    };
    const figureInput: ContractLoanFigureInput = {
      date: '2026-12-25',
      principalLeft: 2_592_000_000,
      interestDue: 20_987_000,
    };
    const figureRes: ContractLoanFigureResponse = {
      figure: { id: 'fig-1', date: '2026-12-25', principalLeft: 2_592_000_000, interestDue: 20_987_000 },
      loan: sampleLoanView,
      change: {
        nextInterest: [21_000_000, 20_987_000],
        endDate: ['2039-03-15', '2039-03-15'],
        coverShort: [0, 0],
      },
    };

    const { calls } = mockApi({
      'POST /api/me/personal/loans/loan-1/rates': rateRes,
      'POST /api/me/personal/loans/loan-1/figures': figureRes,
    });

    const qc = makeQueryClient();
    const invalidateSpy = vi.spyOn(qc, 'invalidateQueries');
    const wrapper = makeWrapper(qc);

    const { result: rateHook } = renderHook(() => useAddLoanRate('loan-1'), { wrapper });
    await act(async () => {
      const res = await rateHook.current.mutateAsync(rateInput);
      expect(res).toEqual(rateRes);
    });

    const { result: figHook } = renderHook(() => useAddBankFigure('loan-1'), { wrapper });
    await act(async () => {
      const res = await figHook.current.mutateAsync(figureInput);
      expect(res).toEqual(figureRes);
    });

    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual([
      'POST /api/me/personal/loans/loan-1/rates',
      'POST /api/me/personal/loans/loan-1/figures',
    ]);
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: LOANS_KEY });
    expect(invalidateSpy).toHaveBeenCalledTimes(2);
  });

  it('recording a payment invalidates loans, wallets and reports', async () => {
    const payInput: ContractLoanPaymentInput = {
      part: 'principal',
      amount: 8_000_000,
      date: '2026-12-25',
      source: 'wallet',
      walletId: 'w-house',
      categoryId: 'cat-debt',
      excludeFromReports: true,
    };
    const payRes: ContractLoanPaymentResponse = {
      payment: {
        id: 'pay-1',
        date: '2026-12-25',
        part: 'principal',
        amount: 8_000_000,
        transactionId: 'tx-1',
        source: 'wallet',
        createdAt: '2026-12-25T00:00:00.000Z',
      },
      entry: null,
      loan: sampleLoanView,
    };
    const delRes: ContractLoanPaymentDeleteResponse = { ok: true, loan: sampleLoanView };
    const defaultsRes: ContractLoanPartDefaultsResponse = {
      contractTagId: 'tag-loan-1',
      principal: { categoryId: 'cat-debt', excludeFromReports: true, tags: ['#HĐ-chính', '#Gốc'] },
      interest: { categoryId: 'cat-house', excludeFromReports: false, tags: ['#HĐ-chính', '#Lãi'] },
      fee: { categoryId: 'cat-fee', excludeFromReports: false, tags: ['#HĐ-chính', '#Phí'] },
    };

    const { calls } = mockApi({
      'GET /api/me/personal/loans/loan-1/part-defaults': defaultsRes,
      'POST /api/me/personal/loans/loan-1/payments': payRes,
      'DELETE /api/me/personal/loans/loan-1/payments/pay-1': delRes,
    });

    const qc = makeQueryClient();
    const invalidateSpy = vi.spyOn(qc, 'invalidateQueries');
    const wrapper = makeWrapper(qc);

    const { result: defaultsHook } = renderHook(() => useLoanPartDefaults('loan-1'), { wrapper });
    await waitFor(() => expect(defaultsHook.current.isSuccess).toBe(true));
    expect(defaultsHook.current.data).toEqual(defaultsRes);

    const { result: recHook } = renderHook(() => useRecordLoanPayment('loan-1'), { wrapper });
    await act(async () => {
      await recHook.current.mutateAsync(payInput);
    });

    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: LOANS_KEY });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: WALLETS_KEY });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: PERSONAL_SUMMARY_KEY });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: PERSONAL_REPORT_KEY });

    invalidateSpy.mockClear();

    const { result: delHook } = renderHook(() => useDeleteLoanPayment('loan-1'), { wrapper });
    await act(async () => {
      await delHook.current.mutateAsync('pay-1');
    });

    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: LOANS_KEY });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: WALLETS_KEY });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: PERSONAL_SUMMARY_KEY });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: PERSONAL_REPORT_KEY });

    expect(calls.filter((c) => c.method !== 'GET').map((c) => `${c.method} ${c.path}`)).toEqual([
      'POST /api/me/personal/loans/loan-1/payments',
      'DELETE /api/me/personal/loans/loan-1/payments/pay-1',
    ]);
  });

  it('GET planner returns the response; saving fund invalidates allocation plans and suggest', async () => {
    const fundView: ContractLoanFundView = {
      coverMonths: 12,
      stressMicro: 2_000_000,
      cover: 300_000_000,
      target: 300_000_000,
      have: 310_000_000,
      nextBill: null,
    };
    const fundInput: ContractLoanFundInput = { coverMonths: 12, stressMicro: 3_000_000 };

    const { calls } = mockApi({
      'GET /api/me/personal/loans/planner': samplePlannerRes,
      'GET /api/me/personal/loans/funds/w-house': fundView,
      'PUT /api/me/personal/loans/funds/w-house': { ...fundView, stressMicro: 3_000_000 },
    });

    const qc = makeQueryClient();
    const invalidateSpy = vi.spyOn(qc, 'invalidateQueries');
    const wrapper = makeWrapper(qc);

    const { result: plannerHook } = renderHook(() => useLoanPlanner(), { wrapper });
    await waitFor(() => expect(plannerHook.current.isSuccess).toBe(true));
    expect(plannerHook.current.data).toEqual(samplePlannerRes);

    invalidateSpy.mockClear();

    const { result: fundHook } = renderHook(() => useLoanFund('w-house'), { wrapper });
    await waitFor(() => expect(fundHook.current.isSuccess).toBe(true));
    expect(fundHook.current.data).toEqual(fundView);

    const { result: saveFundHook } = renderHook(() => useSaveLoanFund('w-house'), { wrapper });
    await act(async () => {
      await saveFundHook.current.mutateAsync(fundInput);
    });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: LOANS_KEY });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ALLOC_PLANS_KEY });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ALLOC_SUGGEST_KEY });

    expect(calls.filter((c) => c.method !== 'GET').map((c) => `${c.method} ${c.path}`)).toEqual([
      'PUT /api/me/personal/loans/funds/w-house',
    ]);
  });
});
