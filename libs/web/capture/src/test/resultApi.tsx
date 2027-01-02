// The result page with a made-up check behind a stubbed server, for its tests.
import { screen } from '@testing-library/react';
import type { BankCheckView } from '@cc/core-capture';
import { useMe } from '@cc/web-data-access/hooks';
import { UndoSnackbarHost } from '@cc/web-shared/components/UndoSnackbarHost';
import { fakePlatform, fakeReading } from '@cc/web-shared/test/fakePlatform';
import { mockApi, renderAt } from '@cc/web-shared/test/render';
import { PictureImportScreen } from '../screens/PictureImportScreen';
import { checkView, pictureText } from './pictures';

export const BASE = '/api/me/personal/imports/bank';
export const CHECK = `${BASE}/check-1`;

const wallet = (id: string, name: string) => ({
  id, name, currency: 'VND', kind: 'bank', archived: false, isDefault: id === 'w1', balance: 1_000_000,
  icon: null, sortOrder: 0, entryCount: 0,
});
const category = (id: string, type: 'expense' | 'income', name: string, systemKey: string | null = null) => ({
  id, type, name, systemKey, parentId: null, icon: 'utensils', hidden: false, sortOrder: 0,
});

export const baseRoutes = (view: BankCheckView | (() => BankCheckView)): Record<string, unknown> => ({
  'GET /api/me': { user: { id: 'u1', consentAt: '2026-01-01' }, personalArea: true, pictureImport: 'on' },
  [`GET ${CHECK}`]: () => Response.json(typeof view === 'function' ? view() : view),
  'GET /api/me/personal/wallets': { wallets: [wallet('w1', 'Vietcombank'), wallet('w2', 'Cash')] },
  'GET /api/me/personal/categories': {
    categories: [
      category('food', 'expense', 'Eating out'),
      category('general', 'expense', 'General', 'general'),
      category('pay', 'income', 'Salary'),
      category('other-in', 'income', 'Other income', 'other-income'),
    ],
    recentIds: ['food', 'pay'],
  },
  'GET /api/me/personal/inbox': { days: [], notPayment: [], counts: {} },
  'GET /api/me/people/summary': { people: [], incomplete: false },
});

/** The view a check with these lines would give. */
export const resultView = (over: Partial<BankCheckView>) => {
  const lines = over.lines ?? [];
  const view = checkView(over);
  view.import.check!.read = lines.length;
  return view;
};

function Screen() {
  useMe();
  return (
    <>
      <PictureImportScreen />
      <UndoSnackbarHost />
    </>
  );
}

export async function renderResult(routes: Record<string, unknown>) {
  const api = mockApi(routes);
  const platform = fakePlatform({ kind: 'web', apiBase: '', pictureReading: fakeReading([pictureText()]), pickFiles: async () => [] });
  renderAt(<Screen />, { route: '/import/pictures/check-1', path: '/import/pictures/:id?', platform });
  await screen.findByTestId('pictures-heading');
  return api;
}
