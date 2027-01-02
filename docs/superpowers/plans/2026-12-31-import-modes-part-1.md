# Import Modes, Part 1: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: follow the `gemini-execution` skill (the owner's standing rule). The coordinator reviews every diff and runs the tests. Steps use checkbox (`- [ ]`) syntax.

**Goal:** One import page, then Vietcombank screenshots and screen recordings read on the phone, showing only what CoinCrew is missing. Stop there for the owner's feedback.

**Architecture:** A reader behind one interface (`PictureReader`) turns a picture into text boxes on the device. Pure code in `@cc/core-capture` turns boxes into bank lines, joins pictures and checks balances, also on the device. The lines, without balances, go to our own server, which pairs them with CoinCrew's records and keeps the check for up to 90 days, so it can be picked up on another device. Saved lines become ordinary inbox items, so confirming, shop memory and undo are the code we already have.

**Tech Stack:** TypeScript, Hono, Drizzle on Cloudflare D1, React, TanStack Query, shadcn wrappers, Vitest, Playwright, onnxruntime-web 1.31.1.

**Spec:** `docs/superpowers/specs/2026-12-31-import-modes-design.md` (§ numbers below point there). Reader trial: branch `test/offline-picture-reader`, commit `03094a64`, `experiments/offline-reader`.

## Where this plan differs from the design

The owner settled it: the check is kept on the CoinCrew server for up to 90 days, as in §10. The device reads and checks balances; the server compares and keeps the lines. Small differences that remain:

| Design | Here |
|---|---|
| "Nothing is written yet" while comparing (§6) | The lines are kept from the first comparison on, otherwise the check couldn't be picked up. Still no transaction and no balance changes before a confirm |
| Crops of doubtful amounts (§5.2) | Only on the device that holds the pictures, until the page is closed. Elsewhere the person compares with the bank app and types or confirms the amount |

## Global Constraints

