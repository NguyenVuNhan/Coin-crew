import { ReaderError, type ReaderErrorReason, type ReaderMode } from '@cc/core-capture';
import type * as Ort from 'onnxruntime-web';
import { loadManifest, readerFile, readerFiles, type Manifest } from './files';
import { MODES } from './modes';
import { detect, readBoxes, recognise, toRect } from './ocr';
import { picture } from './pixels';
import type { FromWorker, ToWorker } from './protocol';

let ort: typeof Ort;
let manifest: Manifest;
let mode: ReaderMode;
let chars: string[];
let detector: Ort.InferenceSession | null = null;
let recogniser: Ort.InferenceSession | null = null;

const post = (message: FromWorker) => self.postMessage(message);

const file = (path: string, onBytes?: (count: number) => void) => readerFile(path, manifest.sizes[path]!, onBytes);

// Fetch -> hand over to ORT -> drop the buffer (and drop wasmBinary once ORT has instantiated wasm).
async function loadSession(name: string, onBytes?: (count: number) => void): Promise<Ort.InferenceSession> {
  const session = await ort.InferenceSession.create(await file(`models/${name}.onnx`, onBytes), {
    executionProviders: [MODES[mode].engine],
    enableCpuMemArena: false,
    enableMemPattern: false,
    logSeverityLevel: 3,
  });
  if (ort.env.wasm.wasmBinary) ort.env.wasm.wasmBinary = undefined;
  return session;
}

async function init(wanted: ReaderMode): Promise<void> {
  mode = wanted;
  const config = MODES[mode];
  manifest = loadManifest();
  const total = readerFiles(mode).reduce((sum, path) => sum + manifest.sizes[path]!, 0);
  let loaded = 0;
  const onBytes = (count: number) => {
    loaded += count;
    post({ type: 'progress', loaded, total });
  };

  const dictionary = await file(`models/${config.recogniser}.dict.json`, onBytes);
  chars = JSON.parse(new TextDecoder().decode(dictionary)) as string[];
  const module = await file(`ort/${config.wasm}.js`, onBytes);
  let wasm: ArrayBuffer | null = (await file(`ort/${config.wasm}.wasm.gz.bin`, onBytes)).buffer;
  if (mode === 'light') {
    // Download now, hold nothing: the models load one at a time during each picture.
    await file(`models/${config.detector}.onnx`, onBytes);
    await file(`models/${config.recogniser}.onnx`, onBytes);
  }

  ort = mode === 'full' ? await import('onnxruntime-web/webgpu') : await import('onnxruntime-web/wasm');
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmBinary = wasm;
  wasm = null;
  // ORT imports by URL. A worker-owned blob runs the checked bytes and dies with the worker.
  ort.env.wasm.wasmPaths = { mjs: URL.createObjectURL(new Blob([module], { type: 'text/javascript' })) };

  if (mode === 'full') {
    // Full keeps both sessions for fast reads.
    detector = await loadSession(config.detector, onBytes);
    recogniser = await loadSession(config.recogniser, onBytes);
    // One tiny picture through both models, so a broken WebGPU shows up now.
    const blank = picture(320, 64);
    blank.data.fill(255);
    await detect(ort, detector, blank, config.detOpts);
    await recognise(ort, recogniser, chars, blank, { cx: 160, cy: 32, w: 320, h: 48, angle: 0 });
  }
}

async function read({ image, width, height }: Extract<ToWorker, { type: 'read' }>) {
  const config = MODES[mode];
  const light = mode === 'light';
  // Light loads, runs and releases one model at a time.
  try {
    if (light) detector = await loadSession(config.detector);
    const boxes = await detect(ort, detector!, image, config.detOpts);
    if (light) {
      await detector!.release();
      detector = null;
    }
    if (!boxes.length) return [];
    if (light) recogniser = await loadSession(config.recogniser);
    const lines = await readBoxes(ort, recogniser!, chars, image, boxes);
    return lines.map(({ box, text, certainty }) => ({
      ...toRect(box, width / image.width, height / image.height),
      text,
      certainty,
    }));
  } finally {
    if (light) {
      await detector?.release().catch(() => {});
      await recogniser?.release().catch(() => {});
      detector = recogniser = null;
    }
  }
}

function reasonOf(error: unknown, otherwise: ReaderErrorReason): ReaderErrorReason {
  if (error instanceof ReaderError) return error.reason;
  const { name, message } = error instanceof Error ? error : { name: '', message: String(error) };
  return /memory|alloc|OOM|RangeError/i.test(`${name} ${message}`) ? 'memory' : otherwise;
}

self.onmessage = async ({ data }: MessageEvent<ToWorker>) => {
  try {
    if (data.type === 'init') {
      await init(data.mode);
      post({ type: 'ready' });
    } else {
      post({ type: 'result', boxes: await read(data) });
    }
  } catch (error) {
    post({ type: 'error', reason: reasonOf(error, data.type === 'init' ? 'start' : 'picture') });
  }
};
