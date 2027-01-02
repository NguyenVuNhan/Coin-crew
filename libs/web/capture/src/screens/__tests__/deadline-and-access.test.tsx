import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, screen, waitFor } from '@testing-library/react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import type { InboxResponse, WalletDetailView } from '@cc/core';
import type { ToUpdateItem } from '@cc/core-capture';
import { useMe } from '@cc/web-data-access/hooks';
import { PERSONAL_INBOX_KEY } from '@cc/web-data-access/inbox';
import { fakePlatform, fakeReading } from '@cc/web-shared/test/fakePlatform';
import { mockApi, renderAt } from '@cc/web-shared/test/render';
import { CHECK_KEY } from '../../data/bankImports';
import { CaptureKeysScreen } from '../CaptureKeysScreen';
import { InboxScreen } from '../InboxScreen';
import { PictureImportScreen } from '../PictureImportScreen';
import { ToUpdateScreen } from '../ToUpdateScreen';
import { checkedLine, checkView, pictureText } from '../../test/pictures';
import { BASE, baseRoutes } from '../../test/resultApi';

const DEADLINE = '2026-11-30T05:00:00.000Z';
const BEFORE = new Date('2026-11-30T04:59:59.000Z');

const wallet: WalletDetailView = {
  id: 'w1', name: 'Vietcombank', currency: 'VND', kind: 'everyday', startAmount: 0, startDate: '2026-01-01',
  startCostVnd: null, balance: 1_000_000, vndValue: 1_000_000, entryCount: 0, isDefault: true, archived: false,
  icon: null, sortOrder: 0, excludeFromReports: false, linkedBankCode: 'VCB',
};

