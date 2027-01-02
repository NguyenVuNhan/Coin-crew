import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { InboxImportGroup, InboxItemView, WalletDetailView } from '@cc/core';
import { setLang } from '@cc/web-i18n';
import { mockApi, renderAt } from '@cc/web-shared/test/render';
import { DuplicateCompare } from '../DuplicateCompare';
import { ImportGroupHeader } from '../ImportGroupHeader';
import { InboxCardReview } from '../InboxCardReview';
import { InboxItemSheet } from '../InboxItemSheet';
import { InboxRow } from '../InboxRow';

afterEach(() => {
  setLang('en', false);
  vi.unstubAllGlobals();
});

const wallet: WalletDetailView = {
  id: 'w1', name: 'VCB main', currency: 'VND', kind: 'everyday', startAmount: 0, startDate: '2026-01-01',
  startCostVnd: null, balance: 1_000_000, vndValue: 1_000_000, entryCount: 0, isDefault: true, archived: false,
  icon: null, sortOrder: 0, excludeFromReports: false, linkedBankCode: 'VCB',
};

const walletsById = new Map([[wallet.id, wallet]]);

const pictureGroup: InboxImportGroup = {
  id: 'chk-1',
  provider: 'sheet',
  kind: 'pictures',
  bank: 'VCB',
  firstDate: '2026-08-21',
  lastDate: '2026-08-23',
  waiting: 2,
  fineCount: 0,
  duplicateCount: 0,
  tags: [],
};

const transferItem: InboxItemView = {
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
      type: 'expense',
      amount: 51_000,
      currency: 'VND',
      walletId: 'w1',
      categoryId: null,
      merchant: null,
      occurredAt: '2026-08-23T07:45:12+07:00',
      time: '07:45',
      note: null,
      tags: [],
    },
    meta: {
      source: 'picture:VCB',
      templateId: null,
      trusted: false,
      explicitFields: true,
      notPayment: false,
      balance: null,
      accountLast4: '7890',
      importId: 'chk-1',
      bankWords: 'CT tu ··7890 LE VAN TEST toi CUA HANG BA',
      needsAmount: false,
      clue: null,
      merchantKey: null,
    },
    hasRaw: false,
    flags: [],
    looksFine: false,
  },
};

const cardItem: InboxItemView = {
  ...transferItem,
  id: 'item-card',
  capture: {
    ...transferItem.capture!,
    draft: {
      ...transferItem.capture!.draft,
      merchant: 'MOCK COFFEE',
    },
    meta: {
      ...transferItem.capture!.meta,
      bankWords: 'MOCK COFFEE',
      merchantKey: 'mock coffee',
    },
  },
};

