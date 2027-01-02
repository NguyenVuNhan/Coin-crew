import type { ReaderMode } from '@cc/core-capture';

const RECOGNISER = 'en_PP-OCRv5_rec_mobile';

// The numbers that were measured on the phones; change them only with a new measurement.
export const MODES = {
  light: {
    engine: 'wasm',
    wasm: 'ort-wasm-simd-threaded',
    detector: 'PP-OCRv6_det_tiny',
    recogniser: RECOGNISER,
    detOpts: { detSide: 512, tile: 512, overlap: 128 },
    decodeOpts: { workShort: 960, workPixels: 2.5e6 },
    maxPictures: 10,
  },
  full: {
    engine: 'webgpu',
    wasm: 'ort-wasm-simd-threaded.asyncify',
    detector: 'PP-OCRv6_det_small',
    recogniser: RECOGNISER,
    detOpts: { detSide: 736, tile: 1600, overlap: 200 },
    decodeOpts: { workShort: 1440, workPixels: 8e6 },
    maxPictures: 20,
  },
} as const satisfies Record<ReaderMode, unknown>;
