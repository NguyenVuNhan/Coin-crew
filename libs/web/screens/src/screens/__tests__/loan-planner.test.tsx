import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { renderAt, mockApi } from '../../test/render';
import { App } from '../../App';

afterEach(() => vi.unstubAllGlobals());

describe('retired loan bookmarks', () => {
  it.each(['/loans/plans', '/loans/funds/old-wallet'])('redirects %s to Recurring', async (route) => {
    mockApi({
      'GET /api/me': {
        user: { id: 'u-me', email: 'me@example.com', name: 'Me', consentAt: '2026-10-12T00:00:00.000Z' },
        signIn: { zalo: true },
        mergeRequests: { incoming: [], outgoing: [] },
        personalArea: true,
      },
      'GET /api/me/personal/loans': { loans: [] },
    });
    renderAt(<App />, { route });
    expect(await screen.findByTestId('recurring-add')).toBeVisible();
  });
});
