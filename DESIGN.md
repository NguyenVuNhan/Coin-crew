---
name: CoinCrew (Tiền Đâu)
description: Split group costs with friends and settle up with VietQR; phone first, shared through Zalo, saved to the home screen.
colors:
  primary: "#0f766e"
  primary-foreground: "#ffffff"
  secondary: "#ccfbf1"
  secondary-foreground: "#134e4a"
  theme-pink-primary: "#be185d"
  theme-orchid-primary: "#a21caf"
  theme-sky-primary: "#0369a1"
  theme-indigo-primary: "#4338ca"
  background: "#f6f7f4"
  card: "#ffffff"
  foreground: "#1c1917"
  muted: "#efefeb"
  muted-foreground: "#57534e"
  subtle-foreground: "#78716c"
  accent: "#f5f5f4"
  border: "#e7e5e4"
  input: "#d6d3d1"
  success: "#047857"
  success-soft: "#d1fae5"
  danger: "#be123c"
  danger-soft: "#ffe4e6"
  destructive: "#be123c"
  warning: "#b45309"
  warning-soft: "#fef3c7"
  warning-border: "#fcd34d"
  warning-foreground: "#78350f"
  avatar-1: "#fde68a"
  avatar-1-fg: "#78350f"
  avatar-2: "#bfdbfe"
  avatar-2-fg: "#1e3a8a"
  avatar-3: "#fecdd3"
  avatar-3-fg: "#881337"
  avatar-4: "#bbf7d0"
  avatar-4-fg: "#14532d"
  avatar-5: "#99f6e4"
  avatar-5-fg: "#134e4a"
  avatar-6: "#ddd6fe"
  avatar-6-fg: "#4c1d95"
typography:
  display:
    fontFamily: "Be Vietnam Pro, system-ui, -apple-system, Segoe UI, Roboto, sans-serif"
    fontSize: "1.875rem"
    fontWeight: 700
    lineHeight: 1.2
    fontFeature: "tnum"
  headline:
    fontFamily: "Be Vietnam Pro, system-ui, -apple-system, Segoe UI, Roboto, sans-serif"
    fontSize: "1.25rem"
    fontWeight: 600
    lineHeight: 1.4
  title:
    fontFamily: "Be Vietnam Pro, system-ui, -apple-system, Segoe UI, Roboto, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 600
    lineHeight: 1.556
  body:
    fontFamily: "Be Vietnam Pro, system-ui, -apple-system, Segoe UI, Roboto, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.5
  body-sm:
    fontFamily: "Be Vietnam Pro, system-ui, -apple-system, Segoe UI, Roboto, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.429
  label:
    fontFamily: "Be Vietnam Pro, system-ui, -apple-system, Segoe UI, Roboto, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 600
    lineHeight: 1.429
  caption:
    fontFamily: "Be Vietnam Pro, system-ui, -apple-system, Segoe UI, Roboto, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 400
    lineHeight: 1.333
rounded:
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "20px"
  2xl: "24px"
  4xl: "32px"
  full: "9999px"
spacing:
  "1": "4px"
  "2": "8px"
  "3": "12px"
  "4": "16px"
  "5": "20px"
  "6": "24px"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.primary-foreground}"
    typography: "{typography.label}"
    rounded: "{rounded.full}"
    padding: "0 20px"
    height: "44px"
  button-primary-hover:
    backgroundColor: "#0f766ee6"
  button-secondary:
    backgroundColor: "{colors.secondary}"
    textColor: "{colors.secondary-foreground}"
    typography: "{typography.label}"
    rounded: "{rounded.full}"
    padding: "0 20px"
    height: "44px"
  button-danger:
    backgroundColor: "{colors.destructive}"
    textColor: "{colors.primary-foreground}"
    typography: "{typography.label}"
    rounded: "{rounded.full}"
    padding: "0 20px"
    height: "44px"
  button-ghost:
    textColor: "{colors.foreground}"
    typography: "{typography.label}"
    rounded: "{rounded.full}"
    padding: "0 20px"
    height: "44px"
  button-ghost-hover:
    backgroundColor: "{colors.muted}"
  input:
    backgroundColor: "{colors.card}"
    textColor: "{colors.foreground}"
    typography: "{typography.body}"
    rounded: "{rounded.xl}"
    padding: "4px 12px"
    height: "44px"
  grouped-list:
    backgroundColor: "{colors.card}"
    rounded: "{rounded.xl}"
  summary-card:
    backgroundColor: "{colors.card}"
    textColor: "{colors.foreground}"
    rounded: "{rounded.xl}"
    padding: "20px"
  list-row:
    textColor: "{colors.foreground}"
    typography: "{typography.body-sm}"
    padding: "12px 16px"
    height: "44px"
  pill-neutral:
    backgroundColor: "{colors.muted}"
    textColor: "{colors.muted-foreground}"
    rounded: "{rounded.full}"
  pill-accent:
    backgroundColor: "{colors.secondary}"
    textColor: "{colors.secondary-foreground}"
    rounded: "{rounded.full}"
  pill-success:
    backgroundColor: "{colors.success-soft}"
    textColor: "{colors.success}"
    rounded: "{rounded.full}"
  pill-danger:
    backgroundColor: "{colors.danger-soft}"
    textColor: "{colors.danger}"
    rounded: "{rounded.full}"
  pill-warning:
    backgroundColor: "{colors.warning-soft}"
    textColor: "{colors.warning-foreground}"
    rounded: "{rounded.full}"
  avatar:
    rounded: "{rounded.full}"
    size: "36px"
  screen-header:
    backgroundColor: "{colors.background}"
    textColor: "{colors.foreground}"
    typography: "{typography.title}"
    height: "56px"
  nav-bar:
    backgroundColor: "{colors.card}"
    rounded: "{rounded.full}"
    padding: "6px"
  nav-item-active:
    backgroundColor: "{colors.secondary}"
    textColor: "{colors.foreground}"
    rounded: "{rounded.full}"
    size: "44px"
  nav-add:
    backgroundColor: "{colors.foreground}"
    textColor: "{colors.background}"
    rounded: "{rounded.full}"
    size: "56px"
  sheet:
    backgroundColor: "{colors.card}"
    textColor: "{colors.foreground}"
    rounded: "{rounded.4xl}"
  snackbar:
    backgroundColor: "{colors.foreground}"
    textColor: "{colors.background}"
    rounded: "{rounded.2xl}"
    height: "48px (one row; stacked grows to fit)"
  gender-pill:
    backgroundColor: "{colors.muted}"
    textColor: "{colors.foreground}"
    rounded: "{rounded.full}"
    height: "28px"
    size: "44px"
  add-bar:
    backgroundColor: "{colors.card}"
    height: "72px"
  empty-state:
    backgroundColor: "{colors.card}"
    textColor: "{colors.foreground}"
    rounded: "{rounded.xl}"
    padding: "20px"
  list-mode-chip:
    backgroundColor: "{colors.card}"
    textColor: "{colors.foreground}"
    rounded: "{rounded.full}"
    height: "28px"
    size: "44px"
