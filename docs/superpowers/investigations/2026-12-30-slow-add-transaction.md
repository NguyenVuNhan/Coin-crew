# Where adding an expense waits · 30 December 2026

**The longest reproducible pause was after tapping Save.** On the phone-sized Chrome run with 4× CPU slowdown and 150 ms extra per request, a typical personal write returned in 322 ms from the tap. The overview appeared at 1,526 ms. In a separate controlled run, keeping the server acknowledgement but letting both refresh paths finish in the background brought that second number from 1,440 to 713 ms. This is a local reproduction. We still need the owner's exact gesture and device to identify their incident.

## Personal expense

Milliseconds, median / worst of five successive entries per column. The first open includes lazy code, the next four reuse it. Small used the delayed 4× condition.

| Phase | Normal | 4× | 4× + 150 ms | Small |
|---|---:|---:|---:|---:|
| Add to visible input | 68/388 | 260/901 | 239/1141 | 235/1091 |
| Add to last opening response finished | 384/576 | 543/1131 | 718/1447 | 670/1305 |
| First keypad digit | 39/44 | 80/110 | 82/93 | 78/100 |
| Note fill | 50/51 | 150/194 | 157/307 | 118/141 |
| Open and choose category | 81/341 | 347/604 | 382/592 | 357/509 |
| Open and choose wallet | 67/100 | 395/428 | 367/467 | 319/416 |
| Date, yesterday, noon, done | 84/261 | 479/649 | 460/632 | 390/547 |
| Save to POST response | 70/85 | 152/179 | 322/393 | 349/418 |
| Save to visible overview total | 854/874 | 1194/2044 | 1526/1688 | 1316/1532 |
| Remaining network activity after overview | 472/1306 | 352/482 | 493/598 | 471/775 |
| Save to last request finished | 1346/2160 | 1587/2346 | 1988/2286 | 1800/2037 |
| Longest main-thread task per entry | 0/50 | 257/290 | 202/281 | 196/246 |


### When the data actually changed

A separate five-save DOM check used today's default date and a unique short note. It watched the overview total card (SpendingBook.tsx:157) for the first appearance of its **final changed text**, and matched the POST's returned entry ID to the recent list (SpendingBook.tsx:515–565, TransactionRow.tsx:406). DOM observation does not verify pixel paint or independently audit accounting. The opening and closing checks used animation-frame polling. All times are median / worst ms.

| Condition | Save to overview | Save to final total | Save to new row | Overview to new row |
|---|---:|---:|---:|---:|
| Normal | 591/695 | 835/972 | 1262/1318 | 598/768 |
| 4× | 972/1210 | 1195/1466 | 1444/1686 | 476/573 |
| 4× + 150 ms | 1301/1405 | 1669/1933 | 1878/2258 | 599/853 |
| 4× + 150 ms, background refresh probe | 543/568 | 1356/1721 | 1153/1538 | 588/1005 |

The background probe cut the median time to the new row by 725 ms but left the old balance visible longer after navigation (median 806 versus 368 ms). Pair faster navigation with the confirmed server result in the cache.

The original fixture copied a future creation timestamp onto many synthetic rows. The recent query sorts on creation time (apps/api/src/personal/list.ts:324), so those rows hid new saves. For this DOM series only, the future creation and update timestamps were moved into the past. The earlier tables measure navigation and request completion independently of row visibility. Compare within each series. Returning sooner needs a local row and balance update to avoid a visibly stale screen.

### One personal save, in order

Trial 3 of the delayed run. Times start at the automated Save action. Request starts include the synthetic delay in the elapsed interval. Response times are headers. Paths below omit the common /api/me/personal prefix where applicable.

