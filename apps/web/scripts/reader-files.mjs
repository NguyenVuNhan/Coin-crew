// Prepares apps/web/public/reader/v1 before a build: checks the committed models, makes the engine files from
// node_modules and writes manifest.json, which the reader checks every download against.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const out = join(dirname(fileURLToPath(import.meta.url)), '../public/reader/v1');
const pins = JSON.parse(await readFile(new URL('../../../libs/web/reader/src/pins.json', import.meta.url), 'utf8'));

async function checked(path, source) {
  const bytes = await readFile(source);
  const found = createHash('sha256').update(bytes).digest('hex');
  if (found !== pins[path].sha256 || bytes.length !== pins[path].size) {
    throw new Error(`${path}: SHA-256 is ${found}, expected ${pins[path].sha256}`);
  }
  return bytes;
}

const sizes = {};
for (const path of Object.keys(pins).filter((path) => path.startsWith('models/'))) {
  sizes[path] = (await checked(path, join(out, path))).length;
}

const engine = dirname(createRequire(import.meta.url).resolve('onnxruntime-web'));
await mkdir(join(out, 'ort'), { recursive: true });
for (const name of ['ort-wasm-simd-threaded', 'ort-wasm-simd-threaded.asyncify']) {
  // Gzipped to stay under the host's file size limit, and named .bin so no server treats it specially.
  const packed = gzipSync(await checked(`ort/${name}.wasm.gz.bin`, join(engine, `${name}.wasm`)), { level: 9 });
  await writeFile(join(out, 'ort', `${name}.wasm.gz.bin`), packed);
  sizes[`ort/${name}.wasm.gz.bin`] = packed.length;
  // Named .js: some static hosts send .mjs with a type browsers refuse to run.
  const module = await checked(`ort/${name}.js`, join(engine, `${name}.mjs`));
  await writeFile(join(out, 'ort', `${name}.js`), module);
  sizes[`ort/${name}.js`] = module.length;
}
await writeFile(join(out, 'manifest.json'), JSON.stringify({ sizes }));
