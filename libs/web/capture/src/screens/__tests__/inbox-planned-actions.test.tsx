import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { InboxItemView, InboxResponse, RecurringDraft, RecurringRuleView, RecurringSchedule, WalletDetailView } from '@cc/core';
import { setLang } from '@cc/web-i18n';
import { mockApi, renderAt } from '@cc/web-shared/test/render';
import { InboxScreen } from '../InboxScreen';

const date = '2026-12-21';
const draft: RecurringDraft = {
  type: 'expense', walletId: 'main', categoryId: 'bills', amount: 120_000, note: 'Internet', tags: [],
};
const schedule: RecurringSchedule = {
  unit: 'month', every: 1, startDate: date, monthDay: 21, end: { kind: 'never' },
};
const rule: RecurringRuleView = {
  id: 'internet', draft, schedule, askMe: false, status: 'active', pausedReason: null,
  nextDueOn: date, lastConfirmedOn: date,
};
const wallets: WalletDetailView[] = ['main', 'savings'].map((id) => ({
  id, name: id === 'main' ? 'Ví chính' : 'Tiết kiệm', currency: 'VND', balance: 1_000_000,
  isDefault: id === 'main', kind: 'everyday', startAmount: 0, startDate: date, startCostVnd: null,
  vndValue: 1_000_000, icon: 'wallet', sortOrder: 0, archived: false, entryCount: 0,
  excludeFromReports: false,
}));

function item(kind: string, details?: Partial<InboxItemView>): InboxItemView {
  return {
    id: kind, kind, ruleId: null, dueOn: date, createdOn: date, status: 'waiting',
    draft: null, meta: null, capture: null, waitingDays: 0, ...details,
  };
}

const checkin = item('recurring_checkin', { ruleId: rule.id, meta: { pausesAfter: { days: 7 } } });
const suggestion = item('rule_suggestion', { draft, meta: { pattern: { schedule, count: 3 } } });
const payday = item('alloc_suggestion', { id: 'payday 1', meta: { amount: 800_000 } });
const transfer = item('alloc_transfer', {
  draft: { type: 'transfer', walletId: 'main', toWalletId: 'savings', amount: 50_000, note: null, tags: [] },
  meta: { suggestionItemId: payday.id },
});

function renderInbox(items: InboxItemView[], wide = true) {
  const waiting = new Set(items.map(({ id }) => id));
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: wide && query.includes('1024'), media: query,
    addEventListener: vi.fn(), removeEventListener: vi.fn(),
  }));
  const resolve = (id: string) => () => {
    waiting.delete(id);
    return Response.json({ ok: true, transactionId: null });
  };
  const api = mockApi({
    'GET /api/me/personal/inbox': () => {
      const visible = items.filter(({ id }) => waiting.has(id));
      return Response.json({
        days: visible.length ? [{ date, items: visible, fineCount: 0 }] : [],
        dismissed: [], notPayment: [], oldestWaitingDays: 0,
      } satisfies InboxResponse);
    },
    'GET /api/me/personal/recurring/rules': { rules: [rule] },
    'GET /api/me/personal/wallets': { wallets },
    'GET /api/me/personal/categories': { categories: [], recentIds: [] },
    'GET /api/me/personal/assets': { assets: [] },
    'POST /api/me/personal/recurring/rules': { rule },
    'POST /api/me/personal/planned/recurring_checkin/confirm': resolve(checkin.id),
    'POST /api/me/personal/planned/recurring_checkin/skip': resolve(checkin.id),
    'POST /api/me/personal/planned/rule_suggestion/confirm': resolve(suggestion.id),
    'POST /api/me/personal/planned/rule_suggestion/skip': resolve(suggestion.id),
    'POST /api/me/personal/planned/payday%201/skip': resolve(payday.id),
    'POST /api/me/personal/inbox/confirm-batch': { results: [{ id: 'ordinary', ok: true }] },
  });
  renderAt(<InboxScreen />, { route: '/inbox', path: '/inbox' });
  act(() => setLang('vi', false));
  return api;
}

async function openItem(id: string, label: string) {
  const button = await screen.findByTestId(`inbox-row-open-${id}`);
  await waitFor(() => expect(button).toHaveAccessibleName(label));
  fireEvent.click(button);
}

