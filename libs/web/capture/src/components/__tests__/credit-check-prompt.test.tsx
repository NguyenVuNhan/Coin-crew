import { describe, it, expect, afterEach, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CreditCheckView } from '@cc/core-capture';
import type { WalletDetailView } from '@cc/core';
import { mockApi, renderAt } from '@cc/web-shared/test/render';
import { CreditCheckPrompt } from '../inbox/CreditCheckPrompt';

afterEach(() => {
  vi.unstubAllGlobals();
});

const WALLET: WalletDetailView = {
  id: 'w-vcb',
  name: 'VCB Card',
  currency: 'VND',
  balance: -2_000_000,
  isDefault: false,
  kind: 'everyday',
  startAmount: 0,
  startDate: '2026-11-01',
  startCostVnd: null,
  vndValue: -2_000_000,
  icon: 'bank:vcb',
  sortOrder: 0,
  archived: false,
  entryCount: 1,
  linkedBankCode: 'VCB',
};

describe('CreditCheckPrompt', () => {
  it('renders reported vs computed message with fix and dismiss buttons when show is true', async () => {
    const user = userEvent.setup();
    let check: CreditCheckView = {
      show: true,
      reported: 18_500_000,
      computed: 18_000_000,
      reportedAt: '2026-11-29T10:00:00.000Z',
    };

    const { calls } = mockApi({
      'GET /api/me/personal/wallets/w-vcb/credit-check': () => Response.json(check),
      'POST /api/me/personal/wallets/w-vcb/credit-check/fix': () => {
        check = { show: false, reported: null, computed: 18_500_000, reportedAt: null };
        return Response.json({ entryId: 'e-adj' });
      },
      'POST /api/me/personal/wallets/w-vcb/credit-check/dismiss': () => {
        check = { show: false, reported: null, computed: 18_000_000, reportedAt: null };
        return Response.json({ ok: true });
      },
    });

    renderAt(<CreditCheckPrompt wallet={WALLET} />);

    const prompt = await screen.findByTestId('credit-check-prompt');
    expect(prompt).toHaveTextContent(/Vietcombank/);
    expect(prompt).toHaveTextContent(/18[.,]500[.,]000/);
    expect(prompt).toHaveTextContent(/18[.,]000[.,]000/);

    expect(screen.getByTestId('credit-check-fix')).toBeInTheDocument();
    expect(screen.getByTestId('credit-check-dismiss')).toBeInTheDocument();

    await user.click(screen.getByTestId('credit-check-fix'));

    await waitFor(() => {
      expect(
        calls.some(
          (c) =>
            c.method === 'POST' &&
            c.path === '/api/me/personal/wallets/w-vcb/credit-check/fix',
        ),
      ).toBe(true);
      expect(screen.queryByTestId('credit-check-prompt')).not.toBeInTheDocument();
    });
  });

  it('calls dismiss endpoint when dismiss button is clicked', async () => {
    const user = userEvent.setup();
    let check: CreditCheckView = {
      show: true,
      reported: 18_500_000,
      computed: 18_000_000,
      reportedAt: '2026-11-29T10:00:00.000Z',
    };

    const { calls } = mockApi({
      'GET /api/me/personal/wallets/w-vcb/credit-check': () => Response.json(check),
      'POST /api/me/personal/wallets/w-vcb/credit-check/dismiss': () => {
        check = { show: false, reported: null, computed: 18_000_000, reportedAt: null };
        return Response.json({ ok: true });
      },
    });

    renderAt(<CreditCheckPrompt wallet={WALLET} />);

    await screen.findByTestId('credit-check-prompt');
    await user.click(screen.getByTestId('credit-check-dismiss'));

    await waitFor(() => {
      expect(
        calls.some(
          (c) =>
            c.method === 'POST' &&
            c.path === '/api/me/personal/wallets/w-vcb/credit-check/dismiss',
        ),
      ).toBe(true);
      expect(screen.queryByTestId('credit-check-prompt')).not.toBeInTheDocument();
    });
  });

  it('renders nothing when show is false', async () => {
    mockApi({
      'GET /api/me/personal/wallets/w-vcb/credit-check': {
        show: false,
        reported: null,
        computed: 18_000_000,
        reportedAt: null,
      },
    });

    renderAt(<CreditCheckPrompt wallet={WALLET} />);

    await waitFor(() => {
      expect(screen.queryByTestId('credit-check-prompt')).not.toBeInTheDocument();
    });
  });
});
