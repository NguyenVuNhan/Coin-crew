import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openPicture } from '../decode';
import { MODES } from '../modes';
import { pictureReading } from '../index';
import { readerFiles } from '../files';
import { fakeCaches } from './fakes';
import type { ReaderMode } from '@cc/core-capture';
import type { FromWorker, ToWorker } from '../protocol';

vi.mock('../decode', () => ({
  openPicture: vi.fn(async () => ({ width: 100, height: 200, image: { width: 50, height: 100, data: new Uint8ClampedArray(4) } })),
}));

class FakeWorker {
  static all: FakeWorker[] = [];
  static answer: (worker: FakeWorker, message: ToWorker) => void;
  onmessage: ((event: { data: FromWorker }) => void) | null = null;
  onerror: (() => void) | null = null;
  sent: ToWorker[] = [];
  terminated = false;
  mode: ReaderMode | null = null;

  constructor() {
    FakeWorker.all.push(this);
  }

  postMessage(message: ToWorker) {
    this.sent.push(message);
    if (message.type === 'init') this.mode = message.mode;
    queueMicrotask(() => FakeWorker.answer(this, message));
  }

  say(data: FromWorker) {
    if (!this.terminated) this.onmessage?.({ data });
  }

  terminate() {
    this.terminated = true;
  }
}

const sizes = Object.fromEntries(readerFiles('light').concat(readerFiles('full')).map((path) => [path, 10]));
const box = { x: 1, y: 2, w: 3, h: 4, text: 'a', certainty: [1] };

beforeEach(() => {
  FakeWorker.all = [];
  FakeWorker.answer = (worker, message) => worker.say(message.type === 'init' ? { type: 'ready' } : { type: 'result', boxes: [box] });
  vi.stubGlobal('Worker', FakeWorker);
  vi.stubGlobal('DecompressionStream', function stub() {});
  vi.stubGlobal('createImageBitmap', function stub() {});
  vi.stubGlobal('caches', fakeCaches());
  vi.stubGlobal('__READER_MANIFEST__', { sizes });
  vi.stubGlobal('navigator', { userAgent: 'Android', maxTouchPoints: 5, gpu: { requestAdapter: async () => ({}) } });
});
afterEach(() => vi.unstubAllGlobals());

const picture = new Blob(['made up']);

