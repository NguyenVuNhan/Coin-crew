# Manual Testing Seed Cheat Sheet

Quick reference for every seed script, seeded group, direct link, and test scenario in this repository.

## Commands

| Command | Target DB | What it seeds |
| --- | --- | --- |
| `npm run seed:local` | Local dev D1 (`apps/api/.wrangler`) | Person-history fixtures (S1–S18) **and** `Cầu lông CN (seed)` for every signed-in user (`owner`) |
| `npm run seed:local -- --reset` | Local dev D1 | Deletes all `seed-%` rows (including attendance tables) and re-seeds cleanly |
| `npm run seed:local -- --dry-run` | — | Prints generated SQL (owner details redacted) without modifying D1 |
| `npm run seed:local -- --from <checkout>` | Local dev D1 | Copies real signed-in users from another checkout's local D1, then seeds |
| `node scripts/seed-recent-people.mjs` | E2E D1 (`apps/api/.wrangler/e2e`) | 60 users, 30 trips, 300 participants; benchmarks `/api/me/people` & `filterRecentPeople()` (requires `npm run e2e:server -w @cc/api`) |

> **Note:** Local dev seed IDs are prefixed with `seed-<o>-`, where `<o>` is the first 8 alphanumeric characters of your signed-in `users.id`. On the first Home load after a reset, refresh once if some seed groups haven't appeared yet (Home rebuilds at most 4 groups per load).

---

## Which Group / Ledger to Open

| Name | ID / Preset | Use it to test |
| --- | --- | --- |
| **Cầu lông CN (seed)** | `seed-<o>-att-club` (`sport`) | Attendance reliability (7 planned → billed sessions), turnout estimate (`5 / 7`), "Look who's back", Wanted poster, and all 4 Crew awards cards |
| **Cầu lông T5 (seed)** | `seed-<o>-caulong` (`sport`) | Attendance start-up delay (`1` session < `5` → everyone shows as `new`); transfer rounding to `1.000₫` (**S15**) |
| **Your Personal Ledger** | `seed-<o>-ledger` (`direct`) | Settled-stretch trimming (**S1**), waiting payment (**S2**), disabled expense (**S3**), other person paid (**S4**), you owe someone (**S5**), merged guest (**S6**), long 25-item scroll (**S8**), old personal-page loan "Cho Dũng mượn" 500.000₫ (new entry page: `docs/manual-testing/new-entry-split.md`) |
| **Khoa's Ledger** | `seed-<o>-khoa-ledger` (`direct`) | Viewing an expense in someone else's ledger tagged *"In Khoa's expenses"* (**S7**) |
| **Hội An (seed)** | `seed-<o>-hoian` (`trip`) | Group + quick expenses combined on An's page (**S9**), "You pay" QR + *"See history with Dũng"* (**S14**), settled member redirect (**S16**) |
| **Đà Lạt (seed)** | `seed-<o>-dalat` (`trip`) | Named transfer reroute gap block (**S10**), pending guest approval (**S11**), guest view immutability (**S17**) |
| **Phú Quốc (seed)** | `seed-<o>-phuquoc` (`trip`) | Unnamed transfer reroute gap block (**S12**) |
| **Nha Trang (seed)** | `seed-<o>-nhatrang` (`trip`) | Transfer reroute with `0₫` direct two-way lines (**S13**) |
| **Thượng Hải** | `seed-<o>-shanghai` (`trip`, `multi_currency = 1`) | Multi-currency expenses (`CNY` bank total & rate, `JPY` exact split, `VND`-only) + partial payment |

---

## Direct URLs (replace `<o>` with your 8-char owner tag)

- **New plan (Attendance turnout card):** `/t/seed-<o>-att-club/expenses/new?mode=planning`
- **Crew awards:** `/t/seed-<o>-att-club/awards`
- **S16 — Settled member in group (Giang):** `/people/in/seed-<o>-hoian/seed-<o>-hoian-giang`
- **S17 — Guest group link (Đà Lạt, pick Hà in private window):** `/j/seed-<o>-dalat-g`
- **S18 — Public request link (An, open in private window):** `/r/seed-r-<o>-an00000000000000`
- **Thượng Hải (multi-currency):** `/t/seed-<o>-shanghai` (guest link: `/j/seed-<o>-mc-g`)
- **Direct gold buy and direct deposit (paid from Techcombank):** `/transactions` and the wallet pages; checklist `docs/manual-testing/wallet-decides.md`
- **Nhận tên (claim a name while signed in):** `/j/seed-<o>-claim-g` (you are not in it; checklist `docs/manual-testing/claim-identity.md`)

