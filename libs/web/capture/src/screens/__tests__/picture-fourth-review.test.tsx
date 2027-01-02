import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { PictureReading, PictureText, ReaderSupport } from '@cc/core-capture';
import { setLang } from '@cc/web-i18n';
import { fakePlatform, fakeReading } from '@cc/web-shared/test/fakePlatform';
import { mockApi, renderAt } from '@cc/web-shared/test/render';
import { UnreadMessages } from '../../components/pictures/UnreadMessages';
import { checkView, checkedLine, pictureFile, pictureText } from '../../test/pictures';
import { baseRoutes } from '../../test/resultApi';
import { PictureImportScreen } from '../PictureImportScreen';

const BASE = '/api/me/personal/imports/bank';
const light: ReaderSupport = { ok: true, mode: 'light', downloadBytes: 12_900_000, downloaded: true, maxPictures: 10 };

const goodCard = 'Thẻ VCB Visa 422222...5678 sử dụng tại SHOP số tiền 467,200 VND lúc 31-08-2026 10:50:52.';
const otherGoodCard = 'Thẻ VCB Visa 422222...5678 sử dụng tại CAFE số tiền 55,000 VND lúc 31-08-2026 11:05:10.';
const badCard = 'Thẻ VCB Visa 422222...5678 sử dụng tại SHOP số tiền ? VND lúc 31-08-2026 10:50:52.';

