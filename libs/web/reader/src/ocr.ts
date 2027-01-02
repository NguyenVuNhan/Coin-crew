// PaddleOCR pre- and post-processing: DB text detection, then CTC line recognition.
import type { TextBox } from '@cc/core-capture';
import type * as Ort from 'onnxruntime-web';
import { picture, sample, type Picture } from './pixels';

const REC_H = 48;

/** A box in the pixels of the work picture, turned by `angle` round its centre. */
export interface Box { cx: number; cy: number; w: number; h: number; angle: number }

export interface DetectOptions { detSide: number; tile: number; overlap: number }

interface Scratch {
  crop?: Picture;
  tensors?: Map<number, Float32Array>;
}

interface MapScratch { raw?: Uint8Array; mask?: Uint8Array; stack?: Int32Array }

// Planar BGR in [-1, 1], as the PaddleOCR models expect; reuses `buf` when large enough.
function toTensor(ort: typeof Ort, rgba: Uint8ClampedArray, w: number, h: number, padW = w, buf: Float32Array | null = null) {
  const size = 3 * padW * h;
  const data = buf && buf.length === size ? buf : new Float32Array(size);
  if (padW > w && buf && buf.length === size) data.fill(0);
  const n = padW * h;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const o = y * padW + x;
      data[o] = rgba[i + 2]! / 127.5 - 1;
      data[n + o] = rgba[i + 1]! / 127.5 - 1;
      data[2 * n + o] = rgba[i]! / 127.5 - 1;
    }
  }
  return { tensor: new ort.Tensor('float32', data, [1, 3, h, padW]), data };
}

// Consumes output before disposing tensors, avoiding extra full-buffer copies.
async function runAndConsume<T>(
  session: Ort.InferenceSession,
  tensor: Ort.Tensor,
  consume: (data: Float32Array, dims: readonly number[]) => T,
): Promise<T> {
  let t: Ort.Tensor | undefined;
  try {
    const out = await session.run({ [session.inputNames[0]!]: tensor });
    t = out[session.outputNames[0]!]!;
    const data = t.location === 'gpu-buffer' ? await t.getData() : t.data;
    return consume(data as Float32Array, t.dims);
  } finally {
    tensor.dispose?.();
    t?.dispose?.();
  }
}

type Point = [number, number];

function hull(points: Point[]): Point[] {
  points.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: Point, a: Point, b: Point) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list: Point[]) => {
    const out: Point[] = [];
    for (const p of list) {
      while (out.length > 1 && cross(out[out.length - 2]!, out[out.length - 1]!, p) <= 0) out.pop();
      out.push(p);
    }
    out.pop();
    return out;
  };
  return half(points).concat(half([...points].reverse()));
}

// Smallest rectangle around the points; `angle` is that of the side closest to horizontal.
function minRect(points: Point[]): Box {
  const h = hull(points);
  let best: (Box & { area: number }) | null = null;
  for (let i = 0; i < h.length; i++) {
    const [ax, ay] = h[i]!;
    const [bx, by] = h[(i + 1) % h.length]!;
    let angle = Math.atan2(by - ay, bx - ax);
    while (angle > Math.PI / 4) angle -= Math.PI / 2;
    while (angle <= -Math.PI / 4) angle += Math.PI / 2;
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const [x, y] of h) {
      const u = x * c + y * s;
      const v = y * c - x * s;
      if (u < u0) u0 = u;
      if (u > u1) u1 = u;
      if (v < v0) v0 = v;
      if (v > v1) v1 = v;
    }
    const area = (u1 - u0) * (v1 - v0);
    if (!best || area < best.area) {
      const u = (u0 + u1) / 2;
      const v = (v0 + v1) / 2;
      best = { area, angle, w: u1 - u0, h: v1 - v0, cx: u * c - v * s, cy: u * s + v * c };
    }
  }
  return best!;
}

