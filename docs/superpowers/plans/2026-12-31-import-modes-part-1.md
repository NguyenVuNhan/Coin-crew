# Import Modes, Part 1: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: follow the `gemini-execution` skill (the owner's standing rule). The coordinator reviews every diff and runs the tests. Steps use checkbox (`- [ ]`) syntax.

**Goal:** One import page, then Vietcombank screenshots and screen recordings read on the phone, showing only what CoinCrew is missing. Stop there for the owner's feedback.

**Architecture:** A reader behind one interface (`PictureReader`) turns a picture into text boxes on the device. Pure code in `@cc/core-capture` turns boxes into bank lines, joins pictures, checks balances and pairs the lines with CoinCrew's records, also on the device. The server gives the records for a period and later receives only the rows the person confirms. Those rows become ordinary inbox items, so confirming, shop memory and undo are the code we already have.

**Tech Stack:** TypeScript, Hono, Drizzle on Cloudflare D1, React, TanStack Query, shadcn wrappers, Vitest, Playwright, onnxruntime-web 1.31.1.

**Spec:** `docs/superpowers/specs/2026-12-31-import-modes-design.md` (§ numbers below point there). Reader trial: branch `test/offline-picture-reader`, commit `03094a64`, `experiments/offline-reader`.

## Where this plan differs from the design

The rule given for this plan is stricter than §6 and §10: **nothing read from a picture or recording leaves the device except the rows the person confirms.** The design sent all lines to the server to compare. So:

| Design | Here |
|---|---|
| Server compares the lines (§6, pairing in `@cc/api-domain`) | The device compares them. The server only learns which months to send records for |
| Matched lines, counts, difference and gaps are kept 90 days (§10) | Only confirmed rows are kept. The audit lives while the import is open. "Checked up to" and "Keep mine" stay on that device |
| Lines left over on leaving go to the inbox by themselves (§7) | The page asks; one tap sends them |
| Clue 3, "the same sender before" (§7) | Left out of part 1 |

Matched results, texts and actions stay as designed.

## Global Constraints

- **Leaves the device:** the months to compare, and rows the person confirmed (Save, Save as Other, "Send to my inbox", "Use the bank's…", "Yes, … paid me back"). **Never:** a picture, frame, recording, file name, balance, gap, full account number, raw bank code, or an unconfirmed line. Also not in logs, URLs, error reports or feedback.
- In confirmed words, every run of 6 or more digits is cut to `··` + its last 4. The bank code goes only as a hash.
- **Data-sharing branch** (`docs/data-sharing-choice`, being built in `feat/data-sharing-choice`): no `fetch(` in `apps/api/src` or `libs/api`; no new `SharingPurpose` or receiver; picture rows are never put in `personal_capture_ai_queue` or `capture_samples`. Don't edit its texts (`privacy.summary.lead`, `privacy.sections.sharing.body`, `privacy.sections.processors.body`, `feedback.contactMe`). It owns migration `0062`: take the next free number when merging.
- Migrations are additive, hand-written SQL: new tables and indexes only. `payments/routes.ts` and `me/settle.ts` are imported from, never edited.
- At most 50 D1 queries per request; daily import limits stay (2,500 per person, 6,000 for the app); at most 100 bound parameters per statement.
- Everything needs the spending book on (`requirePersonal`, `PersonalRoute`). No push, SMS or email.
- An unsure match or amount is never counted as fine.
- UI: read `DESIGN.md` and `libs/web/ui/COMPONENTS.md` first; use only the components named here. Touch targets at least 44px, no raw colours, 375px first, both languages. New Vietnamese lines end with `// REVIEW`.
- Existing tests change only where a task names them. Gemini adds tests but doesn't change or run the whole suite.
- Public repository: made-up names, numbers and pictures only. Real screenshots are never copied into the repository, an artifact or a worker's brief.
- Lint only through Nx. After a contract change: `npx nx run-many -t typecheck --skip-nx-cache`.
- Commits end with the attribution line the coordinator gives. No push.

## Order, pull requests, side-by-side work

```
PR 1  feat/import-menu        1 → 2                              live alone
PR 2  feat/import-pictures    types, then 3 (phones) · 4 → 5 · 6 → 7 · 8 · 9 → 10 → 11, then 12 → 13 → 14 → 15 → 16
PR 3  feat/import-recordings  17 (trial, pass or stop) → 18 → 19
                              STOP: collect the owner's feedback before planning step 3
```

PR 2 starts with one **contract commit** by the coordinator: the type declarations from the Interfaces blocks of Tasks 4 (`types.ts`), 6 (`lines.ts`), 8 (`BankCandidate`, `BankContext` in `context.ts`) and 10 (`bankImportApi.ts`), all in `libs/shared/capture/src/picture/` with an `index.ts` that `src/index.ts` exports. After it these lanes run side by side: **3**, **4→5**, **6→7**, **8**, **9→10→11**. The only file they share is `picture/index.ts` (one export line each; the coordinator merges it). Tasks 12 to 16 run one after another. At most two Codex workers at once.

| Task | Size | Worker |
|---|---|---|
| 1 Import page | M | Gemini Helium, high |
| 2 One settings row, links and back buttons | S | Codex Astra, medium (changes existing tests) |
| 3 Ten pictures in a row on the iPhone | S | Coordinator with the owner |
| 4 Reader library | M | Gemini Neon, high |
| 5 Reader files, build, cache | M | Codex Astra, medium |
| 6 Vietcombank parser | M | Gemini Neon, high |
| 7 Joining and balance check | S | Gemini Helium, high |
| 8 Pairing | M | Gemini Neon, high |
| 9 Tables, switch, clean-up | M | Codex Astra, medium (migration, existing tests) |
| 10 Server: context, rows, to-update list | M | Gemini Neon, high |
| 11 Server: corrections, paid back, undo | M | Codex Astra, high |
| 12 Choosing and reading | M | Gemini Neon, high |
| 13 Result and the line sheet | M | Gemini Neon, high |
| 14 Audit | M | Gemini Neon, high |
| 15 "Other, to update", privacy text | S | Gemini Helium, high |
| 16 Privacy proof, phone check | M | Codex Astra, medium, then the owner |
| 17 Frame trial | M | Gemini Neon, high, then the owner |
| 18 Frames in the app | S | Gemini Neon, high |
| 19 Recording checks and hand-over | S | Codex Astra, medium, then the owner |

## Review Focus

1. The phone kills the page while reading: on return the page says so and offers fewer pictures; nothing was written. (Task 12)
2. A missing reader file: Cloudflare answers with the app's HTML and status 200. It must count as a failed download, not as a model. (Task 4)
3. Two pictures chosen in the wrong order, or the same picture twice: same result, nothing doubled. (Task 7)
4. The connection drops after the rows were sent but before they were confirmed: the row waits in the inbox, and trying again doesn't add it twice. (Task 13)
5. A misread digit in the *balance* must not become a false "something is missing" when both cards are neighbours in one picture. (Task 7)

---

# PR 1: the import menu

### Task 1: The import page

**Files:**
- Create: `libs/web/capture/src/screens/ImportHubScreen.tsx`, `libs/web/capture/src/components/import/ImportHistoryList.tsx`
- Modify: `libs/web/capture/package.json` (export `./screens/ImportHubScreen`), `libs/web/screens/src/App.tsx:162` (lazy route `/import` in `PersonalRoute`), `libs/web/capture/src/copy/en.ts`, `vi.ts`
- Test: `libs/web/capture/src/screens/__tests__/import-hub.test.tsx`

**Consumes:** `useImports()` from `data/imports`, `useCaptureKeys()` from `data/captureKeys`.
**Produces:** `ImportHubScreen(): JSX.Element`; `ImportHistoryList(props: { imports: ImportView[] }): JSX.Element | null`, moved from the `<details>` block of `ImportEntry.tsx`. Its "resume" button becomes a link to `/inbox/import`; other rows keep `/inbox?import=<id>` and all `import-history-…` test ids.

**Look:** `Screen` with `back="/trips"`; two `GroupedList`s, each under a small muted heading; rows are `Item` links with `Icon`, title, description and a chevron. Then `ImportHistoryList`.

| Key | Tiếng Việt | English |
|---|---|---|
| `importHub.title` | Nhập giao dịch | Import transactions |
| `importHub.catchUp` | Nhập bù ngay | Catch up now |
| `importHub.fromNow` | Từ giờ trở đi | From now on |
| `importHub.sheet` / `.sheetBody` | Bảng tính / Tệp hoặc dòng dán vào, có Gemini hỗ trợ | Spreadsheet / File or pasted rows, with help from Gemini |
| `importHub.auto` | Tự động nhập | Automatic import |
| `importHub.autoOff` / `.autoOn` | Đang tắt / Đang bật | Off / On |
| `importHub.autoLast` | Đang bật. Lần cuối {when} | On. Last one arrived {when} |

