import { describe, it, expect, afterEach, vi } from 'vitest';
import { screen, waitFor, fireEvent } from '@testing-library/react';
import type { ExpensePayView, PayInfo } from '@cc/core-groups';
import { renderAt, mockApi } from '@cc/web-shared/test/render';
import { guestChiView, PIDS } from '@cc/web-shared/test/fixtures';
import { ExpensePay } from '../ExpensePay';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const payRoute = {
  route: '/t/t-1/expenses/e-1/pay',
  path: '/t/:tripId/expenses/:expenseId/pay',
};

function expensePayInfo(): PayInfo {
  return {
    to: { id: PIDS.M, name: 'Minh' },
    amount: 85000,
    bankState: 'none',
    bank: null,
    refCode: 'DALAT C7K2',
    payload: null,
    inFlight: [],
  };
}

function expensePayView(): ExpensePayView {
  return {
    expense: {
      id: 'e-1',
      description: 'Badminton court',
      spentOn: '2026-10-10',
      amount: 425000,
    },
    payer: { id: PIDS.M, name: 'Minh' },
    row: {
      participantId: PIDS.C,
      name: 'Chi',
      isMember: false,
      slots: 1,
      share: 85000,
      remaining: 85000,
      tiles: [],
    },
    viewer: 'self',
    paid: [],
    pay: expensePayInfo(),
  };
}

describe('ExpensePay double-tap guard and idempotencyKey', () => {
  it('double tap on I\'ve paid submits once with an idempotencyKey', async () => {
    let resolvePost!: (res: Response) => void;
    const postPromise = new Promise<Response>((resolve) => {
      resolvePost = resolve;
    });

    const { calls } = mockApi({
      'GET /api/trips/t-1': guestChiView(),
      'GET /api/trips/t-1/version': { version: 3 },
      'GET /api/trips/t-1/expenses/e-1/pay': expensePayView(),
      'POST /api/trips/t-1/expenses/e-1/pay-report': () => postPromise,
    });

    renderAt(<ExpensePay />, payRoute);
    const btn = await screen.findByRole('button', { name: "I've paid" });

    fireEvent.click(btn);
    fireEvent.click(btn);

    await waitFor(() => {
      const posts = calls.filter((c) => c.path === '/api/trips/t-1/expenses/e-1/pay-report');
      expect(posts).toHaveLength(1);
    });

    const posts = calls.filter((c) => c.path === '/api/trips/t-1/expenses/e-1/pay-report');
    expect(posts).toHaveLength(1);
    const body = posts[0]!.body as { amount: number; paidBy: string; idempotencyKey?: string };
    expect(body.amount).toBe(85000);
    expect(body.paidBy).toBe('self');
    expect(typeof body.idempotencyKey).toBe('string');
    expect(body.idempotencyKey!.length).toBeGreaterThanOrEqual(16);

    resolvePost(
      new Response(JSON.stringify({ paymentId: 'pay-1', status: 'says_paid' }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
  });
});