// DB post-processing: threshold the probability map and fit a box round each blob.
function boxesFromMap(prob: Float32Array, w: number, h: number, scratch: MapScratch): Box[] {
  const total = w * h;
  if (!scratch.raw || scratch.raw.length !== total) {
    scratch.raw = new Uint8Array(total);
    scratch.mask = new Uint8Array(total);
    scratch.stack = new Int32Array(total);
  }
  const raw = scratch.raw, mask = scratch.mask!, stack = scratch.stack!;
  for (let i = 0; i < total; i++) raw[i] = prob[i]! > 0.3 ? 1 : 0;
  mask.fill(0);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (raw[i] || (x && raw[i - 1]) || (y && raw[i - w]) || (x && y && raw[i - w - 1])) mask[i] = 1;
    }
  }
  const boxes: Box[] = [];
  for (let start = 0; start < total; start++) {
    if (mask[start] !== 1) continue;
    let top = 0, count = 0, sum = 0;
    const rows = new Map<number, Point>();
    stack[top++] = start;
    mask[start] = 2;
    while (top) {
      const i = stack[--top]!;
      const x = i % w;
      const y = (i - x) / w;
      count++;
      sum += prob[i]!;
      const row = rows.get(y);
      if (!row) rows.set(y, [x, x]);
      else { if (x < row[0]) row[0] = x; if (x > row[1]) row[1] = x; }
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const j = ny * w + nx;
          if (mask[j] === 1) { mask[j] = 2; stack[top++] = j; }
        }
      }
    }
    if (count < 10 || sum / count < 0.5) continue;
    const points: Point[] = [];
    for (const [y, [a, b]] of rows) points.push([a, y], [b + 1, y], [a, y + 1], [b + 1, y + 1]);
    const r = minRect(points);
    if (Math.min(r.w, r.h) < 3) continue;
    const d = (r.w * r.h * 1.6) / (2 * (r.w + r.h)); // unclip
    r.w += 2 * d;
    r.h += 2 * d;
    boxes.push(r);
  }
  return boxes;
}

function axisTiles(size: number, tile: number, overlap: number) {
  if (size <= tile) return [{ start: 0, len: size, from: -Infinity, to: Infinity }];
  const n = Math.ceil((size - overlap) / (tile - overlap));
  const step = (size - tile) / (n - 1);
  const out = [];
  for (let i = 0; i < n; i++) {
    const start = Math.round(i * step);
    const from = i === 0 ? -Infinity : start + (tile - step) / 2;
    const to = i === n - 1 ? Infinity : start + step + (tile - step) / 2;
    out.push({ start, len: tile, from, to });
  }
  return out;
}

export async function detect(
  ort: typeof Ort,
  session: Ort.InferenceSession,
  work: Picture,
  { detSide, tile, overlap }: DetectOptions,
): Promise<Box[]> {
  const s = Math.min(1, detSide / Math.min(work.width, work.height));
  const W = Math.round(work.width * s);
  const H = Math.round(work.height * s);
  // Tile along both height and width so tall screenshots AND wide photos stay bounded.
  const xs = axisTiles(W, tile, overlap);
  const ys = axisTiles(H, tile, overlap);
  const boxes: Box[] = [];
  const bg = new Uint32Array(work.data.buffer, 0, 1)[0]!;
  let slice: Picture | null = null;
  let tensorBuf: Float32Array | null = null;
  const scratch: MapScratch = {};
  for (const ty of ys) {
    for (const tx of xs) {
      const iw = Math.max(32, Math.ceil(tx.len / 32) * 32);
      const ih = Math.max(32, Math.ceil(ty.len / 32) * 32);
      if (!slice || slice.width !== iw || slice.height !== ih) slice = picture(iw, ih);
      // Pad with the picture's own corner colour, so the padding edge is not taken for text.
      new Uint32Array(slice.data.buffer).fill(bg);
      sample(work, slice, tx.len, ty.len, [1 / s, 0, tx.start / s, 0, 1 / s, ty.start / s]);
      const built = toTensor(ort, slice.data, iw, ih, iw, tensorBuf);
      tensorBuf = built.data;
      const found = await runAndConsume(session, built.tensor, (prob) => boxesFromMap(prob, iw, ih, scratch));
      for (const r of found) {
        const cx = r.cx + tx.start;
        const cy = r.cy + ty.start;
        if (cx < tx.from || cx >= tx.to || cy < ty.from || cy >= ty.to) continue;
        boxes.push({ angle: r.angle, cx: cx / s, cy: cy / s, w: r.w / s, h: r.h / s });
      }
    }
  }
  return boxes;
}