- [ ] **Step 1: Write the test:**

```ts
it('shows Spreadsheet and Automatic import, and nothing that is not built');  // exactly 2 rows: import-hub-sheet, import-hub-auto
it('links to /inbox/import and /settings/capture');
it('says Off without keys, On with an unused key, and the latest lastUsedAt of several keys');
it('still shows both rows when the keys cannot be loaded, without a state');
it('lists earlier imports; an unfinished one links to /inbox/import');
```

- [ ] **Step 2: Run** `npx nx run @cc/web-capture:test`. Expected: the new file FAILS.
- [ ] **Step 3: Implement.** `{when}` is "hôm nay, 08:20" / "today, 08:20" for today, else the short date the keys page uses. Leave `ImportEntry` as it is; Task 2 removes its list.
- [ ] **Step 4: Run** again, plus typecheck. Expected: PASS.
- [ ] **Step 5: Commit** `feat(import): one page for every way to import`

### Task 2: One settings row, links and back buttons

**Files:**
- Modify: `libs/web/screens/src/components/PersonalSettingsMenu.tsx:96-108`, `libs/web/capture/src/screens/InboxScreen.tsx:722,1103`, `ImportScreen.tsx` (`back` at step `entry`), `CaptureKeysScreen.tsx:170`, `components/import/ImportEntry.tsx` (list out, prop `hasPreviousImports: boolean` in), `libs/web/i18n/src/en.ts`, `vi.ts`
- Modify tests: `libs/web/screens/src/screens/__tests__/settings-import-row.test.tsx`, `recurring-plan-hub.test.tsx:348`, `import-screen.test.tsx` (only cases about earlier imports or the back link)
- Test: `e2e/import-menu.spec.ts`; add it to `CAPTURE_SPECS` in `scripts/select-e2e.mjs`

**Decided:** the rows `personal-settings-capture` and `personal-settings-import` become one, test id `personal-settings-import`, label "Nhập giao dịch" / "Import", to `/import`. Both `inbox-import-link`s go to `/import`. `/inbox/import` and `/settings/capture` go back to `/import`. `/settings/capture/android` and `/iphone`, their links, and `inbox-empty-settings` stay. The text behind `import.entryAction` changes to the new label.

- [ ] **Step 1: Change the named tests** to the behaviour above, and write the e2e: from `/trips` open settings, tap Import, open Spreadsheet, go back twice, and land on `/trips`; at 375px `scrollWidth` is not above 375.
- [ ] **Step 2: Run** `npx nx run-many -t test --projects=@cc/web-screens,@cc/web-capture --parallel=2`. Expected: only the changed cases FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** again, then `npm run typecheck`, `npm run lint`, `npm run e2e -- e2e/import-menu.spec.ts e2e/spreadsheet-import.spec.ts e2e/android-capture.spec.ts`. Expected: PASS. If another existing test fails, stop and report it.
- [ ] **Step 5: Commit** `feat(import): open the import page from settings and the inbox`

**PR 1 done when:** checks are green and the owner has approved it on the test address. It can go live alone.

---

# PR 2: Vietcombank screenshots

### Task 3: Ten pictures in a row on the iPhone (no code)

So far the iPhone has read single pictures only. Use the trial page at `03094a64` as it is, in Light mode.

- [ ] **Step 1:** Make ten made-up pictures: the four `bank-*` pictures of the trial, repeated under new file names. Put them on the iPhone.
- [ ] **Step 2:** The owner chooses all ten at once, twice, with other apps open, and copies the timings.
- [ ] **Step 3: Decide:**

| Result | Then |
|---|---|
| No reload, each picture at most 10 s | iPhone stays in. Go on |
| It reloads or gets slower than 10 s with ten, but five are fine twice | iPhone stays in with at most five pictures at a time: `maxPictures` is 5 in Light mode |
| It reloads with five | iPhone is out for now: `pictureReaderSupport` returns `{ ok: false, reason: 'device' }` there. Tell the owner. Android goes on |

- [ ] **Step 4:** Write the result in one paragraph in the PR text. Tasks 4 to 11 don't wait for it.

### Task 4: The reader library

**Files:**
- Create library `@cc/web-reader` in `libs/web/reader` (tags `scope:web`, `type:util`; config files copied from `libs/web/util`; dependency `onnxruntime-web` pinned to `1.31.1`): `src/index.ts`, `support.ts`, `files.ts`, `worker.ts`, `ocr.ts`, `pixels.ts`, `decode.ts`
- Test: `libs/web/reader/src/__tests__/{support,files,ocr,reader}.test.ts`

**Interfaces** (`types.ts` comes with the contract commit; this task produces `pictureReading`):

```ts
// @cc/core-capture  picture/types.ts
export interface Rect { x: number; y: number; w: number; h: number }          // pixels of the original picture
export interface TextBox extends Rect { text: string; certainty: number[] }   // 0..1 for each UTF-16 unit of `text`
export interface PictureText { width: number; height: number; boxes: TextBox[] }
export type ReaderMode = 'light' | 'full';
export type ReaderSupport =
  | { ok: true; mode: ReaderMode; downloadBytes: number; downloaded: boolean; maxPictures: number }
  | { ok: false; reason: 'browser' | 'device' };
export interface PictureReader {
  readonly mode: ReaderMode;
  read(picture: Blob, signal?: AbortSignal): Promise<PictureText>;            // one at a time
  close(): void;
}
export type ReaderErrorReason = 'download' | 'memory' | 'start' | 'picture';
export class ReaderError extends Error { constructor(readonly reason: ReaderErrorReason) }
export interface PictureReading {
  support(): Promise<ReaderSupport>;
  open(onProgress: (loaded: number, total: number) => void, signal?: AbortSignal): Promise<PictureReader>;
}
// @cc/web-reader
export const pictureReading: PictureReading;
```

**Two modes, nothing else:**

