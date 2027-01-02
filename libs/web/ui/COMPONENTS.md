# What to use

Look here before writing any UI. Work down this order and stop at the first match:

1. An app wrapper or shadcn part below, imported from `@cc/web-ui/components/<name>`.
2. A CoinCrew component: `@cc/web-shared` first (listed at the end), then `libs/web/screens/src/components/`.
3. A shadcn part we haven't installed: look it up, then add it (see "Adding a shadcn part").
4. Only then something new, and say in the PR why 1-3 didn't fit.

`libs/web/screens/src/test/reuse-guard.test.ts` and `ui-components-guard.test.ts` fail on hand-made copies.

## By need

| You need | Use | Not |
|---|---|---|
| White block of rows | `GroupedList` (`bordered` for the hairline) | `rounded-xl bg-card divide-y` |
| A row: icon, title, meta, amount | `ui/item` (`Item`, `ItemMedia`, `ItemContent`, `ItemTitle`, `ItemDescription`, `ItemActions`) | a hand-built flex row |
| A row with swipe or hover actions | `ActionRow` | |
| Pick one, dot beside a label | `ui/radio-group` | `role="radio"` |
| Pick one, whole tile or row | `ChoiceGroup` | `role="radio"` |
| Filter chips | `ui/toggle-group`, `ui/toggle` | |
| Choose a single calendar day | `MonthCalendar` with month and year navigation | |
| Switch views | `ui/tabs` | `role="tab"` |
| Horizontal tabs with a sliding active pill | `GlidingTabsList` with `ui/tabs` | |
| On/off, tick | `ui/switch`, `ui/checkbox` | |
| Dropdown field | `FormSelect`, `FormSelectOption` (wrap `ui/select`) | `<select>`, `ui/native-select` |
| Searchable list | `ui/command` | |
| Text field | `ui/input`, `ui/textarea`, `ui/input-group`, `ui/label` | `<input>`, `<label>` |
| Money typed in | `AmountField` from `@cc/web-shared`, `AmountKeypad` | |
| Money shown | `Amount` | |
| Button or link button | `Button` | `ui/button`, unless an icon-only size is needed |
| Destructive action requiring a 2-second hold | `HoldButton` (with `useHoldKeyGuard`) | |
| Sheet or dialog | `Sheet`, `Modal`, `ActionSheet` | `ui/drawer`, `ui/dialog`, `ui/responsive-sheet` directly |
| Menu, small pop-up | `ui/dropdown-menu`, `ui/popover` | |
| Status or count | `Pill`; `ListModeChip` for "Show all / mine" | `ui/badge` |
| Person | `Avatar`, `AvatarCropModal` | `ui/avatar` |
| Nothing to show | `EmptyState` | |
| Loading | `Skeleton` | `ui/skeleton` |
| Progress of a long task | `ui/progress` | a hand-built bar |
| Error, notice | `InlineError`, `ui/alert` | |
| Undo or confirm message | `Snackbar` | `ui/sonner` |
| Sticky bottom action | `BottomBar` | |
| Icon | `icons` (`Icon`) | |
| Summary card, line, chart | `ui/card`, `ui/separator`, `ui/chart` | |
| App plumbing | `FocusWatch`, `LanguageButton` | |

## Shared CoinCrew pieces (`@cc/web-shared`)

| You need | Use (`components/<name>`) |
|---|---|
| Page with a title bar and navigation | `Screen` |
| A transaction in a list | `TransactionRow`, `GroupTxRow`; `GroupRowSheet` opens a group's row |
| Spent against a limit | `BudgetBar` |
| Pick a wallet, category, currency, bank or asset | `WalletPickerSheet`, `CategoryPicker`, `CurrencyPickerSheet`, `BankPickerSheet`, `AssetPicker` |
| Create or edit a category or asset | `CategoryFormSheet`, `AssetForm` |
| Choose which wallets show an item | `ItemWalletsRow` |
| Who it's for, note, recent categories, type of entry | `ChoAiPicker`, `NoteCombobox`, `RecentCategoryStrip`, `EntryTypeSwitch` |
| Which wallet the money comes from | `CashWalletRow` with `lib/useCashWallet` |
| A planned or suggested entry | `PlannedItemCard` |
| Filter a transaction list | `TransactionFilters`, `FilterPickView` |
| Amount, date or tags in a form | `AmountField` with `AmountKeypadDock`, `EntryDateRow`, `TagInput` |
| Pick an entry date and optional time | `DateTimePickerSheet` |
| Exchange rate, currency mark | `FxRateStrip`, `CurrencyRateSheet`, `CurrencyBadge` |
| Send feedback | `FeedbackButton` |
| Wallet or asset picture | `WalletIcon`, `AssetIcon` |
| Undo after an action | `UndoSnackbarHost` |
| Sign in, save a picture | `SignInSheet`, `SignInButtons`, `SaveImageSheet` |

Helpers (`lib/<name>`): `navHistory`, `tripBase`, `detailsNav`, `scheduleWords`, `categoryIcon`, `categoryLabel`, `walletIcon`, `assetIcon`, `bankApps`, `rowHelpers`.

Move a piece here from `@cc/web-screens` when a second feature needs it, together with its tests: `node scripts/migration/move-modules.mjs <plan.json>` moves the files and rewrites the imports.

## Helpers

| You need | Use |
|---|---|
| Date arithmetic on `YYYY-MM-DD` | `@cc/core`: `parseYmd`, `formatYmd`, `addDaysUtc`, `diffDaysUtc`, `daysInMonthUtc`, `shiftYearMonth` |
| Today, `dd/MM/yyyy` | `@cc/web-util/localDate`: `todayLocal`, `formatDayMonthYear` |
| Money text in a field | `@cc/web-util/amountInput` |
| Search without accents | `@cc/core`: `foldForSearch` |

## Adding a shadcn part

Look it up with the shadcn MCP. If the MCP isn't available, the CLI does the same job. Run it in `libs/web/ui`:

```bash
npx shadcn search @shadcn -q "<need>"
npx shadcn view <name>
yes n | npx shadcn add <name> --yes
```

- `yes n` matters: `add` asks before overwriting a part we already have and would otherwise wait forever. Ours are themed, so the answer is no.
- `add` puts an npm package called `cn` in `package.json` and `package-lock.json`. Undo that, and import `cn` from `../../lib/utils`.
- Make the new file's other imports relative, then add it to the table above.