- **Never leaves the device:** pictures, frames, recordings, file names, passwords, balances (also remaining card limits), full account numbers. Not in requests, URLs, logs, error reports or feedback.
- **Goes to our own server, and nowhere else:** the read lines (date, time, amount, direction, last 4 digits, code, the bank's words), what they matched, the person's decisions, gaps, counts and the difference (§10). They are kept as the table in Task 9 says. The bank's balance itself is never sent; the difference is, as §10 says. No other company gets any of it.
- In the bank's words, every run of 6 or more digits is cut to `··` + its last 4. In a code, the account numbers of that card are cut the same way.
- **Data-sharing branch** (`docs/data-sharing-choice`, being built in `feat/data-sharing-choice`): no `fetch(` in `apps/api/src` or `libs/api`; no new `SharingPurpose` or receiver; picture rows are never put in `personal_capture_ai_queue` or `capture_samples`. Don't edit its texts (`privacy.summary.lead`, `privacy.sections.sharing.body`, `privacy.sections.processors.body`, `feedback.contactMe`). It owns migration `0062`; this work uses `0063`.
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
PR 2  feat/import-pictures    types, then 3 (phones) · 4 → 5 · 6 → 7 · 8 · 9, then 10 → 11 → 12 → 13 → 14 → 15 → 16
PR 3  feat/import-recordings  17 (trial, pass or stop) → 18 → 19
                              STOP: collect the owner's feedback before planning step 3
```

PR 2 starts with one **contract commit** by the coordinator: the type declarations from the Interfaces blocks of Tasks 4 (`types.ts`), 6 (`lines.ts`), 7 (`BankGap`) and 10 (`bankImportApi.ts`), all in `libs/shared/capture/src/picture/` with an `index.ts` that `src/index.ts` exports. After it these lanes run side by side: **3**, **4→5**, **6→7**, **8**, **9**. The only file two lanes share is `picture/index.ts` (one export line each; the coordinator merges it). Then **10 → 11** (needs 8 and 9), and 12 to 16 one after another. At most two Codex workers at once.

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
| 9 Tables, switch, removing what was kept | M | Codex Astra, medium (migration, existing tests) |
| 10 Server: keep, compare, decide, save | L | Codex Astra, high |
| 11 Server: corrections, paid back, undo | M | Codex Astra, high |
| 12 Choosing, reading, picking up later | M | Gemini Neon, high |
| 13 Result and the line sheet | M | Gemini Neon, high |
| 14 Audit | M | Gemini Neon, high |
| 15 "Other, to update", deleting, privacy text | S | Gemini Helium, high |
| 16 Privacy proof, phone check | M | Codex Astra, medium, then the owner |
| 17 Frame trial | M | Gemini Neon, high, then the owner |
| 18 Frames in the app | S | Gemini Neon, high |
| 19 Recording checks and hand-over | S | Codex Astra, medium, then the owner |

## Review Focus

1. The phone kills the page while reading: on return the page says so and offers fewer pictures; nothing was sent. (Task 12)
2. A missing reader file: Cloudflare answers with the app's HTML and status 200. It must count as a failed download, not as a model. (Task 4)
3. Two pictures chosen in the wrong order, or the same picture twice: same result, nothing doubled. (Task 7)
4. The connection drops after a line was sent to be saved but before it was confirmed: it waits in the inbox, and trying again doesn't add it twice. (Tasks 10, 13)
5. A misread digit in the *balance* must not become a false "something is missing" when both cards are neighbours in one picture. (Task 7)
6. A check is open on two devices, or an entry was added by hand since: each opening compares again, and a line saved on one device isn't saved twice from the other. (Task 10)
7. The page is closed or killed with lines still missing, so no goodbye reaches the server: the hourly job moves them to the inbox. Reopening the check shows them as waiting and they can still be finished there, once. (Tasks 10, 13)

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

**Result, 31 December 2026:** passed. The iPhone (Safari 27.2, Light mode) read ten mixed pictures in one go in 47 s, 2.4 to 8.0 s each, without a reload; memory stayed at 48 MB. So `maxPictures` is 10 in Light mode. A second round was asked for but is not shown in the timings. Two 4032x3024 photos were read upside down with one or two lines at about 50% certainty: such a picture must end in "could not be read", not in guessed lines.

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

If Full fails or stalls for 30 seconds while reading a picture, terminate it and read that picture again once from the original in Light. Stay in Light for the remaining pictures. Never return partial results. Stopping cancels the read without retrying.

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
  - `files.ts` keeps files in Cache Storage, cache name `coincrew-reader-v1`, and falls back to the network. It checks transfer lengths against the bundled manifest and SHA-256 against the reader's committed pins on download and cache hits. Check the original WebAssembly after bounded decompression. Discard bad data, fetch once more, then report a download error. ORT imports the checked JavaScript from a worker-owned blob URL. All URLs start with `/reader/v1/`.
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
| Models | Committed once (18.7 MB), so a deploy never depends on the model site. `reader-files.mjs` checks the three trial hashes and pins the dictionary, engine modules and raw WebAssembly in the same `pins.json` as the reader |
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
export type LineDoubt = AmountDoubt | 'direction' | 'moment' | 'account' | 'overlap' | 'incomplete' | 'balanceConflict';
export interface Sighting { picture: number; card: Rect; amount: Rect }
export interface BankLine {
  id: string;                          // `${picture}:${index}`, unique in one import
  bank: 'VCB'; kind: 'account' | 'card';
  last4: string | null;
  date: string; time: string;          // YYYY-MM-DD, HH:MM:SS
  direction: 'in' | 'out' | null;
  amount: number; currency: string;    // whole smallest units
  balanceAfter: number | null;         // stays on the device
  code: string | null;                 // account numbers of this card masked
  words: string;                       // cleaned before shortening
  certainty: number; cut: boolean;     // device only
  doubts: LineDoubt[];
  seen: Sighting[];
}
export interface PictureLines { picture: number; identity?: string; known: boolean; lines: BankLine[]; unread: Rect[] }  // top to bottom
export const AMOUNT_CERTAINTY = 0.9;
export function parseVcbList(text: PictureText, picture: number, identity?: string): PictureLines;
export function wordsForSaving(line: BankLine): string;                 // digits masked, at most 200 characters
export function bankRefKey(line: BankLine): Promise<string>;            // `bank:VCB:<last4 or ->:<32 hex>`
```

**Rules, decided** (the coordinator compared the made-up pictures with the owner's: the real list has the same form, one text block per transaction):
- Group boxes into rows by height overlap (at least half of the lower box), then read top to bottom, left to right, joined with a space. Match on text with accents folded **one character at a time**, so positions and certainties still line up.
- Two forms (examples in `libs/api/domain/src/capture/__fixtures__/samples.ts`):
  - Account: `… TK VCB <digits> <+|-><amount> VND luc <dd-mm-yyyy> <hh:mm:ss>. … du <balance> VND. Ref <code and words>`. Anchor on `TK VCB`, because "Số dư" is often misread. The code is the text after `Ref` up to the first `.CT ` or `.CTtu`, or the first dot-separated part when there is none; the words are the rest. The account number after `TK VCB`, `tu` or `toi` is masked to `··` + 4 digits wherever it appears in the code.
  - Card: `The VCB <type> <6 digits>...<last digits> su dung tai <words> so tien <amount> VND luc <date> <time>`, optionally followed by a balance. No code. `last4` only when four digits are shown.
- Headers and possible anchors bound cards, even when parsing fails. A large row gap is supporting evidence. Flag an incomplete tail. A missing amount or moment is unread except on a clipped edge. Impossible dates and malformed time boundaries are unread even there. So is an amount beside its account number without a readable anchor.
- Read the whole labelled balance or limit, including sign and zero. An incomplete digit group gives no balance.
- Doubt the field with low confidence (amount, direction, date/time or account). Bad grouping doubts the amount. An absent account sign gives null direction and a direction doubt. Keep the minimum certainty locally.
- `cleanBankText` masks known accounts in codes and all runs of six or more digits in words, including groups separated by spaces, dots, commas, slashes or dashes, or with a digit read as a letter. In codes also mask such runs after the reference itself. Stop at financial tails, including SD, Số dư and broken anchors. Clean on read and again before shortening for requests.
- `known` is false when no anchor is found.
- `bankRefKey` hashes account, full masked uppercase code without spaces, date and signed amount. Without a code use account, kind, date and time, signed amount and folded words without spaces. Never include a balance. `linesForServer` assigns repeated keys in list order (plain, `#2`, `#3`, …) before batching and flags all colliding lines.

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
it('distinguishes malformed amounts, missing signs and impossible dates');
it('another picture (a receipt) is not known');
it('two boxes for one row, given in the wrong order, read the same');
// words
it('masks account numbers: "CT tu 1234567890 NGUYEN VAN A" → "CT tu ··7890 NGUYEN VAN A"');
it('the reference key is the same for two sightings and different for two codes, and holds neither code nor amount');
it('a code that contains the card\'s own account number is masked');
```

- [ ] **Step 3: Run** `npx nx run @cc/core-capture:test`. Expected: FAIL. **Step 4: Implement.** **Step 5: Run** again, plus typecheck. Expected: PASS.
- [ ] **Step 6: Commit** `feat(import): read Vietcombank notification lists`

### Task 7: Joining pictures and checking balances

**Files:**
- Create: `libs/shared/capture/src/picture/join.ts`; export it
- Test: `libs/shared/capture/test/picture-join.test.ts`

**Produces** (`BankGap` comes with the contract commit):

```ts
export interface BankGap { id: string; last4: string | null; from: string; to: string; amount: number; hint: boolean } // from/to: YYYY-MM-DDTHH:MM:SS
export interface JoinedLines { lines: BankLine[]; gaps: BankGap[]; noBalance: string[]; unreadCards: number; unknownPictures: number[]; confirmed?: string[] }
export function joinPictures(pictures: PictureLines[]): JoinedLines;   // lines newest first
export function correctAmount(joined: JoinedLines, pictures: PictureLines[], lineId: string, amount: number): JoinedLines;
```

**Rules** (§5.3–5.4)
- Across pictures require a known account, kind and moment, compatible words and codes, and either a shared full code or equal signed amounts and known equal balances. An edge fragment must fit exactly one whole. Retain and flag ambiguous lines, including those distinguished only by balance, and any two of one account and second from different pictures unless known balances differ.
- Two sightings with the same full code, account, date and time, signed amount and equal known balances are one line, also when their words differ; keep the words of the more certain one. With a balance unknown or different, different words keep them apart.
- Prefer higher certainty with a fixed tie order. Preserve conflicting amounts and signs. Conflicting balances give no balance for gaps or Task 14. Count unread cards per picture using a stable local identity for repeat selections.
- Subtract the earlier balance and the later signed amount from the later balance. An account discrepancy between neighbours with no unread card between them doubts both amounts. Otherwise report a gap (`kind|last4|from|to`). Card limits give hints. Recheck after an amount correction, clearing only amount doubts.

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
- Create: `libs/api/domain/src/capture/bankPair.ts`, `bankGaps.ts`; export them from the index of `@cc/api-domain`
- Test: `libs/api/domain/test/bank-pair.test.ts`, `bank-gaps.test.ts`

**Consumes:** `BankLineInput`, `BankCandidate`, `LineState`, `SavedGap` from the contract commit (Task 10's block).
**Produces:**

```ts
export interface PairInput { id: string; line: BankLineInput; walletId: string | null; notSame: string[]; keepMine: string | null; chosen: string | null } // notSame, chosen: `${kind}:${id}`
export interface PairResult { id: string; state: LineState; match: BankCandidate | null; options: BankCandidate[] }
export function walletForLine(line: Pick<BankLineInput, 'last4'>, accounts: { source: string; last4: string; walletId: string }[]): string | null;
export interface SavedReference { key: string; origin: 'inbox' | 'history' }
export function pairLines(lines: PairInput[], candidates: BankCandidate[], savedRefs: Map<string, SavedReference>): PairResult[];
export function settleGaps(saved: SavedGap[], incoming: BankGap[], lines: BankLineInput[], complete: boolean): SavedGap[];
export function checkedUpTo(lines: (PairResult & { line: BankLineInput; walletId: string | null; done: boolean })[], gaps: SavedGap[], unread: number): { walletId: string; at: string }[];
```

**Pairing rules:** the rank table in §6, one rank at a time, each candidate used once. Within a rank, take the groups of lines and candidates that can match each other:

| Group | Result |
|---|---|
| One line, one candidate | Paired |
| Rank 2, more than one: a line and a candidate that are each other's single nearest in time | Paired; look again at the rest |
| Still tied, L lines and C candidates | The first min(L, C) lines, oldest first, are unsure with all C as `options`; these candidates are used up. The other lines go to the next rank |

- `isLikelyDuplicate` is not used or changed. Compare amount, currency and direction exactly; a group expense counts with its full amount.
- Exclude `notSame` and try `chosen` first. `keepMine` accepts only its stored `kind:id`. Check amount, currency and direction on every pair, including choices and references; while the line has an amount doubt, skip only the amount check for its own waiting inbox item or the transaction confirmed from that item. Currency and direction must still agree. History references always require all three checks. A missing, incompatible or already used target gives `unsure`.
- Any doubt gives `unsure`. Only the line's own waiting inbox item or its confirmed transaction may bypass this check. Historical references never bypass it. An automatic match requires a known wallet and a time on the line; the only record of that day matches without a time of its own (rank 3).
- Prefer account source `picture:VCB`, then a source containing `VCB`. Two different answers give null.

**Gap rules:** `complete` means the device still holds every picture of this check: its gaps replace the saved ones, and an accepted gap with the same account, kind (`hint`) and times stays accepted. Otherwise (picked up later) subtract the new lines of that account strictly between `from` and `to`; a rest of 0 closes the gap, and an incoming gap inside a saved one is dropped only for the same account and kind.

**Checked up to:** per wallet, the time of the newest line for which it and every older line is `done` or `matched`, at or before the start of any open gap for its account and kind, including a partially filled one. Nothing while a card is unread.

- [ ] **Step 1: Write the tests:**

```ts
it('two equal payments on one day with one record: one unsure or matched, one missing');
it('two coffees at 12:00 and 12:05 pair with records at 12:00 and 12:05');
it('two equal lines and two equal records without times are both unsure with two options');
it('a group expense matches on the full amount, not the share');
it('a group payment received matches a line of money in');
it('one day apart is different_date; another wallet or none is different_wallet');
it('a rank 2 match is not taken away by an earlier line with rank 3');
it('a saved reference wins over a nearer record; a waiting inbox item gives waiting');
it('a doubtful amount is unsure even with a perfect match');
it('not the same: takes the next candidate, or is missing; keep mine: matched');
it('is quick: 200 lines and 600 candidates in under 200 ms');
// gaps
it('pictures added later close a gap of 120000 when their lines add up to it, and shrink it otherwise');
it('a complete reading replaces the gaps and keeps the accepted ones');
it('checked up to never passes an open gap, a missing line or an unread card');
```

- [ ] **Step 2: Run** `npx nx run @cc/api-domain:test`. Expected: the new files FAIL. **Step 3: Implement.** **Step 4: Run** again, plus typecheck. Expected: PASS, no existing test changed.
- [ ] **Step 5: Commit** `feat(import): pair bank lines with records one to one`

### Task 9: Tables, switch, and removing what was kept

**Files:**
- Create: `apps/api/migrations/0063_bank_imports.sql`, `apps/api/src/personal/bankChecks.ts` (`bankCheckRoutes()`; register it beside `importRoutes()` in `apps/api/src/personal/routes.ts`)
- Modify: `libs/api/db/src/schema.ts`, `libs/api/db/src/env.ts` (`PICTURE_IMPORT_USERS?: string`), `libs/shared/core/src/api-types.ts` (`MeResponse.pictureImport?: 'check' | 'on'`; `CaptureMeta.bankWords?: string`, `CaptureMeta.toUpdate?: true`), `libs/api/auth/src/me.ts:473`, `apps/api/src/auth/purgeUsers.ts`, `apps/api/src/capture/purge.ts`, `docs/setup.md`
- Test: `apps/api/test/schema-bank-imports.test.ts`, `picture-import-switch.test.ts`, `bank-check-purge.test.ts`, `bank-check-delete.test.ts`. Existing schema or purge tests that list every table may get the new names, nothing else

**Tables** (all with `user_id`, cascading when the account is deleted):

| Table | Columns |
|---|---|
| `personal_import_details` | `import_id` PK → `personal_imports` cascade; `kind` CHECK in `pictures, video, receipt, statement`; `bank`; `period_from`, `period_to`; `counts`, `gaps`, `differences` (JSON); `created_at`; `updated_at`; `left_at`; `keep_until`; `lines_removed_at` |
| `personal_bank_lines` | `id` PK; `import_id` → `personal_imports` cascade; `ref_key`; `wallet_id` → `personal_wallets` set null; `last4`; `kind`; `date`; `time`; `direction`; `amount`; `currency`; `code`; `words`; `doubts` (JSON), `confirmed` (JSON array of confirmed fields, default `[]`); `overlap_keep` (nullable 0/1); `state`; `match_kind`, `match_id`; `chosen`; `not_same` (JSON); `keep_mine` (nullable `kind:id`); `item_id`; `created_at`; `delete_after`. Unique (`import_id`, `ref_key`); indexes (`user_id`, `ref_key`) and (`delete_after`), plus (`item_id`) |
| `personal_bank_checked` | PK (`user_id`, `wallet_id` → `personal_wallets` cascade, `import_id` → `personal_imports` cascade); `checked_up_to`. The newest one counts, so undoing an import brings back the earlier mark |
| `personal_import_group_payments` | PK (`import_id`, `payment_id`); `trip_id`; `person_name`; `amount`; `created_at`; `ref_key` (the bank line's, so the line stays settled while these payments are confirmed, task 11); nullable `generation`; unique (`user_id`, `ref_key`, `generation`); index (`user_id`) |
| `personal_entries_to_update` | PK (`user_id`, `transaction_id` → `personal_transactions` cascade); `created_at` |

There is no column for a balance, a full account number, a file name or a picture. The schema test asserts the exact column lists.

**What is kept, for how long, decided** (§10):

| Data | Removed |
|---|---|
| Lines, with code, bank's words, match and decisions | Set `keep_until` and `delete_after` to import time + 90 days. Removal is due on day 89. Day 90 is the hard deadline for lines, codes and words, including inbox copies. Every read excludes expired data even if cleanup is behind. Open Other entries stay on the to-update list without bank words. |
| Copy of the words in an inbox item (`meta.bankWords`) | Together with its line |
| Shop name in an item that isn't confirmed (waiting, dismissed or confirmed with no surviving entry owned by the same person): `draft.merchant`, `meta.merchantKey` | Together with the words: 90-day removal, “Delete this check”, and the shared inbox function. A confirmed entry keeps its note |
| Counts, gaps, difference, "checked up to" | Keep until the person deletes the check or import. Store the account’s walletId on each gap and difference. For an unassigned part, resolve the owner’s picture account by bank and last four digits before deletion. Permanent wallet deletion removes only its gaps, differences and checked marks. Other wallets and plain counts survive. Archiving changes nothing. |
| Reference key (a hash of the code) on a saved entry's item | With the import |

- Independent hourly `purgeBankChecks` at :55 uses four statements for up to 500 lines. Twelve runs clear a peak day of 6,000 lines. It sets `lines_removed_at` when an import has no lines left, and deletes `personal_entries_to_update` rows that aren't open any more.
- "Open" means: in `personal_entries_to_update`, and the category is still the person's row with `system_key` `general` or `other-income` (look it up by `system_key`; the id isn't always the same).
- `PICTURE_IMPORT_USERS` is a comma list of user ids; those get `check`. An entry `*` gives everyone else `on`. Unset: nobody. `pictureImport` is sent only when the spending book is on.

**Produces** (under `/api/me/personal`, all with `requirePersonal`):

```ts
// DELETE /imports/bank/:id/check  → 204   lines, code, words (also in its inbox items), gaps, counts, difference and marks, at once; transactions stay
// DELETE /imports/bank/checks     → { deleted: number }   the same for every check of the caller
// GET    /to-update → { items: ToUpdateItem[] }        DELETE /to-update/:transactionId → 204
export function deleteCheckStmts(db: Db, userId: string, importId: string | 'all'): BatchItem<'sqlite'>[];  // also used by undo
```

The kept counts, gaps, difference and "checked up to" have no end date: they stay until the person deletes them (§10).

Deleting a check also removes the lines of open "Other" entries: it is the person's own choice. The entries stay on the to-update list, and items waiting in the inbox stay there, both without the bank's words. The shop name of a card payment stays as the name of that entry in your book. The details row stays with empty JSON and `lines_removed_at`, so the import can still be undone.

- [ ] **Step 1: Write the tests:**

```ts
// bank-check-purge.test.ts
it('keeps lines on day 88 and removes them on day 89');
it('keeps an open Other link without the line or words');
it('clears the words in inbox items, and changes nothing else in them');
it('keeps counts, gaps, difference, checked up to and the transactions');
it('works through 6,000 lines after a missed run, within the statement budget');
// bank-check-delete.test.ts
it('delete check: no table holds the code, words, amount or gap of its lines afterwards; the transaction and the wallet balance stay');  // search every personal_* table for the canaries
it('delete all: only the caller\'s checks; another person\'s id gives 404');
it('deleting the account empties all five tables');
```

  The switch test covers unset, listed, `*`, listed with `*`, and the spending book off.

- [ ] **Step 2: Run** the four files with `cd apps/api && npx vitest run <files>`. Expected: FAIL. **Step 3: Implement.** **Step 4: Run** again with `test/schema-` and `test/capture-`, plus typecheck. Expected: PASS.
- [ ] **Step 5: Commit** `feat(import): keep bank checks for 90 days and delete them on request`

### Task 10: Server: keep the lines, compare, decide, save

**Files:**
- Create: `apps/api/src/personal/bankImports.ts` (`bankImportRoutes()`; register it beside `importRoutes()` in `apps/api/src/personal/routes.ts`), `bankContext.ts` (reads candidates). `bankImportApi.ts` comes with the contract commit
- Modify: `apps/api/src/personal/inbox.ts` (`captureKindHandler.confirm` only: when `meta.toUpdate`, add the insert into `personal_entries_to_update` to `extra`), `importUndo.ts` (`toImportView`, list and detail), `apps/api/src/schedule.ts` (minute 55), `libs/shared/capture/src/api-types.ts` (`ImportView.kind?: 'pictures' | 'video'`, `ImportView.check?: { read: number; missing: number; waiting: number; keptUntil: string; removed: boolean }`)
- Test: `apps/api/test/bank-import-lines.test.ts`, `bank-import-view.test.ts`, `bank-import-save.test.ts`

**Interfaces** (`libs/shared/capture/src/picture/bankImportApi.ts`):

```ts
export type LineState = 'matched' | 'waiting' | 'different_date' | 'different_wallet' | 'unsure' | 'missing';
export type BankDoubt = 'amount' | 'direction' | 'moment' | 'account' | 'overlap';
export interface BankLineInput {
  refKey: string; kind: 'account' | 'card'; last4: string | null; date: string; time: string;
  direction: 'in' | 'out' | null; amount: number; currency: string; code: string | null; words: string; doubts: BankDoubt[];
}
export interface BankCandidate extends DupCandidate {     // `at` in +07:00
  title: string | null; categoryId: string | null; walletName: string | null;
  group: { tripId: string; name: string; share: number } | null;
  editable: boolean;                                       // an expense or income not tied to a loan or deposit
}
export interface SavedGap extends BankGap { accepted: boolean }
export interface SavedDifference { last4: string; at: string; amount: number; unexplained: number }
export interface CheckedLine extends BankLineInput {
  id: string; walletId: string | null; state: LineState; match: BankCandidate | null; options: BankCandidate[];
  added: boolean;                                          // its entry was made by this import
  usual: { categoryId: string; count: number } | null;     // shop memory, card payments only
  before: { title: string } | null;                        // money in: what the same sender was last time
  nearby: { title: string; time: string }[];               // entries within 3 hours that day, at most 3
}
export interface BankCheckView {
  import: ImportView; lines: CheckedLine[]; gaps: SavedGap[]; differences: SavedDifference[];
  unreadCards: number; unknownPictures: number; checkedUpTo: { walletId: string; at: string }[];
  keptUntil: string; removed: boolean; allowance: { userLeft: number; appLeft: number };
}
export interface BankLinesInput { lines: BankLineInput[]; gaps: BankGap[]; unreadCards: number; unknownPictures: number; complete: boolean; last: boolean }
export type BankDecision =
  | { action: 'same' | 'not_same' | 'keep_mine'; lineId: string; matchKind: DupCandidate['kind']; matchId: string }
  | { action: 'amount'; lineId: string; amount: number }
  | { action: 'direction'; lineId: string; direction: 'in' | 'out' }
  | { action: 'moment'; lineId: string; date: string; time: string }
  | { action: 'account'; lineId: string; last4: string }
  | { action: 'overlap'; lineId: string; keep: boolean }   // true: a separate payment; false: drop the copy
  | { action: 'wallet'; last4: string; walletId: string }
  | { action: 'accept_gap'; gapId: string };
export interface BankSaveInput { rows: { lineId: string; walletId: string | null; categoryId: string | null; toUpdate: boolean }[] }
export interface BankSaveResult { rows: { lineId: string; itemId: string; state: 'added' | 'waiting' | 'done' }[] }
export interface ToUpdateItem { transactionId: string; type: 'expense' | 'income'; amount: number; currency: string; date: string; time: string | null; walletId: string; bankWords: string | null }
```

| Route under `/api/me/personal`, all with `requirePersonal` | Gives |
|---|---|
| `POST /imports/bank` `{ kind, requestId }` | `ImportView`; the same `requestId` gives the same import |
| `PUT /imports/bank/:id/lines` `BankLinesInput`, 1 to 200 lines, at most 1,000 per import | `BankCheckView` after the part with `last: true`, else 204 |
| `GET /imports/bank/:id` | `BankCheckView`, compared again with today's records, on any device of the same person |
| `POST /imports/bank/:id/decide` `BankDecision` | `BankCheckView` |
| `PUT /imports/bank/:id/differences` `{ differences: SavedDifference[] }` | 204 |
| `POST /imports/bank/:id/save` `BankSaveInput`, 1 to 50 rows | `BankSaveResult` |
| `POST /imports/bank/:id/leave`, no body | `{ moved: number }` |

**Decided:**
- **Only the listed fields.** Any unknown field, at any depth, gives 422 and writes nothing, so a later mistake can't send a balance or picture unnoticed. `refKey` matches `^bank:VCB:(\d{4}|-):[0-9a-f]{32}(?:#(?:[2-9]|[1-9][0-9]+))?$`, `last4` is 4 digits or null, `code` at most 64 characters, `words` at most 200 without a run of 6 digits. Bodies are never logged.
- Tasks 12 and 14 use `linesForServer` on the full reading and `bankRequest` per batch. Copy only listed fields at every level. The server repeats `cleanBankText` and rejects unsafe values. Reuse assigned keys on retry. Pass only genuinely new lines to `settleGaps` for partial readings.
- **Our own server only.** These routes call no `fetch`, and never write to `personal_capture_raw`, `personal_capture_ai_queue` or `capture_samples`.
- An import is stored as provider `sheet`, `header_fingerprint` `bank:VCB`, `rows_hash` `bank:<requestId>`, status `done`, plus its details row. `keep_until` is 90 days after creation; adding lines later doesn't move it.
- Write lines with one `INSERT … SELECT … FROM json_each(?)`. The same `refKey` in one import updates unconfirmed fields and their doubts. Preserve confirmed values on retries. A new line takes over `chosen`, `not_same` and `keep_mine` from the person's newest kept line with that `refKey`. New lines count towards the daily allowance.
- Every route that changes something compares again and stores `state`, `match_kind`, `match_id` and the checked marks. `GET` compares too, but writes nothing.
- **Candidates:** one query for transactions from 2 days before the first line to 2 days after the last (both sides of transfers), one for waiting capture items, `loadGroupRows` with the range, accounts and memory. Tag the line’s own waiting item or confirmed transaction `inbox` and earlier pairs `history`. Include referenced and chosen candidates outside the window or leave their lines unsure.
- `before`: an earlier kept money-in line whose words are the same after folding accents and dropping digits, with the title of its entry.
- `wallet` stores the answer in `personal_capture_accounts` with source `picture:VCB`; confirming a field clears only its own doubt. Store confirmed fields (`amount`, `direction`, `moment`, `account`) in the `confirmed` JSON array to preserve them on retries. Review ambiguous overlaps separately.
- `overlap` stores the answer in `overlap_keep`, keyed by the person's exact repeat key (`refKey`). Sending the same key again, including in a new import, carries the answer over. Any other key asks again. `keep: true` (1) clears the `overlap` doubt and the line is a separate payment. `keep: false` (0) drops the copy: its row stays, but it is left out of the view, pairing, counts, saving and leaving.
- **Save:** the server takes everything from its own line; the client sends only the choice. A line with unresolved doubts gives 422. A line that now has a match or options gives 409 and writes nothing, so a record that arrived after comparing isn't doubled. Each row becomes a waiting item, written together in one statement, with `meta` `{ source: 'picture:VCB', trusted: false, explicitFields: true, balance: null, accountLast4, importId, bankWords, toUpdate }`. `draft.merchant` and `meta.merchantKey` are set **only for a card payment**; otherwise both are null, so people's names never reach the note, shop memory or the activity log.
- When the reference already has an item: waiting gives `waiting`; confirmed with a transaction that still exists gives `done`; nothing is written. When it was dismissed, or its transaction was deleted since, the same item goes back to waiting with the new draft and moves to this import, because the unique index allows one item per reference.
- **Leaving** (§7): `leaveCheck(db, userId, importId, now): Promise<number>` compares again, then makes a waiting inbox item, under this import, of every line that is `missing`, and of every line with only amount doubts that matches nothing. Other unresolved fields and overlaps stay in the check. Different and unsure matches stay in the check. It sets `left_at`; calling it again moves nothing twice; adding lines clears `left_at`. A doubtful line gets `draft.amount: null` and `needsAmount: true`, so the inbox asks for the amount and a misread one is never taken over. Wallet as known; category from shop memory for card payments, else null. Lines, items and links go in with `INSERT … SELECT … FROM json_each(?)`, each in parts small enough for D1's limit per value (2 MB), all in one batch, so 1,000 lines stay under 50 queries. A payment whose reference already has an item (dismissed, or its entry was deleted) is never brought back by leaving or the hourly job: it stays missing in the check and can still be saved there. They already counted towards the daily allowance.
- `finishLeftChecks(env, now)` in `bankImports.ts` runs hourly at minute 55, after the four-query removal in `apps/api/src/schedule.ts`, with independent error handling. It calls `leaveCheck` for at most 3 checks per run (budget 40 queries, 44 together with removal) that have `left_at` null, kept lines, and no change for an hour. This catches a killed page or a lost connection.
- An amount the person confirms in the check after leaving is also written to their own waiting inbox item, which then no longer asks for it. Never to a confirmed or dismissed item.
- At most 1,000 gaps and 1,000 differences per request; more gives 422 and writes nothing.
- Undo calls `deleteCheckStmts` in this task. Payment undo follows in Task 11.
- Confirming uses the existing `POST /planned/:id/confirm` and `POST /inbox/confirm-batch` (at most 15 ids). Each confirmation writes its entry only if the same owner still has the waiting item in that same atomic batch. A lost race rolls back the entry and all side effects.

- [ ] **Step 1: Write the tests.** `bank-import-lines.test.ts` **is the server half of the privacy proof:**

```ts
it.each(['balance', 'balanceAfter', 'account', 'picture', 'image', 'fileName', 'password', 'anythingElse'])('refuses a line with %s and writes nothing');
it('refuses words with a run of 6 digits and a last4 of 10 digits');
it('no other company: with both sharing answers yes and all keys set, sending, comparing, saving, confirming and undoing call fetch 0 times and leave the AI queue, raw texts and samples empty');
it('keeps exactly the agreed fields');                     // reads the row back
it('the same lines twice add nothing; a corrected reading updates; a confirmed amount stays');
it('200 lines use at most 50 queries; 429 at the daily limit, nothing written');
```

```ts
// bank-import-view.test.ts
it('a check made in one session is the same in another session of the same person');
it('another person gets 404 for view, lines, decide, save and delete');
it('an entry added by hand later makes its line matched when the check is opened again');
it('GET writes nothing');
it('decisions stay after opening again and carry over to a new import of the same lines');
it('overlap: keep clears the doubt and the line can be saved; drop takes it out; sending the lines again changes neither');
it('a new import carries over keep and drop only for the exact same repeat key and asks again for any other key');
it('accepting the last gap moves checked up to; an unread card does not');
it('after the lines were removed the view has the counts and says removed');
it('gives usual, before and nearby; a transfer never gives usual');
// bank-import-save.test.ts
it('the same row twice adds one item; after confirming it says done');
it('a dismissed item, and one whose transaction was deleted, can be added again and belong to the new import');
it('refuses a doubtful line, and another person\'s wallet or category');
it('leave: 5 missing lines become 5 waiting items under this import, no transaction, no balance change; a second call moves 0');
it('leave: a doubtful line arrives without an amount and says it needs one');
it('leave: different, unsure and matched lines are not moved; an entry added by hand meanwhile is not doubled');
it('leave: 1,000 lines use at most 50 queries');
it('after leaving, the check shows them as waiting; saving one there confirms the same item');
it('the hourly job moves a check untouched for 61 minutes, not one of 59, and at most 3 per run');
it('a transfer leaves the note empty and teaches no shop memory; a card payment does both');
it('to-update: listed after confirming as general or other-income, with the bank\'s words; gone after changing the category');
it('undo removes entries, lines, marks and words, and restores wallet balances');
it('all routes are refused with the spending book off');
```

- [ ] **Step 2: Run** the files. Expected: FAIL. **Step 3: Implement.** **Step 4: Run** again with `test/personal-import-` and `test/capture-`, plus typecheck. Expected: PASS.
- [ ] **Step 5: Commit** `feat(import): compare bank lines on our server and keep the check`

### Task 11: Server: corrections, paid back, undo

**Files:**
- Modify: `apps/api/src/personal/bankImports.ts`, `importUndo.ts`, `libs/shared/capture/src/picture/bankImportApi.ts`, `libs/shared/capture/src/api-types.ts` (`ImportDetailView.groupPayments?: ImportGroupPayment[]`), `libs/web/capture/src/data/imports.ts` (undo), `components/import/UndoImportSheet.tsx`, `libs/web/capture/src/copy/{en,vi}.ts`
- Test: `apps/api/test/bank-import-correct.test.ts`, `bank-import-paid-back.test.ts`, `libs/web/capture/src/components/import/__tests__/UndoImportPayments.test.tsx`

**Produces:**

```ts
// POST /imports/bank/:id/correct  { lineId; use: 'date' | 'wallet' } → BankCheckView
// POST /imports/bank/:id/paid-back { lineId; personKey: PersonKey; tripId: string | null } → { payments: ImportGroupPayment[] }
export interface ImportGroupPayment { tripId: string; paymentId: string; personName: string; amount: number; open: boolean; tripName: string } // open: still confirmed
// tripName is read from the group; empty when it is deleted or not readable for the person. Never an error.
```

**Decided:**
- Date, time, amount and wallet come from the server's own kept line; the client can't send others.
- **Correct:** a line that is Different, matched to an `editable` entry, else 422. Follow the `replace` branch of `inbox.ts` (from line 3329): snapshot into `personal_import_replaced`, delete the old entry, write it again with only date, time or wallet changed, all in one `commitPersonalWrite`. Add an already confirmed planned item linked to the import, so today's undo puts the old entry back, including its Other reminder. Only correct the differing field. Guard snapshot restoration against overlapping retries.
- **Paid back, one group** (`tripId` set): load the person with `loadPersonItems`; the caller must be the receiver, the group writable, and `getSnapshot` must still suggest exactly this pair with an amount of at least `amount`, else 409 `ALREADY_HANDLED`. Then `insertPayment` with status `confirmed` and `spentOn: date`.
- **Paid back, several groups** (`tripId` null): only when every open item with that person is owed **to** the caller and the total equals `amount`, else 409. Then `createSettlement` with `direction: 'toOwner'`, `recordedBy: 'owner'`, `spentOn: date`. Without that rule a part could run the other way, and undo couldn't take it back.
- **Only a money-in line with no open doubt** (else 422) that is missing, or whose only match is its own waiting inbox item. Any other match, option, or a confirmed item with its entry gives 409, like Save.
- **The own waiting or dismissed item goes first:** after all the checks the item for this reference is deleted, only if still waiting or dismissed at that moment (so it cannot be restored as income), and only then is the payment recorded. Confirmed meanwhile: 409 and no payment. If the payment then fails, the line is simply missing again and its reference is free. Never the other order.
- **After paid back the line is settled**, also over several groups (no single payment has the line's amount), when opened again, on leave, in the hourly job and when the same line is imported again: matched while all payments recorded for its reference are still confirmed. Taken back (import undo or the group page): none left, it is missing again; some left, it is unsure. Each recording counts for itself, so recording again settles it. A settled line is never saved or left, and a recorded payment matches no other bank line.
- A date after `requestToday` gives 422. The idempotency key uses a reserved `bank:` prefix (unavailable to client keys) and the SHA-256 hex of `importId:refKey` followed by the sorted, colon-prefixed ids of payments already taken back for this owner and reference across checks. A double tap records once. After a full reversal, Paid back in the same check records a new payment or settlement, evaluated independently of the earlier one. Store every payment in `personal_import_group_payments`. No income entry is written.
- **Undo:** the sheet lists the open payments ("Minh, 240.000₫, Badminton Tuesday"). The web calls the existing `POST /trips/:id/payments/:pid/revise` with `{ action: 'not_arrived' }` for each, then today's undo, which already runs `deleteCheckStmts` (hook added in Task 10). A payment that is refused is named, stays, and doesn't stop the rest. On an uncertain response, check the current payment status and keep the import retryable if the reversal is still unresolved. Show the current payment amount in undo. A revised payment amount or a bank line that no longer agrees leaves the line unsure. If an entry was confirmed during final cleanup, undo retries from the entry phase.

#### Review decisions for tasks 9–11

- Extend 0063 before rollout. The first payment link of a recording claims the sorted JSON array of payment ids already taken back for this owner and reference. Other parts have a null generation. Both routes use the same unique constraint. Another check that loses receives 409 and reloads the settled line. Save and Leave check for confirmed payments inside their own batch. A payment also checks that an inbox item has not appeared.
- Keep the intentional removal of a waiting or dismissed item before payment. Then commit the payment, key, shares, activity, trip version bumps, links, claim and check revision together. Verify expected trip versions before bumping them. A failed batch leaves no payment or claim and allows another attempt. Ordinary payment calls omit the import callback.
- Use one JSON trip list with `json_each` for group comparison. Before deleting the item, count actual reads including snapshot builds and key lookups, all prepared check statements, inbox removal, the response query and the payment writer's cost including share and activity chunks. Apply the ordinary settlement budget on warm and cold paths. Keep the existing retry and too-many-groups messages.
- Read the personal version before comparing candidates. Guard both that version and the check revision in the correction batch. Record previous planned item ids in the snapshot and point those items to the new entry. Reconnect surviving items when restoring. Undo of the originating import deletes edited entries too and retires dependent snapshots so they cannot recreate a deleted entry.
- Paid back also removes the line's item when its entry was deleted since (such an item stays `confirmed`), so a payment first saved as income can be recorded after that income is deleted.
- Undo restores a corrected entry only if the entry is still there. One the person deleted or replaced after the correction stays as they left it, and the preview doesn't count it.
- Undo corrections newest first. If a later correction stands, skip the older correction, name the entry in `kept` and continue undoing the rest. The sheet lists these entries separately from refused payments.
- Send `reviewedPaymentIds` on each undo step. In the same batch, reject any still-confirmed payment outside that list with 409 and `paymentsChanged`. Refresh the sheet and require confirmation again. Already reversed payments may disappear. Explain that undo deletes the check, and add successful reversals once to the final count while keeping personal removals separate.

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

### Task 12: Choosing, reading, and picking a check up again

**Files:**
- Create in `libs/web/capture/src`: `screens/PictureImportScreen.tsx`, `lib/pictureImport.ts`, `data/bankImports.ts`, `components/pictures/ChooseStep.tsx`, `ReadingStep.tsx`, `PictureCrop.tsx`, `DeleteCheckModal.tsx`
- Modify: `screens/ImportHubScreen.tsx`, `components/import/ImportHistoryList.tsx`, `libs/web/capture/package.json`, `libs/web/screens/src/App.tsx` (routes `/import/pictures` and `/import/pictures/:id`), `libs/web/shared/src/test/fakePlatform.ts` (`fakeReading(texts: PictureText[])`), copies
- Test: `screens/__tests__/picture-import-reading.test.tsx`, `picture-import-resume.test.tsx`, `lib/__tests__/pictureImport.test.ts`

**Produces:**

```ts
export type PictureStep = 'choose' | 'reading' | 'result' | 'audit';
export interface PictureImport {
  step: PictureStep; support: ReaderSupport | null; progress: { done: number; total: number; found: number };
  view: BankCheckView | null; joined: JoinedLines | null;      // joined: only while this device holds the pictures
  error: ReaderErrorReason | 'server' | null;
  choose(): Promise<void>; addPictures(): Promise<void>; cancel(): void; retrySend(): void;
  setAmount(lineId: string, amount: number): Promise<void>; decide(decision: BankDecision): Promise<void>;
  crop(refKey: string): Promise<string | null>;                 // object URL of the amount, revoked on close; null elsewhere
}
export function usePictureImport(kind: 'pictures' | 'video', importId?: string): PictureImport;
export function lineForServer(line: BankLine, refKey: string): BankLineInput;   // the only place that builds a line for a request
// data/bankImports.ts: useCreateBankImport, useSendBankLines, useBankCheck, useDecide, useSendDifferences, useSaveRows, useLeaveCheck,
// useCorrectEntry, usePaidBack, useToUpdate, useLeaveAsOther, useDeleteCheck, useDeleteAllChecks
```

**Decided:**
- The hub row `import-hub-pictures` comes first and shows only when `me.pictureImport` is set. In the Mini App it opens a line instead of the chooser; a check made elsewhere can be opened there.
- Pictures (`image/*`) stay in memory as `Blob`s until the page closes. No picture, balance or line goes to `localStorage`, `sessionStorage` or IndexedDB.
- **Nothing is sent before all chosen pictures are read.** Then create the import, send the lines in parts of 200, and go to `/import/pictures/:id` (replacing the address), so a reload opens the same check. `lineForServer` copies the allowed fields one by one; no spread.
- Picked up later: the view comes from the server, crops are missing, and "Add pictures" sends `complete: false`.
- When sending fails, keep what was read and offer Retry with the same `requestId`.
- Before reading, set `sessionStorage['cc.reading'] = '1'`; remove it at the end, on cancel and on error. If it is there on opening, show `crashed`.
- The first use shows the size from `support.downloadBytes`; later uses start at once. More than `maxPictures`: take the first ones and say so. An unknown picture is named by its number and skipped.
- **What is kept is said twice, not hidden behind a link:** `private` stands above the button on the choose page before the first tap, every time, and under Add pictures when a check is opened later or on another device. On the result page of a check made on this device in this visit it is left out. `keptUntil` with "Delete this check" always stands under every check.
- `ImportHistoryList`: a row with `check` opens `/import/pictures/:id`, shows `historyMissing` when any are missing (or how many wait in the inbox), and has "Delete this check" in a `ui/dropdown-menu`. After removal it shows `removed`.

| Key `pictures.…` | Tiếng Việt | English |
|---|---|---|
| `row` / `rowBody` | Ảnh chụp màn hình / Danh sách biến động Vietcombank | Screenshots / Vietcombank notification list |
| `download` | Lần đầu cần tải bộ đọc ảnh, khoảng {size} MB. Chỉ tải một lần. | The first time, the picture reader is downloaded, about {size} MB. Only once. |
| `start` | Tải và đọc | Download and read |
| `private` | Ảnh được đọc ngay trên máy này và không được tải lên. Số dư cũng không rời khỏi máy. CoinCrew lưu các dòng đọc được trên máy chủ của mình tối đa 90 ngày: ngày giờ, số tiền, 4 số cuối tài khoản, mã và lời ngân hàng. Bạn có thể xóa bất cứ lúc nào. | Your pictures are read on this device and are not uploaded. Balances stay here too. CoinCrew keeps the lines it read on its own server for up to 90 days: date, time, amount, last 4 digits of the account, code and the bank's words. You can delete them at any time. |
| `keptUntil` | Lần đối chiếu này được lưu đến {date}. Khoản còn để Chung vẫn ở trong danh sách nhưng không còn lời ngân hàng. Tên cửa hàng của khoản quẹt thẻ vẫn là tên của khoản đó trong sổ của bạn. | This check is kept until {date}. Entries saved as Other stay on your list without the bank's words. |
| `delete` | Xóa lần đối chiếu này | Delete this check |
| `deleteBody` | Xóa ngay các dòng ngân hàng, mã, lời ngân hàng và kết quả đối chiếu. Giao dịch bạn đã lưu vẫn còn. | This deletes the bank lines, codes, the bank's words and the result right away. Transactions you saved stay. |
| `deleteAll` | Xóa mọi lần đối chiếu | Delete all checks |
| `removed` | Các dòng ngân hàng đã được xóa. | The bank lines were removed. |
| `historyMissing` | Còn thiếu {count} | {count} still missing |
| `found` | Đã thấy {count} giao dịch | {count} transactions found so far |
| `unsupported` | Máy này chưa đọc ảnh đủ tốt. Hãy thử trên máy khác, hoặc nhập từ bảng tính. | This device can't read pictures well enough. Try on another device, or import a spreadsheet. |
| `crashed` | Lần trước trang bị đóng khi đang đọc ảnh. Chưa có gì được lưu. Hãy thử ít ảnh hơn. | Last time the page closed while reading. Nothing was saved. Try fewer pictures. |
| `mini` | Hãy mở CoinCrew trong trình duyệt để đọc ảnh. | Open CoinCrew in your browser to read pictures. |
| `unknown` | Không đọc được ảnh {n}. | Couldn't read picture {n}. |
| `noCrop` | Ảnh chỉ có trên máy đã đọc. Hãy so với ứng dụng ngân hàng. | The picture is only on the device that read it. Compare with your bank app. |
| `downloadFailed` | Chưa tải được bộ đọc ảnh. Hãy kiểm tra mạng rồi thử lại. | The reader couldn't be downloaded. Check your connection and try again. |
| `sendFailed` | Chưa đối chiếu được. Các dòng đã đọc vẫn còn ở đây. | Couldn't compare yet. The lines are still here. |
| `licences` | Giấy phép của bộ đọc ảnh | Picture reader licences |
| `choose` | Chọn ảnh | Choose pictures |
| `add` | Thêm ảnh | Add pictures |
| `tooMany` | Chỉ đọc {count} ảnh đầu tiên. | Only the first {count} pictures are read. |
| `memory` | Máy không đủ bộ nhớ để đọc ngần này ảnh. Hãy thử ít ảnh hơn. | This device ran out of memory. Try fewer pictures. |
| `waiting` | {count} đang chờ trong hộp thư | {count} waiting in your inbox |
| `unreadCards` | Không đọc được {count} thẻ. | Couldn't read {count} cards. |

- [ ] **Step 1: Write the tests** with `fakeReading`:

```ts
it('hidden without the switch, shown with check or on');
it('says what is kept, where and for how long before the first tap, in both languages');   // 90, server, delete
it('asks before the first download, with 13 MB in light and 24 MB in full');
it('shows progress and found lines; cancel stops the reader, returns to choosing and has sent nothing');
it('an unsupported device and the Mini App see their line and no chooser');
it('after a reload in the middle of reading it says so, once');
it('one unreadable picture is named and the others are used');
it('sends nothing until all pictures are read, then only the allowed keys');
it('lineForServer drops balanceAfter, seen and any field added later');
it('a failed send keeps the lines and Retry makes no second import');
it('leaving the page closes the reader and revokes the crops');
// resume
it('opening /import/pictures/:id shows the result without a reader, with "until" and Delete');
it('adding pictures to a picked-up check sends complete: false');
it('delete asks, then calls DELETE once and returns to the import page');
```

- [ ] **Step 2: Run** `npx nx run @cc/web-capture:test`. Expected: FAIL. **Step 3: Implement.** **Step 4: Run** again with `@cc/web-screens:test`, plus typecheck. Expected: PASS.
- [ ] **Step 5: Commit** `feat(import): read pictures on the device and pick a check up later`

### Task 13: What is missing, and the line sheet

**Files:**
- Create in `libs/web/capture/src`: `components/pictures/ResultStep.tsx`, `LineSheet.tsx`, `lib/lineClue.ts`, `lib/saveLines.ts`
- Modify: `screens/PictureImportScreen.tsx`, `components/inbox/InboxRow.tsx:196-210` (title falls back to `meta.bankWords`), copies
- Test: `components/pictures/__tests__/result-step.test.tsx`, `line-sheet.test.tsx`, `lib/__tests__/lineClue.test.ts`, `saveLines.test.ts`

**Produces:**

```ts
export type LineClue = { kind: 'owes'; person: string; personKey: PersonKey; tripId: string | null; group: string | null }
  | { kind: 'maybe'; people: { name: string; personKey: PersonKey; tripId: string | null; group: string | null; exact: boolean }[] }
  | { kind: 'usual'; categoryId: string; count: number } | { kind: 'before'; title: string } | { kind: 'nearby'; entries: { title: string; time: string }[] }
  | { kind: 'nobody' } | null;
export function lineClue(line: CheckedLine, people: PersonSummary[]): LineClue;
export function useSaveLines(importId: string): {
  saveOne(line: CheckedLine, entry: EntryInput, toUpdate: boolean): Promise<void>;
  saveFine(lines: CheckedLine[]): Promise<void>; sendToInbox(line: CheckedLine): Promise<void>;   // one line, for other currencies
};
```

**Decided:**
- Layout and headings as in §7 and mockup step 3; `lineClue` follows the order in §7; `usual`, `before` and `nearby` come with the line. People come from `GET /api/me/people/summary`; only VND, only items owed to the caller. "Exactly one" means one person **and** one group with this amount; the same person's total over several groups counts as `maybe`. "Close" is within 1,000₫. A `maybe` person whose name, folded, is in the words moves up.
- `LineSheet` is a `Sheet`: `Amount`, words, time, wallet; `PictureCrop` (or the text `noCrop`) and `AmountField` when there is a doubt, and Confirm stays off until the amount is confirmed; the clue; `WalletPickerSheet` when the wallet is unknown (asked once per last four digits); `RecentCategoryStrip` and `CategoryPicker`; **Confirm**, **Edit more** (entry form in the existing planned-item way, also for transfers), **I don't remember, save as Other**. After saving, the next missing line opens.
- **Saving:** `POST …/save` with the line's id, then `POST /planned/:id/confirm` with the full `entry`, then load the check again. If confirming fails, trying again gets the same waiting item back and confirms that one. Other: the category with system key `general` or `other-income`, `toUpdate: true`.
- **Paid back:** `usePaidBack`, then `PUT /group-links/:paymentId` with the wallet. If only the second fails, say so and offer Retry for it.
- "Save the ones that look fine" takes lines with wallet, a `usual` category and no doubt, and `state` missing: save, then `confirm-batch` in parts of 15.
- Another currency than VND: only "Send to my inbox".
- **Leaving** (§7, by itself): leaving the check inside the app, and `pagehide`, call `POST …/leave` once with `keepalive`; not when nothing is missing, and not when moving between result, audit and sheets. Inside the app a `Snackbar` says "Đã đưa {count} khoản vào hộp thư" / "{count} moved to your inbox". The result page says beforehand, under the list: "Khi bạn rời trang, các khoản còn lại sẽ vào hộp thư." / "When you leave, the rest go to your inbox."
- A `waiting` line whose item belongs to this import opens the same `LineSheet` and can be finished there; any other waiting line opens the inbox item. Until then the heading says "{count} đang chờ trong hộp thư" / "{count} waiting in your inbox".
- "All agree" appears only when nothing is missing, different, unsure, waiting, unread, unknown or in a gap.

**Decided while building (1 January 2027):**
- **"Edit more"** saves the line first (a waiting item), then opens `/entries/new?planned=<id>` with router state `fromCheck`. The state only changes where the page goes back to (`EntryPage`, confirm and cancel both return to the check) and skips the leave call. After confirming, the line counts as added and undo covers it. A reload without the state behaves as from the inbox. The pictures held in memory are gone after this round trip.
- **Open doubts:** pairing makes such a line `unsure`. The result list holds the missing lines and every line with an open doubt, each with a word for what is unclear. Without a record it counts in "{n} missing", with one in "{n} look different". Different lines, and unsure ones without a doubt, are only counted until the audit. "Save the ones that look fine" never takes a line with a doubt.
- **Each doubt is answered in the sheet**, with what was read filled in: amount (field and Confirm), direction (choice), moment (date and time picker), account (4 digits), overlap ("A separate payment" or "A copy, remove it"). After each answer the check is compared again; a line that now has a record says so and offers no save. "A copy" is sent once the Undo snackbar has passed, or when the page is left, so Undo needs nothing from the server.
- **Texts:** short everyday words, "thông báo" and never "thẻ" for a read line.

- [ ] **Step 1: Write the tests:**

```ts
it.each(['missing', 'different_date', 'different_wallet', 'unsure', 'waiting', 'unread card', 'unknown picture', 'gap'])('no "All agree" with one %s');
it('shows 5 missing, 38 read, 33 already there, and 2 look different apart from them');
it('a gap shows from, to and amount, and offers to add a picture');
it('a doubtful amount shows its crop, or noCrop on another device, and cannot be saved before it is confirmed');
it('saves one row, confirms it, and opens the next line');
it('connection lost before confirming: retry confirms the same item, one entry');
it('save as Other sends toUpdate and the right category for in and out');
it('asks for an unknown wallet once for two lines of one card');
it('Yes, Minh paid me back: one payment, a wallet link and no income');
it('several people with this amount: none is chosen');
it('the fine ones: only sure lines, in parts of 15');
it('leaving moves the rest to the inbox by itself, with one request, also on pagehide; not between result and audit');
it('opened again, the moved lines show as waiting and can be finished in the sheet');
it('the same sender before shows what it was last time');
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
export function auditSummary(view: BankCheckView, joined: JoinedLines, balanceNow: number, laterEntries: number): AuditSummary | null; // null without a balance
export function differenceToSave(summary: AuditSummary): SavedDifference;
// amountCheck.ts, key 'cc.pictureCheck.v1' in platform.storage, counts only
export interface AmountCheck { compared: number; wrongUnmarked: number }
export function addCompared(c: AmountCheck, n: number): AmountCheck;
export function addWrong(c: AmountCheck, marked: boolean): AmountCheck;   // unmarked: compared back to 0
```

**Decided:**
- Layout, filters and actions as in §9 and mockup step 4: `ui/toggle-group` for filters, `GroupedList` rows, `PairSheet` as a `Sheet`; from 1024px list left, pair right. `coinCrew` is the wallet's balance now minus entries after the last bank line; both numbers stay on the device. Only the difference and its unexplained part are saved (§9, §10).
- **Opened again:** the top box shows the saved difference and its reasons, worked out from the kept lines and gaps, without the two balances. After removal it shows the counts, the entries of this import, and `removed`.
- "Use the bank's date/wallet" shows only when `editable`; it calls `useCorrectEntry`, which returns the new check. Otherwise the button is "Edit" and opens the entry. In a group: "Open in …" does not end the check (like "Edit": the remaining lines stay, and going back returns to the check); when marked different date or wallet, it also offers "Keep mine" (the same decision as for a personal entry; the group expense is not touched, and the line counts as settled so "All agree" can appear). "Just added" counts paid-back debts recorded by this check too, in the number and in the filtered list; totals and balances do not change.
- `keptUntil` and "Delete this check" stand under the audit, as on the result.
- "Checked up to" comes from the server; the choose step says "You only need to go back to 31 Dec, 19:40". Accepting a gap asks once and then shows as accepted.
- A line with an `overlap` doubt offers, in `PairSheet`, to keep it as a separate payment or to drop it as a copy; both send `{ action: 'overlap', lineId, keep }`.
- **Check mode** (`me.pictureImport === 'check'`): every amount in the list and audit shows its crop. "Wrong amount" opens an `AmountField`; saving it calls `setAmount` and `addWrong`. The button "I compared these {n} amounts" counts them once per import. The page shows "212 of 300 compared". On a device without the pictures there are no crops and no counting. Pictures and recordings have separate counts, and each device its own, so the iPhone is counted apart.

- [ ] **Step 1: Write the tests:**

```ts
it('the difference is explained by a gap of 120000 and a wallet difference of 55000');
it('no balance: no top box and a line that says so');
it('saves the difference, never a balance');
it('opened again: the difference and reasons without balances; after removal only counts, entries and the notice');
it('filters show counts; Unsure only when there are any');
it('not the same: the line becomes missing and that pair does not come back after reading again');
it('keep mine: counted as fine, also in the next import');
it('an overlap line can be kept as separate or dropped as a copy, one decision each');
it('use the bank\'s wallet: one correction, new balances, no Different mark');
it('a group row offers only to open the group');
it('accepting a gap asks once, sends one decision and shows it as accepted');
it('check mode shows a crop for matched lines too; one unmarked mistake sets the count to 0');
it('with "on" there are no extra crops and no counter');
```

- [ ] **Step 2: Run**, expected FAIL. **Step 3: Implement.** **Step 4: Run** `npx nx run-many -t test --projects=@cc/web-capture,@cc/web-screens --parallel=2`, plus typecheck. Expected: PASS.
- [ ] **Step 5: Commit** `feat(import): audit every bank line beside its record`

**Decided before building the audit (1 January 2027):**
- **Title of a transfer** (result rows, line sheet, audit, inbox row, "Other, to update" list): the other party, chosen by which side is the person's account. Only when the words are exactly "CT tu [account] NAME toi [account] NAME" (names are letters and spaces), the direction has no doubt, the account on the person's side (`tu` for money out, `toi` for money in) is absent or ends in the line's `last4`, and the other side's does not end in it. A line with an open `account` or `partial` doubt keeps the words. Otherwise the words as before. The full words stay in the sheet, below the title. Matching and what is stored do not change. `GET /to-update` sends the live line's `last4` (nothing more); after the 90-day removal or deleting the check, `bankWords` and `last4` are null and the title is as it is now.
- **Partly read** has its own doubt, `partial`, and its own answer `{ action: 'partial', lineId, keep }`, so "keep" never answers `overlap`. Stored in `confirmed` as `partial` or `partial_drop`; removing also sets `overlap_keep` to 0. A removed line comes back once it is read whole. Nothing of this is live, so older checks need no care.
- **"Checked up to" on the choose step:** `GET /imports/bank/checked-up-to` gives the newest mark per wallet of the signed-in person's own wallets, with the switch on; one line per wallet, named when there are more than one. A mark stays after a check's lines are removed and goes when the person deletes the check.
- **After removal** `BankCheckView.entries` (date, time, amount, direction, title, transaction id; no bank words) lists the entries of the import that still exist, with their present values.
- **One top box for each bank account** (`kind` account) with a balance and one known wallet. Cards get the "no balance" line.
- **CoinCrew's figure:** an entry on the last line's day without a time counts as before it. When there are such entries and the difference is not zero, a line under the box says "{count} entries that day have no time, so this can be off."
- **Check mode:** a second storage key holds the ids of the imports already counted; deleting a check removes its id, the counts stay. A wrong amount found later still sets the count to 0.

### Task 15: "Other, to update", delete all, privacy text

**Files:**
- Create in `libs/web/capture/src`: `components/ToUpdateRow.tsx` (exported), `screens/ToUpdateScreen.tsx` (route `/import/to-update`)
- Modify: `screens/ImportHubScreen.tsx`, `libs/web/capture/package.json`, `libs/web/screens/src/App.tsx`, `libs/web/screens/src/screens/SpendingBook.tsx:334` (after `BookInboxRow`), `libs/web/screens/src/screens/Privacy.tsx`, `libs/web/i18n/src/{en,vi}.ts` (new key only), copies
- Test: `screens/__tests__/to-update.test.tsx`, `libs/web/screens/src/screens/__tests__/to-update-row.test.tsx`

**Decided:** `ToUpdateRow` shows "Chung, cần cập nhật · 3" / "Other, to update · 3" and nothing at 0, on error or while loading. A row in the list opens the entry's edit page; "Để nguyên" / "Leave it as Other" takes it off. The import page gets `pictures.deleteAll` under the earlier imports, shown only when a check is kept, behind the same `Modal` text as one check. New key `privacy.sections.pictures.body`, a paragraph under the data section:

> **Đối chiếu với ngân hàng.** Ảnh bạn chọn được đọc ngay trên máy của bạn và không được tải lên. Số dư và số tài khoản đầy đủ cũng không rời khỏi máy. CoinCrew lưu trên máy chủ của mình các dòng đọc được (ngày giờ, số tiền, tiền vào hay ra, 4 số cuối tài khoản, mã và lời ngân hàng) và kết quả đối chiếu. Các dòng này được xóa trong vòng 90 ngày. Khoản còn để Chung vẫn ở trong danh sách nhưng không còn lời ngân hàng. Số lượng, phần chênh lệch và mốc đã đối chiếu được giữ đến khi bạn xóa. Bạn có thể xóa ngay từng lần hoặc tất cả ở trang Nhập giao dịch. Chúng tôi không gửi những dữ liệu này cho Google, Groq hay công ty nào khác để đọc.
>
> **Checking against your bank.** Pictures you choose are read on your device and are not uploaded. Balances and full account numbers don't leave it either. CoinCrew keeps on its own server the lines it read (date, time, amount, money in or out, last 4 digits of the account, code and the bank's words) and the result of the check. These lines are deleted within 90 days. Entries saved as Other stay on your list without the bank's words. The counts, the difference and the "checked up to" mark are kept until you delete them. You can delete one check or all of them at once on the Import page. We don't send this data to Google, Groq or any other company to read.

"Our own server" is the Cloudflare one the notice already names; that text belongs to the data-sharing branch and stays.

- [ ] **Step 1: Write the tests** for these rules. The privacy text, in both languages, names 90 days, the server, what remains on the Other list and deleting; "Delete all checks" asks, then calls `DELETE /imports/bank/checks` once. **Step 2: Run**, expected FAIL. **Step 3: Implement.** **Step 4: Run** `npx nx run-many -t test --projects=@cc/web-capture,@cc/web-screens,@cc/web-i18n --parallel=2`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(import): a short list of entries to update`

### Task 16: The proof of what leaves, and the phone check

**Files:**
- Create: **`e2e/picture-import-privacy.spec.ts`** (the test that proves the rule), `e2e/picture-import.spec.ts`, `e2e/fixtures/pictures/` (made-up pictures and their JSON, made with the trial's `make-pictures.mjs` layout), `docs/superpowers/test-notes/picture-import.md`
- Modify: `apps/api/package.json` (`e2e:server` gets `--var PICTURE_IMPORT_USERS:*`), `scripts/select-e2e.mjs`, `scripts/seed-local.mjs` (records that match some made-up lines)

**`picture-import-privacy.spec.ts`** uses the **real** reader, a made-up picture and `serviceWorkers: 'block'`. It records URL, headers and body of every request of the page and its workers (`context.on('request')`), and every `console` message:

```ts
it('nothing is sent while reading, and nothing after Cancel');
it('no request or console line ever holds a canary of the device: file name, account 1234567890, any balance, any piece of a picture');
it('bank lines go only to PUT /imports/bank/:id/lines, with exactly the agreed keys');        // compares the key set at every depth
it('every request of the whole flow (read, compare, decide, save, leave, paid back, undo, delete) goes to our own address');  // no other host at all
it('no body is larger than 256 KB and none holds a PNG, JPEG, WebP or MP4, also as base64');
it('localStorage, sessionStorage and IndexedDB hold no picture, balance or account number after the page is closed');
it('the installed service worker lists no reader file');
```

**Which test proves what:**

| Rule | Test |
|---|---|
| Pictures, recordings, balances and full account numbers never leave the device | `e2e/picture-import-privacy.spec.ts`; the server refuses them in `apps/api/test/bank-import-lines.test.ts` |
| Nothing goes to another company | From the device: the same e2e. From the server: "no other company" in `bank-import-lines.test.ts` (`fetch` never called, AI queue and samples empty) |
| Removed within 90 days, and at once on request | `apps/api/test/bank-check-purge.test.ts`, `bank-check-delete.test.ts` |
| Picked up on another device | `bank-import-view.test.ts`, and `e2e/picture-import.spec.ts` |

Passwords belong to statement PDFs (step 4); the server already refuses such a field.

- [ ] **Step 1: Write both specs.** `picture-import.spec.ts`: read two overlapping pictures, 5 missing of 12, save one, one as Other, one paid back, open the audit; sign in as the same person in a second browser context, open the check from the import page without a reader, find the lines left over as waiting in the inbox, and finish one there; undo, and find balances and debt as before; delete a second check and see it gone in both. At 375px and 1280px.
- [ ] **Step 2: Prove the privacy test can fail:** add `balanceAfter` to `lineForServer` on purpose, see it FAIL, take it out again.
- [ ] **Step 3: Run** `npm run e2e -- e2e/picture-import-privacy.spec.ts e2e/picture-import.spec.ts e2e/spreadsheet-import.spec.ts e2e/inbox.spec.ts`, then `npm test`, `npx nx run-many -t typecheck --skip-nx-cache`, `npm run lint`. Expected: PASS.
- [ ] **Step 4: Phone check in the real app**, made-up pictures, on the test address:

| Phone | Pass | Otherwise |
|---|---|---|
| Samsung S26 Ultra, Chrome (Full) | 10 pictures in a row, no crash, at most 4 s each | Fix before merging |
| iPhone, Safari (Light) | 10 in a row twice (or the limit from Task 3), no reload, at most 10 s each; the second visit downloads nothing | Lower `maxPictures` to 5 and test again. Still failing: reason `device` for iPhone and iPad, say so to the owner, and merge for Android |

- [ ] **Step 5: Critique, then audit** the new screens with the `impeccable` skill and fix the findings.
- [ ] **Step 6: Commit** `test(import): prove what leaves the device and what does not`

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

**Decided:** accept `image/*,video/*`; pictures and one recording can't be mixed; a recording over 3 minutes is refused with "Record at most 3 minutes at a time" / "Mỗi lần quay tối đa 3 phút". A file the browser can't play gives "Couldn't open this recording. Screenshots work too." / "Không mở được video này. Bạn có thể dùng ảnh chụp màn hình." Frames then go through the same path as pictures; for each line the reading from the sharpest frame wins. A break whose balances still add up is no gap; without balances it is one. The hub row becomes "Ảnh hoặc video" / "Pictures or video", and `private` starts with "Ảnh và video được đọc ngay trên máy này và không được tải lên." / "Your pictures and videos are read on this device and are not uploaded."; the rest stays. The import's kind is `video`. Free each frame's canvas and the video's object URL at once.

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

**Then stop.** Collect the owner's feedback after real use, and only then plan step 3 of the design (receipts, other banks). Bring to that talk: the compared-amounts counts per phone, how often a gap or an unsure line was shown, and how often a check was picked up later.

## Spec coverage

| Design | Task |
|---|---|
| §4 import page | 1, 2, 12, 15 |
| §5 pictures | 3 to 7, 12 |
| §6 matching | 8, 10 |
| §7 missing list, Other | 13, 15 |
| §8 money in from a friend | 11, 13 |
| §9 audit, checked up to | 8, 10, 11, 14 |
| §10 what is kept, deleting it | 9, 10, 12, 15 |
| §11 recordings | 17 to 19. Receipts and statements: later |
| §12 undo, cost, check mode, tests | 10, 11, 14, 16 |