---

## Attendance Reliability & Crew Awards (`Cầu lông CN (seed)`)

With all 7 members selected on a plan, the turnout card reads **5 / 7** (`sure: 4`, `unsure: 2`, `flaky: 1`). Saving a new plan or bill in `Cầu lông CN (seed)` counts any uncounted sessions and updates scores.

| Member | Sessions S1–S7 | Presence / Reliability | Labels & Flags | Turnout Bucket |
| --- | --- | --- | --- | --- |
| **You (admin)** | Planned 7/7, played 7/7 | 86 / 96 | `regular` | Sure |
| **An** | Planned 7/7, played 7/7, guests in S5–S7 (`guest 3.24`) | 86 / 96 | `regular`, `topGuest` | Sure |
| **Bình** | Planned 7/7, played S1–S2, no-showed S3–S7 | 2 / 4 | `rare`, `flaky` | Often no-show |
| **Chi** | Planned 7/7, no-showed S5–S6, returned S7 | 40 / 54 | `wantedStamp` (Wanted poster) | Unsure |
| **Dũng** | Played S1, skipped S2–S6, returned S7 (gap 5) | 10 / 80 | `rare`, `back` ("Look who's back") | Sure |
| **Hà** | Planned 7/7, played S1, S3, S5, S7 | 32 / 51 | — | Unsure |
| **Giang** | Joined S6–S7 (2 sessions seen < 5) | 43 / 84 | `new` | Sure (newcomer) |

### Checklist

- [ ] **New plan → Turnout card.** Open `Cầu lông CN (seed)` → **New plan** (`/t/seed-<o>-att-club/expenses/new?mode=planning`). Expect: **"Likely to actually come"** card under the schedule, with sure (teal), unsure (light teal), and often no-show (grey) segments.
- [ ] **See who & Look who's back.** Tap **"See who"** on the turnout card. Expect: each member's labels and scores matching the table above, and **Dũng** highlighted for **"Look who's back"** (tapping it leaves the plan form).
- [ ] **Crew awards.** Open `Cầu lông CN (seed)` → **Crew awards** (`/t/seed-<o>-att-club/awards`). Expect all 4 animated meme cards: **Award night** (regular / top guest / flaky), **Wanted poster** (Chi), **Folk verse**, and **Stadium board**.
- [ ] **Card actions.** On Crew awards, tap **Replay** (re-triggers animation), **Save** (downloads image), and **Share** (produces share image).
- [ ] **Start-up delay (< 5 sessions).** Open `Cầu lông T5 (seed)` → **New plan** → **See who**. Expect members to show as `new`.

---

## Person History Scenarios (`S1–S18`)

Full checklist: [person-history.md](./person-history.md)

