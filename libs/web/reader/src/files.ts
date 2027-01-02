import { ReaderError, type ReaderMode } from '@cc/core-capture';
import pins from './pins.json';
import { MODES } from './modes';

/** Changed files go to /reader/v2/, and the cache name follows. */
export const CACHE_NAME = 'coincrew-reader-v1';
const BASE = '/reader/v1/';

export interface Manifest {
  sizes: Record<string, number>; // by path below /reader/v1/
}

export const fileUrl = (path: string): string => BASE + path;

/** Everything one mode needs, by path below /reader/v1/. */
export function readerFiles(mode: ReaderMode): string[] {
  const { detector, recogniser, wasm } = MODES[mode];
  return [
    `models/${detector}.onnx`,
    `models/${recogniser}.onnx`,
    `models/${recogniser}.dict.json`,
    `ort/${wasm}.wasm.gz.bin`,
    `ort/${wasm}.js`,
  ];
}

async function openCache(): Promise<Cache | null> {
  try {
    return await caches.open(CACHE_NAME);
  } catch {
    return null;
  }
}

async function keep(cache: Cache | null, url: string, bytes: Uint8Array<ArrayBuffer>): Promise<void> {
  try {
    await cache?.put(url, new Response(bytes));
  } catch {
    // No room: the file is downloaded again next time.
  }
}

// 'reload' so that a wrong answer kept by the browser's own cache is never read twice.
async function download(url: string): Promise<Response> {
  const response = await fetch(url, { cache: 'reload', mode: 'same-origin', redirect: 'error' }).catch(() => null);
  if (!response?.ok) throw new ReaderError('download');
  return response;
}

// One buffer of the expected size, so a model is never held twice.
async function readExact(response: Response, size: number, onBytes?: (count: number) => void) {
  if (!response.body) throw new ReaderError('download');
  const reader = response.body.getReader();
  const out = new Uint8Array(size);
  let at = 0;
  for (;;) {
    const { done, value } = await reader.read().catch(() => {
      throw new ReaderError('download');
    });
    if (done) break;
    if (at + value.length > size) {
      await reader.cancel();
      throw new ReaderError('download');
    }
    out.set(value, at);
    at += value.length;
    onBytes?.(value.length);
  }
  if (at !== size) throw new ReaderError('download');
  return out;
}

const checks: Record<string, { size: number; sha256: string }> = pins;
declare const __READER_MANIFEST__: Manifest;
export const loadManifest = (): Manifest => __READER_MANIFEST__;

async function verified(path: string, bytes: Uint8Array<ArrayBuffer>) {
  const pin = checks[path];
  if (!pin) throw new ReaderError('download');
  // Bound decompression by the original size. Cache the transfer, verify what ORT actually uses.
  const plain = path.endsWith('.wasm.gz.bin')
    ? await readExact(new Response(new Response(bytes).body!.pipeThrough(new DecompressionStream('gzip'))), pin.size)
    : bytes;
  if (plain.length !== pin.size) throw new ReaderError('download');
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', plain));
  const hex = Array.from(hash, (byte) => byte.toString(16).padStart(2, '0')).join('');
  if (hex !== pin.sha256) throw new ReaderError('download');
  return plain;
}

/** A corrupt hit or transfer gets exactly one fresh download. Progress counts each byte once. */
export async function readerFile(
  path: string,
  size: number,
  onBytes?: (count: number) => void,
): Promise<Uint8Array<ArrayBuffer>> {
  const url = fileUrl(path);
  const cache = await openCache();
  const hit = await cache?.match(url).catch(() => undefined);
  let reported = 0;
  for (let attempt = 0; attempt < 2; attempt++) {
    const cached = attempt === 0 && hit;
    const response = cached || await download(url);
    let loaded = 0;
    try {
      const bytes = await readExact(response, size, (count) => {
        loaded += count;
        if (loaded > reported) onBytes?.(loaded - reported);
        reported = Math.max(reported, loaded);
      });
      const plain = await verified(path, bytes);
      if (!cached) await keep(cache, url, bytes);
      return plain;
    } catch {
      if (cached) await cache?.delete(url).catch(() => false);
    }
  }
  throw new ReaderError('download');
}

export async function isCached(paths: string[]): Promise<boolean> {
  const cache = await openCache();
  if (!cache) return false;
  for (const path of paths) if (!(await cache.match(fileUrl(path)))) return false;
  return true;
}