const inboxWithPicture = (bankWordsUntil: string): InboxResponse => ({
  days: [
    {
      date: '2026-08-23',
      fineCount: 0,
      items: [
        {
          id: 'item-tr',
          kind: 'capture',
          ruleId: null,
          dueOn: '2026-08-23',
          draft: null,
          meta: null,
          status: 'waiting',
          createdOn: '2026-09-01',
          waitingDays: 0,
          capture: {
            draft: {
              type: 'expense', amount: 51_000, currency: 'VND', walletId: 'w1', categoryId: null,
              merchant: null, occurredAt: '2026-08-23T07:45:12+07:00', time: '07:45', note: null, tags: [],
            },
            meta: {
              source: 'picture:VCB', templateId: null, trusted: false, explicitFields: true, notPayment: false,
              balance: null, accountLast4: '7890', importId: 'check-1',
              bankWords: 'CT tu ··7890 LE VAN TEST toi CANARY PAYEE',
              bankWordsUntil,
              needsAmount: false, clue: null, merchantKey: null,
            },
            hasRaw: false, flags: [], looksFine: false,
          },
        },
        {
          id: 'item-card',
          kind: 'capture',
          ruleId: null,
          dueOn: '2026-08-23',
          draft: null,
          meta: null,
          status: 'waiting',
          createdOn: '2026-09-01',
          waitingDays: 0,
          capture: {
            draft: {
              type: 'expense', amount: 42_000, currency: 'VND', walletId: 'w1', categoryId: null,
              merchant: 'CANARY CAFE', occurredAt: '2026-08-23T08:00:00+07:00', time: '08:00', note: null, tags: [],
            },
            meta: {
              source: 'picture:VCB', templateId: null, trusted: false, explicitFields: true, notPayment: false,
              balance: null, accountLast4: '7890', importId: 'check-1',
              bankWords: 'CANARY CAFE',
              bankWordsUntil,
              needsAmount: false, clue: null, merchantKey: 'canary cafe',
            },
            hasRaw: false, flags: [], looksFine: false,
          },
        },
      ],
    },
  ],
  dismissed: [],
  notPayment: [],
  oldestWaitingDays: 0,
  imports: [
    {
      id: 'check-1', provider: 'sheet', kind: 'pictures', bank: 'VCB',
      firstDate: '2026-08-21', lastDate: '2026-08-23', waiting: 2, fineCount: 0, duplicateCount: 0, tags: [],
    },
  ],
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('deadline expiry with a fixed clock (offline and failed refresh)', () => {
  it('PictureImportScreen shows bank words just before keptUntil and stops showing them right after keptUntil even when refresh fails', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(BEFORE);

    let failRefresh = false;
    const view = checkView({
      keptUntil: DEADLINE,
      lines: [checkedLine('a', { words: 'CANARY SHOP' })],
    });
    view.import.check!.keptUntil = DEADLINE;

    mockApi({
      ...baseRoutes(view),
      [`GET ${BASE}/check-1`]: () => {
        if (failRefresh) return Response.json({ error: { code: 'INTERNAL', message: 'offline' } }, { status: 500 });
        return Response.json(view);
      },
    });
    const platform = fakePlatform({ kind: 'web', apiBase: '', pictureReading: fakeReading([pictureText()]) });
    renderAt(<PictureImportScreen />, { route: '/import/pictures/check-1', path: '/import/pictures/:id?', platform });

    // Just before deadline: bank words are visible
    expect(await screen.findByTestId('bank-line-a')).toHaveTextContent('CANARY SHOP');

    // Now go offline / fail refreshes and advance past keptUntil
    failRefresh = true;
    await act(async () => {
      vi.advanceTimersByTime(2_000);
    });

    await waitFor(() => expect(screen.queryByText(/CANARY SHOP/)).toBeNull());
    expect(screen.getByText('The bank lines were removed.')).toBeVisible();
  });

  it('InboxScreen hides cached bank words and unconfirmed card merchant right after bankWordsUntil offline', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(BEFORE);

    let failRefresh = false;
    mockApi({
      'GET /api/me': { user: { id: 'u1', consentAt: '2026-01-01' }, personalArea: true, pictureImport: 'on' },
      'GET /api/me/personal/inbox': () => {
        if (failRefresh) return Response.json({ error: { code: 'INTERNAL', message: 'offline' } }, { status: 500 });
        return Response.json(inboxWithPicture(DEADLINE));
      },
      'GET /api/me/personal/wallets': { wallets: [wallet] },
      'GET /api/me/personal/categories': { categories: [], recentIds: [] },
      'GET /api/me/personal/assets': { assets: [] },
      'GET /api/me/personal/sharing': { messages: 'off', samples: 'off', bookingPictures: 'off' },
    });

    renderAt(<InboxScreen />, { route: '/inbox', path: '/inbox' });
    expect(await screen.findByTestId('inbox-row-item-tr')).toHaveTextContent('CANARY PAYEE');
    expect(screen.getByTestId('inbox-row-item-card')).toHaveTextContent('CANARY CAFE');

    failRefresh = true;
    await act(async () => {
      vi.advanceTimersByTime(2_000);
    });

    await waitFor(() => expect(screen.queryByText(/CANARY PAYEE/)).toBeNull());
    expect(screen.queryByText(/CANARY CAFE/)).toBeNull();
    // Waiting items remain present and usable
    expect(screen.getByTestId('inbox-row-item-tr')).toBeVisible();
    expect(screen.getByTestId('inbox-row-item-card')).toBeVisible();
  });

  it('ToUpdateScreen hides bank words right after keptUntil offline while keeping the entry link usable', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(BEFORE);

    const item: ToUpdateItem = {
      transactionId: 'tx-1', type: 'expense', amount: 38_000, currency: 'VND',
      date: '2026-08-31', time: '10:55', walletId: 'w1',
      bankWords: 'CANARY SHOP', last4: '7890', keptUntil: DEADLINE,
    };
    mockApi({
      'GET /api/me': { user: { id: 'u1', consentAt: '2026-01-01' }, personalArea: true, pictureImport: 'on' },
      'GET /api/me/personal/to-update': { items: [item] },
      'GET /api/me/personal/categories': {
        categories: [{ id: 'g', systemKey: 'general', type: 'expense', name: 'general', icon: 'tag', hidden: false, sortOrder: 0 }],
      },
      'GET /api/me/personal/wallets': { wallets: [wallet] },
    });

    renderAt(<ToUpdateScreen />, { route: '/import/to-update', path: '/import/to-update' });
    expect(await screen.findByTestId('to-update-tx-1')).toHaveTextContent('CANARY SHOP');

    await act(async () => {
      vi.advanceTimersByTime(2_000);
    });

    await waitFor(() => expect(screen.getByTestId('to-update-tx-1')).not.toHaveTextContent('CANARY SHOP'));
    expect(screen.getByRole('link', { name: /general/i })).toHaveAttribute('href', '/entries/tx-1/edit');
  });
});