| Scenario | Where | What to expect |
| --- | --- | --- |
| **S1** | Home → An → Quick expenses | Settled Lunch + confirmed payment hidden; Taxi + S2–S4 shown |
| **S2** | Home → An → Quick expenses | `−50.000₫` with **Waiting** pill (`says_paid`), counted in total |
| **S3** | Home → An → Quick expenses | Boat (`200.000₫`) crossed out in grey, excluded from total |
| **S4** | Home → An → Quick expenses | Coffee (`−45.000₫`) paid by An |
| **S5** | Home → Dũng | **You owe 200.000₫** in Lychee; Quick expenses `−200.000₫` |
| **S6** | Home → An → Quick expenses | Snack (`+60.000₫` from merged `An (cũ)`) included in **+130.000₫** total |
| **S7** | Home → Khoa → Quick expenses | Fuel (`−100.000₫`) tagged *"In Khoa's expenses"* |
| **S8** | Home → Chi → Quick expenses | 25 snacks, newest first, scrollable without trimming |
| **S9** | Home → An | Quick expenses (`+130.000₫`) + Hội An (`+100.000₫`) = **+230.000₫** |
| **S10** | Đà Lạt → Bình → You (`210.000₫`) | Sheet shows `300.000₫` between you, *"90.000₫ moved to Minh to save transfers"* |
| **S11** | Đà Lạt → Bình sheet / Approvals | Ice cream (`+100.000₫`, `pending`) in grey, not counted; also in approvals card |
| **S12** | Phú Quốc → Bình → You (`200.000₫`) | Sheet shows `400.000₫` between you, unnamed *"changed this to 200.000₫"* |
| **S13** | Nha Trang → Bình → You (`300.000₫`) | Gap block only (`0₫` direct lines), no crash |
| **S14** | Hội An → You → Dũng (`200.000₫`) | Expands in place to QR with *"See history with Dũng"* |
| **S15** | Cầu lông T5 → Chi → You (`125.000₫`) | Between you `125.300₫`, *"Rounded to 1.000₫"* |
| **S16** | `/people/in/seed-<o>-hoian/seed-<o>-hoian-giang` | Redirects to Giang's page showing nothing open |
| **S17** | `/j/seed-<o>-dalat-g` (private window, Hà) | Transfer rows expand to QR only, no person-page links |
| **S18** | `/r/seed-r-<o>-an00000000000000` (private window) | **230.000₫** request page, *"What this covers (2)"*, no 3rd parties named |

---

## E2E Recent People Benchmark (`scripts/seed-recent-people.mjs`)

- **Seeded data:** `seed-user-minh` (`e2e-minh`, `minh@example.com`), 60 generated Vietnamese users (`seed-user-01`..`60`), and 30 trips (`Seed trip 01`..`30`) with 10 participants each (300 rows).
- **What it verifies:** Runs 5 `curl` calls to `GET /api/me/people` (asserting `< 0.300s` returning 50 recent people) and 1,000 Playwright `filterRecentPeople()` evaluations (asserting `< 1ms` average).

---

## Sổ chi tiêu (`/transactions`) — search, quick dates, saved copy (#133 / PR #139)

`npm run seed:local` also turns Sổ chi tiêu on for every owner and seeds about 550 entries (ids `seed-<o>-p-…`). It bumps the owner's sync epoch, so every browser copy downloads again in two pages of 500.