---

# Design System: CoinCrew (Tiền Đâu)

## Overview

**Creative North Star: "The Friendly Ledger"**

CoinCrew is bookkeeping you'd happily show your friends. The sums are exact and easy to read, and nothing about money feels stern. Every screen is a ledger page: white grouped lists on Rice Paper, one name per row, the amount at the right edge. Teal is the one confident colour, and Leaf, Lychee and Turmeric say only whether money is coming in, going out, or waiting. The tone is calm: round pills, soft pastel avatars, and generous 44px touch targets. That calm never slows anyone down. The surfaces are light and quick, because people are on a phone in a group chat and want to be done in a minute.

The system is shadcn/ui on Tailwind v4, themed in one stylesheet (`libs/web/ui/src/styles/globals.css`). It is phone first: a single 480px column with a floating bottom nav. From 1024px a side nav appears and a few screens widen to two columns. Depth comes from white on warm off-white, not from shadows. Two looks are rejected: the stock shadcn demo (black buttons, sharp grey borders) and anything that reads as a corporate bank app or a dense spreadsheet.

There are five light themes: Jade (the default, everything above), Pink, Orchid, Sky and Indigo. Signed-in people pick their own, and a group's admin can pick the group's colours, which win inside that group. A theme changes only the accent and a faint wash on the page; colour lives only in theme tokens, so a theme is a token swap. No theme's accent ever colours money.

**Key Characteristics:**
- Warm off-white page, white `rounded-xl` grouped lists, no nested cards
- Pill buttons, 44px tall, semibold labels
- One accent per theme (Jade by default; Pink, Orchid, Sky, Indigo); money states in Leaf, Lychee, Turmeric in every theme
- Money always in `tabular-nums`; the balance is the loudest thing on screen
- Pastel initial avatars, picked by name
- Flat surfaces; shadows only on things that float
- Fast, small motion (100–200ms, ease-out) that respects reduced motion
- Crew meme cards are a sanctioned own world: shared group chat images in four styles, loaded-on-demand display faces, final-frame motion, and Jade accents

## Colors

One teal accent on warm stone neutrals, with three soft money-state hues. Each colour is named by role in code (`bg-primary`, `text-success`); the names below say what it is.

### Primary
- **Jade** (`primary`): the one confident colour. Primary buttons, the focus ring, links, active states. White text on it passes AA. It never colours money: the "owed to you" balance is Leaf.
- **Jade Mist** (`secondary`) with **Jade Ink** (`secondary-foreground`): soft-teal pills for secondary buttons, the active nav item, accent pills and empty-state icon tiles.

### Themes
Each theme is a `[data-theme='<id>']` block in `globals.css` that sets six tokens and nothing else. `data-theme` sits on `<html>`, so sheets and other portals follow it.

| Theme | Page wash (`background`) | Accent (`primary`) | Mist (`secondary`) | Ink on mist (`secondary-foreground`) |
|---|---|---|---|---|
| **Jade** (default) | Rice Paper `#f6f7f4` | `#0f766e` | `#ccfbf1` | `#134e4a` |
| **Pink** | `#fcf6f8` | `#be185d` | `#fce7f3` | `#831843` |
| **Orchid** | `#fbf6fb` | `#a21caf` | `#fae8ff` | `#701a75` |
| **Sky** | `#f4f8fb` | `#0369a1` | `#e0f2fe` | `#0c4a6e` |
| **Indigo** | `#f6f6fb` | `#4338ca` | `#e0e7ff` | `#312e81` |

- **Text on accents:** `primary-foreground` is white in every theme. `ring` matches `primary`.
- **What follows the theme:** buttons, the active nav item, accent pills, links, the focus ring, and the faint wash on the page and the header. Cards, lists, sheets and fields stay white. Amounts, the balance and the settled tick never follow it.
- **Who picks:**
  - Signed-in people pick theirs in the account menu → Theme.
  - A group's admin picks the group's colours in Group settings → Group colours. The default there is "Each person's own theme".
  - Inside a group, its colours win for everyone, guests included. Elsewhere, people see their own theme, and guests see Jade.
- **Remembered on the device:** the personal theme is cached on the phone (`localStorage` key `theme`), so the first paint already uses it. Signing out forgets it.
- **Status bar:** the phone's status bar (`<meta name="theme-color">`) follows the accent of the theme in view.
- **Adding a theme:** it must pass AA for every text pairing, and its accent must never be a money colour: not Leaf, Lychee or Turmeric themselves, and at least 8° of hue from each. An accent may sit close to a money hue (Pink is near Lychee), because accents never colour money. `libs/web/ui/src/styles/__tests__/theme-tokens.test.ts` checks both.

### Tertiary (money states)
- **Leaf** (`success`, soft fill `success-soft`): money owed to you, paid, settled, confirmed.
- **Lychee** (`danger`, soft fill `danger-soft`; `destructive` for buttons): money you owe, and removing or disabling something.
- **Turmeric** (`warning`, `warning-soft`, `warning-border`, text `warning-foreground`): waiting for approval, needs action, pending.