beforeEach(() => {
  sessionStorage.clear();
  setLang('en', false);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('finding 1 (UI): overlapping pictures hide read-elsewhere and duplicate unread rows', () => {
  it('hides an unread row when another picture in the same batch read it', async () => {
    const view = checkView({ lines: [checkedLine('a')], unreadCards: 0 });
    let sentUnreadCards = -1;
    mockApi({
      ...baseRoutes(view),
      [`POST ${BASE}`]: { id: 'check-1' },
      [`PUT ${BASE}/check-1/lines`]: async (init?: RequestInit) => {
        const body = JSON.parse(String(init?.body)) as { unreadCards: number };
        sentUnreadCards = body.unreadCards;
        return Response.json({ ...view, unreadCards: body.unreadCards });
      },
    });
    const reading = fakeReading([
      pictureText([otherGoodCard, badCard]),
      pictureText([goodCard]),
    ], light);
    const platform = fakePlatform({
      kind: 'web',
      apiBase: '',
      pictureReading: reading,
      pickFiles: async () => [pictureFile('pic-1.png'), pictureFile('pic-2.png')],
    });
    renderAt(<PictureImportScreen />, { route: '/import/pictures', path: '/import/pictures/:id?', platform });
    await userEvent.click(await screen.findByTestId('pictures-choose'));
    await screen.findByTestId('pictures-result');
    expect(sentUnreadCards).toBe(0);
    expect(screen.queryByRole('button', { name: 'Enter by hand' })).toBeNull();
  });

  it('shows one unread row when two overlapping pictures share the same unread card', async () => {
    const view = checkView({ lines: [checkedLine('a')], unreadCards: 1 });
    let sentUnreadCards = -1;
    mockApi({
      ...baseRoutes(view),
      [`POST ${BASE}`]: { id: 'check-1' },
      [`PUT ${BASE}/check-1/lines`]: async (init?: RequestInit) => {
        const body = JSON.parse(String(init?.body)) as { unreadCards: number };
        sentUnreadCards = body.unreadCards;
        return Response.json({ ...view, unreadCards: body.unreadCards });
      },
    });
    const reading = fakeReading([
      pictureText([otherGoodCard, badCard]),
      pictureText([badCard]),
    ], light);
    const platform = fakePlatform({
      kind: 'web',
      apiBase: '',
      pictureReading: reading,
      pickFiles: async () => [pictureFile('pic-1.png'), pictureFile('pic-2.png')],
    });
    renderAt(<PictureImportScreen />, { route: '/import/pictures', path: '/import/pictures/:id?', platform });
    await userEvent.click(await screen.findByTestId('pictures-choose'));
    await screen.findByTestId('pictures-result');
    expect(sentUnreadCards).toBe(1);
    expect(screen.getAllByRole('button', { name: 'Enter by hand' })).toHaveLength(1);
  });
});

describe('finding 2: Enter by hand from an added 0-line picture keeps open lines on the page', () => {
  it('calls stay and does not POST leave when tapping Enter by hand on an added 0-line picture', async () => {
    const view = checkView({ lines: [checkedLine('a')] });
    const leaveCalls: string[] = [];
    mockApi({
      ...baseRoutes(view),
      [`POST ${BASE}/check-1/leave`]: () => {
        leaveCalls.push('leave');
        return Response.json({ moved: 1 });
      },
    });
    const reading = fakeReading([pictureText([badCard])], light);
    const platform = fakePlatform({
      kind: 'web',
      apiBase: '',
      pictureReading: reading,
      pickFiles: async () => [pictureFile('added-bad.png')],
    });
    renderAt(<PictureImportScreen />, { route: '/import/pictures/check-1', path: '/import/pictures/:id?', platform });
    await screen.findByTestId('pictures-result');
    await userEvent.click(await screen.findByTestId('pictures-choose'));
    const enterButton = await screen.findByRole('button', { name: 'Enter by hand' });
    await userEvent.click(enterButton);
    await waitFor(() => expect(screen.queryByTestId('pictures-result')).toBeNull());
    expect(leaveCalls).toEqual([]);
  });
});

describe('finding 3: picture numbering resets after cancel and after 0-found batches', () => {
  it('restarts at Picture 1 after a 0-found batch', async () => {
    mockApi({});
    let pickRound = 0;
    const reading = fakeReading([
      pictureText([badCard]),
      pictureText([badCard]),
      pictureText([badCard]),
    ], light);
    const platform = fakePlatform({
      kind: 'web',
      apiBase: '',
      pictureReading: reading,
      pickFiles: async () => {
        pickRound += 1;
        return pickRound === 1
          ? [pictureFile('first-1.png'), pictureFile('first-2.png')]
          : [pictureFile('second-1.png')];
      },
    });
    renderAt(<PictureImportScreen />, { route: '/import/pictures', path: '/import/pictures/:id?', platform });
    await userEvent.click(await screen.findByTestId('pictures-choose'));
    await screen.findByText(/Picture 1, notification 1/);
    await userEvent.click(await screen.findByTestId('pictures-choose'));
    await waitFor(() => expect(screen.getByText('Picture 1, notification 1')).toBeVisible());
    expect(screen.queryByText(/Picture 3/)).toBeNull();
  });

  it('restarts at Picture 1 after cancelling a read', async () => {
    mockApi({});
    let releaseFirst: (text: PictureText) => void = () => {};
    let openCount = 0;
    const reading: PictureReading = {
      support: async () => light,
      open: async () => {
        openCount += 1;
        const round = openCount;
        return {
          mode: 'light',
          read: (_, signal) => {
            if (round === 1) {
              return new Promise((resolve, reject) => {
                releaseFirst = resolve;
                signal?.addEventListener('abort', () => reject(new DOMException('Stopped', 'AbortError')));
              });
            }
            return Promise.resolve(pictureText([badCard]));
          },
          close: () => {},
        };
      },
    };
    let pickRound = 0;
    const platform = fakePlatform({
      kind: 'web',
      apiBase: '',
      pictureReading: reading,
      pickFiles: async () => {
        pickRound += 1;
        return pickRound === 1
          ? [pictureFile('cancel-1.png'), pictureFile('cancel-2.png')]
          : [pictureFile('after-cancel.png')];
      },
    });
    renderAt(<PictureImportScreen />, { route: '/import/pictures', path: '/import/pictures/:id?', platform });
    await userEvent.click(await screen.findByTestId('pictures-choose'));
    await screen.findByText('Reading picture 1 of 2');
    await act(async () => releaseFirst(pictureText([badCard])));
    await screen.findByText('Reading picture 2 of 2');
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await screen.findByTestId('pictures-choose');
    await userEvent.click(screen.getByTestId('pictures-choose'));
    expect(await screen.findByText('Picture 1, notification 1')).toBeVisible();
    expect(screen.queryByText(/Picture 3/)).toBeNull();
  });
});

describe('finding 6: UnreadMessages shows a known date even when time is unknown', () => {
  it('renders the date with the position when time is undefined', () => {
    renderAt(
      <UnreadMessages
        count={1}
        messages={[{ x: 0, y: 0, w: 100, h: 30, picture: 1, position: 1, date: '2026-08-31' }]}
      />,
      { route: '/import/pictures', path: '/import/pictures' },
    );
    expect(screen.getByText('31/8')).toBeVisible();
    expect(screen.getByText('Picture 1, notification 1')).toBeVisible();
  });
});
