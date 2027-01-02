import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import type { ReactNode } from 'react';
import { ReaderError, type PictureReading, type PictureText, type ReaderSupport } from '@cc/core-capture';
import { PlatformProvider, type PlatformBridge } from '@cc/web-platform';
import { fakePlatform, fakeReading } from '@cc/web-shared/test/fakePlatform';
import { mockApi, renderAt } from '@cc/web-shared/test/render';
import { en, vi as viText } from '../../copy';
import { usePictureImport } from '../../lib/pictureImport';
import { CARDS, checkView, pictureFile, pictureText } from '../../test/pictures';
import { ImportHubScreen } from '../ImportHubScreen';
import { PictureImportScreen } from '../PictureImportScreen';

const BASE = '/api/me/personal/imports/bank';

const light: ReaderSupport = { ok: true, mode: 'light', downloadBytes: 12_900_000, downloaded: true, maxPictures: 10 };

const routes = () => ({
  [`POST ${BASE}`]: { id: 'check-1' },
  [`PUT ${BASE}/check-1/lines`]: checkView(),
  [`GET ${BASE}/check-1`]: checkView(),
});

function platformFor(reading: PictureReading, files = [pictureFile('a.png')], over: Partial<PlatformBridge> = {}) {
  return fakePlatform({ kind: 'web', apiBase: '', pictureReading: reading, pickFiles: async () => files, ...over });
}

function renderScreen(platform: PlatformBridge, route = '/import/pictures') {
  return renderAt(<PictureImportScreen />, { route, path: '/import/pictures/:id?', platform });
}

/** Every request but the choose step's own read of "checked up to", which sends nothing. */
const sentSoFar = (api: ReturnType<typeof mockApi>) => api.calls.filter((c) => c.path !== `${BASE}/checked-up-to`);

const choose = async () => userEvent.click(await screen.findByTestId('pictures-choose'));

/** A reader whose read waits until the test lets it go, or it is stopped. */
function slowReading() {
  let release: (text: PictureText) => void = () => {};
  const close = vi.fn();
  const reading: PictureReading = {
    support: async () => light,
    open: async () => ({
      mode: 'light',
      read: (_, signal) => new Promise((resolve, reject) => {
        release = resolve;
        signal?.addEventListener('abort', () => reject(new DOMException('Stopped', 'AbortError')));
      }),
      close,
    }),
  };
  return { reading, close, release: () => release(pictureText()) };
}

beforeEach(() => sessionStorage.clear());
afterEach(() => vi.unstubAllGlobals());