### Neutral
- **Rice Paper** (`background`): the page behind everything, and the sticky screen header.
- **White Card** (`card`): grouped lists, fields, sheets, the bottom bar, the nav pill.
- **Ink** (`foreground`): body text and titles. The dark nav "+" button and the snackbar invert it.
- **Stone Muted** (`muted-foreground`): meta lines, section labels and hints, safe on both Rice Paper and white.
- **Stone Subtle** (`subtle-foreground`): quieter hints, **on white only**.
- **Muted Fill** (`muted`) and **Hover Fill** (`accent`): neutral pills, ghost hovers, image placeholders.
- **Hairline** (`border`): dividers inside grouped lists, the header's bottom edge, the bottom bar's top edge. **Field Edge** (`input`): the outline of text fields.
- **Avatar pastels** (`avatar-1` … `avatar-6`, each with an `-fg` ink of the same hue): butter, sky, blush, mint, seafoam, lavender. They are picked from the person's name, so the same person always gets the same colour.

### Named Rules
**The One Source Rule.** Every colour comes from a theme token in `globals.css`; a component never carries a raw hex. The five themes (Jade, Pink, Orchid, Sky, Indigo) are token swaps in `[data-theme]` blocks, and any new theme must be one too, never a rewrite. `libs/web/screens/src/test/style-guard.test.ts` enforces this.

**The Money Means Something Rule.** Leaf, Lychee and Turmeric mean money in, money out, and waiting. Never use them for decoration, and never let the accent of a future theme be mistaken for one of them. Turmeric is only for waiting or needs action. A tip, a transfer memo, a table total or a trophy is never Turmeric. Plain notes use Jade Mist (`bg-secondary text-secondary-foreground`), totals use Muted Fill, and a destructive action is a Lychee-text ghost button with a faint Lychee outline, never red on Jade Mist. The one exception is rating stars: the vote stars and their sparks are Turmeric gold, as people expect stars to look. Budget states and the entry warning block are named uses, not exceptions: Turmeric (`bg-warning` / `bg-warning-soft`, `zap` or `clock` icon) when a budget is spending too fast (`fast`) or near its limit (`near`, ≥ 85%) because it needs action; Lychee (`bg-danger` / `bg-danger-soft`, `ban` icon) when it is over (`over`) because money is out — always paired with words and an icon so state never depends on colour alone. The entry warning block (`BudgetWarning` in the expense entry form) uses those same `bg-warning-soft` (Turmeric) and `bg-danger-soft` (Lychee) fills with the icon, headline, remaining/pace line, and `BudgetBar` previewing the added expense.

**The Fixed Money Rule.** Themes never touch the money colours (Leaf, Lychee, Turmeric) or the avatar pastels. A theme block that sets `--success*`, `--danger*`, `--warning*` or `--avatar-*` fails the token test. "You owe", "paid" and "waiting" must read the same in every theme. The other half: money never wears the theme's accent. Amounts, the "owed to you" balance and the settled tick use Leaf, Lychee or Turmeric, so a Pink button never sits beside a Pink amount that could pass for Lychee.

**The Rice Paper Rule.** `subtle-foreground` sits on white only. On the Rice Paper page, quiet text uses `muted-foreground`.

## Typography

**Font:** Be Vietnam Pro (with system-ui, -apple-system, Segoe UI, Roboto, sans-serif), self-hosted through `@fontsource` in weights 400, 500, 600 and 700. It is one family for everything.

**Character:** a friendly sans drawn for Vietnamese, so diacritics stack cleanly on names like Dũng and Nguyễn. The hierarchy comes from weight and a short size scale, not from a second typeface.

### Hierarchy
- **Display** (700, 30px): the balance hero amount ("owed to you" in Leaf, "you owe" in Lychee). It is the only display use.
- **Headline** (600, 20px): the landing headline and the few in-content page headings.
- **Title** (600, 18px): the screen header title (centred, or left-aligned in the Zalo Mini App), sheet and dialog titles, detail titles, the settled-up line.
- **Body** (400, 16px): main text and every input, select and text area (never smaller, or iOS zooms).
- **Body small** (400, 14px): the workhorse size, used for row meta lines, descriptions and most UI text. Row titles use it at 600.
- **Label** (600, 14px, Stone Muted): section headings above grouped lists ("Recent") and button labels.
- **Caption** (400, 12px): small hints, badges, per-row extras.

### Named Rules
**The Tabular Money Rule.** Every amount is set in `tabular-nums` and formatted `1.245.000₫`, so columns of money line up and digits don't jump as they change.

**The Weight Not Size Rule.** Emphasis comes from 600 weight inside the 12–20px range. Only the balance goes bigger.

## Layout

The layout is phone first, one column. Screen content sits in a centred column at most 480px wide, padded 16px. A few screens opt into a wide layout that grows to 1040px from 1024px.

- **Spacing:** a 4px grid. 8px and 12px gaps are the everyday rhythm; 16px separates blocks. Sections stack as label + grouped list, with a 4px inset on the label.
- **Screen frame:**
  - a sticky header (56px, Rice Paper, hairline bottom edge) with a 44px round back button and the title
  - the content
  - an optional fixed bottom action bar (white, hairline top edge, about 72px plus the safe area) for a screen's main action
- **Phones (below 1024px):** navigation is a floating white pill (home, groups, activity) about 16px above the bottom edge, next to a dark 56px round "+" button. Content keeps room underneath so nothing hides behind it.
- **From 640px (`sm`):** bottom sheets become centred dialogs.
- **From 1024px (`lg`):** "layout A". A 240px white side nav with a hairline right edge replaces the floating pill. The bottom action bar becomes part of the page flow.
- **Safe areas:** iOS safe-area insets are added to fixed bars (the page uses `viewport-fit=cover`). Inside the Zalo Mini App the header also clears Zalo's top inset and its capsule button on the right.
- **Home screen:** saved to the home screen, the app runs standalone with no browser bar, a status-bar colour that follows the theme in view, and a Rice Paper launch screen. The app's own header, back button and nav are the only way around there. The launch colours in the PWA manifest (`apps/web/vite.config.ts`) and the starting `theme-color` in `apps/web/index.html` stay Jade. Once the app runs, `applyTheme` points `theme-color` at the current accent.