beforeEach(() => localStorage.setItem('cc.inbox.view', 'list'));
afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('planned decisions in the inbox', () => {
  it.each([['planned-confirm', 'confirm'], ['planned-skip', 'skip']])(
    'shows the rule name and handles a check-in via %s', async (action, endpoint) => {
      const api = renderInbox([checkin]);
      await openItem(checkin.id, 'Internet còn dùng không?');
      const panel = within(screen.getByTestId('inbox-side-panel'));
      expect(panel.getByTestId('planned-confirm')).toHaveTextContent('Vẫn dùng');
      expect(panel.getByTestId('planned-skip')).toHaveTextContent('Tạm dừng');
      fireEvent.click(panel.getByTestId(action));
      await screen.findByTestId('inbox-cleared-state');
      expect(api.calls.filter(({ method }) => method === 'POST').map(({ path }) => path))
        .toEqual([`/api/me/personal/planned/${checkin.id}/${endpoint}`]);
    },
  );

  it.each([true, false])('accepts or declines a rule suggestion (accept = %s)', async (accept) => {
    const api = renderInbox([suggestion]);
    await openItem(suggestion.id, 'Tự ghi Internet mỗi tháng?');
    fireEvent.click(screen.getByTestId(accept ? 'planned-confirm' : 'planned-skip'));
    await screen.findByTestId('inbox-cleared-state');
    const posts = api.calls.filter(({ method }) => method === 'POST');
    if (accept) {
      expect(posts.map(({ path }) => path)).toEqual([
        '/api/me/personal/recurring/rules', '/api/me/personal/planned/rule_suggestion/confirm',
      ]);
      expect(posts[0]?.body).toEqual({ draft, schedule, askMe: false });
    } else {
      expect(posts.map(({ path }) => path)).toEqual(['/api/me/personal/planned/rule_suggestion/skip']);
    }
  });

  it('opens the payday suggestion in a phone sheet with review and skip actions', async () => {
    const api = renderInbox([payday], false);
    await openItem(payday.id, 'Gợi ý phân bổ');
    const sheet = within(await screen.findByRole('dialog', { name: /Gợi ý phân bổ/ }));
    expect(sheet.getByTestId('planned-open-suggest')).toHaveAttribute('href', '/allocation/suggest?itemId=payday%201');
    fireEvent.click(sheet.getByTestId('planned-skip'));
    await screen.findByTestId('inbox-cleared-state');
    expect(api.calls.filter(({ method }) => method === 'POST').map(({ path }) => path))
      .toEqual(['/api/me/personal/planned/payday%201/skip']);
  });

  it('opens the existing batch confirmation screen from a payday transfer', async () => {
    renderInbox([transfer]);
    await openItem(transfer.id, 'Chuyển tiền phân bổ vào Tiết kiệm');
    expect(screen.getByTestId('inbox-open-alloc-batch')).toHaveAttribute('href', '/allocation/confirm/payday%201');
    expect(screen.queryByTestId('inbox-row-confirm-alloc_transfer')).not.toBeInTheDocument();
  });

  it('offers the same named check-in and actions in the default phone card view', async () => {
    localStorage.removeItem('cc.inbox.view');
    const api = renderInbox([checkin], false);
    const card = within(await screen.findByTestId('inbox-card-review'));
    expect(await card.findByText('Internet còn dùng không?')).toBeInTheDocument();
    fireEvent.click(card.getByTestId('planned-confirm'));
    await waitFor(() => expect(screen.queryByTestId('planned-confirm')).not.toBeInTheDocument());
    expect(api.calls.filter(({ method }) => method === 'POST').map(({ path }) => path))
      .toEqual(['/api/me/personal/planned/recurring_checkin/confirm']);
  });

  it('keeps all four decisions out of select-all confirmation', async () => {
    const ordinary = item('recurring_occurrence', { id: 'ordinary', draft });
    const api = renderInbox([ordinary, checkin, suggestion, payday, transfer]);
    fireEvent.click(await screen.findByTestId('inbox-select-toggle'));
    for (const { id } of [checkin, suggestion, payday, transfer]) {
      expect(screen.queryByTestId(`inbox-row-check-${id}`)).not.toBeInTheDocument();
    }
    fireEvent.click(screen.getByTestId('inbox-select-all'));
    fireEvent.click(screen.getByTestId('inbox-select-confirm'));
    await waitFor(() => expect(api.calls.find(({ path }) => path.endsWith('/confirm-batch'))?.body)
      .toEqual({ ids: [ordinary.id] }));
  });

  it('disables planned-review rows during selection and re-enables them when selection ends', async () => {
    const ordinary = item('recurring_occurrence', { id: 'ordinary', draft });
    renderInbox([ordinary, payday], false);
    const row = await screen.findByTestId(`inbox-row-${payday.id}`);
    const open = within(row).getByTestId(`inbox-row-open-${payday.id}`);
    fireEvent.click(screen.getByTestId('inbox-select-toggle'));
    expect(row).toHaveClass('opacity-60');
    expect(within(row).getByText('Cần quyết định riêng')).toBeVisible();
    expect(open).toHaveAttribute('aria-disabled', 'true');
    expect(open).toBeDisabled();
    fireEvent.click(open);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId('inbox-select-toggle'));
    expect(within(row).queryByText('Cần quyết định riêng')).not.toBeInTheDocument();
    expect(open).toBeEnabled();
    fireEvent.click(open);
    expect(await screen.findByRole('dialog', { name: /Gợi ý phân bổ/ })).toBeVisible();
  });
});
