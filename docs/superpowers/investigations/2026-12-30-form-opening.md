# Opening a new expense on a phone · 30 December 2026

The largest repeatable gain came from downloading the next route's code while the book or trip was idle. With 150 ms added to requests in plain Chrome, personal entry improved in all seven pairs and group entry improved in five. A tap before the import starts still takes the normal path.

## First opening

Milliseconds, median / worst of seven alternating before → after pairs per row. The last column is the median of the seven individual differences. Positive values mean faster after. The amount control is the first common target. On touch phones the personal form hides the note until the amount keypad closes.

| Form | Source | Delay | Before | After | Paired saving |
|---|---|---:|---:|---:|---:|
| Personal | Browser | 0 | 499/1635 | 420/1175 | 104 |
| Personal | Browser | 150 | 902/1116 | 489/891 | 299 |
| Personal | Worker | 0 | 437/596 | 362/594 | 55 |
| Personal | Worker | 150 | 601/833 | 550/901 | 80 |
| Group | Browser | 0 | 504/806 | 482/529 | 85 |
| Group | Browser | 150 | 754/1755 | 522/808 | 286 |
| Group | Worker | 0 | 441/1111 | 434/672 | 42 |
| Group | Worker | 150 | 553/1497 | 622/875 | 94 |

## Where time went

Two separate instrumented baseline openings at +150 ms illustrate the sequence. Chrome tracing and a temporary production React render probe add overhead. These are examples, not additive cost estimates.

* Personal — EntryPage finished downloading at 258 ms. The last of 11 JavaScript files finished at 416 ms, in a second wave on local HTTP/1.1. Module top-level code ran at 443 ms. React called EntryPage at 460 and 765 ms, spending 97 and 15 ms inside those calls. AmountField took 4 ms, the closed CurrencyRateSheet, wallet and asset picker functions together about 11 ms on their first calls. Two root commits at 639 and 796 ms preceded the visible keypad at 809 ms.
* Group — Four files finished by 245 ms. ExpenseForm's module body ran at 260 ms. The route rendered once for 6 ms, ExpenseFormContent once for 49 ms. The closed category, split and date components took about 9, 8 and 4 ms. There were five root commits at 482, 642, 664, 676 and 681 ms, including child updates. The amount and title appeared by 694 ms.
* V8 reported about 138 / 137 ms in CompileCode events across the two interactions, including lazy compilation during rendering. ParseFunction accounted for about 69 / 64 ms and overlaps compilation. Layout took 26 / 76 ms. Module evaluation itself was small. Pre-importing cannot remove first render or all first-use compilation.
* The app showed no intermediate skeleton or opening animation. During a separate touchscreen tap with fresh API responses held for three seconds, the Add control disappeared in the same frame that the amount appeared. Personal first / repeat took 944 / 209 ms before and 468 / 196 after. Group took 699 / 241 before and 446 / 155 after. Cached account and trip data sufficed. Personal fonts were ready and the group field appeared while fonts were still loading.
* The category drawer is a separate interaction. At +150 ms its first intersection with the viewport was at 358 / 616 ms for personal / group. The bottom edge reached the viewport within one pixel at 760 / 967 ms. Chrome reported 500 ms fade and slide animations. The initial route does not wait for a drawer.

## Startup and overview

Time from navigation to first contentful paint (FCP), then to the book total card or the trip Add link. Each cell shows before → after, median / worst in ms.

| Form | Source | Delay | FCP | Overview |
|---|---|---:|---:|---:|
| Personal | Browser | 0 | 1384/3280 → 1412/2756 | 2055/5401 → 2259/3859 |
| Personal | Browser | 150 | 2972/3296 → 3252/3332 | 4067/4623 → 3932/4569 |
| Personal | Worker | 0 | 1048/2204 → 1000/2000 | 2029/4590 → 2071/2734 |
| Personal | Worker | 150 | 1372/1728 → 1156/1740 | 2415/3185 → 2163/3072 |
| Group | Browser | 0 | 1040/2252 → 956/2492 | 1692/3334 → 1640/2815 |
| Group | Browser | 150 | 2932/3036 → 2660/3656 | 4056/4270 → 3645/4505 |
| Group | Worker | 0 | 784/2184 → 768/1124 | 1549/4058 → 1309/2371 |
| Group | Worker | 150 | 880/3692 → 816/1200 | 1662/5115 → 1613/2256 |

The import started at least 391 ms after the measured overview marker and finished loading the route file before Add in all 56 modified trials. Startup varied in both directions, including a 204 ms higher median for the plain personal overview without delay. The import waits for a wallet or a non-archived member trip, then 500 ms and an idle callback where supported. It skips hidden documents and data saver. The initial index chunk grew from 136.76 to 137.18 kB gzip. Workbox already precaches both forms among 137 entries, 3604.16 → 3604.93 KiB overall. A controlled page used the service worker with zero transferred bytes for the route file. It still had to load modules into the document. The cached results are noisy. For the delayed group case the median time increased by 69 ms even though four of seven pairs improved. There is no reliable claim of improvement for every installed user.

## Method and limits

Production Vite, headless Chrome, 390 × 844 touch, English, 4× CDP CPU throttling, isolated local Wrangler D1, synthetic three-wallet account and two-person trip. Each trial opened a fresh document. Plain contexts blocked service workers and disabled HTTP caching. Cached contexts installed the production worker first. The proxy delayed each local request by 0 or 150 ms, with unlimited throughput. The script activated the visible Add link with DOM click 1.75 s after it became available and sampled layout on animation frames. This measures DOM visibility, not compositor paint. The extra touchscreen check used the final build. The paired build differed from the final one by a text encoding correction in overview labels, seven bytes of JavaScript in total.

Other work ran on this computer during some pairs. Compare within each row. Seven observations are weak evidence about tails, especially for startup, where FCP precedes the import. This does not simulate a real radio, WebKit or a large ledger. The browser can spend bandwidth on forms that are never opened. No save, query or picker code changed.

A next experiment could defer closed picker trees until first use, preserving their exit transitions and focus return. Direct calls above suggest tens of milliseconds at most from those functions, with possible additional savings in descendants. Reducing the remaining first-render delay substantially would require separating the keypad from the rest of the form or changing the loading feedback. The repeat-open timings are an optimistic reference, not a measured gain for either redesign.