## Elevation & Depth

The system is flat by default. Depth comes from tone: white surfaces on Rice Paper, hairline dividers, and soft tinted fills. Grouped lists carry no shadow and no border. Summary cards (the balance, the home total) add a hairline border, never a shadow. Shadows mark things that float above the page.

### Shadow Vocabulary
- **Floating** (`shadow-lg`): the phone nav pill, the "+" button, the snackbar, the floating leaderboard bar.
- **Control** (`shadow-xs`): shadcn form controls such as selects and input groups. It is barely visible.

### Named Rules
**The Float Only Rule.** A shadow means "this floats over the page". Lists, cards and forms sit flat on Rice Paper.

**The Quiet Overview Rule.** On the Sổ chi tiêu overview, only the summary card and recent transactions show amounts. Every other widget shows shape and words (a pie, a bar, "Còn gần một phần ba"), and the figures live on the page the widget opens. An overview with an amount on every row reads like a receipt.

## Shapes

Everything is round and soft; there are no sharp corners in the app's own surfaces. The base radius is 20px.

- **Pills** (`rounded-full`): every button, every pill and chip, the nav pill and its items, avatars, switches, the back button.
- **20px** (`rounded-xl`): grouped lists, summary cards, text fields, info blocks.
- **24px** (`rounded-2xl`): the snackbar, empty-state icon tiles.
- **32px** (`rounded-4xl`): the top of bottom sheets and dialogs.
- **Smaller steps** (8, 12, 16px): reserved for small inner pieces such as image thumbnails and the bank logo tiles.

## Components

Two app layers exist: shadcn parts in `libs/web/ui/src/components/ui/`, and app wrappers in `libs/web/ui/src/components/` (`Button`, `Sheet`, `Modal`, `ActionSheet`, `Pill`, `ListModeChip`, `Avatar`, `Amount`, `ActionRow`, `EmptyState`, `BottomBar`, `Skeleton`, `InlineError`, `Snackbar`, `Icon`). Screens use the wrappers first.

### Buttons
Calm, confident pills that are easy to hit.
- **Shape:** a pill (fully round), 44px tall, 20px side padding, 14px semibold label. Icons sit at 16px.
- **Primary:** Jade with white text. Use one per view, for the main action.
- **Secondary:** Jade Mist with Jade Ink text, for the second action.
- **Danger:** Lychee with white text, for remove or disable.
- **Ghost:** no fill; a Muted Fill appears on hover. Use it for low-key actions in rows and headers.
- **States:**
  - hover shifts the fill a touch (Jade to 90%, Jade Mist slightly darker)
  - keyboard focus draws a 3px soft Jade ring
  - pressing nudges the button down 1px
  - disabled is 50% opacity
  - loading shows a spinning loader before the label
- **Full width:** `block` buttons wrap long Vietnamese names onto two lines instead of overflowing.
- **Links:** an `href` inside the app routes without a page load.

### Pills (status chips)
- **Style:** a fully round pill with a soft fill and a semibold label of the same hue. Five tones: neutral, accent (Jade Mist), success (Leaf), danger (Lychee), warning (Turmeric).
- **Use:** status and counts ("Waiting", fund totals, list-mode chips). Pills are not buttons, with one exception: the gender pill (below).

### Gender pill
- **Style:** a small Muted Fill pill (28px tall, 14px semibold Ink label) with a ♂/♀ icon: "♂ Nam" / "♀ Nữ". Both genders use the same neutral fill: gender never uses a money colour.
- **Tap area:** 44px, by an invisible hit area around the pill; the pill itself stays small.
- **Who taps it:** admins flip anyone (Nam ↔ Nữ, with Undo in the snackbar); a member flips only their own row; guests see plain text. Someone without a gender shows "Set gender", which opens the two choices in a sheet.
- **Where:** every person row in a sport group (People, creating a group). Joining a sport group asks "You play as" with two 44px pill choices instead.

### Add bar
- **Shape:** one row: the name field (16px text) and, in sport groups, "+ Nam" and "+ Nữ" secondary pill buttons; in trip groups one "+ Add".
- **People screen:** docked in the bottom bar, riding above the on-screen keyboard. **Creating a group:** inline under the roster, which lists you first.
- **Flow:** each add clears the field and keeps focus, so the keyboard stays up. Enter adds with the gender last used; pasting several lines adds each line. A snackbar confirms each add ("Added Anh · Nữ") with Undo.
- **Look-alike names** are added, never refused. A small "Like Tuấn Anh? Merge" line sits under the new row, with dismiss.

### Grouped lists and rows
The signature ledger pattern.
- **Container** (`GroupedList`): white, 20px corners, hairline dividers between rows, no shadow; `bordered` adds a hairline around it. Never put a card inside a card.
- **Row:** at least 44px tall, 12px × 16px padding.
  - Content runs left to right: a leading avatar or icon tile, a title (14px semibold), a muted meta line, and on the right the amount (semibold, tabular).
  - Status pills sit under the amount.
- **Section label:** a 14px semibold Stone Muted heading just above the list, with an optional list mode chip on its right (below).
- **Row actions** (`ActionRow`):
  - On phones, swiping a row left reveals 80px action buttons, each an icon over a 12px semibold label: Muted Fill for ordinary actions, solid Lychee for removing, solid Leaf for confirming a payment. A first-time hint line under the row teaches the swipe. Tapping a revealed row only closes it; it never navigates.
  - With a mouse, the same actions show as small icon tools on hover, tinted by tone.
  - A row that opens another page is an in-app link; a row that opens content in place sets `aria-expanded`. The row surface is white, and Hover Fill on hover and when selected.
