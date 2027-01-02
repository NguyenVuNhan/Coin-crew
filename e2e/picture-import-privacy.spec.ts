import { test, expect, type Browser, type BrowserContext, type Request } from '@playwright/test';
import { chooseFiles, fileName, fixture, openDevice, PHONE, runFlow } from './picture-import-helpers';

// What leaves the device. The real reader reads made-up pictures while every request of the pages and
// their workers (URL, headers, body) and every console line is recorded, with no service worker in between.
// Never loosen this test to make it pass: a failure means something leaves the device.

const ORIGIN = 'http://localhost:8788';
const PICTURES = ['list-1', 'list-2', 'older'];
const ALL_PICTURES = [...PICTURES, 'other'];

interface Sent {
  device: string;
  method: string;
  url: string;
  headers: Record<string, string>;
  body: Buffer | null;
}
const sent: Sent[] = [];
const consoleLines: string[] = [];
const sockets: string[] = [];
const pending: Promise<unknown>[] = [];
let stored = '';
/** A broken flow is kept, not thrown: what it had sent by then is still judged. */
let broken: unknown;
/** Where in the recording the first device's files were chosen. */
let readingFrom = -1;

function record(context: BrowserContext, device: string) {
  context.on('request', (r: Request) => {
    const entry: Sent = { device, method: r.method(), url: r.url(), headers: r.headers(), body: r.postDataBuffer() };
    sent.push(entry);
    // Also the headers the browser adds itself.
    pending.push(r.allHeaders().then((h) => { entry.headers = h; }, () => {}));
  });
  const say = (m: { text(): string; args(): { jsonValue(): Promise<unknown> }[] }) => {
    consoleLines.push(m.text());
    pending.push(
      Promise.all(m.args().map((a) => a.jsonValue())).then((v) => consoleLines.push(JSON.stringify(v)), () => {}),
    );
  };
  context.on('console', say);
  context.on('weberror', (e) => consoleLines.push(String(e.error())));
  context.on('page', (page) => {
    page.on('websocket', (s) => sockets.push(s.url()));
    page.on('worker', (worker) => worker.on('console', say));
  });
}

/** Every value only the device may know, in the ways it could be written. */
function canaries(): string[] {
  const values = new Set<string>(['canaryfile-zq81', '1234567890', '9876543210', '5566778899']);
  for (const name of ALL_PICTURES) {
    values.add(fileName(name));
    for (const line of fixture(name).lines) {
      for (const amount of [line.balance, line.limit]) {
        if (amount === undefined) continue;
        values.add(String(amount));
        values.add(amount.toLocaleString('en-US'));
        values.add(amount.toLocaleString('de-DE'));
      }
    }
  }
  return [...values];
}

/** The bytes as sent, and whatever they hold in base64. */
function forms(bytes: Buffer): Buffer[] {
  const runs = bytes.toString('latin1').match(/[A-Za-z0-9+/_-]{24,}/g) ?? [];
  return [bytes, ...runs.map((run) => Buffer.from(run, 'base64'))];
}

const isMedia = (b: Buffer) =>
  b.includes(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  || b.includes(Buffer.from([0xff, 0xd8, 0xff]))
  || /RIFF[\s\S]{4}WEBP|\0\0\0[\s\S]ftyp/.test(b.toString('latin1'));

/** Short runs of each picture's compressed data: a part of a picture holds some of them. */
function pieces(): Buffer[] {
  return ALL_PICTURES.flatMap((name) => {
    const { png } = fixture(name);
    const found: Buffer[] = [];
    for (let at = 200; at + 24 < png.length; at += 2000) found.push(png.subarray(at, at + 24));
    return found;
  });
}

const whole = (s: Sent) =>
  `${s.url}\n${decodeURIComponent(s.url.replace(/%(?![0-9A-Fa-f]{2})/g, '%25'))}\n${JSON.stringify(s.headers)}\n${s.body?.toString('utf8') ?? ''}`;
const pathOf = (s: Sent) => new URL(s.url).pathname;
const bodied = () => sent.filter((s) => s.body?.length);

/** New people on every start: a failed test starts a new worker, which runs the whole story again. */
const run = Date.now().toString(36);

/** Reads local storage, session storage, every IndexedDB store and every cache of the origin. */
const dump = (context: BrowserContext) => async () => {
  const page = context.pages()[0] ?? (await context.newPage());
  return page.evaluate(async () => {
    const out: unknown[] = [{ local: { ...localStorage } }, { session: { ...sessionStorage } }];
    const plain = async (value: unknown): Promise<unknown> => {
      if (value instanceof Blob) return { blob: value.type, size: value.size, text: await value.text() };
      if (value instanceof ArrayBuffer || ArrayBuffer.isView(value)) return { bytes: value.byteLength };
      if (Array.isArray(value)) return Promise.all(value.map(plain));
      if (value && typeof value === 'object') {
        return Object.fromEntries(await Promise.all(Object.entries(value).map(async ([k, v]) => [k, await plain(v)])));
      }
      return value;
    };
    for (const { name } of await indexedDB.databases()) {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const open = indexedDB.open(name!);
        open.onsuccess = () => resolve(open.result);
        open.onerror = () => reject(open.error);
      });
      for (const store of db.objectStoreNames) {
        const rows = await new Promise<unknown[]>((resolve, reject) => {
          const all = db.transaction(store).objectStore(store).getAll();
          all.onsuccess = () => resolve(all.result);
          all.onerror = () => reject(all.error);
        });
        out.push({ db: name, store, rows: await plain(rows) });
      }
      db.close();
    }
    for (const name of await caches.keys()) {
      const keys = await (await caches.open(name)).keys();
      out.push({ cache: name, urls: keys.map((k) => new URL(k.url).pathname) });
    }
    return JSON.stringify(out);
  });
};