* 0–113 ms covered the browser action and submit work. EntryPage.tsx:3713–3730 awaits createEntry.mutateAsync before clearing the draft, offering Undo and finishing navigation.
* 113–335 ms POST transactions, 201. Eight serial D1 calls. For a returning signed-in user the first three are device lookup, session joined to user, then personal settings (libs/api/auth/src/device.ts:34, session.ts:33, personal.ts:10). Session lookup is memoized per request. After JSON validation, load wallet with settings, check category, then commit one batch. The batch advances sync version, inserts the transaction, adjusts the balance, records activity and checks saving goals. Two more reads probe the same category, wallet and similar amount last month then last week. Both missed. The row was already committed during these probes. See apps/api/src/personal/entries.ts:465–493, entryWrite.ts:706–812 and 962, entryReceipt.ts:12, libs/api/db/src/personalSync.ts:35 and planned.ts:412–462. Matching history can trigger more reads and a suggestion. Income also awaits allocation suggestions. Tags, transfers, trades and loan allocations take different branches.
* 356–748 ms the first parallel GETs returned wallets at 561, loans at 710, budgets at 711, tags at 712 and categories at 748. Alongside them group-rows ran 479–834 and sync 484–921. The two syncs overlap. There is no serial loop over every query key.
* libs/web/data-access/src/personalMoney.ts:137–147,403–412 returns a Promise.all from onSuccess. React Query therefore holds the mutation open through both invalidation and requestTxCopySync. financialQueries.ts:15–29 marks wallets, deposits, loans, summaries, lists, details, reports, budgets, holdings and allocation stale. Entry invalidation adds tags, categories, assets, planned items, recurring rules and FX. Only active observers normally refetch. txCopy/hooks.ts:211–223,340–354 also runs listeners, applies the delta and publishes a snapshot. txCopy/sync.ts:22–58 and store.ts:70–86 read all entries and ledger rows before sync and after applying it. An updated copy triggers another unawaited financial invalidation.
* 1123 ms wallets and budgets started again, finishing at 1390 and 1455. At 1353–1358 the overview requested events (1555), tags (1680), planned (1682), financial summary (1720), group-settings (1721), categories (1748), people summary (1843), assets (1844), rules (1845), deposits (1877) and recent transactions (1910). The total was visible by 1550. Last request finished at 1913. That is one write and 20 GETs across overlapping bursts. A debounced dismissed-match read sometimes landed during Save too. The full transactions screen was inactive and marked stale. The recent list and wallet data on the overview are the relevant immediate views.

### D1 cost of each read

Calls count binding operations, including a batch as one round trip. Depth counts sequential stages on the observed path. Every personal endpoint here includes the three checks above. Parallel reads within a stage share a depth. These are warm, ordinary-case traces with a valid trip cache.

| GET | Calls / depth | Work after access checks, in order |
|---|---:|---|
| wallets | 5/4 | Wallets with balances and locked deposits alongside group deltas |
| loans | 12/4 | Nine parallel reads for contracts, rates, fees, payments, figures, draws, settings, anchors and allocations |
| budgets | 6/4 | Budgets, limits and excluded wallets together |
| tags | 4/4 | Tags with use counts |
| categories | 8/8 | Fixed-key check, conditional seed batch, categories, recent uses, visibility |
| group-settings | 6/6 | Same check and batch then settings |
| group-rows | 5/4 | Membership and links in parallel on unchanged copy |
| sync | 10/9 | Version, ledger lookup, trip version, changed entries, tags and FX together, deletions |
| events | 5/4 | Events and groups together |
| planned, dismissed-match | 4/4 each | Planned items or match |
| rules | 5/4 | Rules and tags together |
| assets | 6/4 | Assets, usage and visibility together |
| financial summary | 8/6 | Wallets, group deltas and transaction aggregates together, ledger membership, ledger transactions |
| people summary | 6/4 | Participants, links and nicknames together |
| deposits | 6/6 | Deposits, tags, loan links |
| transactions | 10/7 | Wallets, entries, tags and FX together, then group links, cache and settings together |

The fixed-key batch was present in this seed. When all keys exist, subtract one from each affected read (fixedCategories.ts:18–42, categories.ts:78–120). Full sync pages were deeper, 13–14 stages with chunked tags and FX (sync.ts:70–270). Cold initial account sync was allowed to settle before Add.

Opening goes through libs/web/screens/src/App.tsx:47,148 and screens/EntryPage.tsx:246,399–400,503,1667,2128,2299. The warm trial started ledger, wallets, loans, tags, events, budgets, categories and group-settings within 4 ms of each other. Cached data let the keypad work earlier. First open also loaded EntryPage and sometimes candidates. Ledger and candidates were three calls deep. The keypad, note and pickers did not require a write. A planned-match check followed some edits.

## Group expense

A separate lazy route (App.tsx:69). The signed-in organizer paid for a two-member equal split and picked a wallet. The book was on. Same units and five trials per column.

| Phase | Normal | 4× | 4× + 150 ms |
|---|---:|---:|---:|
| Add to title input | 56/287 | 196/804 | 204/1043 |
| Add to last opening response finished | 238/1210 | 412/1685 | 522/1965 |
| First digit | 34/43 | 80/110 | 81/98 |
| Required description | 50/56 | 176/205 | 195/343 |
| Category | 87/251 | 451/651 | 385/700 |
| Wallet | 84/119 | 446/566 | 371/754 |
| Date and done | 100/263 | 504/520 | 518/623 |
| Save to expense POST response | 73/170 | 149/169 | 303/331 |
| Save to wallet PUT response | 153/253 | 239/255 | 545/560 |
| Save to trip with expense text | 812/894 | 1248/1412 | 1639/2038 |
| Remaining network activity | 115/119 | 99/165 | 254/283 |
| Save to last request finished | 931/1009 | 1338/1533 | 1902/2292 |
| Longest task | 0/0 | 175/230 | 165/245 |

