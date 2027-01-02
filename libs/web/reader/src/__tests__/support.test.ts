import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readerSupport } from '../support';

const UA = {
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1',
  ipad: 'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1',
  mac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15',
  android: 'Mozilla/5.0 (Linux; Android 16) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36',
};

function device(userAgent: string, adapter: object | null, maxTouchPoints = 0) {
  vi.stubGlobal('navigator', { userAgent, maxTouchPoints, gpu: { requestAdapter: async () => adapter } });
}

beforeEach(() => {
  for (const name of ['Worker', 'DecompressionStream', 'createImageBitmap']) vi.stubGlobal(name, function stub() {});
  vi.stubGlobal('caches', {});
});
afterEach(() => vi.unstubAllGlobals());

describe('reader support', () => {
  it.each([
    ['iPhone', UA.iphone, 5],
    ['iPad', UA.ipad, 5],
    ['iPadOS as Macintosh with 5 touch points', UA.mac, 5],
  ])('%s is light, even with WebGPU', async (_name, ua, touch) => {
    device(ua, {}, touch);
    expect(await readerSupport()).toEqual({ ok: true, mode: 'light', maxPictures: 10 });
  });

  it('Android with an adapter is full, without one is light', async () => {
    device(UA.android, {}, 5);
    expect(await readerSupport()).toEqual({ ok: true, mode: 'full', maxPictures: 20 });
    device(UA.android, null, 5);
    expect(await readerSupport()).toEqual({ ok: true, mode: 'light', maxPictures: 10 });
  });

  it('a missing DecompressionStream gives reason browser', async () => {
    device(UA.android, {});
    vi.stubGlobal('DecompressionStream', undefined);
    expect(await readerSupport()).toEqual({ ok: false, reason: 'browser' });
  });
});