describe('picture reading', () => {
  it('stops while the adapter is pending, before creating a worker', async () => {
    const stop = new AbortController();
    vi.stubGlobal('navigator', { userAgent: 'Android', gpu: { requestAdapter: () => new Promise(() => {}) } });
    const opening = pictureReading.open(() => {}, stop.signal);
    stop.abort();
    await expect(opening).rejects.toMatchObject({ name: 'AbortError' });
    expect(FakeWorker.all).toHaveLength(0);
  });

  it('stops during decoding and closes the late bitmap', async () => {
    const real = await vi.importActual<typeof import('../decode')>('../decode');
    vi.mocked(openPicture).mockImplementationOnce(real.openPicture);
    const reader = await pictureReading.open(() => {});
    let finish!: (bitmap: Partial<ImageBitmap>) => void;
    const decode = vi.fn(() => new Promise<Partial<ImageBitmap>>((resolve) => { finish = resolve; }));
    vi.stubGlobal('createImageBitmap', decode);
    const stop = new AbortController();
    const reading = reader.read(picture, stop.signal);
    await vi.waitFor(() => expect(decode).toHaveBeenCalled());
    stop.abort();
    await expect(reading).rejects.toMatchObject({ name: 'AbortError' });
    const close = vi.fn();
    finish({ close });
    await vi.waitFor(() => expect(close).toHaveBeenCalledTimes(1));
    reader.close();
  });

  it('says what must be downloaded', async () => {
    expect(await pictureReading.support()).toEqual({
      ok: true,
      mode: 'full',
      maxPictures: 20,
      downloadBytes: readerFiles('full').length * 10,
      downloaded: false,
    });
  });

  it('reads a picture in the pixels of the original', async () => {
    const reader = await pictureReading.open(() => {});
    expect(reader.mode).toBe('full');
    expect(await reader.read(picture)).toEqual({ width: 100, height: 200, boxes: [box] });
    expect(FakeWorker.all[0]!.sent[1]).toMatchObject({ type: 'read', width: 100, height: 200 });
  });

  it('passes on download progress', async () => {
    FakeWorker.answer = (worker) => {
      worker.say({ type: 'progress', loaded: 5, total: 10 });
      worker.say({ type: 'ready' });
    };
    const onProgress = vi.fn();
    await pictureReading.open(onProgress);
    expect(onProgress).toHaveBeenCalledWith(5, 10);
  });

  it('abort during read rejects with AbortError and frees the sessions', async () => {
    const reader = await pictureReading.open(() => {});
    FakeWorker.answer = () => {};
    const stop = new AbortController();
    const reading = reader.read(picture, stop.signal);
    await vi.waitFor(() => expect(FakeWorker.all[0]!.sent).toHaveLength(2));
    stop.abort();
    await expect(reading).rejects.toMatchObject({ name: 'AbortError' });
    expect(FakeWorker.all[0]!.terminated).toBe(true);
  });

  it('abort while opening rejects and ends the worker', async () => {
    FakeWorker.answer = () => {};
    const stop = new AbortController();
    const opening = pictureReading.open(() => {}, stop.signal);
    await vi.waitFor(() => expect(FakeWorker.all).toHaveLength(1));
    stop.abort();
    await expect(opening).rejects.toMatchObject({ name: 'AbortError' });
    expect(FakeWorker.all[0]!.terminated).toBe(true);
  });

  it('full that fails to start opens light', async () => {
    FakeWorker.answer = (worker) =>
      worker.say(worker.mode === 'full' ? { type: 'error', reason: 'start' } : { type: 'ready' });
    const reader = await pictureReading.open(() => {});
    expect(reader.mode).toBe('light');
    expect(FakeWorker.all[0]!.terminated).toBe(true);
  });

  it('throws start when light fails too', async () => {
    FakeWorker.answer = (worker) => worker.say({ type: 'error', reason: 'start' });
    await expect(pictureReading.open(() => {})).rejects.toMatchObject({ reason: 'start' });
    expect(FakeWorker.all.map((worker) => worker.mode)).toEqual(['full', 'light']);
  });

  it('does not try light after a failed download', async () => {
    FakeWorker.answer = (worker) => worker.say({ type: 'error', reason: 'download' });
    await expect(pictureReading.open(() => {})).rejects.toMatchObject({ reason: 'download' });
    expect(FakeWorker.all).toHaveLength(1);
  });

  it.each(['error', 'crash', 'hang'])('retries the whole picture in Light after a Full %s and stays there', async (failure) => {
    vi.useFakeTimers();
    try {
      const reader = await pictureReading.open(() => {});
      vi.mocked(openPicture).mockClear();
      FakeWorker.answer = (worker, message) => {
        if (message.type === 'init') return worker.say({ type: 'ready' });
        if (worker.mode === 'light') return worker.say({ type: 'result', boxes: [box] });
        if (failure === 'error') worker.say({ type: 'error', reason: 'picture' });
        if (failure === 'crash') worker.onerror?.();
      };
      const next = new Blob(['next']);
      const results = Promise.all([reader.read(picture), reader.read(next)]);
      await vi.advanceTimersByTimeAsync(30_000);
      expect((await results).map((r) => r.boxes)).toEqual([[box], [box]]);
      expect(reader.mode).toBe('light');
      expect(FakeWorker.all.map((w) => w.mode)).toEqual(['full', 'light']);
      expect(FakeWorker.all[0]!.terminated).toBe(true);
      expect(vi.mocked(openPicture).mock.calls).toEqual([
        [picture, MODES.full.decodeOpts, expect.any(AbortSignal)], [picture, MODES.light.decodeOpts, expect.any(AbortSignal)], [next, MODES.light.decodeOpts, expect.any(AbortSignal)],
      ]);
      expect(vi.getTimerCount()).toBe(0);
      reader.close();
    } finally {
      vi.useRealTimers();
    }
  });

  it('rejects a broken picture before asking Full and keeps the mode', async () => {
    const reader = await pictureReading.open(() => {});
    vi.mocked(openPicture).mockRejectedValueOnce(new Error('broken'));
    await expect(reader.read(picture)).rejects.toThrow('broken');
    expect(reader.mode).toBe('full');
    expect(FakeWorker.all[0]!.sent).toHaveLength(1);
    reader.close();
  });

  it('a second failure ends the retry and close() ends the next worker', async () => {
    const reader = await pictureReading.open(() => {});
    FakeWorker.answer = (worker, message) =>
      message.type === 'init' ? worker.say({ type: 'ready' }) : worker.onerror?.();
    await expect(reader.read(picture)).rejects.toMatchObject({ reason: 'memory' });
    expect(FakeWorker.all[0]!.terminated).toBe(true);

    expect(FakeWorker.all.map((w) => w.mode)).toEqual(['full', 'light']);
    expect(FakeWorker.all[1]!.terminated).toBe(true);
    // The next picture starts a new worker.
    FakeWorker.answer = (worker, message) => worker.say(message.type === 'init' ? { type: 'ready' } : { type: 'result', boxes: [] });
    await reader.read(picture);
    reader.close();
    expect(FakeWorker.all[2]!.terminated).toBe(true);
    await expect(reader.read(picture)).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('reads one picture at a time', async () => {
    const reader = await pictureReading.open(() => {});
    let finish = () => {};
    FakeWorker.answer = (worker) => {
      finish = () => worker.say({ type: 'result', boxes: [] });
    };
    const first = reader.read(picture);
    const second = reader.read(picture);
    await vi.waitFor(() => expect(FakeWorker.all[0]!.sent).toHaveLength(2));
    finish();
    await first;
    await vi.waitFor(() => expect(FakeWorker.all[0]!.sent).toHaveLength(3));
    finish();
    await second;
  });
});