| | Full | Light |
|---|---|---|
| When | `navigator.gpu.requestAdapter()` gives an adapter **and** it is not an iPhone or iPad | Everything else. **iPhone and iPad always** (the trial's `APPLE_MOBILE` test, which also catches iPadOS posing as a Mac) |
| Engine, detector | WebGPU, `PP-OCRv6_det_small` | wasm with 1 thread, `PP-OCRv6_det_tiny`; loads, runs and releases one model at a time |
| Download | 23.8 MB | 12.9 MB |
| `maxPictures` | 20 | 10 |

If Full fails to start, use Light once; if that fails too, throw `start`. `support()` says `browser` when `Worker`, `WebAssembly`, `DecompressionStream`, `createImageBitmap`, `caches` or `crypto.subtle` is missing.

- [ ] **Step 1: Write the tests** (fake worker and fake `ort` session, no real model):

```ts
// support
it.each(['iPhone', 'iPad', 'iPadOS as Macintosh with 5 touch points'])('%s is light, even with WebGPU');
it('Android with an adapter is full, without one is light');
it('a missing DecompressionStream gives reason browser');
// files
it('takes a file from the cache without the network');
it('throws download for a 200 answer of another size (the app HTML), and does not cache it');
it('reports loaded and total from the manifest');
// ocr
it('gives one certainty per character, also after repeats and blanks are dropped and ends are trimmed');
it('maps boxes back to the pixels of the original picture');
// reader
it('abort during read rejects with AbortError and frees the sessions');
it('full that fails to start opens light');
it('a worker crash rejects with memory and close() ends the worker');
```

- [ ] **Step 2: Run** `npx nx run @cc/web-reader:test`. Expected: FAIL.
- [ ] **Step 3: Implement** by porting the trial's `ocr.js`, `pixels.js`, `decode.js` and `worker.js` to TypeScript with these changes only:
  - Keep `MODES` numbers (`detOpts`, `decodeOpts`) and Light's load, release and memory settings exactly; they are what was measured.
  - `recognise` also returns the winning value for each kept character. Return boxes, not joined rows (`toRows` goes).
  - Leave out sideways and upside-down turning, the comparison models, timings and Full on wasm.
  - `files.ts` keeps files in Cache Storage, cache name `coincrew-reader-v1`, and falls back to the network. It compares each file's length with `manifest.json`. All URLs start with `/reader/v1/`.
  - The worker posts only progress, results and error reasons. No `console` output of any text.
- [ ] **Step 4: Run** again, plus typecheck and lint. Expected: PASS.
- [ ] **Step 5: Commit** `feat(reader): read pictures on the device in two modes`

### Task 5: Serving the reader's files

**Files:**
- Create: `apps/web/public/reader/v1/models/` with the three `.onnx` files, `en_PP-OCRv5_rec_mobile.dict.json`; `apps/web/public/reader/v1/LICENSES.txt`; `apps/web/public/_headers`; `apps/web/scripts/reader-files.mjs`, `apps/web/scripts/check-reader-build.mjs`; `apps/web/src/platform.ts`
- Modify: `apps/web/package.json` (scripts; dependencies `@cc/web-reader`, `@cc/web-platform`), `apps/web/vite.config.ts`, `apps/web/src/main.tsx`, `.gitignore` (`apps/web/public/reader/v1/ort/`, `…/manifest.json`), `.gitattributes` (`*.onnx binary`), `libs/web/platform/src/index.tsx`, `browser.ts`, `libs/web/platform/package.json`, `libs/web/shared/src/test/fakePlatform.ts`
- Test: `libs/web/platform/src/__tests__/pick-files.test.ts`

**How files are served, decided:**

| Question | Answer |
|---|---|
| From where | CoinCrew's own address, `/reader/v1/…`, as static files. No other host is ever asked |
| Models | Committed once (18.7 MB), so a deploy never depends on the model site. `reader-files.mjs` checks their SHA-256 against the three in the trial's `LICENSES.md` and fails the build otherwise |
| Engine files | Made at build time from `node_modules/onnxruntime-web`, as the trial's `build.mjs` does: `ort-wasm-simd-threaded` and `….asyncify`, each as `.wasm.gz.bin` and `.js`; also `manifest.json` with all sizes. Not committed |
| Size | Every file under 20 MB (Cloudflare's limit is 25 MiB); the build check fails otherwise |
| Caching | `_headers`: `/reader/v1/*` gets `Cache-Control: public, max-age=31536000, immutable`. Changed files go to `/reader/v2/`, and the cache name follows |
| When loaded | Only after the person taps "Download and read". `apps/web` imports the reader lazily |
| Offline precache | `workbox.globIgnores` gets `reader/**` and `assets/reader-*`; `navigateFallbackDenylist` gets `/^\/reader\//` so the licence page opens |
| Licences | Models Apache-2.0 (PaddlePaddle, through RapidOCR), engine MIT. `LICENSES.txt` holds the table and both full texts; the pictures page links it |
| Mini App | Doesn't import `@cc/web-reader`, so its bundle doesn't grow |

**Interfaces, produced:** `PlatformBridge` gains two optional members, so other shells and test doubles keep compiling:

```ts
pickFiles?(accept: string): Promise<File[]>;    // [] when cancelled; same clean-up as pickFile
pictureReading?: PictureReading;                 // only apps/web sets it
```

- [ ] **Step 1: Write the test** for `pickFiles`: several files come back in order; cancel gives `[]`; the input has `multiple` and is removed afterwards.
- [ ] **Step 2: Write `check-reader-build.mjs`**, which reads `apps/api/public` and exits 1 when: a file is 20 MB or more; a raw `.wasm` exists outside `reader/v1`; `sw.js` contains `reader/v1` or `assets/reader-` in its precache list; `index.html` or a script it loads at once mentions `onnxruntime`; `LICENSES.txt` is missing.
- [ ] **Step 3: Run** `npm run build -w apps/web && node apps/web/scripts/check-reader-build.mjs`. Expected: FAIL.
- [ ] **Step 4: Implement.** `build` becomes `node scripts/reader-files.mjs && tsc -p tsconfig.json && vite build && node scripts/check-reader-build.mjs`; `dev` runs `reader-files.mjs` first. In Vite: `resolve.conditions: [...defaultClientConditions, 'onnxruntime-web-use-extern-wasm']`, `worker.format: 'es'`, and worker chunks named `assets/reader-[name]-[hash].js`. `platform.ts` exports `{ ...browserPlatform, pictureReading }`, where both methods do `await import('@cc/web-reader')`; `main.tsx` passes it to `AppRoot`.
- [ ] **Step 5: Run** step 3 again, `npx nx run @cc/web-platform:test`, typecheck, lint, and a Mini App build with a made-up `VITE_API_ORIGIN`. Expected: PASS, and `apps/zalo/dist` holds no `onnxruntime`.
- [ ] **Step 6: Commit** `feat(reader): serve the reader's files from our own address`

### Task 6: The Vietcombank parser

**Files:**
- Create: `libs/shared/capture/src/picture/vcbList.ts`, `words.ts`; export them (`lines.ts` with the types comes with the contract commit)
- Create: `libs/shared/capture/test/picture-fixtures.ts`
- Test: `libs/shared/capture/test/picture-vcb-list.test.ts`, `picture-words.test.ts`

**Interfaces, produced:**

```ts
export type AmountDoubt = 'certainty' | 'readings' | 'balance';
export interface Sighting { picture: number; card: Rect; amount: Rect }
export interface BankLine {
  id: string;                          // `${picture}:${index}`, unique in one import
  bank: 'VCB'; kind: 'account' | 'card';
  last4: string | null;
  date: string; time: string;          // YYYY-MM-DD, HH:MM:SS
  direction: 'in' | 'out';
  amount: number; currency: string;    // whole smallest units
  balanceAfter: number | null;         // stays on the device
  code: string | null;                 // stays on the device
  words: string;                       // the bank's words, as read
  doubts: AmountDoubt[];
  seen: Sighting[];
}
export interface PictureLines { picture: number; known: boolean; lines: BankLine[]; unread: Rect[] }  // top to bottom
export const AMOUNT_CERTAINTY = 0.9;
export function parseVcbList(text: PictureText, picture: number): PictureLines;
export function wordsForSaving(line: BankLine): string;                 // digits masked, at most 200 characters
export function bankRefKey(line: BankLine): Promise<string>;            // `bank:VCB:<last4 or ->:<32 hex>`
```

**Rules, decided:**
- Group boxes into rows by height overlap (at least half of the lower box), then read top to bottom, left to right, joined with a space. Match on text with accents folded **one character at a time**, so positions and certainties still line up.
- Two forms (examples in `libs/api/domain/src/capture/__fixtures__/samples.ts`):
  - Account: `… TK VCB <digits> <+|-><amount> VND luc <dd-mm-yyyy> <hh:mm:ss>. … du <balance> VND. Ref <code and words>`. Anchor on `TK VCB`, because "Số dư" is often misread. The code is the text after `Ref` up to the first `.CT `, or the first dot-separated part when there is none; the words are the rest.
  - Card: `The VCB <type> <6 digits>...<last digits> su dung tai <words> so tien <amount> VND luc <date> <time>`, optionally followed by a balance. No code. `last4` only when four digits are shown.
- A new card starts at each anchor. A card with an anchor but without a complete amount, date and time goes to `unread`, unless it touches the picture's top or bottom edge (within one row height): then it is cut off and dropped silently.
- `certainty`: the lowest certainty among the amount's digits and sign is below `AMOUNT_CERTAINTY`. `readings`: the thousands groups aren't all three digits, the sign is missing, or the date isn't a real one.
- `known` is false when no anchor is found.
- `bankRefKey` hashes the code, upper case and without spaces, with SHA-256. Without a code: date, time, signed amount and folded words.

- [ ] **Step 1: Write the fixtures:** `pictureOf(cards: MadeUpCard[], opts?): PictureText` lays made-up cards out as boxes, wrapping at a given width. Reuse the five messages of the trial's `bank-light.json`.
- [ ] **Step 2: Write the tests:**

```ts
it('reads five cards: amounts, signs, dates, times, balances, codes');  // -38000, 5563900, -865333, -1398500, 685000
it('reads the same with accents lost and "S6 du" for "Số dư"');
it('reads a card message with a shop name, last four 9672, no code');
it('a card number that shows three digits gives last4 null');
it('drops cards cut off at the top and bottom edge');
it('a readable card without an amount is unread, not dropped');
it('0.89 on one amount digit gives the doubt certainty, 0.89 on a word does not');
it('"38,00" and an amount without a sign give the doubt readings');
it('another picture (a receipt) is not known');
it('two boxes for one row, given in the wrong order, read the same');
// words
it('masks account numbers: "CT tu 1234567890 NGUYEN VAN A" → "CT tu ··7890 NGUYEN VAN A"');
it('the reference key is the same for two sightings and different for two codes, and holds neither code nor amount');
```

- [ ] **Step 3: Run** `npx nx run @cc/core-capture:test`. Expected: FAIL. **Step 4: Implement.** **Step 5: Run** again, plus typecheck. Expected: PASS.
- [ ] **Step 6: Commit** `feat(import): read Vietcombank notification lists`

### Task 7: Joining pictures and checking balances

**Files:**
- Create: `libs/shared/capture/src/picture/join.ts`; export it
- Test: `libs/shared/capture/test/picture-join.test.ts`

**Produces:**

```ts
export interface BankGap { id: string; last4: string | null; from: string; to: string; amount: number; hint: boolean } // from/to: YYYY-MM-DDTHH:MM:SS
export interface JoinedLines { lines: BankLine[]; gaps: BankGap[]; noBalance: string[]; unreadCards: number; unknownPictures: number[] }
export function joinPictures(pictures: PictureLines[]): JoinedLines;   // lines newest first
export function correctAmount(joined: JoinedLines, pictures: PictureLines[], lineId: string, amount: number): JoinedLines;
```

**Rules:** §5.3 and §5.4, plus: joined sightings keep the reading with the highest amount certainty and all `seen` entries; sightings of one code with different amounts give `readings`. A gap's `amount` is the later balance minus the earlier one minus the later line's signed amount. "Next to each other" means neighbours of that account in one picture with no `unread` card between them. Cards (`kind: 'card'`) give only gaps with `hint: true` and never a doubt. `noBalance` lists the accounts without a balance. A corrected amount clears its own doubts and the check runs again.

- [ ] **Step 1: Write the tests:**

```ts
it('overlapping pictures, in any order, and the same picture twice give each line once');
it('two equal payments with different codes stay two; without codes they differ by balance');
it('a wrong amount between neighbours in one picture marks both lines and reports no gap');
it('a wrong balance between neighbours in one picture does the same');
it('lines never seen together report a gap with from, to and amount');     // 120000
it('an unread card between two neighbours makes it a gap, not a misread');
it('correcting the amount clears the doubt on both lines');
it('a card limit that does not add up is a hint only');
it('two accounts in one list are checked apart');
```

- [ ] **Step 2: Run** `npx nx run @cc/core-capture:test`. Expected: FAIL. **Step 3: Implement.** **Step 4: Run** again. Expected: PASS.
- [ ] **Step 5: Commit** `feat(import): join pictures and check balances`

### Task 8: Pairing

**Files:**
- Create: `libs/shared/capture/src/picture/pair.ts`, `libs/shared/capture/src/capture/memory.ts`; export both
- Modify: `libs/api/domain/src/capture/match.ts` (move `MemoryRow`, `merchantKey`, `guessFromMemory` with their private helpers to `memory.ts` and re-export them, so no caller or test changes)
- Test: `libs/shared/capture/test/picture-pair.test.ts`

**Produces:**

```ts
export interface BankCandidate extends DupCandidate {     // `at` in +07:00
  title: string | null; categoryId: string | null; walletName: string | null;
  group: { tripId: string; name: string; share: number } | null;
  editable: boolean;                                       // an ordinary expense or income
}
export interface BankContext {
  from: string; to: string;
  candidates: BankCandidate[];
  savedRefs: { refKey: string; kind: 'transaction' | 'item'; id: string }[];
  accounts: { source: string; last4: string; walletId: string }[];
  memory: (MemoryRow & { merchantKey: string })[];
  allowance: { userLeft: number; appLeft: number };
}
export type LineState = 'matched' | 'waiting' | 'different_date' | 'different_wallet' | 'unsure' | 'missing';
export interface PairedLine { line: BankLine; refKey: string; walletId: string | null; state: LineState; match: BankCandidate | null; options: BankCandidate[] }
export interface PairDecisions { wallets: Record<string, string>; notSame: string[]; keepMine: string[]; chosen: Record<string, string> } // `${refKey}|${kind}:${id}`; chosen: refKey → `${kind}:${id}`
export function walletForLine(line: BankLine, accounts: BankContext['accounts'], wallets: Record<string, string>): string | null;
export function pairLines(lines: { line: BankLine; refKey: string }[], context: BankContext, decisions: PairDecisions): PairedLine[];
```

**Rules:** the rank table in §6, one rank at a time, each candidate used once. Within a rank, take the groups of lines and candidates that can match each other:

| Group | Result |
|---|---|
| One line, one candidate | Paired |
| Rank 2, more than one: a line and a candidate that are each other's single nearest in time | Paired; look again at the rest |
| Still tied, L lines and C candidates | The first min(L, C) lines, oldest first, are unsure with all C as `options`; these candidates are used up. The other lines go to the next rank |

- `isLikelyDuplicate` is not used or changed. Compare amount, currency and direction exactly; a group expense counts with its full amount.
- A pair in `notSame` can't match again; one in `chosen` is matched before rank 1; a Different pair in `keepMine` is `matched`. A match of kind `item` is `waiting`.
- The wallet comes from `wallets[last4]`, then an account with source `picture:VCB`, then one whose source contains `VCB`. Two different answers: null.
- With a null wallet, ranks 2 to 4 need the candidate to be the only one with that amount, direction and time; otherwise unsure.

- [ ] **Step 1: Write the tests:**

```ts
it('two equal payments on one day with one record: one unsure or matched, one missing');
it('two coffees at 12:00 and 12:05 pair with records at 12:00 and 12:05');
it('two equal lines and two equal records without times are both unsure with two options');
it('a group expense matches on the full amount, not the share');
it('a group payment received matches a line of money in');
it('one day apart is different_date; another wallet or none is different_wallet');
it('a rank 2 match is not taken away by an earlier line with rank 3');
it('a saved reference wins over a nearer record');
it('a waiting inbox item gives waiting');
it('not the same: takes the next candidate, or is missing');
it('keep mine: matched, also when the pictures are read again');
it('is quick: 200 lines and 600 candidates in under 200 ms');
```

- [ ] **Step 2: Run** `npx nx run-many -t test --projects=@cc/core-capture,@cc/api-domain`. Expected: the new file FAILS. **Step 3: Implement.** **Step 4: Run** again, plus typecheck. Expected: PASS, no existing test changed.
- [ ] **Step 5: Commit** `feat(import): pair bank lines with records one to one`

### Task 9: Tables, switch and clean-up

**Files:**
- Create: `apps/api/migrations/<next>_bank_imports.sql`
- Modify: `libs/api/db/src/schema.ts`, `libs/api/db/src/env.ts` (`PICTURE_IMPORT_USERS?: string`), `libs/shared/core/src/api-types.ts` (`MeResponse.pictureImport?: 'check' | 'on'`; `CaptureMeta.bankWords?: string`, `CaptureMeta.toUpdate?: true`), `libs/api/auth/src/me.ts:473`, `apps/api/src/auth/purgeUsers.ts`, `apps/api/src/auth/mergeUsers.ts` (as for `personal_imports`, if it is handled there), `apps/api/src/capture/purge.ts`, `docs/setup.md`
- Test: `apps/api/test/schema-bank-imports.test.ts`, `picture-import-switch.test.ts`, `bank-words-purge.test.ts`. Existing schema or purge tests that list every table may get the new names, nothing else

**Tables** (user rows cascade on delete):

| Table | Columns |
|---|---|
| `personal_import_details` | `import_id` PK → `personal_imports` cascade; `user_id`; `kind` CHECK in `pictures, video, receipt, statement`; `bank`; `created_at` |
| `personal_import_group_payments` | PK (`import_id`, `payment_id`); `user_id`; `trip_id`; `person_name`; `amount`; `created_at` |
| `personal_entries_to_update` | PK (`user_id`, `transaction_id` → `personal_transactions` cascade); `created_at` |

**Decided:**
- `PICTURE_IMPORT_USERS` is a comma list of user ids; those get `check`. An entry `*` gives everyone else `on`. Unset: nobody. `pictureImport` is sent only when the spending book is on.
- The bank's words live in one place, `personal_planned_items.meta.bankWords`. The daily `purgeCapture` removes that key with one `json_remove` update, at most 200 items per run, when `created_on` is more than 90 days ago, `meta.source` is `picture:VCB`, and the transaction isn't on an open "Other, to update" entry. For a **waiting** transfer that is older, the item stays and only the words go. Count this statement in the budget of 45.
- "Open" means: in `personal_entries_to_update`, and its category is still the person's row with `system_key` `general` or `other-income` (look it up by `system_key`; the id isn't always the same). The same run deletes rows that aren't open any more.

- [ ] **Step 1: Write the tests:** columns and checks; the switch for unset, listed, `*`, listed with `*`, and spending book off; words gone after 91 days but kept at 89 days and for an open "Other" entry; nothing else in `meta` changes; deleting the account empties all three tables.
- [ ] **Step 2: Run** the three files with `cd apps/api && npx vitest run <files>`. Expected: FAIL. **Step 3: Implement.** **Step 4: Run** again with `test/schema-` and `test/capture-`, plus typecheck. Expected: PASS.
- [ ] **Step 5: Commit** `feat(import): tables, switch and clean-up for bank imports`

### Task 10: Server: records to compare, confirmed rows, to-update list

**Files:**
- Create: `apps/api/src/personal/bankImports.ts` (`bankImportRoutes()`); register it beside `importRoutes()` in `apps/api/src/personal/routes.ts`. `bankImportApi.ts` comes with the contract commit
- Modify: `apps/api/src/personal/inbox.ts` (`captureKindHandler.confirm` only: when `meta.toUpdate`, add the insert into `personal_entries_to_update` to `extra`), `importUndo.ts` (`toImportView`, list and detail: add `kind`), `libs/shared/capture/src/api-types.ts` (`ImportView.kind?: 'pictures' | 'video'`)
- Test: `apps/api/test/bank-import-context.test.ts`, `bank-import-rows.test.ts`, `bank-import-to-update.test.ts`

**Produces** (all under `/api/me/personal`, all with `requirePersonal`):

```ts
// GET  /imports/bank/context?from=YYYY-MM-01&to=YYYY-MM-DD  → BankContext   whole months, at most 3
// POST /imports/bank            { kind: 'pictures' | 'video'; requestId: string } → ImportView; the same requestId gives the same import
// POST /imports/bank/:id/rows   { rows: BankRowInput[] }                    1 to 50 → BankRowsResult
// GET  /to-update → { items: ToUpdateItem[] }        DELETE /to-update/:transactionId → 204
// DELETE /imports/bank/words → { cleared: number }
export interface BankRowInput {
  refKey: string; date: string; time: string; type: 'expense' | 'income' | 'transfer';
  amount: number; currency: string; last4: string | null;
  walletId: string | null; categoryId: string | null;
  words: string; shop: boolean;        // shop: a card payment at a shop
  toUpdate: boolean;
}
export interface BankRowsResult { rows: { refKey: string; itemId: string | null; transactionId: string | null; state: 'added' | 'waiting' | 'done' }[] }
export interface ToUpdateItem { transactionId: string; type: 'expense' | 'income'; amount: number; currency: string; date: string; time: string | null; walletId: string; bankWords: string | null }
```

**Decided:**
- Context: one query for transactions in the period ±2 days (both sides of transfers), one for waiting capture items, `loadGroupRows` with the range, then saved references, accounts, memory and allowance. `editable` is true only for an expense or income that isn't tied to a loan or deposit.
- An import is stored as provider `sheet`, `header_fingerprint` `bank:VCB`, `rows_hash` `bank:<requestId>`, status `done`, plus its details row.
- Rows: unknown fields give 422, so a future mistake can't send a balance or picture unnoticed. `refKey` must match `^bank:VCB:(\d{4}|-):[0-9a-f]{32}$`; `words` at most 200 characters and no run of 6 digits; wallet and category must belong to the person. When the reference exists: a waiting item gives `waiting`, a confirmed one whose transaction still exists gives `done`, and nothing is written. When it was dismissed, or its transaction was deleted since, the same item goes back to waiting with the new draft and moves to this import, because the unique index allows only one item per reference. `savedRefs` in the context leaves both of those out.
- Each new row becomes a waiting item through `insertImportItemsStmts`, with `meta` `{ source: 'picture:VCB', trusted: false, explicitFields: true, balance: null, accountLast4: last4, importId, bankWords: words, toUpdate }`. `draft.merchant` and `meta.merchantKey` are set **only when `shop`**; otherwise both are null, so people's names never reach the note, shop memory or the activity log's preview.
- Confirming uses the existing `POST /planned/:id/confirm` and `POST /inbox/confirm-batch` (at most 15 ids).

- [ ] **Step 1: Write the tests:**

```ts
it('context: 422 for part of a month or 4 months; refused like the other personal routes with the spending book off');
it('context: gives transactions, both transfer sides, waiting items, full group expense, group payments');
it('context and rows use at most 50 queries with 50 rows and 5 groups');
it('rows: refuses balance, code, picture or any unknown field, and words with an account number');
it('rows: the same reference twice adds one item; after confirming it says done');
it('rows: a dismissed item, and one whose transaction was deleted, can be added again and belong to the new import');
it('rows: refuses another person\'s wallet, category or import');
it('rows: 429 when the daily limit is reached, and nothing is written');
it('confirm: a transfer leaves the note empty and teaches no shop memory; a shop payment does both');
it('confirm: the wallet of the last four digits is remembered');
it('with both sharing answers yes: AI queue and samples stay empty and fetch is never called');
it('to-update: listed after confirming as general or other-income, gone after changing the category or tapping leave');
it('delete words: only the caller\'s, also for open Other entries');
it('undo removes the entries, restores wallet balances and clears the to-update list');
```

- [ ] **Step 2: Run** the files. Expected: FAIL. **Step 3: Implement.** **Step 4: Run** again with `test/personal-import-` and `test/capture-`, plus typecheck. Expected: PASS.
- [ ] **Step 5: Commit** `feat(import): save confirmed bank rows through the inbox`

### Task 11: Server: corrections, paid back, undo

**Files:**
- Modify: `apps/api/src/personal/bankImports.ts`, `importUndo.ts`, `libs/shared/capture/src/picture/bankImportApi.ts`, `libs/shared/capture/src/api-types.ts` (`ImportDetailView.groupPayments?: ImportGroupPayment[]`), `libs/web/capture/src/data/imports.ts` (undo), `components/import/UndoImportSheet.tsx`, `libs/web/capture/src/copy/{en,vi}.ts`
- Test: `apps/api/test/bank-import-correct.test.ts`, `bank-import-paid-back.test.ts`, `libs/web/capture/src/components/import/__tests__/UndoImportPayments.test.tsx`

**Produces:**

```ts
// POST /imports/bank/:id/correct  { transactionId; refKey; date?; time?; walletId? } → { transactionId }
// POST /imports/bank/:id/paid-back { refKey; personKey: PersonKey; tripId: string | null; amount; date } → { payments: ImportGroupPayment[] }
export interface ImportGroupPayment { tripId: string; paymentId: string; personName: string; amount: number; open: boolean } // open: still confirmed
```

**Decided:**
- **Correct:** expense or income with `editable` only, else 422. Follow the `replace` branch of `inbox.ts` (from line 3329): snapshot into `personal_import_replaced`, delete the old entry, write it again with only date, time or wallet changed, all in one `commitPersonalWrite`. Add an already confirmed planned item linked to the import, so today's undo puts the old entry back.
- **Paid back, one group** (`tripId` set): load the person with `loadPersonItems`; the caller must be the receiver, the group writable, and `getSnapshot` must still suggest exactly this pair with an amount of at least `amount`, else 409 `ALREADY_HANDLED`. Then `insertPayment` with status `confirmed` and `spentOn: date`.
- **Paid back, several groups** (`tripId` null): only when every open item with that person is owed **to** the caller and the total equals `amount`, else 409. Then `createSettlement` with `direction: 'toOwner'`, `recordedBy: 'owner'`, `spentOn: date`. Without that rule a part could run the other way, and undo couldn't take it back.
- A date after `requestToday` gives 422. The idempotency key is the SHA-256 hex of `importId:refKey`. Store every payment in `personal_import_group_payments`. No income entry is written.
- **Undo:** the sheet lists the open payments ("Minh, 240.000₫, Badminton Tuesday"). The web calls the existing `POST /trips/:id/payments/:pid/revise` with `{ action: 'not_arrived' }` for each, then today's undo. One that is refused is named, stays, and doesn't stop the rest.

- [ ] **Step 1: Write the tests:**

```ts
it('correct: moves the date or wallet; undo restores entry and balances exactly');
it('correct: refuses transfers, loan payments and other people\'s entries');
it('paid back: records a confirmed payment on the bank\'s date and no income');
it('paid back: a double tap records once; an already cleared debt gives 409');
it('paid back: refuses a non-member, an archived group, a future date and a person whose items run both ways');
it('paid back over two groups records two payments, both listed in the import');
it('not_arrived through the existing route brings the debt back exactly');
// web
it('undo revises each payment first, names the one that failed, and still finishes');
```

- [ ] **Step 2: Run** them. Expected: FAIL. **Step 3: Implement.** **Step 4: Run** again with `test/personal-import-undo.test.ts`, the payment and settle tests, plus typecheck. Expected: PASS; `git diff --stat` shows neither `payments/routes.ts` nor `me/settle.ts`.
- [ ] **Step 5: Commit** `feat(import): correct entries, record paid-back debts, undo both`

### Task 12: Choosing and reading

**Files:**
- Create in `libs/web/capture/src`: `screens/PictureImportScreen.tsx`, `lib/pictureImport.ts`, `data/bankImports.ts`, `components/pictures/ChooseStep.tsx`, `ReadingStep.tsx`, `PictureCrop.tsx`
- Modify: `screens/ImportHubScreen.tsx`, `libs/web/capture/package.json`, `libs/web/screens/src/App.tsx` (route `/import/pictures`), `libs/web/shared/src/test/fakePlatform.ts` (`fakeReading(texts: PictureText[])`), copies
- Test: `screens/__tests__/picture-import-reading.test.tsx`, `lib/__tests__/pictureImport.test.ts`

**Produces:**

```ts
export type PictureStep = 'choose' | 'reading' | 'result' | 'audit';
export interface PictureImport {
  step: PictureStep; support: ReaderSupport | null; progress: { done: number; total: number; found: number };
  paired: PairedLine[]; joined: JoinedLines | null; error: ReaderErrorReason | 'context' | null;
  choose(): Promise<void>; addPictures(): Promise<void>; cancel(): void;
  setAmount(lineId: string, amount: number): void; decide(change: Partial<PairDecisions>): void;
  crop(line: BankLine): Promise<string | null>;       // object URL of the amount, revoked on close
}
export function usePictureImport(kind: 'pictures' | 'video'): PictureImport;
export function periodOf(lines: BankLine[]): { from: string; to: string }[];     // whole months, parts of at most 3
// data/bankImports.ts: useBankContext, useCreateBankImport, useSendBankRows, useCorrectEntry, usePaidBack, useToUpdate, useLeaveAsOther, useDeleteBankWords
```

**Decided:**
- The hub row `import-hub-pictures` comes first and shows only when `me.pictureImport` is set. In the Mini App it opens a line instead of the chooser.
- Pictures (`image/*`) stay in memory as `Blob`s until the page closes. Nothing goes to `localStorage`, IndexedDB or the query cache. Only `decisions.notSame` and `keepMine` (hashes, newest 500) and "checked up to" go to `platform.storage`, key `cc.bankAudit.v1`.
- Before reading, set `sessionStorage['cc.reading'] = '1'`; remove it at the end, on cancel and on error. If it is there on opening, show `crashed`.
- The first use shows the size from `support.downloadBytes`; later uses start at once. More than `maxPictures`: take the first ones and say so. A picture that isn't known is named by its number and skipped.
- The context is loaded with `gcTime: 0`. If it fails, keep what was read and offer Retry.

| Key `pictures.…` | Tiếng Việt | English |
|---|---|---|
| `row` / `rowBody` | Ảnh chụp màn hình / Danh sách biến động Vietcombank | Screenshots / Vietcombank notification list |
| `download` | Lần đầu cần tải bộ đọc ảnh, khoảng {size} MB. Chỉ tải một lần. | The first time, the picture reader is downloaded, about {size} MB. Only once. |
| `start` | Tải và đọc | Download and read |
| `private` | Đọc ngay trên máy này. Ảnh không được tải lên. | Read on this device. Your pictures are not uploaded. |
| `found` | Đã thấy {count} giao dịch | {count} transactions found so far |
| `unsupported` | Máy này chưa đọc ảnh đủ tốt. Hãy thử trên máy khác, hoặc nhập từ bảng tính. | This device can't read pictures well enough. Try on another device, or import a spreadsheet. |
| `crashed` | Lần trước trang bị đóng khi đang đọc ảnh. Chưa có gì được lưu. Hãy thử ít ảnh hơn. | Last time the page closed while reading. Nothing was saved. Try fewer pictures. |
| `mini` | Hãy mở CoinCrew trong trình duyệt để dùng mục này. | Open CoinCrew in your browser to use this. |
| `unknown` | Không đọc được ảnh {n}. | Couldn't read picture {n}. |
| `downloadFailed` | Chưa tải được bộ đọc ảnh. Hãy kiểm tra mạng rồi thử lại. | The reader couldn't be downloaded. Check your connection and try again. |
| `licences` | Giấy phép của bộ đọc ảnh | Picture reader licences |

- [ ] **Step 1: Write the tests** with `fakeReading`:

```ts
it('hidden without the switch, shown with check or on');
it('asks before the first download, with 13 MB in light and 24 MB in full');
it('shows progress and found lines; cancel stops the reader and returns to choosing');
it('an unsupported device and the Mini App see their line and no chooser');
it('after a reload in the middle of reading it says so, once');
it('one unreadable picture is named and the others are used');
it('adding pictures reads only the new ones');
it('sends exactly one kind of request while reading: GET context with from and to');
it('leaving the page closes the reader and revokes the crops');
it('periodOf: 31 Dec and 2 Jan give two months; five months give two parts');
```

- [ ] **Step 2: Run** `npx nx run @cc/web-capture:test`. Expected: FAIL. **Step 3: Implement.** **Step 4: Run** again with `@cc/web-screens:test`, plus typecheck. Expected: PASS.
- [ ] **Step 5: Commit** `feat(import): choose pictures and read them on the device`

### Task 13: What is missing, and the line sheet

**Files:**
- Create in `libs/web/capture/src`: `components/pictures/ResultStep.tsx`, `LineSheet.tsx`, `lib/lineClue.ts`, `lib/saveLines.ts`
- Modify: `screens/PictureImportScreen.tsx`, `components/inbox/InboxRow.tsx:196-210` (title falls back to `meta.bankWords`), copies
- Test: `components/pictures/__tests__/result-step.test.tsx`, `line-sheet.test.tsx`, `lib/__tests__/lineClue.test.ts`, `saveLines.test.ts`

**Produces:**

```ts
export type LineClue = { kind: 'owes'; person: string; personKey: PersonKey; tripId: string | null; group: string | null }
  | { kind: 'maybe'; people: { name: string; personKey: PersonKey; tripId: string | null; group: string | null; exact: boolean }[] }
  | { kind: 'usual'; categoryId: string; count: number } | { kind: 'nearby'; entries: { title: string; time: string }[] }
  | { kind: 'nobody' } | null;
export function lineClue(line: PairedLine, context: BankContext, people: PersonSummary[]): LineClue;
export function rowFor(line: PairedLine, answer: { walletId: string | null; categoryId: string | null; toUpdate: boolean }): BankRowInput;
export function useSaveLines(): { saveOne(…): Promise<string>; saveFine(lines: PairedLine[]): Promise<void>; sendToInbox(lines: PairedLine[]): Promise<void> };
```

**Decided:**
- Layout and headings as in §7 and mockup step 3; `lineClue` follows the order in §7 without item 3 (it needs kept lines). People come from `GET /api/me/people/summary`; only VND, only items owed to the caller. "Exactly one" means one person **and** one group with this amount; the same person's total over several groups counts as `maybe`. "Close" is within 1,000₫. A `maybe` person whose name, folded, is in the words moves up.
- `LineSheet` is a `Sheet`: `Amount`, words, time, wallet; `PictureCrop` and `AmountField` when there are doubts, and Confirm stays off until the amount is confirmed; the clue; `WalletPickerSheet` when the wallet is unknown (asked once per last four digits); `RecentCategoryStrip` and `CategoryPicker`; **Confirm**, **Edit more** (entry form in the existing planned-item way, also for transfers), **I don't remember, save as Other**. After saving, the next missing line opens.
- **Saving:** create the import on the first save (one `requestId` per visit), send the row, then `POST /planned/:id/confirm` with the full `entry`. If confirming fails, trying again sends the same `refKey`, gets the waiting item back and confirms that one. Other: the category with system key `general` or `other-income`, `toUpdate: true`.
- **Paid back:** `usePaidBack`, then `PUT /group-links/:paymentId` with the wallet. If only the second fails, say so and offer Retry for it.
- "Save the ones that look fine" takes lines with wallet, a `usual` category and no doubt, and `state` missing: rows, then `confirm-batch` in parts of 15.
- Another currency than VND: only "Send to my inbox".
- Leaving with missing lines asks: "5 giao dịch chưa lưu. Đưa vào hộp thư để xem sau?" / "5 not saved. Send them to your inbox for later?" with **Đưa vào hộp thư / Send to my inbox**, **Bỏ / Discard**, **Ở lại / Stay**. Nothing is sent without that tap.
- "All agree" appears only when nothing is missing, different, unsure, waiting, unread, unknown or in a gap.

- [ ] **Step 1: Write the tests:**

```ts
it.each(['missing', 'different_date', 'different_wallet', 'unsure', 'waiting', 'unread card', 'unknown picture', 'gap'])('no "All agree" with one %s');
it('shows 5 missing, 38 read, 33 already there, and 2 look different apart from them');
it('a gap shows from, to and amount, and offers to add a picture');
it('a doubtful amount shows its crop and cannot be saved before it is confirmed');
it('saves one row, confirms it, and opens the next line');
it('connection lost before confirming: retry confirms the same item, one entry');
it('save as Other sends toUpdate and the right category for in and out');
it('asks for an unknown wallet once for two lines of one card');
it('Yes, Minh paid me back: one payment, a wallet link and no income');
it('several people with this amount: none is chosen');
it('the fine ones: only sure lines, in parts of 15');
it('leaving asks; discard sends nothing, send puts the rest in the inbox');
it('an inbox row of a transfer shows the bank\'s words as its title');
```

- [ ] **Step 2: Run** `npx nx run @cc/web-capture:test`. Expected: FAIL. **Step 3: Implement.** **Step 4: Run** again with `@cc/web-screens:test`, plus typecheck. Expected: PASS.
- [ ] **Step 5: Commit** `feat(import): show what is missing and save it`

### Task 14: The audit

**Files:**
- Create in `libs/web/capture/src`: `components/pictures/AuditStep.tsx`, `PairSheet.tsx`, `lib/bankAudit.ts`, `lib/amountCheck.ts`
- Modify: `screens/PictureImportScreen.tsx`, `components/pictures/ChooseStep.tsx` ("Checked up to"), copies
- Test: `components/pictures/__tests__/audit-step.test.tsx`, `lib/__tests__/bankAudit.test.ts`, `amountCheck.test.ts`

**Produces:**

```ts
export interface AuditReason { kind: 'gap' | 'missing' | 'wallet' | 'unexplained'; amount: number }
export interface AuditSummary { last4: string; bank: number; coinCrew: number; difference: number; reasons: AuditReason[]; at: string }
export function auditSummary(paired: PairedLine[], joined: JoinedLines, balanceNow: number, laterEntries: number): AuditSummary | null; // null without a balance
export function checkedUpTo(paired: PairedLine[], joined: JoinedLines, accepted: string[]): string | null;
// amountCheck.ts, key 'cc.pictureCheck.v1' in platform.storage, counts only
export interface AmountCheck { compared: number; wrongUnmarked: number }
export function addCompared(c: AmountCheck, n: number): AmountCheck;
export function addWrong(c: AmountCheck, marked: boolean): AmountCheck;   // unmarked: compared back to 0
```

**Decided:**
- Layout, filters and actions as in §9 and mockup step 4: `ui/toggle-group` for filters, `GroupedList` rows, `PairSheet` as a `Sheet`; from 1024px list left, pair right. `coinCrew` is the wallet's balance now minus entries after the last bank line; both numbers stay on the device.
- "Use the bank's date/wallet" shows only when `editable`; it calls `useCorrectEntry` and loads the context again. Otherwise the button is "Edit" and opens the entry. In a group: "Open in …" only.
- The line under the page says the audit is there only while it is open: "Phần đối chiếu này không được lưu lại. Đóng trang là hết." / "This audit isn't saved. It is gone when you close the page."
- "Checked up to" is kept per wallet on this device; the choose step says "You only need to go back to 31 Dec, 19:40".
- **Check mode** (`me.pictureImport === 'check'`): every amount in the list and audit shows its crop. "Wrong amount" opens an `AmountField`; saving it calls `setAmount` and `addWrong`. The button "I compared these {n} amounts" counts them once per import. The page shows "212 of 300 compared". Pictures and recordings have separate counts, and each device its own, so the iPhone is counted apart.

- [ ] **Step 1: Write the tests:**

```ts
it('the difference is explained by a gap of 120000 and a wallet difference of 55000');
it('no balance: no top box and a line that says so');
it('filters show counts; Unsure only when there are any');
it('not the same: the line becomes missing and that pair does not come back after reading again');
it('keep mine: counted as fine, also in the next import');
it('use the bank\'s wallet: one correction, new balances, no Different mark');
it('a group row offers only to open the group');
it('checked up to moves only when every leftover was accepted, and never past a gap that was not');
it('check mode shows a crop for matched lines too; one unmarked mistake sets the count to 0');
it('with "on" there are no extra crops and no counter');
```

- [ ] **Step 2: Run**, expected FAIL. **Step 3: Implement.** **Step 4: Run** `npx nx run-many -t test --projects=@cc/web-capture,@cc/web-screens --parallel=2`, plus typecheck. Expected: PASS.
- [ ] **Step 5: Commit** `feat(import): audit every bank line beside its record`

### Task 15: "Other, to update", deleting the words, privacy text

**Files:**
- Create in `libs/web/capture/src`: `components/ToUpdateRow.tsx` (exported), `screens/ToUpdateScreen.tsx` (route `/import/to-update`)
- Modify: `screens/ImportHubScreen.tsx`, `libs/web/capture/package.json`, `libs/web/screens/src/App.tsx`, `libs/web/screens/src/screens/SpendingBook.tsx:334` (after `BookInboxRow`), `libs/web/screens/src/screens/Privacy.tsx`, `libs/web/i18n/src/{en,vi}.ts` (new key only), copies
- Test: `screens/__tests__/to-update.test.tsx`, `libs/web/screens/src/screens/__tests__/to-update-row.test.tsx`

**Decided:** `ToUpdateRow` shows "Chung, cần cập nhật · 3" / "Other, to update · 3" and nothing at 0, on error or while loading. A row in the list opens the entry's edit page; "Để nguyên" / "Leave it as Other" takes it off. The import page gets "Xóa lời ngân hàng đã lưu" / "Delete the saved bank words", behind a `Modal` that says the transactions stay. New key `privacy.sections.pictures.body`, a paragraph under the data section:

> Ảnh và video bạn chọn để nhập giao dịch được đọc ngay trên máy của bạn và không được tải lên. Chỉ những giao dịch bạn xác nhận mới được lưu, kèm lời ngân hàng của chúng trong tối đa 90 ngày, hoặc đến khi bạn cập nhật khoản còn để Chung.
>
> Pictures and videos you choose for importing are read on your device and are not uploaded. Only the transactions you confirm are saved, with the bank's words for up to 90 days, or until you update an entry still saved as Other.

- [ ] **Step 1: Write the tests** for these rules, in both languages for the privacy text. **Step 2: Run**, expected FAIL. **Step 3: Implement.** **Step 4: Run** `npx nx run-many -t test --projects=@cc/web-capture,@cc/web-screens,@cc/web-i18n --parallel=2`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(import): a short list of entries to update`

### Task 16: The proof that nothing leaves, and the phone check

**Files:**
- Create: **`e2e/picture-import-privacy.spec.ts`** (the test that proves the rule), `e2e/picture-import.spec.ts`, `e2e/fixtures/pictures/` (made-up pictures and their JSON, made with the trial's `make-pictures.mjs` layout), `docs/superpowers/test-notes/picture-import.md`
- Modify: `apps/api/package.json` (`e2e:server` gets `--var PICTURE_IMPORT_USERS:*`), `scripts/select-e2e.mjs`, `scripts/seed-local.mjs` (records that match some made-up lines)

**`picture-import-privacy.spec.ts`** uses the **real** reader, a made-up picture and `serviceWorkers: 'block'`. It records URL, headers and body of every request of the page and its workers (`context.on('request')`), and every `console` message:

```ts
it('while reading, comparing and auditing: only GET requests, only to our own address, and no URL carries more than from=…&to=…');
it('no request or console line ever holds a canary: file name, account 1234567890, each code, each balance, each amount, each name');
it('after confirming one line: its amount, day and masked words are sent; no other line\'s canary, no balance, no code, no account number');
it('"Send to my inbox" sends exactly the lines still missing; "Discard" sends nothing');
it('no body is larger than 64 KB and none starts like a PNG, JPEG, WebP or MP4, also as base64');
it('localStorage, sessionStorage and IndexedDB hold no canary of an unconfirmed line after the import is closed');
it('the installed service worker lists no reader file');
```

Together with `bank-import-rows.test.ts` (Task 10: unknown fields refused, AI queue and samples empty, no `fetch`) this covers both ends.

- [ ] **Step 1: Write both specs.** `picture-import.spec.ts`: read two overlapping pictures, 5 missing of 12, save one, one as Other, one paid back, open the audit, undo, and find balances and debt as before; at 375px and 1280px.
- [ ] **Step 2: Prove the privacy test can fail:** add `balance` to a row on purpose, see it FAIL, take it out again.
- [ ] **Step 3: Run** `npm run e2e -- e2e/picture-import-privacy.spec.ts e2e/picture-import.spec.ts e2e/spreadsheet-import.spec.ts e2e/inbox.spec.ts`, then `npm test`, `npx nx run-many -t typecheck --skip-nx-cache`, `npm run lint`. Expected: PASS.
- [ ] **Step 4: Phone check in the real app**, made-up pictures, on the test address:

| Phone | Pass | Otherwise |
|---|---|---|
| Samsung S26 Ultra, Chrome (Full) | 10 pictures in a row, no crash, at most 4 s each | Fix before merging |
| iPhone, Safari (Light) | 10 in a row twice (or the limit from Task 3), no reload, at most 10 s each; the second visit downloads nothing | Lower `maxPictures` to 5 and test again. Still failing: reason `device` for iPhone and iPad, say so to the owner, and merge for Android |

- [ ] **Step 5: Critique, then audit** the new screens with the `impeccable` skill and fix the findings.
- [ ] **Step 6: Commit** `test(import): prove that pictures stay on the device`

**PR 2 done when:** both checks pass, another model has reviewed the whole branch, and the owner approved. In production `PICTURE_IMPORT_USERS` holds only the owner's id. Opening it to others (`*`) waits for 300 compared amounts without an unmarked mistake (§12), and one comparison of the list with a real statement (§5.4).

---

# PR 3: screen recordings

### Task 17: Frame trial (throwaway, never merged)

**Files:** branch `test/recording-frames`, folder `experiments/recording-frames`, built on the trial's page. Result: `REPORT.md` there.

**Question:** can still frames from a phone's own recording of a scrolling list be read as safely as screenshots, fast enough?

**How frames are chosen** (first settings; the trial may change the numbers, not the method):
1. Play nothing; step a hidden `<video>` through the file, 4 samples per second.
2. Shrink each sample to 90 px wide and compare row brightness with the last kept frame to find how far the list moved.
3. Less than 3% of the height moved: skip. Among samples that moved 35% to 60%, keep the sharpest (largest brightness change between neighbouring rows).
4. Moved more than 60% with none kept in between, or no overlap found: mark a break. The joining then reports a gap; nothing is guessed.
5. Kept frames become JPEG `Blob`s (quality 0.92) and are read one by one.

- [ ] **Step 1:** Make a page with 80 made-up Vietcombank cards from a fixed seed, with running balances and the true values as JSON, and a trial page that takes a recording and prints: frames sampled and kept, breaks, lines found, wrong amounts (marked and unmarked), seconds, peak memory. No text or file name in the copied result.
- [ ] **Step 2:** Test on the PC with a recording made by Playwright.
- [ ] **Step 3:** The owner records the made-up page on both phones: one slow and one normal scroll, about 60 seconds, and one fast flick. Then chooses each file on the trial page.
- [ ] **Step 4: Decide, for each phone apart:**

| | Pass: all of these |
|---|---|
| Right | Slow and normal: all 80 lines found, **no wrong amount without a doubt mark** |
| Honest | Fast flick: every line that was lost lies inside a reported break |
| Quick | Samsung at most 2 minutes, iPhone at most 6 minutes for 60 seconds of recording |
| Stable | No crash or reload, twice in a row |

| Result | Then |
|---|---|
| Both pass | Tasks 18 and 19 |
| Only Samsung passes | Tasks 18 and 19 for Full mode; in Light mode the page offers screenshots only and says so |
| Neither passes after **one** round of changed settings | **Stop.** Screenshots stay the only way. Skip 18 and 19, tell the owner why with the numbers, and go to the feedback stop |

- [ ] **Step 5:** Write `REPORT.md` with the final settings and copy the settings and the decision into the PR 3 text. The time limits are the writer's; the owner may change them.

### Task 18: Frames in the app

**Files:**
- Create: `libs/web/capture/src/lib/recordingFrames.ts`, `frameChoice.ts`
- Modify: `lib/pictureImport.ts`, `components/pictures/ChooseStep.tsx`, `ReadingStep.tsx`, `screens/ImportHubScreen.tsx`, `libs/shared/capture/src/picture/join.ts`, copies
- Test: `lib/__tests__/frameChoice.test.ts`, `recordingFrames.test.ts`, `screens/__tests__/recording-import.test.tsx`; new cases in `picture-join.test.ts`

**Produces:**

```ts
export interface FrameSample { at: number; rows: Float32Array; sharpness: number }
export const FRAME_SETTINGS: { perSecond: number; skipBelow: number; keepFrom: number; keepTo: number };   // from REPORT.md
export function chooseFrames(samples: FrameSample[]): { keep: number[]; breaks: number[] };                 // breaks: index into keep
export function readFrames(recording: File, onProgress: (share: number) => void, signal: AbortSignal): Promise<{ frames: Blob[]; breaks: number[] }>;
export function joinPictures(pictures: PictureLines[], breaks?: number[]): JoinedLines;
```

**Decided:** accept `image/*,video/*`; pictures and one recording can't be mixed; a recording over 3 minutes is refused with "Record at most 3 minutes at a time" / "Mỗi lần quay tối đa 3 phút". A file the browser can't play gives "Couldn't open this recording. Screenshots work too." / "Không mở được video này. Bạn có thể dùng ảnh chụp màn hình." Frames then go through the same path as pictures; for each line the reading from the sharpest frame wins. A break whose balances still add up is no gap; without balances it is one. The hub row becomes "Ảnh hoặc video" / "Pictures or video", and `private` says "Ảnh và video không được tải lên." / "Your pictures and videos are not uploaded." The import's kind is `video`. Free each frame's canvas and the video's object URL at once.

- [ ] **Step 1: Write the tests:**

```ts
it('a still list keeps one frame; a steady scroll keeps frames 35% to 60% apart; the sharpest wins');
it('a jump gives a break');
it('scrolling back up gives no line twice');
it('a break with matching balances is no gap; without balances it is one');
it('cancel stops, frees the video and sends nothing');
it('refuses 3 minutes and 1 second, a mix with pictures, and a file that cannot be opened');
it('light mode offers no recording when the trial failed there');     // only in that case
```

- [ ] **Step 2: Run**, expected FAIL. **Step 3: Implement.** **Step 4: Run** `npx nx run-many -t test --projects=@cc/web-capture,@cc/core-capture --parallel=2`, plus typecheck. Expected: PASS.
- [ ] **Step 5: Commit** `feat(import): read screen recordings on the device`

### Task 19: Recording checks and hand-over

**Files:** modify `e2e/picture-import-privacy.spec.ts`, `docs/superpowers/test-notes/picture-import.md`; create `e2e/fixtures/pictures/scroll.webm` (made-up, under 2 MB)

- [ ] **Step 1:** Run every case of `picture-import-privacy.spec.ts` with the recording too, with canaries from its frames. Run it with `picture-import.spec.ts`. Expected: PASS.
- [ ] **Step 2: Phone check** in the real app: the table of Task 17 again, both phones, plus on the iPhone one recording right after ten pictures. A failure on one phone means the matching row of the decision table.
- [ ] **Step 3:** `npm test`, typecheck, lint, `impeccable` critique and audit of the changed screens.
- [ ] **Step 4: Commit** `test(import): recordings stay on the device`

**Then stop.** Collect the owner's feedback after real use, and only then plan step 3 of the design (receipts, other banks). Bring to that talk: the compared-amounts counts per phone, how often a gap or an unsure line was shown, and whether the audit should be kept.

## Spec coverage

| Design | Task |
|---|---|
| §4 import page | 1, 2, 12, 15 |
| §5 pictures | 3 to 7, 12 |
| §6 matching | 8, 10 |
| §7 missing list, Other | 13, 15 |
| §8 money in from a friend | 11, 13 |
| §9 audit, checked up to | 11, 14 |
| §10 what is kept | 9, 10, 15 |
| §11 recordings | 17 to 19. Receipts and statements: later |
| §12 undo, cost, check mode, tests | 10, 11, 14, 16 |