describe('picture imports in the inbox', () => {
  it('names a picture import with the bank name in ImportGroupHeader (en and vi), leaving spreadsheet imports unchanged', () => {
    const noop = () => {};
    renderAt(
      <>
        <ImportGroupHeader group={pictureGroup} fineIds={[]} duplicateIds={[]} onConfirmFine={noop} onSkipDuplicates={noop} onUndo={noop} />
        <ImportGroupHeader
          group={{ ...pictureGroup, id: 'sheet-1', kind: undefined, bank: undefined, tags: ['import'] }}
          fineIds={[]}
          duplicateIds={[]}
          onConfirmFine={noop}
          onSkipDuplicates={noop}
          onUndo={noop}
        />
      </>,
    );
    const headers = screen.getAllByTestId('inbox-import-header');
    expect(headers[0]).toHaveTextContent('Screenshots · Vietcombank · 21/8–23/8');
    expect(headers[0]).not.toHaveTextContent('Sheet');
    expect(headers[0]).not.toHaveTextContent('picture:VCB');
    expect(headers[1]).toHaveTextContent('Sheet · 21/8–23/8');
  });

  it('names a picture import in Vietnamese in ImportGroupHeader', () => {
    const noop = () => {};
    renderAt(
      <ImportGroupHeader group={pictureGroup} fineIds={[]} duplicateIds={[]} onConfirmFine={noop} onSkipDuplicates={noop} onUndo={noop} />,
    );
    act(() => setLang('vi', false));
    expect(screen.getByTestId('inbox-import-header')).toHaveTextContent('Ảnh chụp màn hình · Vietcombank · 21/8–23/8');
  });

  it('shows the check title and bank name on InboxRow and never picture:VCB', () => {
    const noop = () => {};
    renderAt(
      <InboxRow
        item={transferItem}
        walletsById={walletsById}
        categoriesById={new Map()}
        assetsById={new Map()}
        onOpen={noop}
        onConfirm={noop}
        onDismiss={noop}
        onOpenFlag={noop}
      />,
    );
    const row = screen.getByTestId('inbox-row-item-tr');
    expect(row).toHaveTextContent('CUA HANG BA');
    expect(row).toHaveTextContent('Screenshots · Vietcombank');
    expect(row).not.toHaveTextContent('picture:VCB');
    expect(row).not.toHaveTextContent('Unnamed transaction');
  });

  it('shows the check title in InboxItemSheet and InboxItemPanel, and keeps transfer words out of the confirmed note', async () => {
    const api = mockApi({
      'GET /api/me/personal/wallets': { wallets: [wallet] },
      'GET /api/me/personal/categories': {
        categories: [{ id: 'cat-food', type: 'expense', name: 'Food & drink', icon: 'utensils', hidden: false, sortOrder: 0, systemKey: 'food' }],
        recentIds: ['cat-food'],
      },
      'GET /api/me/personal/assets': { assets: [] },
      'GET /api/me/personal/inbox': { days: [], dismissed: [], notPayment: [], oldestWaitingDays: 0, imports: [] },
      'POST /api/me/personal/planned/item-tr/confirm': { ok: true, transactionId: 'tx-1' },
    });
    renderAt(<InboxItemSheet item={transferItem} walletsById={walletsById} onClose={() => {}} />);
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('CUA HANG BA');
    expect(dialog).toHaveTextContent('Screenshots · Vietcombank');
    expect(dialog).not.toHaveTextContent('Unnamed transaction');
    expect(dialog).not.toHaveTextContent('picture:VCB');

    await userEvent.click(await screen.findByTestId('inbox-recent-cat-cat-food'));
    await userEvent.click(screen.getByTestId('inbox-panel-confirm'));
    await waitFor(() => expect(api.calls.some((c) => c.path === '/api/me/personal/planned/item-tr/confirm')).toBe(true));
    const sent = api.calls.find((c) => c.path === '/api/me/personal/planned/item-tr/confirm')!.body as { entry: { note: string | null } };
    expect(sent.entry.note).toBeNull();
  });

  it('keeps the shop name on a live card payment in InboxItemSheet and sends it as note on confirm', async () => {
    const api = mockApi({
      'GET /api/me/personal/wallets': { wallets: [wallet] },
      'GET /api/me/personal/categories': {
        categories: [{ id: 'cat-food', type: 'expense', name: 'Food & drink', icon: 'utensils', hidden: false, sortOrder: 0, systemKey: 'food' }],
        recentIds: ['cat-food'],
      },
      'GET /api/me/personal/assets': { assets: [] },
      'GET /api/me/personal/inbox': { days: [], dismissed: [], notPayment: [], oldestWaitingDays: 0, imports: [] },
      'POST /api/me/personal/planned/item-card/confirm': { ok: true, transactionId: 'tx-2' },
    });
    renderAt(<InboxItemSheet item={cardItem} walletsById={walletsById} onClose={() => {}} />);
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('MOCK COFFEE');
    await userEvent.click(await screen.findByTestId('inbox-recent-cat-cat-food'));
    await userEvent.click(screen.getByTestId('inbox-panel-confirm'));
    await waitFor(() => expect(api.calls.some((c) => c.path === '/api/me/personal/planned/item-card/confirm')).toBe(true));
    const sent = api.calls.find((c) => c.path === '/api/me/personal/planned/item-card/confirm')!.body as { entry: { note: string | null } };
    expect(sent.entry.note).toBe('MOCK COFFEE');
  });

  it('names a picture import and shows the check title in InboxCardReview and DuplicateCompare', async () => {
    mockApi({
      'GET /api/me/personal/wallets': { wallets: [wallet] },
      'GET /api/me/personal/categories': { categories: [], recentIds: [] },
      'GET /api/me/personal/assets': { assets: [] },
      'GET /api/me/personal/inbox': { days: [], dismissed: [], notPayment: [], oldestWaitingDays: 0, imports: [] },
    });
    const noop = () => {};
    renderAt(
      <>
        <InboxCardReview
          waitingItems={[transferItem]}
          walletsById={walletsById}
          importGroup={pictureGroup}
          sessionConfirmed={0}
          skippedIds={new Set()}
          resolvedIds={new Set()}
          passCompleted={0}
          onConfirmedItem={noop}
          onLaterItem={noop}
          onDismissItem={noop}
          onDuplicateResolved={noop}
          onConfirmFineBatch={async () => {}}
          onReviewSkipped={noop}
        />
        <DuplicateCompare
          item={transferItem}
          flag={{ kind: 'transaction', id: 'tx-old', conflict: false, summary: null }}
          walletsById={walletsById}
          onResolve={noop}
        />
      </>,
    );
    expect(screen.getByTestId('inbox-card-import-header')).toHaveTextContent('Screenshots · Vietcombank · 21/8–23/8');
    expect(screen.getByTestId('inbox-card-title')).toHaveTextContent('CUA HANG BA');
    expect(screen.getByTestId('duplicate-card-new')).toHaveTextContent('CUA HANG BA');
    expect(screen.getByTestId('duplicate-card-new')).toHaveTextContent('Screenshots · Vietcombank');
  });
});