describe('picture import: choosing and reading', () => {
  it.each([
    { pictureImport: undefined, shown: false },
    { pictureImport: 'check', shown: true },
    { pictureImport: 'on', shown: true },
  ])('shows the row on the import page with the switch $pictureImport: $shown', async ({ pictureImport, shown }) => {
    const me = vi.fn(() => Response.json({ user: { id: 'u1', consentAt: '2026-01-01' }, personalArea: true, pictureImport }));
    mockApi({
      'GET /api/me': me,
      'GET /api/me/personal/capture/keys': { keys: [] },
      'GET /api/me/personal/imports': { imports: [] },
    });
    renderAt(<ImportHubScreen />, { route: '/import', path: '/import' });
    await waitFor(() => expect(me).toHaveBeenCalled());
    if (shown) {
      const row = await screen.findByTestId('import-hub-pictures');
      expect(row).toHaveAttribute('href', '/import/pictures');
      expect(within(screen.getByRole('main')).getAllByRole('link')[0]).toBe(row);
    } else {
      expect(screen.queryByTestId('import-hub-pictures')).toBeNull();
    }
  });

  it('says what is kept, where and for how long before the first tap, in both languages', async () => {
    mockApi(routes());
    renderScreen(platformFor(fakeReading([pictureText()])));
    const kept = await screen.findByTestId('pictures-private');
    expect(kept).toHaveTextContent(en['pictures.private']);
    for (const text of [en['pictures.private'], viText['pictures.private']]) {
      expect(text).toMatch(/90/);
      expect(text).toMatch(/server|máy chủ/);
      expect(text).toMatch(/delete|xóa/);
    }
  });

  it('leaves out the long privacy text on a result made in this visit, and keeps the kept-until date', async () => {
    mockApi(routes());
    renderScreen(platformFor(fakeReading([pictureText()])));
    await choose();
    expect(await screen.findByTestId('pictures-result')).toBeVisible();
    expect(screen.queryByTestId('pictures-private')).toBeNull();
    expect(screen.getByTestId('pictures-kept')).toBeVisible();
  });

  it.each([
    { mode: 'light' as const, bytes: 12_900_000, size: '13 MB' },
    { mode: 'full' as const, bytes: 23_800_000, size: '24 MB' },
  ])('asks before the first download: $size in $mode', async ({ mode, bytes, size }) => {
    mockApi(routes());
    const reading = fakeReading([pictureText()], { ok: true, mode, downloadBytes: bytes, downloaded: false, maxPictures: 10 });
    renderScreen(platformFor(reading));
    expect(await screen.findByTestId('pictures-download')).toHaveTextContent(size);
    expect(screen.getByTestId('pictures-choose')).toHaveTextContent('Download and choose pictures');
    expect(reading.calls.open).toBe(0);
  });

  it('shows progress and found lines; cancel stops the reader and has sent nothing', async () => {
    const api = mockApi(routes());
    const slow = slowReading();
    renderScreen(platformFor(slow.reading, [pictureFile('a.png'), pictureFile('b.png')]));
    await choose();
    expect(await screen.findByText('Reading picture 1 of 2')).toBeVisible();
    expect(screen.queryByText('0 transactions found so far')).toBeNull();
    await act(async () => slow.release());
    expect(await screen.findByText('Reading picture 2 of 2')).toBeVisible();
    expect(await screen.findByText('2 transactions found so far')).toHaveAttribute('aria-live', 'polite');
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '50');
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(await screen.findByTestId('pictures-choose')).toBeVisible();
    expect(slow.close).toHaveBeenCalled();
    expect(sentSoFar(api)).toEqual([]);
    expect(sessionStorage.getItem('cc.reading')).toBeNull();
  });

  it('shows an unsupported device its line and no chooser', async () => {
    mockApi(routes());
    renderScreen(platformFor(fakeReading([], { ok: false, reason: 'device' })));
    expect(await screen.findByTestId('pictures-unsupported')).toBeVisible();
    expect(screen.queryByTestId('pictures-choose')).toBeNull();
  });

  it('shows the Mini App its line and no chooser', async () => {
    mockApi(routes());
    renderScreen(fakePlatform({ kind: 'zmp', apiBase: '' }));
    expect(await screen.findByText(en['pictures.mini'])).toBeVisible();
    expect(screen.queryByTestId('pictures-choose')).toBeNull();
  });

  it('says once, after a reload in the middle of reading, that the page closed', async () => {
    mockApi(routes());
    sessionStorage.setItem('cc.reading', '1');
    const platform = platformFor(fakeReading([pictureText()]));
    const first = renderScreen(platform);
    expect(await screen.findByText(en['pictures.crashed'])).toBeVisible();
    first.unmount();
    renderScreen(platform);
    await screen.findByTestId('pictures-choose');
    expect(screen.queryByText(en['pictures.crashed'])).toBeNull();
  });

  it('names one unreadable picture and uses the others', async () => {
    const api = mockApi(routes());
    const reading = fakeReading([new ReaderError('picture'), pictureText()]);
    renderScreen(platformFor(reading, [pictureFile('a.png'), pictureFile('b.png')]));
    await choose();
    expect(await screen.findByTestId('pictures-result')).toBeVisible();
    expect(screen.getByText("Couldn't read picture 1.")).toBeVisible();
    const sent = api.calls.find((c) => c.method === 'PUT')!.body as { lines: unknown[]; unknownPictures: number };
    expect(sent.lines).toHaveLength(2);
    expect(sent.unknownPictures).toBe(1);
  });

  it('shows a failed payment in its place beside the successful ones and opens manual entry', async () => {
    const view = checkView({ unreadCards: 1 });
    const api = mockApi({ ...routes(), [`PUT ${BASE}/check-1/lines`]: view, [`GET ${BASE}/check-1`]: view });
    const bad = 'The VCB Visa 422222...5678 su dung tai SHOP so tien ? VND luc 31-08-2026 10:50:52.';
    renderScreen(platformFor(fakeReading([pictureText([CARDS[0]!, bad, CARDS[1]!])])));
    await choose();
    expect(await screen.findByText('Picture 1, notification 2')).toBeVisible();
    expect(screen.getByText(/31\/8, 10:50/)).toBeVisible();
    expect(JSON.stringify(api.calls)).not.toContain('10:50');
    await userEvent.click(screen.getByRole('button', { name: 'Enter by hand' }));
    expect(screen.getByTestId('location')).toHaveTextContent('/entries/new');
  });

  it('offers manual entry even if the only notification has no readable time', async () => {
    const api = mockApi(routes());
    renderScreen(platformFor(fakeReading([pictureText([CARDS[0]!.replace('10:55:03', '?')])])));
    await choose();
    expect(await screen.findByText('Picture 1, notification 1')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Enter by hand' })).toBeVisible();
    expect(sentSoFar(api)).toEqual([]);
  });

  it('sends nothing when no picture gives a line, and names each', async () => {
    const api = mockApi(routes());
    renderScreen(platformFor(fakeReading([pictureText(['Chao ban'])])));
    await choose();
    expect(await screen.findByText("Couldn't read picture 1.")).toBeVisible();
    expect(screen.getByText(/No transactions found. Try a clearer picture/)).toBeVisible();
    expect(screen.getByTestId('pictures-choose')).toBeVisible();
    expect(sentSoFar(api)).toEqual([]);
  });

  it('takes only as many pictures as the device allows and says so', async () => {
    mockApi(routes());
    const reading = fakeReading([pictureText()], { ...light, maxPictures: 1 } as ReaderSupport);
    renderScreen(platformFor(reading, [pictureFile('a.png'), pictureFile('b.png')]));
    await choose();
    expect(await screen.findByTestId('pictures-result')).toBeVisible();
    expect(reading.calls.read).toBe(1);
    expect(screen.getByText('Only the first 1 pictures are read.')).toBeVisible();
  });

  it.each([
    { count: 2, text: en['pictures.memory'] },
    { count: 1, text: en['pictures.unsupported'] },
  ])('goes back to choosing when memory runs out with $count pictures', async ({ count, text }) => {
    mockApi(routes());
    const files = Array.from({ length: count }, (_, i) => pictureFile(`${i}.png`));
    renderScreen(platformFor(fakeReading([new ReaderError('memory')]), files));
    await choose();
    expect(await screen.findByText(text)).toBeVisible();
    expect(screen.getByTestId('pictures-choose')).toBeVisible();
  });

  it('offers Retry after a failed download and reads the same pictures', async () => {
    mockApi(routes());
    const good = fakeReading([pictureText()]);
    let first = true;
    const reading: PictureReading = {
      support: good.support,
      open: async (onProgress, signal) => {
        if (!first) return good.open(onProgress, signal);
        first = false;
        throw new ReaderError('download');
      },
    };
    const pickFiles = vi.fn(async () => [pictureFile('a.png')]);
    renderScreen(platformFor(reading, [], { pickFiles }));
    await choose();
    expect(await screen.findByText(en['pictures.downloadFailed'])).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByTestId('pictures-result')).toBeVisible();
    expect(pickFiles).toHaveBeenCalledOnce();
  });

  it('sends nothing until all pictures are read, then only the allowed keys', async () => {
    const api = mockApi(routes());
    const slow = slowReading();
    renderScreen(platformFor(slow.reading, [pictureFile('a.png'), pictureFile('b.png')]));
    await choose();
    await act(async () => slow.release());
    // The second picture is being read once the first one's lines are counted.
    await screen.findByText('2 transactions found so far');
    expect(sentSoFar(api)).toEqual([]);
    await act(async () => slow.release());
    expect(await screen.findByTestId('pictures-result')).toBeVisible();
    expect(sentSoFar(api).map((c) => `${c.method} ${c.path}`).slice(0, 2)).toEqual([
      `POST ${BASE}`, `PUT ${BASE}/check-1/lines`,
    ]);
    const body = sentSoFar(api)[1]!.body as { lines: object[]; complete: boolean; last: boolean };
    expect(Object.keys(body).sort()).toEqual(['complete', 'gaps', 'last', 'lines', 'unknownPictures', 'unreadCards']);
    expect(Object.keys(body.lines[0]!).sort()).toEqual(
      ['amount', 'code', 'currency', 'date', 'direction', 'doubts', 'kind', 'last4', 'refKey', 'time', 'words'],
    );
    expect(body).toMatchObject({ complete: true, last: true });
    expect(JSON.stringify(api.calls)).not.toMatch(/1234567890|153587|191587|a\.png/);
    expect(screen.getByTestId('location')).toHaveTextContent('/import/pictures/check-1');
  });

  it('keeps the lines when sending fails, and Retry makes no second import', async () => {
    let fail = true;
    const api = mockApi({
      ...routes(),
      [`PUT ${BASE}/check-1/lines`]: () => {
        if (!fail) return Response.json(checkView());
        fail = false;
        return Response.json({ error: { code: 'INTERNAL', message: 'x' } }, { status: 500 });
      },
    });
    const reading = fakeReading([pictureText(CARDS)]);
    renderScreen(platformFor(reading));
    await choose();
    expect(await screen.findByText(en['pictures.sendFailed'])).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByTestId('pictures-result')).toBeVisible();
    expect(reading.calls.read).toBe(1);
    expect(api.calls.filter((c) => c.method === 'POST')).toHaveLength(1);
    const sent = api.calls.filter((c) => c.method === 'PUT');
    expect(sent[1]!.body).toEqual(sent[0]!.body);
  });

  it('closes the reader when the page is left while reading', async () => {
    mockApi(routes());
    const slow = slowReading();
    const view = renderScreen(platformFor(slow.reading));
    await choose();
    await screen.findByTestId('pictures-reading');
    view.unmount();
    expect(slow.close).toHaveBeenCalled();
    expect(sessionStorage.getItem('cc.reading')).toBeNull();
  });

  it('gives a crop only for lines this device read, and revokes it on leaving', async () => {
    const api = mockApi(routes());
    const revoke = vi.fn();
    Object.assign(URL, { createObjectURL: () => 'blob:crop', revokeObjectURL: revoke });
    vi.stubGlobal('createImageBitmap', async () => ({ width: 10, height: 10, close() {} }));
    const context = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const toBlob = vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done) => done(new Blob(['x'])));
    const platform = platformFor(fakeReading([pictureText()]));
    const client = new QueryClient();
    const wrapper = ({ children }: { children: ReactNode }) => (
      <PlatformProvider platform={platform}>
        <QueryClientProvider client={client}>
          <MemoryRouter>{children}</MemoryRouter>
        </QueryClientProvider>
      </PlatformProvider>
    );
    const hook = renderHook(() => usePictureImport('pictures'), { wrapper });
    await waitFor(() => expect(hook.result.current.support).not.toBeNull());
    await act(() => hook.result.current.choose());
    const sent = api.calls.find((c) => c.method === 'PUT')!.body as { lines: { refKey: string }[] };

    expect(await hook.result.current.crop(sent.lines[0]!.refKey)).toBe('blob:crop');
    expect(await hook.result.current.crop('read-on-another-device')).toBeNull();
    hook.unmount();
    await waitFor(() => expect(revoke).toHaveBeenCalledWith('blob:crop'));
    context.mockRestore();
    toBlob.mockRestore();
  });
});