- **Action sheet** (`ActionSheet`): the same actions as a list in a `Sheet`: one white `rounded-xl` block of 48px rows with a 20px icon and a 16px medium label, Lychee text for removing and Leaf for confirming. Choosing an action closes the sheet first.

### List mode chip
- **Style:** a small white outlined pill (28px tall, hairline border, 14px medium Ink label) beside a section label: "Show all" / "Show mine". Muted Fill on hover. The pill stays small; the tap area around it is 44px.
- **Use:** switching a list between everyone's items and the person's own. It is a toggle, not a filter bar.

### Empty states
- **Shape** (`EmptyState`): a white card, 20px corners, 20px padding, hairline border, no shadow. Content is left-aligned.
- **Content:** an optional 48px Jade Mist icon tile (24px corners, 24px icon) beside a 16px semibold title and one muted 14px line. Then, full width, the action (usually one button).
- **No action yet:** the action is optional. When there is nothing to do yet, the card ends after the text; never fill the slot with a second paragraph.

### Summary cards and the balance hero
- **Summary card:** white, 20px corners, 20px padding, a hairline border, no shadow. It holds one headline figure (the group balance, the home total), with the label above it.
- **Balance hero:** the loudest element on a group screen.
  - The label is 14px medium Stone Muted.
  - The amount is 30px bold tabular: Leaf when you are owed, Lychee when you owe, in every theme.
  - When you owe, a full-width accent "Pay with VietQR" button follows.
  - When everything is settled, an 18px semibold line with a Leaf check replaces the amount.