function cutLine(work: Picture, box: Box, scratch: Scratch) {
  const scale = REC_H / box.h;
  const width = Math.max(8, Math.min(2560, Math.ceil(box.w * scale)));
  const cos = Math.cos(box.angle), sin = Math.sin(box.angle);
  const sx = box.w / width, sy = box.h / REC_H;
  const left = box.cx - (box.w / 2) * cos + (box.h / 2) * sin;
  const top = box.cy - (box.w / 2) * sin - (box.h / 2) * cos;
  if (!scratch.crop || scratch.crop.width !== width) scratch.crop = picture(width, REC_H);
  sample(work, scratch.crop, width, REC_H, [sx * cos, -sy * sin, left, sx * sin, sy * cos, top]);
  return { rgba: scratch.crop.data, width };
}

export async function recognise(
  ort: typeof Ort,
  session: Ort.InferenceSession,
  chars: string[],
  work: Picture,
  box: Box,
  scratch: Scratch = {},
): Promise<{ text: string; certainty: number[] }> {
  const { rgba, width } = cutLine(work, box, scratch);
  // A few fixed widths: WebGPU compiles shaders per shape, and wasm reuses its memory better.
  const padded = Math.max(320, Math.ceil(width / 160) * 160);
  const built = toTensor(ort, rgba, width, REC_H, padded, scratch.tensors?.get(padded) || null);
  scratch.tensors?.set(padded, built.data);
  return runAndConsume(session, built.tensor, (data, dims) => {
    const steps = dims[1]!, classes = dims[2]!;
    let text = '', last = 0;
    const certainty: number[] = [];
    for (let t = 0; t < steps; t++) {
      let best = 0;
      for (let k = 1; k < classes; k++) if (data[t * classes + k]! > data[t * classes + best]!) best = k;
      if (best && best !== last) {
        const char = best - 1 < chars.length ? chars[best - 1]! : ' ';
        text += char;
        for (let unit = 0; unit < char.length; unit++) certainty.push(data[t * classes + best]!);
      }
      last = best;
    }
    const start = text.length - text.trimStart().length;
    const trimmed = text.trim();
    return { text: trimmed, certainty: certainty.slice(start, start + trimmed.length) };
  });
}

/** Reads the lines one by one. */
export async function readBoxes(
  ort: typeof Ort,
  session: Ort.InferenceSession,
  chars: string[],
  work: Picture,
  boxes: Box[],
): Promise<{ box: Box; text: string; certainty: number[] }[]> {
  const scratch: Scratch = { tensors: new Map() };
  const lines = [];
  for (const box of boxes) {
    const line = await recognise(ort, session, chars, work, box, scratch);
    if (line.text) lines.push({ box, ...line });
  }
  return lines;
}

/** The upright rectangle round a box, in the pixels of the original picture. */
export function toRect({ cx, cy, w, h, angle }: Box, scaleX: number, scaleY: number): Omit<TextBox, 'text' | 'certainty'> {
  const cos = Math.abs(Math.cos(angle)), sin = Math.abs(Math.sin(angle));
  const width = w * cos + h * sin;
  const height = w * sin + h * cos;
  return { x: (cx - width / 2) * scaleX, y: (cy - height / 2) * scaleY, w: width * scaleX, h: height * scaleY };
}
