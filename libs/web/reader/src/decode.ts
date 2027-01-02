// Decodes a picture once at the needed size and releases bitmaps and canvases at once.
import { ReaderError } from '@cc/core-capture';
import { aborted, untilStopped } from './abort';
import type { Picture } from './pixels';

export interface OpenedPicture {
  width: number; // of the original
  height: number;
  image: Picture; // possibly smaller
}

interface Size { width: number; height: number }

// Reads natural dimensions (and JPEG EXIF orientation) from the first 64 KB without decoding pixels.
async function readImageSize(file: Blob): Promise<Size | null> {
  try {
    const buf = await file.slice(0, 65536).arrayBuffer();
    const u = new Uint8Array(buf);
    const v = new DataView(buf);
    // PNG
    if (u.length >= 24 && u[0]! === 0x89 && u[1]! === 0x50 && u[2]! === 0x4e && u[3]! === 0x47) {
      return { width: v.getUint32(16, false), height: v.getUint32(20, false) };
    }
    // GIF
    if (u.length >= 10 && u[0]! === 0x47 && u[1]! === 0x49 && u[2]! === 0x46) {
      return { width: v.getUint16(6, true), height: v.getUint16(8, true) };
    }
    // WebP
    if (u.length >= 30 && u[0]! === 0x52 && u[1]! === 0x49 && u[2]! === 0x46 && u[3]! === 0x46
      && u[8]! === 0x57 && u[9]! === 0x45 && u[10]! === 0x42 && u[11]! === 0x50) {
      const tag = String.fromCharCode(u[12]!, u[13]!, u[14]!, u[15]!);
      if (tag === 'VP8X') {
        const w = 1 + (u[24]! | (u[25]! << 8) | (u[26]! << 16));
        const h = 1 + (u[27]! | (u[28]! << 8) | (u[29]! << 16));
        return { width: w, height: h };
      }
      if (tag === 'VP8 ' && u[23]! === 0x9d && u[24]! === 0x01 && u[25]! === 0x2a) {
        return { width: v.getUint16(26, true) & 0x3fff, height: v.getUint16(28, true) & 0x3fff };
      }
      if (tag === 'VP8L' && u[20]! === 0x2f) {
        const bits = v.getUint32(21, true);
        return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
      }
    }
    // JPEG (SOF + EXIF orientation)
    if (u.length >= 4 && u[0]! === 0xff && u[1]! === 0xd8) {
      let off = 2, orientation = 1, w = 0, h = 0;
      while (off + 4 <= u.length) {
        if (u[off]! !== 0xff) break;
        while (off < u.length && u[off]! === 0xff) off++;
        if (off >= u.length) break;
        const marker = u[off++]!;
        if (marker === 0xd9 || marker === 0xda) break;
        if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) continue;
        if (off + 2 > u.length) break;
        const len = v.getUint16(off, false);
        if (len < 2) break;
        if (marker === 0xe1 && off + 14 < u.length && u[off + 2]! === 0x45 && u[off + 3]! === 0x78 && u[off + 4]! === 0x69 && u[off + 5]! === 0x66) {
          const tiff = off + 8;
          const le = u[tiff]! === 0x49 && u[tiff + 1]! === 0x49;
          const ifd = tiff + v.getUint32(tiff + 4, le);
          if (ifd + 2 <= u.length) {
            const entries = v.getUint16(ifd, le);
            for (let i = 0; i < entries; i++) {
              const e = ifd + 2 + i * 12;
              if (e + 12 > u.length) break;
              if (v.getUint16(e, le) === 0x0112) { orientation = v.getUint16(e + 8, le); break; }
            }
          }
        } else if ((marker >= 0xc0 && marker <= 0xc3) || (marker >= 0xc5 && marker <= 0xc7)
          || (marker >= 0xc9 && marker <= 0xcb) || (marker >= 0xcd && marker <= 0xcf)) {
          if (off + 7 <= u.length) {
            h = v.getUint16(off + 3, false);
            w = v.getUint16(off + 5, false);
          }
        }
        off += len;
      }
      if (w && h) return orientation >= 5 && orientation <= 8 ? { width: h, height: w } : { width: w, height: h };
    }
  } catch { /* fall through */ }
  return null;
}

function fitSize(width: number, height: number, workShort: number, workPixels: number) {
  const s = Math.min(1, workShort / Math.min(width, height), Math.sqrt(workPixels / (width * height)));
  return { cw: Math.max(1, Math.round(width * s)), ch: Math.max(1, Math.round(height * s)) };
}

export async function openPicture(
  file: Blob,
  { workShort, workPixels }: { workShort: number; workPixels: number },
  signal?: AbortSignal,
): Promise<OpenedPicture> {
  const canvas = document.createElement('canvas');
  let bmp: ImageBitmap | null = null;
  let url: string | null = null;
  let img: HTMLImageElement | null = null;
  try {
    let origW = 0, origH = 0, cw = 0, ch = 0;
    let drawable: CanvasImageSource | null = null;
    const header = await untilStopped(readImageSize(file), signal);
    const bitmap = (options?: ImageBitmapOptions) =>
      untilStopped(createImageBitmap(file, options), signal, (late) => late.close());
    try {
      if (header) {
        origW = header.width;
        origH = header.height;
        ({ cw, ch } = fitSize(origW, origH, workShort, workPixels));
        const needsResize = cw < origW || ch < origH;
        bmp = await bitmap(needsResize
          ? { resizeWidth: cw, resizeHeight: ch, resizeQuality: 'high' }
          : undefined);
        // Guard against browsers that ignore resize options or apply an unexpected EXIF rotation.
        if (bmp.width > cw + 2 || bmp.height > ch + 2) {
          ({ cw, ch } = fitSize(bmp.width, bmp.height, workShort, workPixels));
        } else {
          cw = bmp.width;
          ch = bmp.height;
        }
      } else {
        bmp = await bitmap();
        origW = bmp.width;
        origH = bmp.height;
        ({ cw, ch } = fitSize(origW, origH, workShort, workPixels));
      }
      drawable = bmp;
    } catch {
      if (signal?.aborted) throw aborted();
      bmp?.close();
      bmp = null;
    }
    if (!drawable) {
      url = URL.createObjectURL(file);
      img = new Image();
      img.src = url;
      await untilStopped(img.decode(), signal); // HEIC, very large and damaged files often fail here
      origW = img.naturalWidth;
      origH = img.naturalHeight;
      ({ cw, ch } = fitSize(origW, origH, workShort, workPixels));
      drawable = img;
    }

    canvas.width = cw;
    canvas.height = ch;
    const g = canvas.getContext('2d', { willReadFrequently: true })!;
    g.imageSmoothingQuality = 'high';
    g.fillStyle = 'white';
    g.fillRect(0, 0, cw, ch);
    g.drawImage(drawable, 0, 0, cw, ch);
    // Close the source bitmap immediately once drawn to the reduced canvas.
    bmp?.close();
    bmp = null;
    const { data } = g.getImageData(0, 0, cw, ch);
    return { width: origW, height: origH, image: { width: cw, height: ch, data } };
  } catch (error) {
    if (signal?.aborted) throw aborted();
    throw new ReaderError(error instanceof RangeError ? 'memory' : 'picture');
  } finally {
    bmp?.close();
    canvas.width = canvas.height = 0; // give canvas backing memory back at once (iOS)
    img?.removeAttribute('src');
    if (url) URL.revokeObjectURL(url);
  }
}
