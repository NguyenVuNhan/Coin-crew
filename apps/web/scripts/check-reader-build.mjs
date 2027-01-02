// Fails the build when the reader's files would be served wrongly, or would reach someone who never asked.
import { readdir, readFile, stat } from 'node:fs/promises';
import { dirname, join, posix, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '../../api/public');
const LIMIT = 20e6; // Cloudflare refuses files over 25 MiB
const problems = [];
const read = (path) => readFile(join(root, path), 'utf8').catch(() => null);

const files = [];
for (const entry of await readdir(root, { recursive: true, withFileTypes: true })) {
  if (entry.isFile()) files.push(relative(root, join(entry.parentPath, entry.name)).split(sep).join('/'));
}
for (const file of files) {
  if ((await stat(join(root, file))).size >= LIMIT) problems.push(`${file} is 20 MB or more`);
  if (file.endsWith('.wasm') && !file.startsWith('reader/v1/')) problems.push(`raw wasm file ${file}`);
}

const worker = await read('sw.js');
if (worker === null) problems.push('sw.js is missing');
for (const [, url] of (worker ?? '').matchAll(/url:\s*["']([^"']+)["']/g)) {
  if (url.includes('reader/v1') || url.includes('assets/reader-')) problems.push(`the service worker precaches ${url}`);
}

// Everything a visitor loads at once: the page, its scripts and preloads, and what those import statically.
const page = await read('index.html');
if (page === null) problems.push('index.html is missing');
const queue = [...(page ?? '').matchAll(/(?:src|href)="\/([^"]+\.js)"/g)].map((match) => match[1]);
const seen = new Set();
if (page?.includes('onnxruntime')) problems.push('index.html mentions onnxruntime');
while (queue.length) {
  const script = queue.pop();
  if (seen.has(script)) continue;
  seen.add(script);
  const code = (await read(script)) ?? '';
  if (code.includes('onnxruntime')) problems.push(`${script}, loaded at once, mentions onnxruntime`);
  if (code.includes('/api/me/personal/imports/bank')) problems.push(`${script} loads bank import code at startup`);
  if (script.startsWith('assets/reader-')) problems.push(`${script} is loaded at once`);
  for (const [, path] of code.matchAll(/(?:\bfrom|\bimport)\s*["'](\.{1,2}\/[^"']+\.js)["']/g)) {
    queue.push(posix.join(posix.dirname(script), path));
  }
}

if (!files.includes('reader/v1/LICENSES.txt')) problems.push('reader/v1/LICENSES.txt is missing');
// Wrangler has no default MIME type for ONNX. Keep the response explicit for every model.
const headers = (await read('_headers'))?.replaceAll('\r\n', '\n') ?? '';
for (const file of files.filter((name) => name.startsWith('reader/v1/') && name.endsWith('.onnx'))) {
  if (!headers.includes(`/${file}\n  Content-Type: application/octet-stream`)) {
    problems.push(`${file} needs a binary Content-Type in _headers`);
  }
}

if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
