# One home (B1) and planning on the Recurring page (B5)

Date: 2026-12-19. Status: approved by the owner (2026-12-19).
Source: feature map board (bridges B1 and B5), brainstormed with the owner.
Mockup (clickable Design canvas, owner comments there): https://claude.ai/artifact/FSBR3TEszpYxV46U2v4xMP

## Why

Groups (shared money) and the Spending Book (personal money) feel like two apps. Two things the owner hits:

1. **From the Book home you can't see, group by group, who you still owe**, and getting into a group to add an expense or plan a session means tapping Groups and then picking from the list. The owner mostly uses the same one or two groups.
2. **Planning is scattered and partly hidden.** Budgets, Recurring and Allocation plans are items in the Book's settings menu. Loans are reachable only through Allocation plans (`LoansSection` is rendered only in `AllocPlansScreen`). The owner set up a budget once and now sees it on the home, which is fine. They never open the Recurring page because the entry form can already mark something as repeating, and they set up an Allocation plan once and never used it. The Book home also has **two "waiting" rows** (the inbox row and the pill on the Recurring row), and the Recurring row's count is wrong.

## Decisions taken with the owner

- **Which tab opens first:** the Book home when the Spending Book is on. Today's groups home (unchanged) when it's off. This is already how `/trips` works (`MainScreen`). (Owner, on the board.)
- **No new "Your groups" block on the home.** The Groups tab already lists groups. Instead **the People page (`/people`) is reused and improved**: it groups balances by group, and each group opens directly from there. (Owner.)
- **People page gets a "By group / By person" switch.** It opens on By group, and the last choice is remembered. (Owner.)
- **Allocation plans become an advanced kind of recurring rule** and move onto the Recurring page. (Owner.)
- **Loans are repeating payments** and move onto the Recurring page. (Owner.)
- **Move Allocation plans as they are now. Redesigning the payday-plan journey is a separate, later piece of work.** (Owner.)
- **One review row on the Book home.** The waiting part of the Recurring row merges into the existing review row (`Chờ xem lại`), and its number must be right. (Owner.)
- **Settling up in a group already records the money leaving the wallet** (B3 already works; no change here).

## Goals

1. From the Book home, one tap (the People row) shows who you owe and who owes you, **per group**, and one more tap opens that group.
2. One place for all repeating money: the Recurring page holds rules, payday plans and loans.
3. One "waiting for you" row on the Book home, with a count that equals what the review page lists.
4. The first tab has one stable name and icon.

## Non-goals

- Redesigning the payday-plan (allocation) journey: a later session.
- Moving term deposits: they stay with wallets, as today.
- Budgets: no change (still on the home once one exists; still in the settings menu).
- B9 "One add flow" (start with the amount, then choose me / a group / a person): designed separately. This work must not get in its way (see "The + button").
- Any change to group screens, guest links or pay pages.

## Anti-goals (a failure even if it works)

- **Personal-money clutter for people who never turned on the Book.** With the Book off, nothing from this spec that belongs to personal money may appear (no review row, no Recurring, no loans, no Book wording). The People page change (By group / By person) is group money, so it applies to everyone.
- A second list of groups competing with the Groups tab.
- Any extra database reads per screen beyond what the People page and Recurring page already fetch (free-plan D1 read budget). By-group data must come from what `usePeopleTotals` / the ledger already loads, or from one cheap addition, never from one request per group.
- Losing a test hook: keep the `fsl-*` classes and `data-testid`s that tests select on (`book-inbox-row`, `book-inbox-count`, `book-recurring-row`, `book-people-row`, `person-row-*`, `loans-section`, …). New elements get new ones.

## B1: one home

### Book home (Book on), `MainScreen` / `SpendingBook.tsx`

Mockup artboard 1.

- **The layout stays as today**: totals card, then the grouped list (review row, People row, Reports, Event, Recurring), Budgets, Recent.
- **The People row** (`book-people-row`) stays and still links to `/people`. Its second line names where you owe when you owe something. The mockup shows "Bạn nợ 75.000₫ ở Cầu lông T5". With more than one group, the builder picks the wording (for example "in 2 groups") and marks it `// REVIEW`.
- **The review row** (`book-inbox-row`): see B5 below.

### First tab name and icon (`AppNav.tsx`)

