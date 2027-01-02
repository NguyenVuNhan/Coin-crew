import type { ReaderMode } from '@cc/core-capture';
import { MODES } from './modes';

export type DeviceSupport = { ok: true; mode: ReaderMode; maxPictures: number } | { ok: false; reason: 'browser' };

// iPadOS 13+ reports Macintosh with several touch points.
function isAppleMobile(): boolean {
  return /iPhone|iPad|iPod/i.test(navigator.userAgent)
    || (/Macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
}

async function hasWebGPU(): Promise<boolean> {
  try {
    const gpu = (navigator as { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
    return !!(await gpu?.requestAdapter());
  } catch {
    return false;
  }
}

export async function readerSupport(): Promise<DeviceSupport> {
  const missing = typeof Worker === 'undefined'
    || typeof WebAssembly === 'undefined'
    || typeof DecompressionStream === 'undefined'
    || typeof createImageBitmap === 'undefined'
    || typeof caches === 'undefined'
    || !globalThis.crypto?.subtle;
  if (missing) return { ok: false, reason: 'browser' };
  // iPhone and iPad are always light: Safari reloads the page under the full reader's memory.
  const mode: ReaderMode = !isAppleMobile() && (await hasWebGPU()) ? 'full' : 'light';
  return { ok: true, mode, maxPictures: MODES[mode].maxPictures };
}
