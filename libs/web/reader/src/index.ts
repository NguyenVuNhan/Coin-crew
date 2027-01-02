import { ReaderError, type PictureReader, type PictureReading, type PictureText, type ReaderMode } from '@cc/core-capture';
import { aborted, untilStopped } from './abort';
import { openPicture } from './decode';
import { isCached, loadManifest, readerFiles } from './files';
import { MODES } from './modes';
import type { FromWorker, ToWorker } from './protocol';
import { readerSupport } from './support';

type Answer = Extract<FromWorker, { type: 'ready' | 'result' }>;

// Bound a stalled GPU read, excluding model downloads and image decoding.
const FULL_READ_TIMEOUT_MS = 30_000;

const startWorker = () => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });

/** One message to the worker and its answer. Stopping ends the worker: that frees everything it holds. */
function ask(
  worker: Worker,
  message: ToWorker,
  signal: AbortSignal | undefined,
  onProgress?: (loaded: number, total: number) => void,
  timeoutMs?: number,
): Promise<Answer> {
  return new Promise((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const done = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', stop);
      worker.onmessage = null;
      worker.onerror = null;
    };
    const stop = () => {
      done();
      worker.terminate();
      reject(aborted());
    };
    if (signal?.aborted) return stop();
    signal?.addEventListener('abort', stop);
    worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
      if (data.type === 'progress') return onProgress?.(data.loaded, data.total);
      done();
      if (data.type === 'error') reject(new ReaderError(data.reason));
      else resolve(data);
    };
    // A worker that dies without an answer has most often run out of memory.
    worker.onerror = () => {
      done();
      worker.terminate();
      reject(new ReaderError('memory'));
    };
    if (timeoutMs) timer = setTimeout(() => {
      done();
      reject(new ReaderError('picture'));
    }, timeoutMs);
    try {
      worker.postMessage(message, message.type === 'read' ? [message.image.data.buffer] : []);
    } catch {
      done();
      reject(new ReaderError('memory'));
    }
  });
}

async function start(
  mode: ReaderMode,
  signal: AbortSignal | undefined,
  onProgress?: (loaded: number, total: number) => void,
): Promise<Worker> {
  const worker = startWorker();
  try {
    await ask(worker, { type: 'init', mode }, signal, onProgress);
    return worker;
  } catch (error) {
    worker.terminate();
    throw error;
  }
}

function createReader(mode: ReaderMode, first: Worker, onProgress: (loaded: number, total: number) => void): PictureReader {
  let worker: Worker | null = first;
  const closed = new AbortController();
  let queue: Promise<unknown> = Promise.resolve();

  const drop = () => {
    worker?.terminate();
    worker = null;
  };

  async function readOne(blob: Blob, signal: AbortSignal): Promise<PictureText> {
    if (signal.aborted) throw aborted();
    const { width, height, image } = await openPicture(blob, MODES[mode].decodeOpts, signal);
    try {
      if (signal.aborted) throw aborted();
      // After a crash or a stop the next picture gets a fresh worker.
      worker ??= await start(mode, signal, onProgress);
      const answer = await ask(worker, { type: 'read', image, width, height }, signal, undefined,
        mode === 'full' ? FULL_READ_TIMEOUT_MS : undefined);
      if (answer.type !== 'result') throw new ReaderError('picture');
      return { width, height, boxes: answer.boxes };
    } catch (error) {
      drop();
      if (signal.aborted) throw aborted();
      if (mode === 'light' || (error instanceof ReaderError && error.reason === 'download')) throw error;
      // Full owns the transferred pixels. Decode the original again at Light's smaller size.
      mode = 'light';
      return readOne(blob, signal);
    }
  }

  return {
    get mode() { return mode; },
    read(blob, signal) {
      const both = signal ? AbortSignal.any([signal, closed.signal]) : closed.signal;
      const result = queue.then(() => readOne(blob, both));
      queue = result.then(() => {}, () => {});
      return result;
    },
    close() {
      closed.abort();
      drop();
    },
  };
}

export const pictureReading: PictureReading = {
  async support() {
    const device = await readerSupport();
    if (!device.ok) return device;
    const { sizes } = loadManifest();
    const paths = readerFiles(device.mode);
    return {
      ...device,
      downloadBytes: paths.reduce((sum, path) => sum + sizes[path]!, 0),
      downloaded: await isCached(paths),
    };
  },

  async open(onProgress, signal) {
    if (signal?.aborted) throw aborted();
    const device = await untilStopped(readerSupport(), signal);
    if (!device.ok) throw new ReaderError('start');
    const modes: ReaderMode[] = device.mode === 'full' ? ['full', 'light'] : ['light'];
    for (const mode of modes) {
      try {
        return createReader(mode, await start(mode, signal, onProgress), onProgress);
      } catch (error) {
        // A failed download or a stop is no reason to try the other mode.
        if (signal?.aborted) throw aborted();
        if (error instanceof ReaderError && error.reason === 'download') throw error;
      }
    }
    throw new ReaderError('start');
  },
};
