import { screen, within } from '@testing-library/react';
import type userEvent from '@testing-library/user-event';

/** Enters `digits` on the amount keypad and clicks `key-done` to fold the amount. */
export async function finishAmount(
  user: ReturnType<typeof userEvent.setup>,
  digits: string,
): Promise<void> {
  // The entry route is loaded on demand before its keypad mounts.
  await screen.findByTestId('amount-display', {}, { timeout: 5000 });
  if (!screen.queryByTestId('amount-keypad')) {
    // B9: the keypad may have been hidden (see closeKeypad); tap the amount to bring it back.
    await user.click(screen.getByTestId('amount-display'));
  }
  await screen.findByTestId('amount-keypad', {}, { timeout: 5000 });
  for (const ch of digits) {
    const testId = ch === ',' ? 'key-comma' : `key-${ch}`;
    await user.click(screen.getByTestId(testId));
  }
  await user.click(screen.getByTestId('key-done'));
}

/**
 * Formerly expanded the details fold to reveal wallet, date, note, and extra details rows.
 * Vay/Nợ shows payer, date and wallet in an always-open card (#140), so there is nothing to open.
 */
export async function openDetails(
  user: ReturnType<typeof userEvent.setup>,
): Promise<void> {
  // B9: the details are always visible once the keypad is closed; nothing to open.
  void user;
  if (screen.queryByTestId('shared-details-card')) return;
  await screen.findByTestId('entry-essentials');
}

/** B9: the category grid lives in a sheet opened from the "Danh mục" row. */
export async function openCategorySheet(
  user: ReturnType<typeof userEvent.setup>,
): Promise<void> {
  await user.click(await screen.findByTestId('entry-category-row'));
}

/** B9: opens the "Cho ai" picker (closing the keypad first when it hides the lists). */
export async function openChoAi(user: ReturnType<typeof userEvent.setup>): Promise<void> {
  let row = screen.queryByTestId('entry-cho-ai-row');
  if (!row) {
    await closeKeypad(user);
    row = await screen.findByTestId('entry-cho-ai-row');
  }
  await user.click(row);
}

/**
 * B9: opens the people sheet. Once someone is picked, the "Chia cho" line under Cho ai opens it; before that,
 * it opens through Cho ai → "Người khác".
 */
export async function openPeopleSheet(user: ReturnType<typeof userEvent.setup>): Promise<void> {
  const section = screen.queryByTestId('entry-people');
  if (section) {
    await user.click(within(section).getAllByRole('button')[0]!);
    return;
  }
  await openChoAi(user);
  await user.click(await screen.findByTestId('choai-other-person'));
}

/** B9: picks one of my groups through Cho ai. */
export async function pickGroup(user: ReturnType<typeof userEvent.setup>, tripId: string): Promise<void> {
  await openChoAi(user);
  await user.click(await screen.findByTestId(`choai-group-${tripId}`));
}

/**
 * Picks people the way the entry page now does it: open the people sheet (through Cho ai the first time),
 * add each name, then close it.
 */
export async function pickPeople(
  user: ReturnType<typeof userEvent.setup>,
  names: readonly string[],
): Promise<void> {
  await openPeopleSheet(user);
  for (const name of names) {
    await user.click(await screen.findByRole('button', { name: new RegExp(`^(Thêm|Add) ${name}$`) }));
  }
  await user.click(screen.getByRole('button', { name: /^(Xong|Done)$/ }));
}

/**
 * B9: clicks a category tile, opening the category sheet from the "Danh mục" row first when the
 * grid isn't on screen (the grid now lives in a sheet).
 */
export async function clickCategoryTile(
  user: ReturnType<typeof userEvent.setup>,
  testId: string,
): Promise<void> {
  if (!screen.queryByTestId(testId)) {
    const row = await screen.findByTestId('entry-category-row', {}, { timeout: 5000 });
    await user.click(row);
  }
  await user.click(await screen.findByTestId(testId));
}

/** B9: hides the keypad (its ⌄ key) so the lists below the amount render. */
export async function closeKeypad(user: ReturnType<typeof userEvent.setup>): Promise<void> {
  // Edit flows open with the keypad already closed; then there is nothing to do.
  await screen.findByTestId('amount-display', {}, { timeout: 5000 });
  const keypad = screen.queryByTestId('amount-keypad');
  if (keypad) await user.click(within(keypad).getByTestId('key-done'));
}

/** B9: closes an open sheet (the category sheet) with Escape. */
export async function closeSheet(user: ReturnType<typeof userEvent.setup>): Promise<void> {
  await user.keyboard('{Escape}');
}
