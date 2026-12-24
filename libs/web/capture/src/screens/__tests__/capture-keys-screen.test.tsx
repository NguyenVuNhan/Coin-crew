import { describe, it, expect, afterEach, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CaptureKeyView } from '@cc/core-capture';
import type { LearnedResponse } from '@cc/core';
import { mockApi, renderAt } from '@cc/web-shared/test/render';
import { CaptureKeysScreen } from '../CaptureKeysScreen';

afterEach(() => {
  vi.unstubAllGlobals();
});

const EMPTY_LEARNED: LearnedResponse = {
  templates: [],
  accounts: [],
  merchants: [],
};

describe('CaptureKeysScreen', () => {
  it('create key shows the secret once with a copy button and the list afterwards shows only name and last4', async () => {
    const user = userEvent.setup();
    const keys: CaptureKeyView[] = [];
    const writeText = vi.fn(async () => {});
    vi.stubGlobal('navigator', { clipboard: { writeText } });

    mockApi({
      'GET /api/me/personal/capture/keys': () => Response.json({ keys }),
      'GET /api/me/personal/inbox/learned': EMPTY_LEARNED,
      'GET /api/me/personal/wallets': { wallets: [] },
      'GET /api/me/personal/categories': { categories: [] },
      'POST /api/me/personal/capture/keys': async (init?: RequestInit) => {
        const body = JSON.parse(String(init?.body)) as { name: string };
        const created: CaptureKeyView = {
          id: 'k-1',
          name: body.name,
          last4: '9zQa',
          createdAt: '2026-11-29T10:00:00.000Z',
          lastUsedAt: null,
        };
        keys.push(created);
        return Response.json(
          { key: created, secret: 'cck_secret_token_value_9zQa' },
          { status: 201 },
        );
      },
    });

    renderAt(<CaptureKeysScreen />, { route: '/settings/capture', path: '/settings/capture' });

    await user.click(await screen.findByTestId('capture-key-create-btn'));
    await user.type(await screen.findByTestId('capture-key-name-input'), 'iPhone Shortcut');
    await user.click(screen.getByTestId('capture-key-submit'));

    const secretEl = await screen.findByTestId('capture-key-secret');
    expect(secretEl).toHaveTextContent('cck_secret_token_value_9zQa');

    const copyBtn = screen.getByTestId('capture-key-copy');
    await user.click(copyBtn);
    expect(writeText).toHaveBeenCalledWith('cck_secret_token_value_9zQa');

    await user.click(screen.getByTestId('capture-key-done'));

    const row = await screen.findByTestId('capture-key-row-k-1');
    expect(row).toHaveTextContent('iPhone Shortcut');
    expect(row).toHaveTextContent('9zQa');
    expect(screen.queryByText('cck_secret_token_value_9zQa')).not.toBeInTheDocument();
  });

  it('revoke asks for confirmation then removes the row', async () => {
    const user = userEvent.setup();
    let keys: CaptureKeyView[] = [
      {
        id: 'k-1',
        name: 'My Shortcut',
        last4: 'ab12',
        createdAt: '2026-11-28T08:00:00.000Z',
        lastUsedAt: null,
      },
    ];

    const { calls } = mockApi({
      'GET /api/me/personal/capture/keys': () => Response.json({ keys }),
      'GET /api/me/personal/inbox/learned': EMPTY_LEARNED,
      'GET /api/me/personal/wallets': { wallets: [] },
      'GET /api/me/personal/categories': { categories: [] },
      'POST /api/me/personal/capture/keys/k-1/revoke': () => {
        keys = [];
        return new Response(null, { status: 204 });
      },
    });

    renderAt(<CaptureKeysScreen />, { route: '/settings/capture', path: '/settings/capture' });

    await screen.findByTestId('capture-key-row-k-1');
    await user.click(screen.getByTestId('capture-key-revoke-k-1'));

    const confirmBtn = await screen.findByTestId('capture-key-revoke-confirm');
    await user.click(confirmBtn);

    await waitFor(() => {
      expect(
        calls.some(
          (c) => c.method === 'POST' && c.path === '/api/me/personal/capture/keys/k-1/revoke',
        ),
      ).toBe(true);
      expect(screen.queryByTestId('capture-key-row-k-1')).not.toBeInTheDocument();
    });
  });

  it('learned section lists and deletes a template', async () => {
    const user = userEvent.setup();
    let learned: LearnedResponse = {
      templates: [
        {
          id: 'tpl-1',
          source: 'VCB',
          kind: 'payment',
          uses: 5,
          trusted: true,
          lastUsedAt: '2026-11-29T10:00:00.000Z',
        },
      ],
      accounts: [],
      merchants: [],
    };

    const { calls } = mockApi({
      'GET /api/me/personal/capture/keys': { keys: [] },
      'GET /api/me/personal/inbox/learned': () => Response.json(learned),
      'GET /api/me/personal/wallets': { wallets: [] },
      'GET /api/me/personal/categories': { categories: [] },
      'DELETE /api/me/personal/inbox/learned/templates/tpl-1': () => {
        learned = EMPTY_LEARNED;
        return new Response(null, { status: 204 });
      },
    });

    renderAt(<CaptureKeysScreen />, { route: '/settings/capture', path: '/settings/capture' });

    const tplRow = await screen.findByTestId('learned-template-tpl-1');
    expect(tplRow).toHaveTextContent('VCB');

    await user.click(screen.getByTestId('learned-template-delete-tpl-1'));

    await waitFor(() => {
      expect(
        calls.some(
          (c) =>
            c.method === 'DELETE' &&
            c.path === '/api/me/personal/inbox/learned/templates/tpl-1',
        ),
      ).toBe(true);
      expect(screen.queryByTestId('learned-template-tpl-1')).not.toBeInTheDocument();
    });
  });
});