test.beforeAll(async ({ browser }: { browser: Browser }) => {
  test.setTimeout(600_000);
  const options = { serviceWorkers: 'block' as const };

  // First, a reading that is cancelled: once while the reader loads, once while it reads.
  const cancel = await openDevice(browser, PHONE, `e2e-privacy-cancel-${run}`, options, (c) => record(c, 'cancel'));
  try {
    const page = cancel.page;
    await page.request.patch('/api/me/personal', { data: { enabled: true } });
    await page.goto('/import/pictures');
    for (const wait of ['loading', 'reading']) {
      await chooseFiles(page, ALL_PICTURES);
      const reading = page.getByTestId('pictures-reading');
      await expect(reading).toBeVisible();
      if (wait === 'reading') await expect(reading.getByRole('status')).toContainText(/[1-9]/, { timeout: 120_000 });
      await reading.getByRole('button', { name: 'Cancel' }).click();
      await expect(page.getByTestId('pictures-choose')).toBeVisible();
    }
    await page.waitForTimeout(5000);
  } finally {
    await cancel.context.close();
  }

  // Then the whole story, on two devices.
  await runFlow(browser, PHONE, `e2e-privacy-${run}`, {
    pictures: PICTURES,
    read: 13,
    missing: 6,
    contextOptions: options,
    watch: (context, device) => {
      record(context, device);
      context.on('page', (page) => {
        page.on('filechooser', () => { if (readingFrom < 0) readingFrom = sent.length; });
      });
    },
    onResult: async (first) => {
      stored = await dump(first.context)();
      // "After the page is closed": a new tab sees what stayed.
      const again = await first.context.newPage();
      await again.goto('/api/health');
      stored += await again.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]));
      await again.close();
    },
  }).catch((e: unknown) => { broken = e; });
  await Promise.all(pending);
});

test('nothing is sent while reading, and nothing after Cancel', async () => {
  expect(broken).toBeUndefined();
  // The recording sees the reader's own downloads, also those its worker makes.
  expect(sent.some((s) => pathOf(s).startsWith('/reader/v1/models/'))).toBe(true);

  const cancelled = sent.filter((s) => s.device === 'cancel');
  expect(cancelled.length).toBeGreaterThan(0);
  expect(cancelled.filter((s) => s.method !== 'GET' || s.body?.length).map((s) => `${s.method} ${s.url}`)).toEqual([]);

  // From choosing the files to the first request about the check, the device is reading.
  const end = sent.findIndex((s) => s.device === 'first' && s.method === 'POST' && pathOf(s).endsWith('/imports/bank'));
  expect(readingFrom).toBeGreaterThanOrEqual(0);
  expect(end).toBeGreaterThan(readingFrom);
  // A blob: address is the page's own memory, not the network.
  const during = sent.slice(readingFrom, end).filter((s) => s.device === 'first' && !s.url.startsWith('blob:'));
  expect(during.filter((s) => s.method !== 'GET' || s.body?.length).map((s) => `${s.method} ${s.url}`)).toEqual([]);
  expect(during.map(pathOf).filter((p) => !p.startsWith('/reader/v1/') && !p.startsWith('/assets/'))).toEqual([]);
});

test('no request or console line ever holds a canary of the device: file name, account 1234567890, any balance, any piece of a picture', async () => {
  const words = canaries();
  const found: string[] = [];
  for (const s of sent) {
    const text = [whole(s), ...forms(s.body ?? Buffer.alloc(0)).map((b) => b.toString('utf8'))].join('\n');
    for (const word of words) if (text.includes(word)) found.push(`${word} in ${s.method} ${s.url}`);
    const bytes = [...forms(s.body ?? Buffer.alloc(0)), ...forms(Buffer.from(`${s.url} ${JSON.stringify(s.headers)}`))];
    if (pieces().some((piece) => bytes.some((b) => b.includes(piece)))) found.push(`a piece of a picture in ${s.url}`);
  }
  for (const line of consoleLines) {
    for (const word of words) if (line.includes(word)) found.push(`${word} in the console: ${line.slice(0, 200)}`);
    if (pieces().some((piece) => forms(Buffer.from(line)).some((b) => b.includes(piece)))) found.push('a picture in the console');
  }
  expect([...new Set(found)]).toEqual([]);
});

const LINE_KEYS = 'amount code currency date direction doubts kind last4 refKey time words';

