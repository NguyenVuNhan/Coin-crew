import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CheckedLine } from '@cc/core-capture';
import { fakePlatform, fakeReading } from '@cc/web-shared/test/fakePlatform';
import { mockApi, renderAt } from '@cc/web-shared/test/render';
import { PictureImportScreen } from '../../../screens/PictureImportScreen';
import { checkedLine, pictureText } from '../../../test/pictures';
import { baseRoutes, CHECK, renderResult, resultView } from '../../../test/resultApi';

type Api = ReturnType<typeof mockApi>;
const sent = (api: Api, method: string, path: string) => api.calls.filter((c) => c.method === method && c.path === path);

afterEach(() => vi.unstubAllGlobals());

describe('resuming interrupted paid-back wallet linking', () => {
  it('on reopen after a split-group payment with one failed link, offers only the remaining link and never re-records the payment', async () => {
    let linkedPay2 = false;
    const lineFor = (): CheckedLine =>
      checkedLine('a', {
        direction: 'in',
        state: 'matched',
        added: true,
        match: null,
        ...(linkedPay2 ? {} : { unlinkedPayments: ['pay-2'] }),
      });

    const api = await renderResult({
      ...baseRoutes(() => resultView({ lines: [lineFor()] })),
      'PUT /api/me/personal/group-links/pay-2': () => {
        linkedPay2 = true;
        return Response.json({ link: {} });
      },
    });

    // Must not say "All agree" while pay-2 is still unlinked
    expect(screen.getByTestId('pictures-heading')).not.toHaveTextContent('All agree');

    // Reopen line from the result list
    await userEvent.click(screen.getByTestId('bank-line-a'));
    await screen.findByTestId('line-sheet');

    // Offers ONLY retry linking, never paid-back or confirm
    expect(screen.getByTestId('line-link-retry')).toBeVisible();
    expect(screen.queryByTestId('line-confirm')).toBeNull();
    expect(screen.queryByTestId('line-debts')).toBeNull();

    await userEvent.click(screen.getByTestId('line-link-retry'));

    await waitFor(() => expect(sent(api, 'PUT', '/api/me/personal/group-links/pay-2')).toHaveLength(1));
    expect(sent(api, 'PUT', '/api/me/personal/group-links/pay-2')[0]!.body).toEqual({ walletId: 'w1' });
    expect(sent(api, 'PUT', '/api/me/personal/group-links/pay-1')).toHaveLength(0);
    expect(sent(api, 'POST', `${CHECK}/paid-back`)).toHaveLength(0);
    expect(sent(api, 'POST', `${CHECK}/save`)).toHaveLength(0);
  });

  it('from the audit view, opening a split-group line with an unlinked payment opens the link retry sheet', async () => {
    let linkedPay2 = false;
    const lineFor = (): CheckedLine =>
      checkedLine('a', {
        direction: 'in',
        state: 'matched',
        added: true,
        match: null,
        ...(linkedPay2 ? {} : { unlinkedPayments: ['pay-2'] }),
      });

    const api = mockApi({
      ...baseRoutes(() => resultView({ lines: [lineFor()] })),
      'PUT /api/me/personal/group-links/pay-2': () => {
        linkedPay2 = true;
        return Response.json({ link: {} });
      },
    });
    const platform = fakePlatform({ kind: 'web', apiBase: '', pictureReading: fakeReading([pictureText()]) });
    renderAt(<PictureImportScreen />, { route: '/import/pictures/check-1?view=audit', path: '/import/pictures/:id?', platform });

    await userEvent.click(await screen.findByTestId('audit-line-a'));
    await screen.findByTestId('line-sheet');
    await userEvent.click(screen.getByTestId('line-link-retry'));

    await waitFor(() => expect(sent(api, 'PUT', '/api/me/personal/group-links/pay-2')).toHaveLength(1));
    expect(sent(api, 'POST', `${CHECK}/paid-back`)).toHaveLength(0);
  });
});
