import { test, expect } from '@playwright/test';
import { signIn } from './group-shares-helpers';

test('ratings: sport group /t/:id/ratings star voting, persistence, and reset', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 375, height: 812 } });
  await context.addInitScript(() => localStorage.setItem('lang', 'en'));
  const page = await context.newPage();

  await signIn(page, { sub: 'e2e-ratings', name: 'Minh', email: 'ratings@example.com' });

  const tripRes = await page.request.post('/api/trips', {
    data: {
      name: 'Sunday Badminton',
      preset: 'sport',
      defaultLang: 'en',
      people: ['An', 'Bình', 'Chi'],
    },
  });
  expect(tripRes.ok()).toBe(true);
  const { tripId } = (await tripRes.json()) as { tripId: string };

  const enableRes = await page.request.patch(`/api/trips/${tripId}`, {
    data: { ratingsEnabled: true },
  });
  expect(enableRes.ok()).toBe(true);

  const viewRes = await page.request.get(`/api/trips/${tripId}`);
  expect(viewRes.ok()).toBe(true);
  const view = (await viewRes.json()) as { people: Array<{ id: string; name: string }> };
  const minhPid = view.people.find((p) => p.name === 'Minh')!.id;
  const anPid = view.people.find((p) => p.name === 'An')!.id;

  await page.goto(`/t/${tripId}/ratings`);
  await expect(page.locator('.fsl-ratings')).toBeVisible();
  await expect(page.locator('.fsl-ratings__budget')).toBeVisible();

  const anVote = page.getByTestId(`star-vote-${anPid}`);
  await expect(anVote).toBeVisible();
  await expect(anVote).toHaveAttribute('data-my-stars', '0');

  // Give An 2 stars.
  await anVote.click();
  await expect(anVote).toHaveAttribute('data-my-stars', '1');
  await expect(anVote).toContainText('1');

  await anVote.click();
  await expect(anVote).toHaveAttribute('data-my-stars', '2');
  await expect(anVote).toContainText('2');

  // Self-rating is blocked.
  const myVote = page.getByTestId(`star-vote-${minhPid}`);
  await myVote.click();
  await expect(myVote).toHaveAttribute('data-my-stars', '0');

  // Reload and verify stars persisted.
  await page.reload();
  const anVoteAfterReload = page.getByTestId(`star-vote-${anPid}`);
  await expect(anVoteAfterReload).toHaveAttribute('data-my-stars', '2');
  await expect(anVoteAfterReload).toContainText('2');

  // Keyboard reset ('0') clears stars back to 0.
  await anVoteAfterReload.focus();
  await anVoteAfterReload.press('0');
  await expect(anVoteAfterReload).toHaveAttribute('data-my-stars', '0');

  await context.close();
});
