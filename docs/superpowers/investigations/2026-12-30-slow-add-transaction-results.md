# Independent phone check · 30 December 2026

**Follow-up · cases 2 and 3 passed on the revised production build.** With IndexedDB unavailable, Save stayed on the form for the full three-second hold. The first overview showed the correct balance and spending, with the recent row following 318 ms later as on the server path. After a separate 12,000₫ save and completed refresh, Undo restored 63,967,000₫ balance, 1,193,000₫ spent and the previous row in one sampled frame while reads were held. Refresh and reload agreed. Cross-tab staleness remains accepted until refresh. Cases 4 and 5 remain separate issues.

Three fresh alternating personal pairs at 4× CPU and +150 ms on the same growing ledger gave these medians for origin/main → fixed. First open took 535 → 338 ms, Save to overview 1,179 → 554 ms, correct balance 1,543 → 554 ms and new row 1,709 → 554 ms. API GETs fell from 20 to 15.

## Original observations

Ordinary warm saves showed the correct figures on the first overview frame in all 14 changed timing trials. Three cases below exposed stale figures until refresh. Successful refresh and reload agreed. I found no lost or duplicated writes.

## Before → after

Median milliseconds or API GET count, seven alternating pairs per row. First open ends at the amount control. Group return requires both the trip and the new expense.

| Form | Delay | First open | Save to overview | Correct balance | New row / trip return | GETs |
|---|---:|---:|---:|---:|---:|---:|
| Personal | 0 | 440 → 386 | 928 → 493 | 1196 → 493 | 1307 → 493 | 20 → 15 |
| Personal | 150 | 569 → 376 | 1203 → 587 | 1577 → 587 | 1745 → 587 | 20 → 15 |
| Linked group | 0 | 454 → 411 | — | — | 1031 → 694 | 10 → 8 |
| Linked group | 150 | 562 → 360 | — | — | 1437 → 1203 | 10 → 8 |
| Unlinked group | 0 | 368 → 355 | — | — | 533 → 441 | 4 → 4 |
| Unlinked group | 150 | 499 → 335 | — | — | 875 → 811 | 4 → 4 |

Production Vite 6052aed2 → 5c01a867, same unchanged local Wrangler API on 18942, isolated D1. Synthetic 2,000 personal entries and 15 wallets at seed, two-person trip, accumulated saves. Sequential fresh headless Chrome contexts, Vietnamese, 390 × 844 touch, 4× CPU, service workers blocked, Playwright served built assets and delayed every local request once. Add after quiet plus 1.75 s. DOM clicks, animation-frame layout samples, 130 ms quiet gap sampled every 25 ms. Used today's date, 12,000₫, unique note, second wallet or no link, default category. This differs from the earlier yesterday/noon sequence. Timings exclude picker work and measure DOM visibility. The two group opening samples precede wallet selection.

## Reproductions

Hold the responses to personal GETs from Save onward while allowing writes through. Amounts below are VND. Paths are relative to `libs/web/`.

1. **High · stale second tab.** Open the book twice in one context. Save 17,000 in B, let it settle, then save 12,000 in still-open A with reads held. A showed 64,073,000 and spent 1,087,000 for over four seconds. Both expenses should give 64,056,000 and 1,104,000. A applied only its own delta to stale data. See `data-access/src/entryCachePatch.ts:359–406` and `data-access/src/txCopy/hooks.ts:72–75`. Main also leaves A idle and stale, but stayed in the form during the hold and first showed correct spending on return, briefly with old balance.
2. **High · no IndexedDB.** Make window.indexedDB unavailable before loading the book. Save a 12,000 expense. Balance fell to 64,044,000 and the row appeared, but spending stayed at 1,104,000 instead of 1,116,000 for 3.7 s. The patch skips the server report used by `data-access/src/reports.ts:287–292,338` when the local copy is unavailable. Main waited through the hold and showed updated spending on return.
3. **High · late Undo.** Save 12,000, let refresh complete, then hold GETs starting at Undo. After DELETE, spending correctly fell to 1,116,000 but the row remained and balance stayed 64,032,000 instead of 64,044,000 for 3.2 s. `data-access/src/personalMoney.ts:465` drops the record. `data-access/src/entryCachePatch.ts:426–430` removes the copy row before skipping the remaining reversal. Main kept all values unchanged while held, then briefly mixed old spending and restored balance.
4. **Medium · both builds.** With no holds, edit 12,000 to 120,000 then delete. Spending reflected 120,000 while balance and row still reflected 12,000. Delete also updated the three separately. A USD 2 expense at 25,000 and a 12,000 loan payment with 2,000 interest similarly exposed new spending before balance and row. Expect each change together. See independent refreshes in `data-access/src/personalMoney.ts:452,479,562`.
5. **Medium · both builds.** Return 500 for every personal GET after successful POST for 11 s. The changed build initially showed the correct values, then retry errors replaced the total and recent row. Main also showed errors. Keep confirmed data visible with the refresh warning. See `screens/src/screens/SpendingBook.tsx:157,561`.

## Other checks

Mixed expense/income pairs and triples with previous responses held, immediate Undo, yesterday, November, tomorrow, wallet and entry exclusions, savings-goal income, new tag with dining subcategory, transfer, immediate full list and wallet navigation agreed after release and reload. Offline and rejected POST kept amount and note in the form. Linked group save debited the selected wallet once. No link and failed link left it unchanged, the latter with the Vietnamese partial-success warning. All three expenses survived reload. Only expected injected HTTP errors appeared in console monitoring. No uncaught exceptions or unhandled rejections observed.