The group return check matched the trip route and expense text, which could also match a prior test row. It measures return to the populated screen. Only the separate personal DOM check verified a unique row ID. Opening reused the trip and refreshed it alongside wallets, tags and categories. Unlike the personal overview, a direct trip start could leave the first full local transaction copy to form open. Five sequential sync pages appeared in the first normal run. The form was usable during this work.

In delayed trial 3, libs/web/groups/src/screens/ExpenseForm.tsx:1465–1507 waited for the following sequence.

1. POST trip expenses at 121–331 ms. Six serial calls, device → trip → session/user → active participant → validation participants → batch inserting expense and shares, bumping trip version and recording activity. See libs/api/auth/src/actor.ts:14, apps/api/src/expenses/routes.ts:822–953 and libs/api/db/src/commit.ts:30. Notification and push dispatch register background work via waitUntil (transactionDispatcher.ts:340 and push/dispatch.ts:160). An additional transaction read started in the trace outside the six blocking stages.
2. PUT personal group-links at 344–560 ms. Nine calls in eight stages, the usual three checks, owned transaction, wallet, existing link, events and event groups together, then one personal batch for version, link, tag replacement, applicable event marks and goals (apps/api/src/personal/groupLinks.ts:138–339). A failed link can leave a valid expense.
3. Two invalidators run together (groups/src/data/tripInvalidation.ts:24, data-access/src/quickShare.ts:46). Both target the trip and group copy. Trip GETs started at 582 and 583 ms and returned at 845 and 1193. Tags ended at 1008, wallets 1112, categories 1190, group-rows 1191 and sync 1203. Wallets refreshed again at 1480–1660, participant detail at 1613–1810 and trip again at 1613–1913. Ten GET responses. The trip screen appeared at 1639.

Trip reads start with the same four actor checks. A warm trip adds cached view, bank details, membership requests, user/merge data and bank details again (9/9). A stale view adds participants, bank details, users, another bank lookup, expenses, shares, locations, view write and balance cache write (18/18). Participant detail after actor checks reads participant, view, participants and bank details (8/8). Personal sync without changed personal rows skips tags/FX (8/8). Wallet and group-row reads rebuilding the trip cache reached 12/7 and 14/8. Each adds membership, parallel participants/transactions/shares/links/link tags, and a cache batch to its ordinary path. Group-rows also reads link and trip cache data together before rebuilding.

## What distance to D1 could change

Hypothetical **added** milliseconds from network travel alone. Neither delay was measured in production. Multiply the critical path depth by 10 or 40 ms. Assume independent requests overlap perfectly, no contention, same cache state and no retries. Actual request scheduling, browser work, SQL and transfer time are additional.

| Path | Serial stages | +10 ms | +40 ms |
|---|---:|---:|---:|
| Personal POST | 8 | 80 | 320 |
| Personal POST then longest refresh (sync) | 17 | 170 | 680 |
| Above then recent list | 24 | 240 | 960 |
| Group POST then link | 14 | 140 | 560 |
| Above then stale trip read | 32 | 320 | 1280 |

The supplied 24-hour snapshot described a 4.4 MB APAC database, replication off, no explicit Worker placement, 6,458 reads and 161 writes. The highest cumulative-time queries averaged under 3 ms inside D1. That supports testing travel time separately. It cannot tell us Worker-to-D1 latency or the owner's route. The device, session and settings checks recur on every relevant request. Counting all calls as serial would exaggerate the delay.

## Controlled changes and recent releases

Five runs per row at 4× and +150 ms. Each variant changed only what the success callback waits for in the delivered production module. Both operations still started. These probes did not implement error handling or update caches optimistically. This series used animation-frame polling for visibility to reduce Playwright polling delay.

| Personal success callback | Save median / worst | Median GET responses | Last network finish median / worst |
|---|---:|---:|---:|
| Wait for both as shipped | 1440/1587 | 20 | 2104/2201 |
| Wait only for invalidation | 1041/1301 | 24 | 2009/2190 |
| Wait only for copy sync | 1479/1567 | 20 | 2078/2173 |
| Wait for neither after acknowledgement | 713/765 | 15 | 1363/1443 |

