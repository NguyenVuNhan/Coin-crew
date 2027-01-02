import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { useMe } from '@cc/web-data-access/hooks';
import { fakePlatform, fakeReading } from '@cc/web-shared/test/fakePlatform';
import { mockApi, renderAt } from '@cc/web-shared/test/render';
import { en, vi as viText } from '../../copy';
import { checkView, pictureText } from '../../test/pictures';
import { PictureImportScreen } from '../PictureImportScreen';

const BASE = '/api/me/personal/imports/bank';
const me = (pictureImport?: 'check' | 'on') => ({
  user: { id: 'u1', consentAt: '2026-01-01' },
  personalArea: true,
  pictureImport,
});

function open(route: string) {
  const platform = fakePlatform({
    kind: 'web', apiBase: '', pictureReading: fakeReading([pictureText()]), pickFiles: async () => [],
  });
  renderAt(<Guarded />, { route, path: '/import/pictures/:id?', platform });
}

/** As in the app, where the route's guard loads the signed-in person. */
function Guarded() {
  useMe();
  return <PictureImportScreen />;
}

afterEach(() => vi.unstubAllGlobals());

describe('picture import: the page', () => {
  it.each(['/import/pictures', '/import/pictures/check-1'])('%s without the switch goes to the import page', async (route) => {
    mockApi({ 'GET /api/me': me(), [`GET ${BASE}/check-1`]: checkView() });
    open(route);
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent(/^\/import$/));
  });

  it('stays with the switch, with what is kept above the first choice of pictures', async () => {
    mockApi({ 'GET /api/me': me('on') });
    open('/import/pictures');
    const kept = await screen.findByTestId('pictures-private');
    const choose = screen.getByTestId('pictures-choose');
    expect(kept.compareDocumentPosition(choose) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByTestId('location')).toHaveTextContent('/import/pictures');
  });

  it('on a result the text about what is kept stands under Add pictures', async () => {
    mockApi({ 'GET /api/me': me('on'), [`GET ${BASE}/check-1`]: checkView() });
    open('/import/pictures/check-1');
    const add = await screen.findByRole('button', { name: 'Add pictures' });
    const kept = screen.getByTestId('pictures-private');
    expect(add.compareDocumentPosition(kept) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('names what could not be read as notifications, not cards', () => {
    expect(viText['pictures.unreadCards']).toBe('Không đọc được {count} thông báo.');
    expect(en['pictures.unreadCards']).toBe("Couldn't read {count} notifications.");
  });
});