- Always the **home** icon with the label `nav.home`, whether the Book is on or off. `nav.book` is no longer used in the nav. (My call; the owner saw it in the summary and didn't object.)
- The Vietnamese `nav.home` today is "Khoản chi nhanh", which describes the old quick-expense home. Rename it to "Trang chủ" (`// REVIEW`). The English stays "Home".
- The screen title keeps saying "Sổ chi tiêu" when the Book is on, and today's title when it's off.

### The + button

No change: from the Book home it still opens a new personal expense (`/entries/new?type=expense`), and inside a group it adds to the group. B9 will later change what + opens. Nothing here should hard-wire more destinations onto +.

### People page (`/people`, `PeopleOwed.tsx` + `PeopleByPerson` in `PeopleSummary.tsx`)

Mockup artboard 2 (tap the switch).

- **Switch** at the top: "Theo nhóm" / "Theo người" ("By group" / "By person"), a two-option segmented control, each option at least 44px tall.
  - It opens on **Theo nhóm** the first time.
  - The last choice is **remembered on this device** (localStorage), not synced to the account. (My call: a view preference, with no server read or write.)
- **By group:** one white grouped list (`rounded-xl`) per group, no card inside a card:
  - **Top row = the group.** It shows the group's name and your net in that group on the right. The second line shows the group's type (trip / sport) only if that is already in data loaded on this screen (for example a cached `useMyGroups`). Otherwise it shows the number of people with a balance. No extra request just to get the type. (My call; the summary data, `PersonItem`, carries only `tripId`, `tripName`, `kind` and `amount`.) **Your net in a group** is the sum of your balances with each person in that group, which is data already loaded. (My call.) The net shows as: "Bạn nợ" + amount in Lychee (`text-danger`) when you owe, "Nợ bạn" + amount in Leaf (`text-success`) when you're owed. A chevron sits on the right. **Tapping it opens the group** (`/t/<tripId>`). This is the shortcut the owner asked for.
  - **Under it, one row per person** with a non-zero balance in that group: avatar, name, signed amount (+ owed to you / − you owe), the same tones as today. Tapping a person opens their person page (`/people/<key>`), as today.
  - **Order:** groups where you owe first, then groups that owe you. Within each, the larger amount first. (My call; the owner wants "who do I still owe" first.)
  - **Settled groups** (net zero and no person with a balance) are left out. One muted line at the end says that settled groups aren't shown and that all groups are on the Groups tab.
  - A person in two groups appears in both, with that group's amount.
  - "Waiting" payments (today's `p.waiting` → `home.waiting`): `PersonSummary.waiting` is kept per person, not per group. If a waiting item carries its trip id, show "waiting" only on that group's row for the person. If it doesn't, show it on each of that person's rows. Don't change the server just for this. (My call.)
  - **Quick-expense ledger balances** (`PersonItem.kind === 'direct'`) get **their own section, titled "Khoản chi nhanh"**, built like a group: the top row shows your net and opens the ledger (`/t/<ledger.tripId>`, from `useLedger()`), and person rows sit under it. It sorts with the groups by the same owe-first rule, and it's hidden when settled. (Owner.)
- **By person:** today's `PeopleByPerson` list, unchanged (one row per person, net across groups, groups named in the grey line).
- **Empty and loading states:** today's (`home.peopleEmptyTitle` etc.), shared by both views.
- **Where else this list shows:** the groups home (Book off) renders `PeopleTotalCard` + `PeopleByPerson` in its summary. It gets the same switch and By group view, so the two homes don't drift apart. (My call.)

## B5: planning lives on the Recurring page

### One review row on the Book home

Mockup artboard 1, first row of the list.

- `BookInboxRow` counts **every item in the review page's (`/inbox`) main list**: card captures and recurring/planned items waiting for confirmation. Each payday-allocation transfer counts as one, because `/inbox` lists each `alloc_transfer` as its own row. Captures marked not-a-payment (`meta.notPayment`) don't count, because `/inbox` puts them in a separate "not payment" section.
- **The rule that matters:** the number on the home equals the number of items in the review page's main list.
- **How to count without an extra expensive read** (my call): the home keeps using `/api/me/personal/planned` (one query, waiting items only), not `/inbox` (up to 14 queries). Put one pure function in `@cc/core`, for example `reviewCount(plannedItems)`, that applies the same rules the `/inbox` server code uses to build its main list. The home uses it. An API test seeds captures (normal and not-a-payment), waiting recurring items and a payday batch, then checks that `/inbox`'s main-list length equals `reviewCount` of `/planned` for the same data. If the rules can't be matched from `/planned` alone, the fallback is to add a `reviewCount` field to the `/planned` response, computed on the server with the inbox's rules.
- The row's second line may say what's inside, for example "3 giao dịch thẻ · 2 khoản định kỳ" (`// REVIEW`).
- It shows when that count is above zero, and only once the person has a wallet (as today).
- The pill turns Turmeric (`warning`) when anything has waited more than 3 days, as today.
- **The Recurring row** (`BookRecurringRow`) **loses its waiting pill**. Its second line summarises what the page holds (rules, payday plans, loans; for example "3 quy tắc · 1 kế hoạch lương · 1 khoản vay", `// REVIEW`). The builder may keep today's "next 30 days" line if it reads better. It stays the Book home's way into the Recurring page.

**The wrong count today** (checked by the reviewer; `/planned` already returns only waiting items):
- The Recurring row's pill leaves out captures.
- It counts a payday batch as one item, while `/inbox` lists each transfer.
- `BookInboxRow` counts not-a-payment captures, which `/inbox` keeps out of its main list.

So neither number matches the review page. The single `reviewCount` above fixes all three.

### The Recurring page (`/recurring`, `RecurringScreen.tsx`)

Mockup artboard 3 (tap + in the header).

Top to bottom:
1. Today's summary of what goes out in the next 30 days. Loans are **not** added in this work: `ContractLoanView` has no next-payment amount, so including them means computing it from `payments`. Leave that as a follow-up. (My call; the mockup's total is illustrative.)
2. **Quy tắc (rules):** today's rules list, unchanged.
3. **Kế hoạch ngày lương (payday plans):** today's Allocation plans list, with a small "Nâng cao" (advanced) label. Each row opens today's plan screen (`/allocation/plans/...`) unchanged. With no plans, the section shows one muted line plus a link to create one (or is hidden; builder's call).
4. **Khoản vay (loans):** today's `LoansSection` (rows open `/loans/<id>`, add goes to `/loans/new`), moved here.

- **Header "+"** opens a small menu with three choices: Quy tắc mới (new rule, today's create flow), Kế hoạch ngày lương (today's new-plan flow), Khoản vay (`/loans/new`).
- If today's page has its own "waiting to confirm" section, it becomes **one link row to the review page** with the same count as the home. Waiting items are confirmed in one place only.
- **`AllocPlansScreen`** no longer renders `LoansSection`. Keep its routes: deep links and the Reports → allocation back link (`/reports?view=alloc`) must still work.

### Book settings menu (`PersonalSettingsMenu.tsx`)

Mockup artboard 4.

- **Remove** the Recurring and Allocation plans items. (My call: both now live on the Recurring page, which the home links to.)
- Keep: wallets, categories, assets, tags, budgets, capture keys, import, and the group-category and count-loans switches.

## Platforms

- **Web, PWA and Zalo Mini App:** the same screens. Nothing here uses `usePlatform()`. The Mini App header (left-aligned title, capsule clearance) applies as it does everywhere.
- **Phones first (375px).** From `lg` (1024px, layout A) the People page and Recurring page stay single-column inside the wide frame, unless an existing wide layout says otherwise. The Book home's wide layout keeps today's split (`wideMain` / `summary`).

## Copy

Vietnamese first. Every new string gets a `// REVIEW` marker in `libs/web/i18n/src/vi.ts`, plus an English entry. New strings: the switch labels, the group row's "Bạn nợ" / "Nợ bạn" (reuse existing keys where they exist), the settled-groups line, the review row's second line, the Recurring row's second line, section titles "Kế hoạch ngày lương" and "Nâng cao", and the + menu items with their one-line hints. `nav.home` becomes "Trang chủ".

## Tests (for the plan)

- People page: the switch defaults to By group, remembers its choice across a reload, and By group orders owe-first and hides settled groups. The group row links to `/t/<id>`. Ledger (`direct`) balances show as a "Khoản chi nhanh" section that links to the ledger.
- `reviewCount` unit tests: normal captures, not-a-payment captures (not counted), waiting recurring items, and a payday batch (each transfer counted). Plus the API test that `/inbox`'s main-list length equals `reviewCount` of `/planned` for the same seeded data.
- Recurring page renders the rules, payday plans and loans sections, and its + menu has the three choices. `AllocPlansScreen` no longer renders `loans-section`.
- Settings menu no longer lists Recurring or Allocation plans.
- AppNav: the first tab is `nav.home` with the home icon whether the Book is on or off.
- Book off: no review row, no Recurring row and no loans anywhere on the groups home (personal-clutter guard).

## Left to the builder

- Exact component split (for example a `PeopleByGroup` component beside `PeopleByPerson`), and the localStorage key name.
- How the by-group data is derived, provided it adds no per-group requests.
- Section empty states on the Recurring page.
- Whether the Recurring summary includes loans (see above).

## Implementation notes (build, 2026-12-19)

- **The Recurring page has no waiting section** (owner, on the test site: it duplicated the review row). Known gap: `/inbox` has no special buttons for check-ins (keep / pause a rule), rule suggestions, paused-rule notices or the payday batch confirm screen, so those are plain rows there until `/inbox` learns them (follow-up).
- **People, By person:** the "Nợ bạn" / "Bạn nợ" labels above its two lists are now visible (owner asked why the gap was there).
- **Back targets:** the loan screens go back to `/recurring`. The payday-plan screen goes back to `/recurring` when opened from there, otherwise to Reports as before.
- **`alloc.plansTitle`** is now "Kế hoạch ngày lương" (`// REVIEW`), so the plan screen and its section on the Recurring page share one name.
- **The Recurring row on the Book home** keeps its rule count and next-30-days line. With no rules, it reads "Quy tắc lặp lại, kế hoạch ngày lương và khoản vay" instead of a per-item count, which would have cost the home two more requests.
- **Copy clash for review:** "Khoản chi nhanh" is both the groups-home title (Book off) and the ledger section on the People page.