| Data | Use it to test |
| --- | --- |
| Wallets `Tiền mặt (seed)`, `Techcombank (seed)`, `Ví đầu tư (seed)` (investment), `MoMo cũ (seed)` (archived), `USD Card` (USD) | Wallet filter; archived wallet history 11–15 months back; foreign-currency entries on VND & USD wallets |
| Sub-category `Cà phê` under `Ăn uống`; the starter categories | Category filter, parent vs sub-category |
| Monthly budget `Cà phê` 300.000₫ (from the 1st of this month) | Post-save budget snackbar: save a 150.000₫ coffee, see `docs/manual-testing/snackbar.md` (#184) |
| Tags `#congtac`, `#giadinh`, `#dulich-dalat`, `#Tết`, `#sinhnhat`, `#hoàn-tiền` | `#` suggestions turning into a chip; tag filter |
| Assets `BTC`, `FPT`, `Vàng SJC` (buys monthly, FPT sold ~95 days ago) | Asset filter, buy/sell rows |
| Notes like `Cà phê sữa đá`, `Bún chả`, `Đổ xăng`, `Lương tháng …` | Accent-free search (`ca phe`, `bun cha`, `do xang`) |
| Entries today, yesterday, 7 and 29 days ago; a Đà Lạt trip ~2 months ago | Quick picks: this week, last week, this month, last month, last 30 days |
| No entries 8–10 months back; `Mua laptop cũ` ~26 months back | Empty-month auto-load; all-time search beyond loaded months |
| Monthly transfers (`Rút tiền mặt`, `Nạp ví đầu tư`), `Cho Minh mượn` (kept out of reports) | Transfer rows, exclude-from-reports |
| Wallets `VCB (seed)` (`VCB`), `ACB (seed)` (`ACB`), `Infina (seed)`, `Tikop (seed)`, `SSI (seed)` + `Thay nhớt` (`120.000₫`, `2026-11-16`) & `Chuyển khoản (đã ghi)` (`2.000.000₫`, `2026-11-19`) | Spreadsheet import (#119): bank-linked wallet suggestions, likely duplicate, `Khác loại` conflict ([spreadsheet-import.md](./spreadsheet-import.md)) |

---

## Android capture inbox items (#121)

Full checklist: [android-capture.md](./android-capture.md)

`npm run seed:local` also adds two waiting capture items per owner (ids `seed-<o>-capture-…`, each with its raw text, kept 60 days):

| Item | Where | Use it to test |
| --- | --- | --- |
| `seed:capture-test` (source `cc.test`, "Thử CoinCrew") | **Chờ xác nhận** | "Thử" pill, dismiss only, no amount box |
| `seed:capture-vcb-unknown` (source `com.VCB`) | **Chờ xác nhận** | Unreadable VCB message shown as needing details |

---

## Activity feed (B4)

Full checklist: [activity-feed.md](./activity-feed.md)

`npm run seed:local` also seeds 8 `personal_activity` rows per owner (`seed-act-<o>-…`) spread over the last 2 days when migration `0055_personal_activity.sql` is applied: linked expense add, edit with **Số tiền** + **Ví** changes, deleted snapshot (**Đã xóa**), income (`+`), transfer (both wallets), import batch (`120` items, 3 preview entries), import undo (`12`), and recurring auto post (**Tự động**).

---

## Sổ chi tiêu — Ngoại tệ (wallet multi-currency)

Full checklist: [wallet-multi-currency.md](./wallet-multi-currency.md)

Seeded within the last 7 days on `Techcombank (seed)` (`VND`) and `USD Card` (`USD`):

- **Lẩu Haidilao** (`Techcombank (seed)`) — `120,00 CNY` at unit rate `3.600₫` (`432.000₫`, `rateMode: 'rate'`, `rateSource: 'manual'`).
- **Trà sữa + quà** (`Techcombank (seed)`) — `560,00 CNY` from bank total `2.017.000₫` (`rateMode: 'total'`, `rate: 3601.7857`, `rateSource: 'manual'`).
- **Taxi** (`USD Card`) — `85,00 CNY` at unit rate `0,13843` (`$11.77`, `rateMode: 'rate'`, `rateSource: 'online'`).

---

## Thượng Hải (multi-currency)

Full checklist: [group-multi-currency.md](./group-multi-currency.md)

Seeded with `multi_currency = 1`, `round_transfers = 1`, and 3 members (**You**, **An**, **Bình**):

- **Lẩu Trùng Khánh** — `185,00 CNY` paid by You, bank total `668.450₫` (`rateMode: 'total'`, rate `3613.243243`), split equally (`61,67` / `61,67` / `61,66 CNY`).
- **Vé tàu cao tốc** — `300,00 CNY` paid by Bình at rate `3.600₫` (`1.080.000₫`), split equally (`100,00 CNY` / `360.000₫` each).
- **Sim 4G** — `300.000₫` VND-only paid by You, split equally.
- **Đồ ăn sân bay** — `1.200 JPY` paid by An at rate `168₫` (`201.600₫`), exact split (`700 JPY` You / `500 JPY` An).
- **Partial payment** — `An → You` `100.000₫` (`confirmed`), so An's pay screen shows the remaining-after-paid line.

---

## Khoản vay (#123)

`npm run seed:local` also seeds the contract-loan planner and saving-wallet fixtures (ids `seed-<o>-loan-…`):

| Data | Value / Details |
| --- | --- |
| **Ví `Quỹ nhà`** | Saving wallet (`kind = 'saving'`, no target goal), balance `310.000.000₫` (start `773.000.000₫` + `3.000.000₫` saved transfer minus 3 seeded payments), linked as a #122 priority fund (`personal_alloc_wallets`, cover `12` months, stress `+2,0%`) |
| **Ví `Quỹ du lịch`** | Saving wallet (`kind = 'saving'`) with target goal (`personal_saving_goals`): `30.000.000₫` by ~6 months from seed date (start balance `10.000.000₫`) |
| **Loan 1: `Techcombank – HĐ chính`** | Principal `2.800.000.000₫`, `2024-03-15` → `2046-03-15`, yearly interest on `25/12`, free principal, `min_principal_per_year = 100.000.000₫`, `shorten_on_prepay = 1`, rate `9,5%` (`7,0% + 2,5%` from start), linked to `Quỹ nhà`. Seeded payments: `266.000.000₫` interest (`2025-12-25`), `150.000.000₫` principal (`2025-12-25`), `50.000.000₫` principal (`2026-11-10`) → **`2.600.000.000₫` remaining** |
| **Loan 2: `Techcombank – HĐ ưu đãi`** | Principal `1.200.000.000₫`, `paid_by = 'other'` ("Người khác trả"), rate `6,5%` (`6,5% + 0%`), not linked to `Quỹ nhà`, excluded from cover and planner |
| **Loan 4: `BIDV – Vay sửa nhà`** | Current-format loan, `200.000.000₫` opening principal 60 days ago; monthly interest `1.500.000₫` in 7 days, yearly `20.000.000₫` + `5.000.000₫` in 20 days. Pay it from `Quỹ nhà` with `docs/manual-testing/wallet-decides.md` §6 |
| **Distribution plan `Lương tháng`** | Current plan (`is_current = 1`), fixed-day trigger on day **26**, percentage lines: `40%` `Techcombank (seed)`, `35%` `ETF`, `25%` `Crypto`, and `personal_alloc_plan_loans` fixed `35.000.000₫` on `Techcombank – HĐ chính` |
| **Saved transfer & waiting group** | One confirmed `alloc_transfer` (`3.000.000₫`, 2 months ago, `loan-int:…`) with its transfer pair, plus one waiting group of 3 `alloc_transfer` items (today) for `/allocation/confirm/seed-<o>-loan-sug-today` |

### What each screen should show

- **Sổ chi tiêu → Kế hoạch → Khoản vay:** Under **Phân bổ**, chip `Lương tháng ✓` (fixed day 26) with its 40% / 35% / 25% lines and `Techcombank – HĐ chính` (`35.000.000₫`, meta `tối thiểu gốc 100.000.000₫/năm`). Adding a loan from **Số cố định mong muốn** (`alloc-adv-fixed`) opens the fixed-line sheet with a **Khoản vay** list (adds as `fixed`, or moves from `percent` via `Chuyển sang …`); adding from **Tỷ lệ mong muốn → Thêm vào kế hoạch → Khoản vay** adds as `percent` (or moves from `fixed`). Under **Khoản vay**, two rows: `Techcombank – HĐ chính` (`2.600.000.000₫` còn nợ gốc, lãi `9,5%`) and `Techcombank – HĐ ưu đãi` (`1.200.000.000₫`, pill `Người khác trả`), plus `+ Thêm`.
- **Loan page (`Techcombank – HĐ chính`):** Hero `2.600.000.000₫` còn nợ gốc + contract end date `03/2046`. **Lãi phải trả 25/12** progress bar against `Quỹ nhà` balance (`310.000.000₫`). **Sắp tới** shows next `25/12` yearly interest estimate (with `Ghi`). **Quỹ nhà** row shows pill `Đủ` (`310.000.000₫` ≥ ~`299.000.000₫` 12-month cover at `9,5% + 2,0%`). **Lãi suất** shows `9,5% = 7,0% + 2,5%`. **Kế hoạch trả nợ** row shows `35.000.000₫/tháng · xong <MM/YYYY>` (or `Chưa đặt` if cleared). **Xem các khoản đã trả** row opens `/transactions?tag=<loan tag id>` filtered to the loan's payments.
- **Kế hoạch trả nợ (`/loans/plans`):** Shows `Mỗi kỳ: 35.000.000₫ (số cố định)` from `Lương tháng` (`Trong kế hoạch "Lương tháng"` + **Sửa trong kế hoạch** link to edit the plan line) and `Gốc tối thiểu: 100.000.000₫/năm`. **Ghi số đã để dành trước đây** button opens a sheet to set `Quỹ nhà` opening balance (`start_amount` / `start_date`). **Tháng này chia** splits into **Để dành lãi** (with deposit maturity hint) and **Trả gốc**. **Xong nợ dự kiến** compares plan vs contract end date and total remaining interest. **Kỳ lãi sắp tới** lists the next two interest dates with `ước tính · ngân hàng quyết định`. Optional **Máy tính nhanh** sheet compares savings interest vs loan prepayment.
- **Saving wallets (`Quỹ nhà` & `Quỹ du lịch`):**
  - `Quỹ nhà` (loan-linked saving wallet): goal card shows closest goal **Lãi phải trả 25/12** against `310.000.000₫` balance + deposit hint, plus a second line for 12-month stressed cover (`Đủ` / `Thiếu …`) and **Cách tính mục tiêu**.
  - `Quỹ du lịch` (target-goal saving wallet): goal card shows `10.000.000₫` against `30.000.000₫` (`Còn thiếu 20.000.000₫`), target date (~6 months out), and `≈ …/tháng`. Editing or creating a saving wallet lets you choose Target (`Đạt {amount} trước {date}`) or Loan (`Quỹ giữ tiền trả nợ`).
- **One saving for two loans** (in `Quỹ nhà`): `40.000.000₫` counting for `BIDV – Vay sửa nhà` and `VPBank – Vay học phí` (current format, `60.000.000₫` principal, `15.000.000₫` yearly payment in 90 days), ending 2 months after it was made 10 days ago. Its own `40.000.000₫` funding row keeps the free balance unchanged.
- **Term deposits in `Quỹ nhà`** (see `term-deposits.md`): two active deposits (100.000.000₫ ending in 5 days, 60.000.000₫ ending 30/12, after the 25/12 bill) and one returned (50.000.000₫, 01/03 → 01/09, interest 1.260.274₫). A 160.000.000₫ funding row (left out of reports) keeps the free balance at ~310.000.000₫, so the loan demos above still hold.
- **Xác nhận phân bổ (`/allocation/confirm/seed-<o>-loan-sug-today`):** Shows the waiting group of 3 `alloc_transfer` items (`Quỹ nhà`, `ETF`, `Crypto`), summary breakdown (interest + principal + assets), inline row editing, checkbox selection, and bulk confirm.
- **`+` Thêm giao dịch (loan row):** Opening from `Ghi khoản trả` (or tapping `+` → **Khoản vay ngân hàng**) pre-selects `Techcombank – HĐ chính` with **Trả gốc / Trả lãi** switch. `Trả gốc` defaults to `Không tính vào báo cáo` + tags `#HĐ-chính #Gốc`; `Trả lãi` defaults to `Tính vào báo cáo` + tags `#HĐ-chính #Lãi` and displays the estimated interest as a hint only.
- **Gợi ý phân bổ (before payday & on day 26):** Bullet-list summary at the top:
  - **Before payday:** `Thu nhập ước tính mỗi kỳ: X (TB 3 tháng)`, `Có thể phân bổ A để dành lãi Techcombank – HĐ chính` (`→ gửi kỳ hạn đáo hạn trước <date>`), `Có thể phân bổ B trả gốc Techcombank – HĐ chính`, the `Quỹ nhà` cover line, and `Có thể phân bổ C vào tài sản` (remaining income split 40% / 35% / 25%).
  - **On day 26 (payday):** `Thu nhập kỳ này: X`, `Phân bổ A để dành lãi …`, `Phân bổ B trả gốc …`, the `Quỹ nhà` cover line, and `Phân bổ C vào tài sản`.
- **Cover line after a rate change:** While `Quỹ nhà` covers 12 months at `+2,0%`, the bullet reads `Quỹ nhà đã đủ 12 tháng lãi (lãi +2%) · không cần thêm`. After a rate hike (e.g. `7,0% + 4,0% = 11,0%`), it flips to `Quỹ nhà · thêm X để giữ đủ 12 tháng lãi (lãi suất mới 11% +2%)`.

### 10-step demo checklist

- [ ] **1. Vào Kế hoạch.** Open Sổ chi tiêu (`/transactions`) → tap **Kế hoạch**. Expect **Phân bổ** (`Lương tháng` with `Techcombank – HĐ chính` `tối thiểu gốc 100.000.000₫/năm`) and **Khoản vay** together on one screen.
- [ ] **2. Ví tiết kiệm (`Quỹ du lịch`).** Open **Quỹ du lịch** (saving wallet). Expect the target-goal card (`10.000.000₫` / `30.000.000₫`, remaining `20.000.000₫`, target date, `≈ …/tháng`). Tap edit to inspect switching between target goal and loan link.
- [ ] **3. Thêm khoản vay.** Tap **+ Thêm** under **Khoản vay** to inspect the loan form (name, principal, start/end dates, yearly/monthly/weekly/custom interest schedule with `every N` interval, `Trả gốc` `NativeSelect` dropdown, `Gốc tối thiểu mỗi năm`, two-part rate, saving-wallet-only fund picker + `Tạo ví tiết kiệm`, `Người khác trả` switch, collapsed `Nâng cao`). Go back.
- [ ] **4. Trang khoản vay.** Tap `Techcombank – HĐ chính`. Expect hero `2.600.000.000₫`, **Lãi phải trả 25/12** progress against `Quỹ nhà` (`310.000.000₫`), **Sắp tới** (`25/12` interest), **Quỹ nhà** (`Đủ`), **Lãi suất** (`9,5% = 7,0% + 2,5%`), **Kế hoạch trả nợ** (`35.000.000₫/tháng · xong …`), and **Xem các khoản đã trả** (opens `/transactions?tag=…` showing the 3 seeded payments).
- [ ] **5. Kế hoạch trả nợ.** Tap **Kế hoạch trả nợ** (`/loans/plans`). Verify `Mỗi kỳ: 35.000.000₫ (số cố định)` (`Trong kế hoạch "Lương tháng"`), `Gốc tối thiểu: 100.000.000₫/năm`, **Ghi số đã để dành trước đây**, **Để dành lãi** + deposit maturity hint + **Trả gốc**, **Xong nợ dự kiến**, and **Kỳ lãi sắp tới**. Tap **Sửa trong kế hoạch** to inspect or move the loan line on `Lương tháng`.
- [ ] **6. Gợi ý phân bổ & Xác nhận chuyển khoản.** Open **Gợi ý phân bổ** for `Lương tháng` before payday to verify the `TB 3 tháng` estimate bullets (`Có thể phân bổ …`), then trigger/open on day 26 to verify `Thu nhập kỳ này` (`Phân bổ …`), with remaining amount split 40% / 35% / 25%. Also open the waiting group at `/allocation/confirm/seed-<o>-loan-sug-today` (or from **Định kỳ** / **Sổ chi tiêu**) to inspect the 3-transfer bulk confirm page.
- [ ] **7. Ghi khoản trả.** Back on `Techcombank – HĐ chính`, tap **Ghi khoản trả** (or a **Sắp tới** row). Confirm the `+` entry screen opens with `Techcombank – HĐ chính` selected, switch between **Trả gốc** and **Trả lãi**, enter an amount, and save.
- [ ] **8. Giao dịch tạo ra.** Open the created transaction in `Quỹ nhà` / Sổ chi tiêu (or via **Xem các khoản đã trả**) and check **Báo cáo**: principal payment carries `#HĐ-chính #Gốc` and is excluded from reports; interest carries `#HĐ-chính #Lãi` and counts in reports.
- [ ] **9. Lãi suất đổi.** On `Techcombank – HĐ chính`, tap **Lãi suất** (`✎`) and add a rate change (e.g. `7,0% + 4,0% = 11,0%`). Expect **Quỹ nhà** flipping from `Đủ` to `Thiếu …`, and **Gợi ý phân bổ** updating the cover bullet to `Quỹ nhà · thêm … để giữ đủ 12 tháng lãi`.
- [ ] **10. Quỹ nhà.** Tap **Quỹ nhà** from the loan page. Expect the goal card with `Lãi phải trả 25/12` progress, 12-month stressed cover (`Đủ`/`Thiếu …`), and **Cách tính mục tiêu** to adjust cover months or stress margin (`+2,0%` → `+3,0%`) and see the target recompute.

### Resetting a local DB that applied an older loan migration

The loan tables now live in `0046_personal_contract_loans.sql`. Local DBs that applied an earlier `0046` (or `0043`/`0044`) must be reset (same steps as above):

1. **Full local reset (recommended):**
   ```sh
   rm -rf apps/api/.wrangler/state
   npx --workspace=@cc/api wrangler d1 migrations apply fsl --local
   npm run seed:local
   ```
