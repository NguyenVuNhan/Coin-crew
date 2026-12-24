import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CategoriesResponse, GroupRow, TagView, WalletDetailView } from '@cc/core';
import { mockApi, renderAt } from '../../test/render';
import { GroupRowSheet } from '../GroupRowSheet';

afterEach(() => {
  vi.unstubAllGlobals();
});

const WALLET: WalletDetailView = {
  id: 'w-tcb',
  name: 'Techcombank',
  currency: 'VND',
  balance: 4_000_000,
  isDefault: true,
  kind: 'everyday',
  startAmount: 4_000_000,
  startDate: '2026-01-01',
  startCostVnd: null,
  vndValue: 4_000_000,
  icon: null,
  sortOrder: 0,
  archived: false,
  entryCount: 0,
};

const CATEGORIES_RES: CategoriesResponse = {
  categories: [
    { id: 'c-food', parentId: null, type: 'expense', name: 'Food', icon: 'utensils', hidden: false, sortOrder: 0 },
  ],
  recentIds: ['c-food'],
};

const INITIAL_TAGS: TagView[] = [{ id: 't-dalat', name: 'dalat', useCount: 4 }];

function makeRow(): GroupRow {
  return {
    kind: 'group',
    activityAt: '2026-11-01T00:00:00.000Z',
    id: 'tx-1',
    rootId: 'root-1',
    tripId: 'trip-dl',
    tripName: 'Đà Lạt',
    isDirect: false,
    source: 'expense',
    date: '2026-11-15',
    title: 'Lẩu tối',
    total: 300_000,
    myShare: 100_000,
    iPaid: true,
    payerName: 'Nhan',
    counterpartName: null,
    people: ['Minh', 'Lan'],
    pending: false,
    link: {
      walletId: null,
      categoryId: null,
      tagIds: ['t-dalat'],
      intent: null,
      excludeFromReports: false,
    },
    createdAt: '2026-11-15T12:00:00Z',
  };
}

describe('GroupRowSheet new tag creation', () => {
  it('sends tagNames when typing a new tag and keeps its readable label before tags refetch', async () => {
    const user = userEvent.setup();
    const { calls } = mockApi({
      'GET /api/me/personal/wallets': { wallets: [WALLET] },
      'GET /api/me/personal/categories': CATEGORIES_RES,
      // Deliberately returns only INITIAL_TAGS even on refetch to confirm we never flash raw tag IDs
      'GET /api/me/personal/tags': { tags: INITIAL_TAGS },
      'GET /api/me/personal/group-settings': {
        settings: { defaultGroupCategoryId: null, countLoans: false },
      },
      'PUT /api/me/personal/group-links/root-1': () =>
        Response.json({
          link: {
            walletId: null,
            categoryId: null,
            tagIds: ['t-dalat', 't-new-uuid'],
            intent: null,
            excludeFromReports: false,
          },
        }),
    });

    renderAt(<GroupRowSheet row={makeRow()} open onClose={vi.fn()} />);

    await screen.findByTestId('group-row-sheet');
    await user.click(screen.getByTestId('group-row-field-tags'));

    const input = await screen.findByTestId('tag-input-field');
    await user.type(input, 'phuquoc{Enter}');

    await waitFor(() =>
      expect(calls).toContainEqual({
        method: 'PUT',
        path: '/api/me/personal/group-links/root-1',
        body: { tagNames: ['dalat', 'phuquoc'] },
      }),
    );

    expect(screen.getByTestId('tag-chip-phuquoc')).toBeInTheDocument();
    expect(screen.getByTestId('group-row-field-tags')).toHaveTextContent('#dalat #phuquoc');
    expect(screen.getByTestId('group-row-field-tags')).not.toHaveTextContent('t-new-uuid');
  });

  it('reverts tag label and renders InlineError when creating a new tag fails', async () => {
    const user = userEvent.setup();
    mockApi({
      'GET /api/me/personal/wallets': { wallets: [WALLET] },
      'GET /api/me/personal/categories': CATEGORIES_RES,
      'GET /api/me/personal/tags': { tags: INITIAL_TAGS },
      'GET /api/me/personal/group-settings': {
        settings: { defaultGroupCategoryId: null, countLoans: false },
      },
      'PUT /api/me/personal/group-links/root-1': () =>
        Response.json(
          { error: { code: 'SERVER_ERROR', message: 'Boom' } },
          { status: 500 },
        ),
    });

    renderAt(<GroupRowSheet row={makeRow()} open onClose={vi.fn()} />);

    await screen.findByTestId('group-row-sheet');
    await user.click(screen.getByTestId('group-row-field-tags'));

    const input = await screen.findByTestId('tag-input-field');
    await user.type(input, 'phuquoc{Enter}');

    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.queryByTestId('tag-chip-phuquoc')).not.toBeInTheDocument();
    expect(screen.getByTestId('group-row-field-tags')).toHaveTextContent('#dalat');
  });
});