**Proven** that the combined wait delays navigation. Copy sync alone kept nearly all of the wait. Releasing only sync gained 399 ms but increased requests. Releasing only query invalidation had no clear benefit. The changes interact because navigation changes which queries are active. A lower response count can include aborted requests. It does not prove proportionate server savings.

**Proven** that linking a trip expense adds a second write and additional refresh work. Changing just the wallet choice to “none” took Save from 1639/2038 to 1031/1055 ms and GETs from ten to four. The 608 ms difference includes both the link and its cache work. Skipping a desired link would change financial results.

### Did a December release introduce this?

Compared production builds of c0e83626 (27 December) and 268735b0, including both API revisions on separate local servers. The earlier build used a snapshot of the populated local DB with the newer additive schema. Same personal scenario and frame polling, 4× +150 ms.

| Phase | 27 Dec median / worst | Current median / worst |
|---|---:|---:|
| Add to input | 317/918 | 241/1078 |
| Opening requests | 784/1591 | 723/1528 |
| Amount | 86/128 | 79/99 |
| Note | 134/205 | 125/202 |
| Category | 401/616 | 451/584 |
| Wallet | 336/414 | 354/430 |
| Date | 417/583 | 449/643 |
| POST | 346/413 | 338/363 |
| Save | 1457/1534 | 1440/1587 |
| Remaining network activity | 559/574 | 620/737 |
| Save to last network finish | 2007/2108 | 2104/2201 |

**A newly introduced refresh chain is ruled out.** The ordinary POST, copy sync, invalidation and group save paths already existed. Both runs had eight serial POST stages and 20 median GETs. No large new personal Save delay appeared. Five trials cannot rule out smaller or device-specific regressions.

* #249 (aad3928c), #250 (1421fc8b) and #252 (0afa0853) touched EntryPage deposit defaults, terms and multiple loan links. History is gated by deposit mode at EntryPage.tsx:980–984. The ordinary form did not fetch that history. The lazy chunk grew from 45.03 to 45.42 kB gzip.
* #251 (35487a0b) changes the wallet total filter in libs/api/domain/src/wallets.ts, adding no round trip. #252 did add a sequential loan-link read after deposit tags at termDeposits.ts:486. The trace confirms five stages became six on the overview deposits GET, after the save wait. That is an estimated 10–40 ms on that branch under the travel assumptions.
* #253 (921c0f67) changed hold-to-confirm appearance, #254 (d76f9887) account navigation, #255 (268735b0) loan dates. None changed the measured ordinary write sequence. The group form and invalidators were unchanged, so the historical timing comparison targeted the affected personal path.

## How to interpret the timings

Production Vite builds, installed Chrome headless with touch at 390 × 844, English, local Wrangler and isolated SQLite-backed D1, no live traffic. Static assets came from built files through Playwright, service workers blocked and external requests aborted. Added 150 ms **once** to each intercepted local request, including assets, with unrestricted throughput. CDP CPU throttling affected the browser. Local binding instrumentation recorded SQL shapes, call order and completion stages per request. Logging, Wrangler and HTTP scheduling are substantial local overhead. Live D1, mobile radios, WebKit, Android keyboards, PWA caches and actual CDN throughput may differ markedly.

The synthetic heavy account used the repository personal, loan and deposit fixtures, padded to 2,000 transactions, 15 wallets, six deposits, five loans, one budget and starter categories. Additional rows repeated sample shapes across dates. Seeded balances and histories were synthetic, not an accounting reconciliation. The small account started with two wallets, no history and starter categories. Successful trials accumulated a few more entries. Each series used one browser context and fresh page load, with no concurrent timing runs. Five observations expose large effects but give weak tail estimates.

From a spending book or trip after a network quiet gap, activate the actual navigation control, wait for visible form fields, enter 12000, choose food and the second wallet, choose yesterday (also noon for personal), fill a short description, then Save. Timed actions used DOM click activation or Playwright fill and two animation frames, including selector and automation cost. They exclude human think time, scrolling, pointer recognition and any OS keyboard. The first tables use Playwright visibility checks, which can overshoot paint, especially on a fast run. Opening responses and trailing activity use the last request completion before a 130 ms quiet gap, sampled every 25 ms. Later work can escape this window. The long-task observer covers a whole entry and reports the largest task of at least 50 ms, zero when none. Neither the multi-click picker timings nor fill timings are field INP.