### Pay link pages
What a friend sees after tapping a "pay me" link: what to pay comes first, everything else comes after.
- **"You owe" list** (`/owe`, the reminder's link): a grouped list with one row per person to pay.
  - Each row has an avatar, the name with the amount in Lychee under it, and a "Pay {name}" button on the right. The first button is primary, the rest secondary, and long labels truncate.
  - A payment waiting for confirmation is a row with a Turmeric clock tile and "Waiting for {name} to confirm".
  - Nothing owed shows the "You're all set" empty state.
  - Owing exactly one person skips the list and opens that pay screen.
  - Members get a ghost "See the group" button at the end of the page. A guest (not a member) only reaches their pay pages: back goes to the name picker, and the page ends with "Log in to see the group" and one secondary "Log in" button that opens the sign-in sheet ("Join the group" when already signed in, or the waiting-for-approval note).
- **One pay layout:** the group pay page and the request page (`/r/<code>`) share `PayDetails`: amount and payee, the QR with Open bank app and Download QR, the account number and transfer note with copy buttons, the keep-note line, the page's own extras, then "I've paid" (secondary next to the QR) in the sticky bottom bar on phones. The bar's measured height is kept free under the content, so it never covers text.
- **Bill sheet:** on a bill's pay screen, a full-width secondary "View the bill" button under "I've paid" opens the bill in a `Sheet`, so the QR stays underneath.
- **Session table:** fixed columns sized to fit 320px. Names wrap, amounts never clip, the cost breakdown sits under "Costs", and both per-slot rates share one cell. No sideways scrolling.
- **No share in this bill:** one line, "Nothing for {name} in this bill", then "Not {name}? Switch" (guests only) and "See the group". The bill is never shown in its place.
- **Bank details first:** sharing a "pay me" link without your own bank details suggests adding them and never blocks.
  - In the Invite sheet it is a plain block above Share/Copy, and Share drops to secondary.
  - Before "Share bill & QR" it is a sheet with "Add bank details" (primary) and "Share anyway".

### Leaderboard
- **In the page:** the sport group's ratings widget is a white card holding the podium, or a one-line bar ("#1 Minh 18★ · #2 …") once the person taps collapse. Scrolling never changes its height, so the page never jumps under the finger.
- **Floating bar:** once the widget has scrolled above the screen, a copy of the one-line bar fades in under the header (white, hairline border, `shadow-lg`, up to 480px; below the taller Mini App header too). Phones and tablets only: from 1024px there is room enough without it. Its expand button scrolls back to the widget and opens the podium. Old WebViews without IntersectionObserver get no floating bar.
- **Colour:** the trophy, the crown and the #1 avatar ring are Jade on Jade Mist. Turmeric stays for waiting.

### Crew meme cards
A sanctioned own world inside CoinCrew: shareable 1080×1920 group chat trophy images celebrating sports session attendance, records, and comebacks, presented in a fullscreen story viewer on `/awards`.
- **Fullscreen story player:** `100dvh` dark stage (`--meme-story-bg`) with top segmented progress bars, group name + active card label + `×` close button (clearing Zalo Mini App safe-area and capsule insets), a scaled 9:16 card framed in the center, and a dedicated bottom bar (`Replay`, `Save`, `Share`) so controls never overlap poster artwork.
- **Story motion & controls:** Switching between cards (`awards` → `wanted` → `verse` → `board`) uses a 3D perspective cube transition with horizontal swipe scrubbing, left/right tap zones (left tap restarts after 1.5s or steps back), desktop side arrows and `←`/`→`/`Space`/`Esc` keyboard navigation, 7-second auto-advance with press-and-hold pause, automatic pause during Save/Share actions, and a crossfade fallback under reduced motion.
- **Four distinct styles:**
  - **Award night:** gala ceremony celebration with a radial spotlight glow, falling shuttlecock SVGs, and tiered winner rows (Most Regular, Grand Comeback, Guest Ambassador, No-Show Legend).
  - **Wanted poster:** western-style weathered parchment border, pin-in photo animation (dropping in with slight rotation and scale), sepia profile photo (falling back to initials when absent or blocked), and a bold rotated "BACK ON COURT!" redemption stamp for broken no-show streaks. When multiple candidates qualify, compact name pills sit above the bottom bar to swap the poster in place.
  - **Folk verse:** traditional Vietnamese six-eight (lục bát) framed couplets with calligraphy inking animation, winner name highlight, and cinnabar "Tiền Đâu" square seal.
  - **Stadium board:** mechanical split-flap scoreboard with glowing teal accents, animated flipping flap digits, and an infinite marquee ticker.
- **Display typography:** Display typefaces (Alfa Slab One, Playfair Display, Bungee, plus Be Vietnam Pro 800/900) are loaded dynamically on demand only on the Crew awards screen (`loadMemeFonts()`), never bloating the main application bundle.
- **Colour & token rules:** Award accents are always Jade, never Turmeric (preserving "The Money Means Something Rule"). In the DOM, cards and the story stage consume dedicated `--meme-*` CSS tokens (`--meme-awards-*`, `--meme-wanted-*`, `--meme-verse-*`, `--meme-board-*`, `--meme-story-*`). In the canvas painters (`libs/web/util/src/memeCards.ts`), colours are rendered as literal hex values defined in `MEME_COLOURS` (exempted from style guard as canvas pixels in `IMAGE_PAINTERS`).
- **Motion & export:** Card entrance animations play once on slide entry with a dedicated "Replay" button, while the Stadium board ticker keeps scrolling infinitely while on screen. Reduced motion (`motion-reduce:`) bypasses animation and renders the final frame immediately. Canvas painters render pixel-for-pixel the exact final frame into a 1080×1920 PNG for saving or sharing to group chats.
- **Turnout card in the plan form:** An admin-only summary card displayed during sport session planning (`?mode=planning`). Provides a turnout estimate ("Likely to actually come") with a segmented progress bar using `bg-primary`, `bg-primary/40`, and `bg-muted-foreground/40` (never Leaf, Lychee, or Turmeric money colours). A ghost "See who" button opens a sheet breaking down individual reliability scores and attendance labels.

### Avatars
Round initial avatars, 28 / 36 / 96px, in a soft pastel fill with dark text of the same hue. The tone comes from a hash (FNV-1a) of the normalised name, so accents, capitals and spacing don't change it and a group spreads over all six tones. A profile photo replaces them when there is one. Groups show overlapping stacks.

### Inputs / Fields
- `MonthCalendar` shows one Monday-first month with a filled selection and an outline around today. The heading opens a month chooser with year controls.
- `DateTimePickerSheet` in `@cc/web-shared` combines the calendar with day shortcuts and optional 24-hour time entry. The pinned Done button summarizes and applies the draft.

- **Style:** a white fill, a Field Edge outline, 20px corners, 44px tall, 16px text, 12px side padding.
- **Focus:** the outline turns Jade, with a 3px soft Jade ring.
- **Error:** Lychee outline and ring. Messages appear inline (`InlineError`), next to what failed.
- **Disabled:** 50% opacity.

### Theme picker
- **Where:** a sheet from the account menu's Theme row (your own theme) or from Group settings' Group colours row (admins only).
- **Options:** a two-column grid of swatches. Each one is a mini screen in its own theme: the wash, a thin header strip, an accent pill and a mist chip, with the theme's name underneath.
- **The group picker** starts with "Each person's own theme".
- **Choosing:** the chosen swatch shows a check and a 2px accent ring. A tap saves straight away; there is no Save button. A failed save shows the error under the grid and goes back to the previous choice.

### Sheets and dialogs
On phones a sheet is a bottom drawer: white, 32px top corners, at most 85% of the screen tall, with an 18px semibold title. From 640px the same component opens as a centred dialog up to 448px wide. Always use the `Sheet` / `Modal` wrappers; focus moves in on open and returns on close.

**With the on-screen keyboard (phones).** The sheet frame is fixed: the title row on top, the body scrolls, the optional footer stays pinned at the bottom.
- **Keyboard down:** the sheet is as tall as its content (up to 85%), with the dimmed page above it.
- **Keyboard up, it expands:** the sheet fills the visible space above the keyboard edge to edge, leaving only an 8px strip of dimmed page under the status bar. The drag handle hides, the title and close button stay, and the footer sits right on the keyboard. There is no animation of its own: the keyboard's motion is the transition. It stays expanded while the keyboard is on screen, even when focus moves to a row or button inside it, and goes back to its natural height once the keyboard has gone.
- **Very little room (under 360px above the keyboard: landscape, split screen):** the title row tightens and the footer stops being pinned; it scrolls at the end of the body, so the focused field always has room.
- **Which layout:** the dialog needs at least 640px of width and 500px of height, so a phone held sideways still gets the bottom sheet. The choice is made when the sheet opens and held until it closes, so rotating never throws away what was typed.
- **Save bars go in `footer`**, never a hand-made sticky bar inside the body. A footer button that submits a form in the body uses the `form` attribute.
- **`autoFocusField`** is for sheets whose job is typing (a new event's name, a search): the first field takes focus on open, so the keyboard comes up once and the sheet settles once. Pickers and choice sheets leave it off.
- **No floating popup holds a text field on a phone.** A popover with a search (the bank chooser) opens as a sheet wherever sheets are used (see "Which layout"); on a dialog-sized screen it stays attached to its trigger, with the list never taller than the visible space. Bank rows show the short name over the full name, a match appears once, and the chosen bank has a check. Popovers with only buttons (the add menu, the gender choice) stay floating.
- **Detection:** one hook, `useKeyboard()` in `@cc/web-util`, against the keyboard-free height, because Android Chrome, Firefox and Zalo's WebView resize differently. Both shells set `interactive-widget=resizes-content`, so Android shrinks the page for the keyboard. While the keyboard is up, the floating bottom nav hides; the People add bar and the snackbar ride above it.

### Navigation
- **Phones:**
  - a floating white pill holding three 44px round icon links (home, groups, activity)
  - the current one gets a Jade Mist fill; the others are Stone Muted and darken on hover
  - beside it sits the dark 56px round "+" button for adding
- **Desktop (from 1024px):** a 240px white side nav with the app name and text links.
- **Header:** sticky on Rice Paper, with the back arrow in a 44px round button.
- **Group page header:** the back arrow, the group name on up to two lines (it wraps, never scrolls sideways), and the 44px gear. Nothing else: Invite lives at the top of People (in the Mini App, Zalo's share plus a "Group links" button for the Invite sheet), and the account menu stays on the groups list and Home.
- **The first section follows the personal-area setting:** "Khoản chi nhanh" with the home icon when it is off, "Sổ chi tiêu" with the wallet icon when it is on. Always three sections and "+".
- **People entry:** the first thing under the header on a member's group page. A white `rounded-xl` row: an overlapping stack of up to four small avatars, "4 people" and a chevron. It opens People.

### Overview (Sổ chi tiêu)
The main screen once a person turns the personal area on. Design: `docs/superpowers/specs/2026-11-15-spending-book-shape-and-navigation-design.md`; mockup `docs/superpowers/mockups/v7-spending-book.html`.
- **Order, top to bottom:** the summary card (total across wallets, this month's spending and income), a top list of rows that open their own pages ("Chờ xác nhận", "Mọi người nợ bạn", "Báo cáo", "Kế hoạch"), then widgets: wallets, budgets, recent transactions.
- **A widget** is a section label with a "see all" link on the right, over one white `rounded-xl` block. It appears only when its feature ships and hides when it has nothing to show. Tapping it opens its own page.
- **Wallet pie:** a pie beside a legend of wallet names, no amounts. Segments are tints of the theme accent, never a money colour. At most four segments; further wallets are grouped as "Khác". The pie carries a text alternative that names the order.
- **Budget bar:** one card, a row per budget: the name, the status in words on the right, the bar underneath. The bar is the theme accent when healthy, Turmeric from 85% of the limit ("Sắp chạm mức"), Lychee when over ("Đã vượt mức"). The words change with the colour, so the state never depends on colour alone.
- **First wallet popup:** a `Sheet` that opens by itself while the person has no wallet: one line on what the wallet is for, a name field (prefilled "Tiền mặt"), "Bạn đang có bao nhiêu?" with the usual amount entry (`180.000`, `50k`, `1,5tr`; empty means 0₫), and one primary button. Closing it never blocks the screen.
- **Empty state:** shown when that popup is closed: an `EmptyState` with a wallet icon tile, a title, one line on what a wallet is, and one primary button, "Tạo ví đầu tiên", that reopens the popup. Everything the person already has (people who owe them, quick expenses) stays visible below it.
- **Total:** with a wallet, the summary card shows "Tổng tiền", the amount in Ink (what you hold is neither money in nor money out, so it takes no money colour), and the wallet's name.
- **"Mọi người nợ bạn" row:** the amount owed to the person is Leaf only when it is above zero; at zero it is plain Ink. What the person owes others sits on the meta line. Screen readers hear the row as one sentence, each amount next to what it means.
- **The setting:** a row in the account menu after Notifications: a wallet icon, "Sổ chi tiêu" with a neutral "Thử nghiệm" pill (it wraps under the name on narrow phones), one muted line, and a switch. The switch's description includes the pill, so the trial is announced. It saves on tap, like the theme picker: while the save is on its way the switch already shows the new choice and is disabled; a failed save shows the error under the row and the switch goes back.
- **One screen for both:** the main screen is today's Home with the setting off and the spending book with it on, so flipping the switch changes the screen in place and focus is never dropped. Turning it off leaves the account menu open. Turning it on closes the menu and goes to the main screen, where the first wallet popup takes the focus.
- **Event row (`BookEventRow`):** one row in the top list after "Báo cáo", with four states:
  - **Idle:** calendar icon in a Jade Mist tile and "Sự kiện"; opens `/events`.
  - **Upcoming:** nearest upcoming event, "Sắp tới: {name}", optional lead-up spent subtitle ("Đã chi trước …") in `tabular-nums`, and "còn {n} ngày" on the right; opens `/events/:id`.
  - **On (one):** active event, "{name} đang diễn ra", "ngày {day}/{of}" (or "ngày {day}" when open-ended) on the right, and—when a limit is set—a `BudgetBar` with remaining/over words and `spent / limit` underneath; opens `/events/:id`.
  - **On (several):** when two or more events are running, "{n} sự kiện đang diễn ra · {names}"; opens `/events`.
- **Entry-form event row (`EntryEventRow`):** shown in `EntryPage` for each event whose active or lead-up range covers the entry date:
  - **On** (running event or toggled on): white `rounded-xl` row with a Jade Mist calendar tile, "{name}", and a 44px `×` button to untag.
  - **Suggestion** (lead-up range or toggled off): white `rounded-xl` button in `text-primary` with calendar icon, "Thêm vào {name}", and `+`.
- **Event page (`/events/:id`):** header with back arrow and edit button, meta line (date range, day index, group names or "một mình", `#tagName`, and state pill: Jade Mist for `Đang diễn ra`, Turmeric for `Sắp tới`, neutral for `Đã xong`), lifecycle actions (`Dừng` with confirm modal while running, `Tiếp tục` with confirm modal when stopped, `Bắt đầu ngay` when upcoming) and `Xem báo cáo` link, summary card (`Tổng chi` per currency with optional `≈` VND total, optional `BudgetBar` and under/over status line, `Bạn tự chi` / `Phần của bạn trong nhóm`), currency switch when multiple currencies exist, `Theo danh mục` bars, `Theo ngày` rows (including `Trước sự kiện`), and `Xem {n} giao dịch`.
- **Report tag filter chip:** when `/reports` is filtered to a tag (`tagId` in URL, opened from a tag bar or an event's `Xem báo cáo`), an accent `Pill` showing `#{tagName}` with a 44px `×` button (`Bỏ lọc tag`) sits under the period bar.

### Budgets
- **Budgets page (`/budgets`):** three groups ordered by urgency with section headings and counts (`Đã vượt mức`, `Đang chi nhanh quá`, `Đúng nhịp`), each one white `rounded-xl` grouped list; empty groups are omitted and there is no total card. Ended one-off budgets sit in a collapsed `Đã kết thúc` section at the bottom; an empty list shows an `EmptyState` with a primary `Đặt ngân sách` button.
- **Budget row:** a category or tag icon in a round Jade Mist tile, the name (with a small `bg-primary` dot when a 6-period limit suggestion is ready), the plain-language state with its icon, on the right the daily (or monthly) amount still available with "mỗi ngày" / "mỗi tháng" under it (Ink; the amount left instead on the last day or when a budget has ended, the amount over in Lychee when over), the `BudgetBar` with a dark today mark, and a meta line with the amount left for the period and the time left. An over row says "over" once ("Vượt 19%" plus the Lychee amount, no label), drops the today mark, and its meta line reads "Nên dừng đến hết kỳ · Kỳ mới từ 1/12" ("Kết thúc …" for a one-off budget). A sub-category budget whose parent category has its own budget carries a muted "trong <parent>" line; when that parent is over, the child row inherits it: it moves to the over group, its state line says "<parent> đã vượt" in Lychee, it shows no amount on the right, and its meta line says "Nên dừng đến hết kỳ". Groups are "Đã vượt mức", "Đang chi nhanh quá" and "Trong mức"; under the first group that has a row where the today mark means something (never the over group) a one-time 14px hint explains the mark and defines "Chi nhanh quá" and "Sắp chạm mức", until "Đã hiểu" (remembered per device). Each row's link has a short accessible name (name, state words, amount).
- **Budget detail (`/budgets/:id`):** a summary card with a period stepper (`‹` / `›`), a half-ring `BudgetArc` in the state colour with the dark today mark, framing the daily (or monthly) amount still available ("mỗi ngày còn") and the time left; when over, the arc stands for what was spent (the limit share in Lychee, the overage in a lighter Lychee tint of at least a tenth of the arc, a gap at the limit) and frames "Nên dừng" above when the next period starts; when the parent budget is over, the arc frames "Nên dừng" and "<parent> đã vượt", and a Lychee-soft link line "<parent> (gồm cả mục này) đã vượt …" opens the parent; a past period frames "Còn dư" / "Vượt" and the amount; three small stats (`Còn lại` or `Vượt`, `Đã chi`, `Mức`), and a tinted state note in words only; a parent budget's card adds a muted "Gồm cả ngân sách <child>" line; the history chart appears from a budget's second period (`bg-secondary` when fine, `bg-warning-soft` when fast or near, `bg-danger-soft` when over); followed by an optional 6-period limit suggestion card, the 6-period (or yearly) history bar chart with clickable past-period rows, and the counted transactions list for the shown period.
- **Entry warning block & snackbar:** when an expense in `EntryPage` pushes a budget into `fast`, `near`, or `over` (or adds to one already not fine), a `role="status"` `BudgetWarning` block appears under the category grid without stealing focus or blocking save; after saving, the `Snackbar` confirms what was saved ("Đã chi 480.600₫ · Ăn ngoài") and adds one budget line with its state icon ("Ăn uống đang chi nhanh quá", no figures; the figures stay on the budget card and page), plus a `Xem` action that opens that budget beside Undo. Recording several in a row is "Lưu & thêm" beside Save, not a snackbar action.

### Snackbar
A dark Ink pill-card (24px corners) floating above the nav, with the message in tabular figures and Jade Mist text actions ("Undo", at most two). A short message with one action sits on one row; a second action, a status line or a longer message stacks: message (two lines at most) and status on top at full width, actions right-aligned below, Undo rightmost. It slides up with a short fade.
- **Never in the way:** it sits above a docked bottom bar or the entry number pad (`.fsl-bottom-bar`, `[data-snackbar-avoid]`), above the keyboard and above the field being typed in (with its add bar and open suggestion list), and re-measures as they grow; with no room there, it moves to the top of the screen. Tapping any other control or suggestion closes it, so a run of adds never stacks up behind it; tapping its Undo keeps focus (and the keyboard) in the field. A message with nothing to do has no action.
- **Time:** at least 6 s with an action, longer for longer text (4 s + 60 ms a character, at most 10 s). It waits while a finger, pointer or focus is on it; swipe down or Escape closes it, and focus goes back where it was.
- **Announced:** the app-wide host keeps a `role="status"` region mounted, so screen readers announce each new message.

### Motion
Small and quick: 100–200ms, ease-out, with fades and short slides for sheets and toasts. The star ratings have a playful pop, shake and sparks. Reduced motion is honoured at the call site (`motion-reduce:`), and every new animation must do the same.

## Do's and Don'ts

### Do:
- **Do** take every colour from the theme (`bg-primary`, `bg-card`, `text-muted-foreground`, `bg-warning-soft`…), so another colour theme stays a token swap.
- **Do** put content in white `rounded-xl` grouped lists on Rice Paper, with a small semibold Stone Muted label above.
- **Do** make every touch target at least 44px (`min-h-11`), and every field at least 16px text.
- **Do** set money in `tabular-nums`, formatted `1.245.000₫`, coloured by meaning (Leaf, Lychee, Turmeric) or Ink.
- **Do** use the app wrappers (`Button`, `Sheet`, `Modal`, `Pill`, `Avatar`, `Amount`) before raw shadcn parts. Look shadcn parts up with the shadcn MCP and add them with its CLI.
- **Do** keep one primary (Jade) button per view; the second action is secondary or ghost.

### Don't:
- **Don't** let it look like the stock shadcn demo: no black buttons, no sharp grey borders.
- **Don't** let it look like a corporate bank app: no navy or blue-grey palette, dense forms, small type or formal tone.
- **Don't** let it look like a dense spreadsheet (the Excel bill it replaces): no grid lines everywhere, no tiny numbers, no tables of borders.
- **Don't** write raw hex or add a `.css` file per component; `globals.css` is the only stylesheet.
- **Don't** nest cards inside cards, or add shadows to content that doesn't float.
- **Don't** use Leaf, Lychee or Turmeric for decoration.
- **Don't** use shadcn `Drawer` or `Dialog` directly for a sheet; use `Sheet` / `Modal`.
- **Don't** put `subtle-foreground` text on the Rice Paper page.
