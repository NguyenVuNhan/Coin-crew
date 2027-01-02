// Picture work on plain RGBA arrays. No canvas in the worker: it behaves the same in every
// browser, and iOS Safari's canvas memory limit is not used up.
export interface Picture {
  width: number;
  height: number;
  data: Uint8ClampedArray<ArrayBuffer>;
}

export const picture = (width: number, height: number): Picture => ({
  width,
  height,
  data: new Uint8ClampedArray(width * height * 4),
});

/** x = ax*u + bx*v + cx, y = ay*u + by*v + cy */
export type Mapping = [ax: number, bx: number, cx: number, ay: number, by: number, cy: number];

// Draws into `out` (region dw x dh): pixel (x, y) is taken from the mapped source point,
// averaging a few samples when shrinking.
export function sample(src: Picture, out: Picture, dw: number, dh: number, [ax, bx, cx, ay, by, cy]: Mapping): Picture {
  const { data, width: W, height: H } = src;
  const n = Math.min(4, Math.max(1, Math.ceil(Math.max(Math.hypot(ax, ay), Math.hypot(bx, by)))));
  for (let y = 0; y < dh; y++) {
    for (let x = 0; x < dw; x++) {
      let r = 0, g = 0, b = 0;
      for (let j = 0; j < n; j++) {
        for (let i = 0; i < n; i++) {
          const u = x + (i + 0.5) / n;
          const v = y + (j + 0.5) / n;
          const sx = Math.min(W - 1, Math.max(0, ax * u + bx * v + cx - 0.5));
          const sy = Math.min(H - 1, Math.max(0, ay * u + by * v + cy - 0.5));
          const x0 = sx | 0, y0 = sy | 0;
          const fx = sx - x0, fy = sy - y0;
          const p = (y0 * W + x0) * 4;
          const q = p + (x0 < W - 1 ? 4 : 0);
          const down = y0 < H - 1 ? W * 4 : 0;
          const w0 = (1 - fx) * (1 - fy), w1 = fx * (1 - fy), w2 = (1 - fx) * fy, w3 = fx * fy;
          r += data[p]! * w0 + data[q]! * w1 + data[p + down]! * w2 + data[q + down]! * w3;
          g += data[p + 1]! * w0 + data[q + 1]! * w1 + data[p + down + 1]! * w2 + data[q + down + 1]! * w3;
          b += data[p + 2]! * w0 + data[q + 2]! * w1 + data[p + down + 2]! * w2 + data[q + down + 2]! * w3;
        }
      }
      const o = (y * out.width + x) * 4;
      out.data[o] = r / (n * n);
      out.data[o + 1] = g / (n * n);
      out.data[o + 2] = b / (n * n);
      out.data[o + 3] = 255;
    }
  }
  return out;
}