A separate render probe used a React DevTools commit hook on the production build. At 4× +150 ms a first digit spanned one root commit, a category choice ten, a wallet choice seven and typing one extra note character five (medians of five). The extra character took 139/197 ms. These include effects and sheet transitions, and commits can include other components. They do not establish a particular component's render cost. The note lives in EntryPage.tsx:500, with category guessing at 1883 and budget impact hooks at 2299 and 2322. Profile those before isolating any component.

## Ranked findings and choices

The effects overlap. Do not add the savings. Ranking uses visible impact for a repeated personal save, with the separate group path called out.

| Evidence and location | Improvement and expected gain | Size, risk and what changes |
|---|---|---|
| **1. Proven** — post-commit waiting, personalMoney.ts:403–412 and EntryPage.tsx:3713. | Return after POST, seed the saved row from the response and refresh once in the background. Removing the waits alone gained **727 ms measured**. Coalescing duplicate refreshes needs its own test. | Medium, medium. Earlier confirmation and Undo. Cancel stale reads or guard with versions, preserve owner boundaries, reconcile lists and balances, show refresh errors separately from write failures. |
| **2. Proven for groups** — wallet link and overlapping invalidations, ExpenseForm.tsx:1475–1507. | Keep the link, consolidate both invalidators and return after the link succeeds. **Estimated several hundred ms** from the 560–1639 ms interval in the sample. A single server operation could also remove one client round trip, about 150 ms of injected delay. | Medium for refresh, large for combined write, medium/high risk. Faster trip return. Preserve partial-success messaging and retry only the missing link. |
| **3. Proven CPU sensitivity** — entry state and pickers, EntryPage.tsx:500, 5000, 5220. | Profile React commits, then isolate note/keypad state and defer nonessential suggestions or expensive derived views. The 4× versus normal gaps are about 100 ms on note fill and 266–395 ms per picker sequence. **Estimated target** tens of ms per edit. No single component proved responsible. | Medium, medium. Less typing and sheet stutter. Keep validation, amounts, accessibility and save payload synchronous and correct. |
| **4. Proven lazy-load contribution** — App.tsx:47. | Pre-import the entry module at idle on likely entry screens. Five fresh document opens each at 4× +150 measured 659/899 ms without versus 550/620 with pre-import, **109 ms median gain**. This moves work earlier. | Small, low/medium. Faster first Add, extra bandwidth and contention. Measure separately in installed PWA, where precaching may already help. |
| **5. Likely data-volume sensitivity** — txCopy/store.ts:70–86. | Read version metadata alone before delta sync, update the in-memory copy incrementally and avoid redundant invalidations. Heavy versus small delayed Save differed by 210 ms, but wallet, loan, category and request counts also changed. **Estimated** 0–200 ms, low confidence. | Medium/large, medium/high. More consistent saves with long history. Verify reset, deletion, offline changes and account switches. |
| **6. Likely distance multiplier** — entries.ts:465 and planned.ts:412. | Run optional recurring detection after response with reliable handling and deduplication. Combine independent wallet/category validation reads where safe. **Estimated** 20–80 ms for two probes plus 10–40 ms for one serial read under the stated assumptions. | Small/medium, medium. Faster acknowledgement, suggestions may arrive later. Preserve access checks, consistency and handling of edited/deleted entries. |

**More ambitious option — show the entry immediately.** After client validation, insert a pending row with a stable client operation ID, apply a reversible balance delta exactly once and close the form. The estimated additional saving over waiting for acknowledgement is roughly one POST, about 200–300 ms in the delayed test after dispatch. This is a large, higher-risk change. The tested plain POST took the branch without a write receipt (entryReceipt.ts:18–27). Establish server idempotency first. Replace the temporary ID and reconcile against server versions on success. On definite failure undo only this pending operation, restore the draft, explain the failure and offer retry. On timeout keep “Checking” and reconcile by operation ID before retrying. Prevent double taps, ambiguous retries and Undo racing the original write. Start with ordinary personal expenses. A group expense may already exist even if the wallet link fails.

## What would settle the live incident

Capture one slow and one fast example, including device, browser or installed app, connection, app version, entry type, originating screen, first versus repeated Add and the exact gesture. A redacted recording with a clock can distinguish keypad stutter from a spinner or stale totals. With consent, correlate anonymized marks for Add, chunk completion, first input paint, Save, POST, sync/IndexedDB, navigation, row and balance paint with server timing for auth, validation, batch and suggestion probes. Record endpoint classes, cache hit/miss, status and latency only. Exclude notes, amounts, identifiers and cookies. Compare the same phone on Wi-Fi and cellular. The supplied health and page times do not measure authenticated writes. No evidence here attributes the incident to the overnight slow downloads, a particular phone, a deployment, or an outage.
