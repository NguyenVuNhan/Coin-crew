import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CACHE_NAME, loadManifest, readerFile, readerFiles } from '../files';
import { fakeCaches } from './fakes';

vi.mock('../pins.json', () => ({
  default: {
    'models/a.onnx': { size: 4, sha256: '9f64a747e1b97f131fabb6b447296c9b6f0201e79fb3c5356e6c77e89b6a806a' },
    'ort/a.wasm.gz.bin': { size: 4, sha256: '9f64a747e1b97f131fabb6b447296c9b6f0201e79fb3c5356e6c77e89b6a806a' },
  },
}));

const manifest = { sizes: Object.fromEntries(readerFiles('light').concat(readerFiles('full')).map((path) => [path, 4])) };
let caches: ReturnType<typeof fakeCaches>;
let network: ReturnType<typeof vi.fn>;

beforeEach(() => {
  caches = fakeCaches();
  network = vi.fn();
  vi.stubGlobal('caches', caches);
  vi.stubGlobal('fetch', network);
});
afterEach(() => vi.unstubAllGlobals());

describe('reader files', () => {
  it.each(['cache', 'download'])('replaces same-size corruption from %s once', async (source) => {
    const bad = new Uint8Array([4, 3, 2, 1]);
    if (source === 'cache') caches.put(CACHE_NAME, '/reader/v1/models/a.onnx', bad);
    else network.mockResolvedValueOnce(new Response(bad));
    network.mockResolvedValueOnce(new Response(new Uint8Array([1, 2, 3, 4])));
    expect([...(await readerFile('models/a.onnx', 4))]).toEqual([1, 2, 3, 4]);
    expect(network).toHaveBeenCalledTimes(source === 'cache' ? 1 : 2);
    expect([...(await readerFile('models/a.onnx', 4))]).toEqual([1, 2, 3, 4]);
  });

  it('checks the decompressed engine, replacing a valid gzip containing the wrong bytes', async () => {
    const packed = async (data: number[]) => new Uint8Array(await new Response(
      new Response(new Uint8Array(data)).body!.pipeThrough(new CompressionStream('gzip')),
    ).arrayBuffer());
    const wrong = await packed([4, 3, 2, 1]);
    const right = await packed([1, 2, 3, 4]);
    expect(wrong.length).toBe(right.length);
    caches.put(CACHE_NAME, '/reader/v1/ort/a.wasm.gz.bin', wrong);
    network.mockResolvedValueOnce(new Response(right));
    expect([...(await readerFile('ort/a.wasm.gz.bin', right.length))]).toEqual([1, 2, 3, 4]);
    expect(network).toHaveBeenCalledTimes(1);
  });

  it('stops after one replacement and never keeps corrupt bytes', async () => {
    network.mockImplementation(async () => new Response(new Uint8Array(4)));
    await expect(readerFile('models/a.onnx', 4)).rejects.toMatchObject({ reason: 'download' });
    expect(network).toHaveBeenCalledTimes(2);
    expect(caches.has(CACHE_NAME, '/reader/v1/models/a.onnx')).toBe(false);
  });

  it('takes a file from the cache without the network', async () => {
    caches.put(CACHE_NAME, '/reader/v1/models/a.onnx', new Uint8Array([1, 2, 3, 4]));
    const onBytes = vi.fn();
    expect([...(await readerFile('models/a.onnx', 4, onBytes))]).toEqual([1, 2, 3, 4]);
    expect(network).not.toHaveBeenCalled();
    expect(onBytes).toHaveBeenCalledWith(4);
  });

  it('keeps a downloaded file', async () => {
    network.mockResolvedValue(new Response(new Uint8Array([1, 2, 3, 4])));
    await readerFile('models/a.onnx', 4);
    expect(caches.has(CACHE_NAME, '/reader/v1/models/a.onnx')).toBe(true);
    expect(network).toHaveBeenCalledWith('/reader/v1/models/a.onnx', expect.objectContaining({
      mode: 'same-origin', redirect: 'error',
    }));
  });

  it.each(['<!doctype html><title>app</title>', 'x'])(
    'throws download for a 200 answer of another size (the app HTML), and does not cache it',
    async (body) => {
      network.mockResolvedValue(new Response(body));
      await expect(readerFile('models/a.onnx', 4)).rejects.toMatchObject({ name: 'ReaderError', reason: 'download' });
      expect(caches.has(CACHE_NAME, '/reader/v1/models/a.onnx')).toBe(false);
    },
  );

  it('reports a lost connection halfway through a model', async () => {
    network.mockResolvedValue(new Response(new ReadableStream({
      start(controller) { controller.enqueue(new Uint8Array([1])); },
      pull(controller) { controller.error(new Error('offline')); },
    })));
    await expect(readerFile('models/a.onnx', 4))
      .rejects.toMatchObject({ reason: 'download' });
    expect(caches.has(CACHE_NAME, '/reader/v1/models/a.onnx')).toBe(false);
    expect(caches.has(CACHE_NAME, '/reader/v1/manifest.json')).toBe(false);
  });

  it('uses the downloaded bytes when storage is full', async () => {
    const cache = await caches.open(CACHE_NAME);
    vi.spyOn(cache, 'put').mockRejectedValue(new DOMException('Full', 'QuotaExceededError'));
    vi.spyOn(caches, 'open').mockResolvedValue(cache);
    network.mockResolvedValue(new Response(new Uint8Array([1, 2, 3, 4])));
    expect([...(await readerFile('models/a.onnx', 4))]).toEqual([1, 2, 3, 4]);
    expect(caches.has(CACHE_NAME, '/reader/v1/models/a.onnx')).toBe(false);
  });

  it('uses the bundled sizes even when storage contains a fake manifest', () => {
    vi.stubGlobal('__READER_MANIFEST__', manifest);
    caches.put(CACHE_NAME, '/reader/v1/manifest.json', new TextEncoder().encode('<html>'));
    expect(loadManifest()).toEqual(manifest);
    expect(network).not.toHaveBeenCalled();
  });
});
