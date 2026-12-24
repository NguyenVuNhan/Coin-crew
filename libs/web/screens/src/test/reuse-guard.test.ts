import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

// Stops parts we already have from being written again (libs/web/ui/COMPONENTS.md says what to use instead).
// File ids read "<library>/src/...", or "core/..." for libs/shared/core/src.
const web = join(import.meta.dirname, '../../..');
const core = join(web, '../shared/core/src');

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    if (name === 'node_modules') return [];
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

const id = (path: string) =>
  path.startsWith(core) ? `core/${relative(core, path).split(sep).join('/')}` : relative(web, path).split(sep).join('/');
const sources = [...walk(web).filter((p) => /^[^/]+\/src\//.test(id(p))), ...walk(core)]
  .filter((p) => /\.tsx?$/.test(p) && !/\/(test|__tests__)\//.test(id(p)) && !/\.test\.tsx?$/.test(p))
  .map((p) => ({ file: id(p), text: readFileSync(p, 'utf8') }));

/** Class strings that hand-build the white row block, in any class order. */
export function handmadeLists(text: string): number {
  const strings = text.match(/"[^"\n]*"|'[^'\n]*'|`[^`]*`/g) ?? [];
  return strings.filter((s) => ['divide-y', 'rounded-xl', 'bg-card'].every((c) => s.slice(1, -1).split(/\s+/).includes(c))).length;
}

/**
 * Hand-built row blocks still to move to `GroupedList` (most are `ul`, `ol` or `dl`, or scroll and overlap).
 * This list only shrinks: after moving one, lower or remove its line. Never add a line or raise a number.
 */
const LISTS_LEFT: Record<string, number> = {
  'groups/src/components/ExpenseDetails.tsx': 2,
  'groups/src/components/ExpenseHistoryList.tsx': 1,
  'groups/src/components/ExpenseList.tsx': 1,
  'groups/src/components/HistoryList.tsx': 1,
  'groups/src/components/IncomeDetails.tsx': 1,
  'shared/src/components/LinkedAccounts.tsx': 1,
  'shared/src/components/NotificationSettingsModal.tsx': 2,
  'groups/src/components/PaymentDetails.tsx': 1,
  'groups/src/components/PaymentsList.tsx': 1,
  'groups/src/components/PeopleInput.tsx': 1,
  'groups/src/components/PersonLedger.tsx': 1,
  'screens/src/components/PersonalSettingsMenu.tsx': 1,
  'shared/src/components/PrivacyNotice.tsx': 1,
  'shared/src/components/PushSettingsGroup.tsx': 1,
  'groups/src/components/YourTransfers.tsx': 1,
  'loans/src/components/DepositFields.tsx': 1,
  'loans/src/components/DepositSheet.tsx': 1,
  'loans/src/components/EntryLoanRow.tsx': 3,
  'screens/src/components/transactions/TransactionSearchBar.tsx': 1,
  'groups/src/screens/Activity.tsx': 1,
  'capture/src/screens/AndroidSetupScreen.tsx': 1,
  'capture/src/screens/CaptureKeysScreen.tsx': 1,
  'screens/src/screens/CategoriesScreen.tsx': 1,
  'screens/src/screens/EntryPage.tsx': 1,
  'groups/src/components/expenseForm/ExpenseEssentials.tsx': 1,
  'capture/src/screens/IphoneSetupScreen.tsx': 1,
  'screens/src/screens/Landing.tsx': 1,
  'screens/src/screens/MyActivity.tsx': 1,
  'groups/src/screens/People.tsx': 2,
  'groups/src/screens/Settings.tsx': 1,
  'ui/src/components/ActionSheet.tsx': 1,
};

/** Custom choices whose keyboard or un-pick behaviour Radix radios don't have. Don't add to this list. */
const RADIOS_LEFT = [
  'shared/src/components/AccountMenu.tsx', // tapping the picked gender clears it
  'groups/src/components/SplitModePicker.tsx', // one group over two values (sport, split mode)
  'shared/src/components/ThemePicker.tsx', // arrows move without applying a theme
  'groups/src/screens/WhoAreYou.tsx', // Enter picks, and the parent moves focus
];

const HELPER_HOMES = ['core/ymd.ts', 'util/src/amountInput.ts'];
/** Old names of helpers that now have one home. */
const RETIRED = ['addDaysYmd', 'foldVietnamese', 'getTodayLocalDate'];

describe('reuse guard', () => {
  it('walks the real source tree', () => {
    expect(sources.length).toBeGreaterThan(300);
  });

  it('spots a hand-built row block in any class order', () => {
    expect(handmadeLists('className="bg-card border rounded-xl divide-y"')).toBe(1);
    expect(handmadeLists('className="bg-card rounded-xl"')).toBe(0);
  });

  it('white row blocks use GroupedList', () => {
    const found = Object.fromEntries(
      sources
        .filter(({ file }) => file !== 'ui/src/components/GroupedList.tsx')
        .map(({ file, text }) => [file, handmadeLists(text)] as const)
        .filter(([, n]) => n > 0),
    );
    expect(found, 'Use GroupedList from @cc/web-ui. If you removed one, lower LISTS_LEFT.').toEqual(LISTS_LEFT);
  });

  it('pick-one choices use RadioGroup or ChoiceGroup', () => {
    const found = sources.filter(({ text }) => /role="radio(group)?"/.test(text)).map(({ file }) => file);
    expect(found.sort(), 'Use RadioGroup or ChoiceGroup from @cc/web-ui.').toEqual([...RADIOS_LEFT].sort());
  });

  it('shared helpers are imported, not copied', () => {
    const homes = sources.filter(({ file }) => HELPER_HOMES.includes(file));
    expect(homes).toHaveLength(HELPER_HOMES.length);
    const names = homes.flatMap(({ text }) => [...text.matchAll(/^export function (\w+)/gm)].map((m) => m[1]!));
    const copy = new RegExp(`(?:function|const) (${[...names, ...RETIRED].join('|')})\\b`, 'g');
    const copies = sources
      .filter(({ file }) => !HELPER_HOMES.includes(file))
      .flatMap(({ file, text }) => [...text.matchAll(copy)].map((m) => `${file}: ${m[1]}`));
    expect(copies, `Import these from ${HELPER_HOMES.join(' or ')}.`).toEqual([]);
  });

  it('app code never imports the shared test helpers', () => {
    const found = sources.filter(({ text }) => /@cc\/web-shared\/test\//.test(text)).map(({ file }) => file);
    expect(found).toEqual([]);
  });

  it('a library with its own copy uses that t and useT, and never another library\'s', () => {
    const withCopy = sources.map(({ file }) => /^([\w-]+)\/src\/copy\/index\.ts$/.exec(file)?.[1]).filter(Boolean);
    expect(withCopy.length).toBeGreaterThan(5);
    const common = sources
      .filter(({ file }) => withCopy.includes(file.split('/')[0]) && !file.includes('/src/copy/'))
      .filter(({ text }) => /import (type )?\{[^}]*\b(t|useT|MessageKey)\b[^}]*\} from '@cc\/web-i18n(\/\w+)?'/.test(text))
      .map(({ file }) => file);
    expect(common, "Import t, useT and MessageKey from the library's own src/copy.").toEqual([]);
    expect(sources.filter(({ text }) => /from '@cc\/web-[\w-]+\/copy'/.test(text.replace(/@cc\/web-i18n\/copy/g, ''))).map(({ file }) => file)).toEqual([]);
  });

  it('COMPONENTS.md lists every design system component', () => {
    const index = readFileSync(join(web, 'ui/COMPONENTS.md'), 'utf8');
    const missing = readdirSync(join(web, 'ui/src/components'), { recursive: true, encoding: 'utf8' })
      .map((f) => f.split(sep).join('/'))
      .filter((f) => f.endsWith('.tsx') && !f.includes('__tests__'))
      .map((f) => f.replace(/\.tsx$/, ''))
      .filter((name) => !index.includes(`\`${name}\``));
    expect(missing, 'Add the component to libs/web/ui/COMPONENTS.md.').toEqual([]);
  });
});