test('bank lines go only to PUT /imports/bank/:id/lines, with exactly the agreed keys', async () => {
  const keys = (o: object) => Object.keys(o).sort().join(' ');
  const lines = bodied().filter((s) => s.method === 'PUT' && /\/imports\/bank\/[^/]+\/lines$/.test(pathOf(s)));
  expect(lines.length).toBeGreaterThanOrEqual(1);
  let gaps = 0;
  for (const s of lines) {
    const body = JSON.parse(s.body!.toString('utf8')) as Record<string, unknown> & { lines: object[]; gaps: object[] };
    expect(keys(body)).toBe('complete gaps last lines unknownPictures unreadCards');
    for (const line of body.lines) {
      expect(keys(line)).toBe(LINE_KEYS);
      for (const value of Object.values(line)) {
        // Every value is plain, except the list of doubt names.
        expect(Array.isArray(value) ? value.every((v) => typeof v === 'string') : value === null || typeof value !== 'object').toBe(true);
      }
    }
    for (const gap of body.gaps) {
      gaps += 1;
      expect(keys(gap)).toBe('amount from hint id last4 to');
    }
    for (const count of [body.unreadCards, body.unknownPictures]) expect(typeof count).toBe('number');
  }
  // The third picture leaves a hole, so a gap's keys were checked too.
  expect(gaps).toBeGreaterThan(0);

  // The bank's words and codes are in no other request, by name or by value.
  const elsewhere = sent.filter((s) => !lines.includes(s)).filter((s) => /"(words|code|refKey|bankWords|balanceAfter)"|MBVCB|LE VAN TEST/.test(whole(s)));
  expect(elsewhere.map((s) => `${s.method} ${s.url}`)).toEqual([]);
});

test('every request of the whole flow (read, compare, decide, save, leave, paid back, undo, delete) goes to our own address', async () => {
  const outside = sent.filter((s) => !s.url.startsWith('data:') && !s.url.startsWith('blob:') && new URL(s.url).origin !== ORIGIN);
  expect(outside.map((s) => s.url)).toEqual([]);
  expect(sockets).toEqual([]);
  expect(broken).toBeUndefined();
  // The flow really ran: each step is in the recording.
  const made = sent.map((s) => `${s.method} ${pathOf(s)}`);
  for (const step of [
    /^POST \/api\/me\/personal\/imports\/bank$/, /^PUT .*\/lines$/, /^PUT .*\/differences$/, /^POST .*\/decide$/, /^POST .*\/save$/,
    /^POST .*\/confirm$/, /^POST .*\/paid-back$/, /^POST .*\/leave$/, /^POST .*\/revise$/, /^POST .*\/undo$/, /^DELETE .*\/check$/,
  ]) expect(made.filter((m) => step.test(m)).length, String(step)).toBeGreaterThan(0);
});

test('no body is larger than 256 KB and none holds a PNG, JPEG, WebP or MP4, also as base64', async () => {
  expect(bodied().length).toBeGreaterThan(5);
  expect(bodied().filter((s) => s.body!.length > 256 * 1024).map((s) => s.url)).toEqual([]);
  expect(bodied().filter((s) => forms(s.body!).some(isMedia)).map((s) => s.url)).toEqual([]);
});

test('localStorage, sessionStorage and IndexedDB hold no picture, balance or account number after the page is closed', async () => {
  expect(stored).toContain('"local"');
  for (const word of canaries()) expect(stored.includes(word), word).toBe(false);
  expect(stored).not.toMatch(/iVBORw0KGgo|image\/(png|jpe?g|webp)|video\/mp4/);
  // The only thing cached is the reader itself.
  const cached = [...stored.matchAll(/"cache":"[^"]*","urls":\[([^\]]*)\]/g)].flatMap((m) => JSON.parse(`[${m[1]}]`) as string[]);
  expect(cached.length).toBeGreaterThan(0);
  expect(cached.filter((url) => !url.startsWith('/reader/v1/'))).toEqual([]);
});

test('the installed service worker lists no reader file', async ({ browser }) => {
  const own = await openDevice(browser, PHONE, `e2e-privacy-worker-${run}`);
  try {
    await own.page.goto('/import');
    await own.page.evaluate(async () => { await navigator.serviceWorker.ready; });
    // Installing fills the precache.
    const cached = () => own.page.evaluate(async () => {
      const urls: string[] = [];
      for (const name of await caches.keys()) urls.push(...(await (await caches.open(name)).keys()).map((k) => new URL(k.url).pathname));
      return urls;
    });
    await expect.poll(async () => (await cached()).length).toBeGreaterThan(5);
    await own.page.waitForTimeout(2000);
    expect((await cached()).filter((url) => /^\/reader\/|\/assets\/reader-/.test(url))).toEqual([]);
    const worker = await (await own.page.request.get('/sw.js')).text();
    expect(worker).toMatch(/assets\/index-/);
    expect(worker.match(/url:"[^"]*reader[^"]*"/g)).toBeNull();
  } finally {
    await own.context.close();
  }
});