describe('access switched off clears cached bank words and hides picture source labels', () => {
  it('clears cached check, to-update and inbox bank words when /api/me drops pictureImport', async () => {
    let pictureImport: 'on' | undefined = 'on';
    const view = checkView({ lines: [checkedLine('a', { words: 'CANARY SHOP' })] });
    mockApi({
      ...baseRoutes(view),
      'GET /api/me': () =>
        Response.json({ user: { id: 'u1', consentAt: '2026-01-01' }, personalArea: true, pictureImport }),
    });

    let client!: QueryClient;
    function Host() {
      client = useQueryClient();
      useMe();
      return <PictureImportScreen />;
    }

    const platform = fakePlatform({ kind: 'web', apiBase: '', pictureReading: fakeReading([pictureText()]) });
    renderAt(<Host />, { route: '/import/pictures/check-1', path: '/import/pictures/:id?', platform });
    expect(await screen.findByTestId('bank-line-a')).toHaveTextContent('CANARY SHOP');

    // Prime inbox and to-update caches too
    client.setQueryData(PERSONAL_INBOX_KEY, inboxWithPicture('2099-11-30T05:00:00.000Z'));
    client.setQueryData(['me', 'personal', 'to-update'], { items: [{ transactionId: 'tx-1', bankWords: 'CANARY' }] });

    // Switch access off and refetch /api/me
    pictureImport = undefined;
    await act(async () => {
      await client.refetchQueries({ queryKey: ['me'] });
    });

    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent(/^\/import$/));
    await waitFor(() => expect(client.getQueryData(CHECK_KEY('check-1'))).toBeUndefined());
    expect(client.getQueryData(['me', 'personal', 'to-update'])).toBeUndefined();
    expect(JSON.stringify(client.getQueryData(PERSONAL_INBOX_KEY) ?? '')).not.toContain('CANARY');
  });

  it('hides cached picture bank words and picture source labels in InboxScreen and CaptureKeysScreen when access is off', async () => {
    mockApi({
      'GET /api/me': { user: { id: 'u1', consentAt: '2026-01-01' }, personalArea: true, pictureImport: undefined },
      'GET /api/me/personal/inbox': inboxWithPicture('2099-11-30T05:00:00.000Z'),
      'GET /api/me/personal/wallets': { wallets: [wallet] },
      'GET /api/me/personal/categories': { categories: [], recentIds: [] },
      'GET /api/me/personal/assets': { assets: [] },
      'GET /api/me/personal/sharing': { messages: 'off', samples: 'off', bookingPictures: 'off' },
      'GET /api/me/personal/capture/keys': { keys: [] },
      'GET /api/me/personal/inbox/learned': {
        templates: [],
        accounts: [
          { source: 'picture:VCB', last4: '1234', walletId: 'w1' },
          { source: 'android:com.VCB', last4: '5678', walletId: 'w1' },
        ],
        merchants: [],
      },
    });

    renderAt(
      <>
        <InboxScreen />
        <CaptureKeysScreen />
      </>,
      { route: '/inbox', path: '/inbox' },
    );

    const row = await screen.findByTestId('inbox-row-item-tr');
    expect(row).not.toHaveTextContent('CANARY PAYEE');
    expect(row).not.toHaveTextContent('Screenshots');
    expect(screen.getByTestId('inbox-row-item-card')).not.toHaveTextContent('CANARY CAFE');
    expect(screen.getByTestId('inbox-import-header')).not.toHaveTextContent('Screenshots');

    expect(await screen.findByTestId('learned-account-android:com.VCB-5678')).toBeVisible();
    expect(screen.queryByTestId('learned-account-picture:VCB-1234')).toBeNull();
  });
});
