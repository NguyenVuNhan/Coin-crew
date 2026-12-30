import { expect, test } from '@playwright/test';
import {
  addTripExpense, createActorContext, createTrip, joinTrip, PHONE_VI, signIn, todayIso,
} from './group-shares-helpers';

test('fewest transfers persists both ways and is read-only for ordinary members', async ({ browser }) => {
  const owner = await createActorContext(browser, PHONE_VI);
  const member = await createActorContext(browser, PHONE_VI);
  const page = await owner.newPage();
  const other = await member.newPage();
  await signIn(page, { sub: 'fewest-owner', name: 'Minh' });
  await signIn(other, { sub: 'fewest-member', name: 'Bình' });
  const trip = await createTrip(page, { name: 'Cầu lông', preset: 'sport', people: ['An', 'Chi'] });
  const { tripId, myPid, groupToken } = trip;
  await joinTrip(other, tripId, groupToken, { name: 'Bình', gender: 'M' });
  const an = trip.pidByName('An');
  const chi = trip.pidByName('Chi');

  // Chi owes An and An owes Minh. Combining debts sends Chi directly to Minh.
  for (const [payerId, participantId] of [[myPid, an], [an, chi]] as const) {
    await addTripExpense(page, tripId, {
      description: 'Sân', spentOn: todayIso(), amount: 100_000, payerId,
      mode: 'equal', entries: [{ participantId, value: 1 }],
    });
  }

  const group = `/t/${tripId}`;
  const settings = `${group}/settings`;
  const name = 'Ít lần chuyển khoản nhất';
  const reason = 'Chỉ quản trị viên mới được thay đổi.';
  const toggle = page.getByRole('switch', { name });
  await page.goto(settings);
  await expect(toggle).not.toBeChecked();
  await toggle.click();
  await expect(toggle).toBeChecked();
  await expect(page.getByText(reason)).toHaveCount(0);
  await page.reload();
  await expect(toggle).toBeChecked();
  await page.goto(group);
  await expect(page.getByTestId(`transfer-${chi}-${myPid}`)).toBeVisible();

  await other.goto(settings);
  const readOnly = other.getByRole('switch', { name });
  await expect(readOnly).toBeChecked();
  await expect(readOnly).toBeDisabled();
  const reasons = other.getByText(reason, { exact: true });
  await expect(reasons).toHaveCount(2);
  await expect(reasons.first()).toBeVisible();
  await expect(reasons.last()).toBeVisible();

  await page.goto(settings);
  await toggle.click();
  await expect(toggle).not.toBeChecked();
  await page.reload();
  await expect(toggle).toBeVisible();
  await expect(toggle).not.toBeChecked();
  await page.goto(group);
  await expect(page.getByTestId(`transfer-${an}-${myPid}`)).toBeVisible();
  await expect(page.getByTestId(`transfer-${chi}-${myPid}`)).toHaveCount(0);
  await member.close();
  await owner.close();
});
