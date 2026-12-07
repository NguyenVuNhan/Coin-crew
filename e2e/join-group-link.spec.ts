import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';

const MINH_BANK = {
  bin: '970407',
  accountNumber: '19031234565678',
  holderName: 'Nguyen Van Minh',
};

interface TripSetupResult {
  tripId: string;
  token: string;
  viewToken: string;
  meId: string;
  peopleByName: Record<string, string>;
}

async function englishContext(browser: Browser): Promise<BrowserContext> {
  const context = await browser.newContext({ viewport: { width: 375, height: 812 } });
  await context.addInitScript(() => localStorage.setItem('lang', 'en'));
  return context;
}

async function noSidewaysScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
}

async function loginAndConsent(page: Page, sub: string, name: string) {
  const loginRes = await page.request.post('/api/test/login', {
    data: { sub, name, email: `${sub}@example.com` },
  });
  expect(loginRes.ok()).toBe(true);
  const { userId } = (await loginRes.json()) as { userId: string };
  const consentRes = await page.request.post('/api/me/consent');
  expect(consentRes.ok()).toBe(true);
  await page.context().addInitScript((uid: string) => localStorage.setItem(`cc.consent.${uid}`, '1'), userId);
}

async function signInViaSheet(
  page: Page,
  user: { sub: string; name: string; email?: string; consent?: boolean },
): Promise<{ returnTo: string; userId: string }> {
  const dialog = page.getByRole('dialog', { name: 'Sign in' });
  await expect(dialog).toBeVisible();

  const googleLink = dialog.getByRole('link', { name: 'Sign in with Google' });
  const href = await googleLink.getAttribute('href');
  expect(href).toMatch(/^\/api\/auth\/google\/start\?returnTo=/);

  const returnTo = new URL(href!, 'http://localhost').searchParams.get('returnTo');
  expect(returnTo).toBeTruthy();

  const loginRes = await page.request.post('/api/test/login', {
    data: { sub: user.sub, name: user.name, email: user.email ?? `${user.sub}@example.com` },
  });
  expect(loginRes.ok()).toBe(true);
  const { userId } = (await loginRes.json()) as { userId: string };

  if (user.consent !== false) {
    const consentRes = await page.request.post('/api/me/consent');
    expect(consentRes.ok()).toBe(true);
    await page.context().addInitScript((uid: string) => localStorage.setItem(`cc.consent.${uid}`, '1'), userId);
  }

  await page.goto(returnTo!);
  return { returnTo: returnTo!, userId };
}

async function createTripViaApi(
  page: Page,
  opts: {
    name: string;
    preset?: 'trip' | 'sport';
    people: Array<string | { name: string; gender?: 'M' | 'F' }>;
    myGender?: 'M' | 'F';
    withBank?: boolean;
    theme?: 'pink' | 'orchid' | 'sky' | 'indigo' | 'jade';
  },
): Promise<TripSetupResult> {
  const tripRes = await page.request.post('/api/trips', {
    data: {
      name: opts.name,
      preset: opts.preset ?? 'trip',
      defaultLang: 'en',
      people: opts.people,
      ...(opts.myGender ? { myGender: opts.myGender } : {}),
      ...(opts.withBank ? { myBank: MINH_BANK } : {}),
    },
  });
  expect(tripRes.ok()).toBe(true);
  const { tripId } = (await tripRes.json()) as { tripId: string };

  if (opts.theme) {
    const patchRes = await page.request.patch(`/api/trips/${tripId}`, {
      data: { theme: opts.theme },
    });
    expect(patchRes.ok()).toBe(true);
  }

  const viewRes = await page.request.get(`/api/trips/${tripId}`);
  expect(viewRes.ok()).toBe(true);
  const view = (await viewRes.json()) as {
    links: { group: string; view: string };
    me: { participantId: string };
    people: Array<{ id: string; name: string }>;
  };

  const peopleByName: Record<string, string> = {};
  for (const person of view.people) {
    peopleByName[person.name] = person.id;
  }

  return {
    tripId,
    token: view.links.group,
    viewToken: view.links.view,
    meId: view.me.participantId,
    peopleByName,
  };
}

async function addEqualExpenseViaApi(
  page: Page,
  tripId: string,
  description: string,
  amount: number,
  payerId: string,
  participantIds: string[],
) {
  const res = await page.request.post(`/api/trips/${tripId}/expenses`, {
    data: {
      description,
      amount,
      spentOn: '2026-11-05',
      payerId,
      mode: 'equal',
      entries: participantIds.map((participantId) => ({ participantId, value: 1 })),
    },
  });
  expect(res.ok()).toBe(true);
}

test('0A-0C: Link nhóm InviteCard on new trip, InviteSheet modal regeneration, and dead old link', async ({ browser }) => {
  const minhContext = await englishContext(browser);
  await minhContext.grantPermissions(['clipboard-read', 'clipboard-write']);
  const minh = await minhContext.newPage();
  await loginAndConsent(minh, 'jgl-0-minh', 'Minh');

  // 0A: Organiser creates a brand-new trip via UI and sees InviteCard at top of /t/:tripId.
  await minh.goto('/trips/new');
  await minh.getByLabel('Group name').fill('Đà Lạt 0A');
  const nameToAdd = minh.getByLabel('Name to add');
  for (const name of ['An', 'Chi']) {
    await nameToAdd.fill(name);
    await nameToAdd.press('Enter');
  }
  await minh.getByRole('button', { name: 'Create group' }).click();
  await expect(minh).toHaveURL(/\/t\/[^/]+$/);
  const tripUrl = minh.url();

  const inviteCardHeading = minh.getByRole('heading', { name: 'Invite your group' });
  await expect(inviteCardHeading).toBeVisible();
  const cardInput = minh.getByLabel('Group link');
  await expect(cardInput).toHaveValue(/\/j\/[^/?]+/);
  await minh.getByRole('button', { name: 'Copy' }).click();
  await expect(minh.getByRole('button', { name: 'Copied' })).toBeVisible();
  await noSidewaysScroll(minh);

  // Add an expense so InviteCard is replaced by BalanceCard.
  await minh.getByRole('link', { name: '+ Add expense' }).click();
  await minh.getByLabel('What for').fill('Homestay');
  await minh.getByLabel('Amount', { exact: true }).fill('300.000');
  await minh.getByRole('button', { name: 'Add expense' }).click();
  await expect(minh).toHaveURL(tripUrl);
  await expect(inviteCardHeading).toHaveCount(0);

  // 0B & 0C: Open People -> Invite -> InviteSheet -> regenerate with custom <Modal> (no native dialog).
  await minh.getByRole('link', { name: /^\d+ people in this group$/ }).click();
  await expect(minh).toHaveURL(/\/people$/);
  await minh.getByRole('button', { name: 'Invite' }).click();

  const inviteDialog = minh.getByRole('dialog', { name: 'Invite' });
  await expect(inviteDialog).toBeVisible();
  const groupLinkFieldset = inviteDialog.locator('fieldset', { hasText: 'Group link' });
  const viewLinkFieldset = inviteDialog.locator('fieldset', { hasText: 'View-only link' });
  await expect(groupLinkFieldset.getByLabel('Group link')).toBeVisible();
  await expect(viewLinkFieldset.getByLabel('View-only link')).toBeVisible();

  const oldGroupUrl = await groupLinkFieldset.getByLabel('Group link').inputValue();
  expect(oldGroupUrl).toMatch(/\/j\/[^/?]+/);

  let nativeDialogFired = false;
  minh.on('dialog', async (dialog) => {
    nativeDialogFired = true;
    await dialog.dismiss();
  });

  await groupLinkFieldset.getByRole('button', { name: 'Make a new link' }).click();
  const confirmModal = minh.getByRole('dialog', { name: 'Make a new link?' });
  await expect(confirmModal).toBeVisible();
  await expect(confirmModal.getByText('The old link will stop working. Make a new one?')).toBeVisible();
  expect(nativeDialogFired).toBe(false);

  await confirmModal.getByRole('button', { name: 'Make a new link' }).click();
  await expect(confirmModal).toHaveCount(0);
  await expect(groupLinkFieldset.getByLabel('Group link')).not.toHaveValue(oldGroupUrl);
  const newGroupUrl = await groupLinkFieldset.getByLabel('Group link').inputValue();
  expect(newGroupUrl).toMatch(/\/j\/[^/?]+/);
  await noSidewaysScroll(minh);

  // Old token returns dead-link screen; new token opens /who cleanly.
  const guestContext = await englishContext(browser);
  const guest = await guestContext.newPage();

  await guest.goto(oldGroupUrl);
  await expect(guest.getByText('This link no longer works. Ask the organiser for a new one.')).toBeVisible();

  await guest.goto(newGroupUrl);
  await expect(guest).toHaveURL(/\/j\/[^/]+\/who(\?.*)?$/);
  await expect(guest.getByRole('heading', { name: 'Who are you?' })).toBeVisible();

  await guestContext.close();
  await minhContext.close();
});

test('1A: signed-in user with unique name joins straight to /t/:tripId', async ({ browser }) => {
  const minhContext = await englishContext(browser);
  const minh = await minhContext.newPage();
  await loginAndConsent(minh, 'jgl-1a-minh', 'Minh');
  const { tripId, token } = await createTripViaApi(minh, { name: 'Trip 1A', people: ['An', 'Chi'] });

  const dungContext = await englishContext(browser);
  const dung = await dungContext.newPage();
  await loginAndConsent(dung, 'jgl-1a-dung', 'Dũng');

  await dung.goto(`/j/${token}`);
  await expect(dung).toHaveURL(/\/who(\?.*)?$/);
  await dung.getByRole('button', { name: 'Not on the list? Join as Dũng' }).click();

  await expect(dung).toHaveURL(new RegExp(`/t/${tripId}$`));
  await expect(dung.getByRole('heading', { name: 'Trip 1A' })).toBeVisible();
  await noSidewaysScroll(dung);

  await dungContext.close();
  await minhContext.close();
});

test('1B: sport group user missing gender sees "You play as" before joining', async ({ browser }) => {
  const minhContext = await englishContext(browser);
  const minh = await minhContext.newPage();
  await loginAndConsent(minh, 'jgl-1b-minh', 'Minh');
  const { tripId, token } = await createTripViaApi(minh, {
    name: 'Sport 1B',
    preset: 'sport',
    myGender: 'M',
    people: [{ name: 'An', gender: 'M' }],
  });

  const playerContext = await englishContext(browser);
  const player = await playerContext.newPage();
  await loginAndConsent(player, 'jgl-1b-nam', 'NamPlayer');

  await player.goto(`/j/${token}`);
  await expect(player).toHaveURL(/\/who(\?.*)?$/);
  await player.getByRole('button', { name: 'Not on the list? Join as NamPlayer' }).click();

  const playAs = player.getByRole('radiogroup', { name: 'You play as' });
  await expect(playAs).toBeVisible();
  const joinBtn = player.getByRole('button', { name: 'Join as NamPlayer', exact: true });
  await expect(joinBtn).toBeDisabled();

  await playAs.getByRole('radio', { name: 'Male', exact: true }).click();
  await expect(joinBtn).toBeEnabled();
  await joinBtn.click();

  await expect(player).toHaveURL(new RegExp(`/t/${tripId}$`));
  await expect(player.getByRole('heading', { name: 'Sport 1B' })).toBeVisible();
  await noSidewaysScroll(player);

  await playerContext.close();
  await minhContext.close();
});

test('1C: signed-in user with guest look-alike declines claim via "No, add me"', async ({ browser }) => {
  const minhContext = await englishContext(browser);
  const minh = await minhContext.newPage();
  await loginAndConsent(minh, 'jgl-1c-minh', 'Minh');
  const { tripId, token } = await createTripViaApi(minh, { name: 'Trip 1C', people: ['Bình'] });

  const binhContext = await englishContext(browser);
  const binh = await binhContext.newPage();
  await loginAndConsent(binh, 'jgl-1c-binh', 'Binh');

  await binh.goto(`/j/${token}`);
  await expect(binh).toHaveURL(/\/who(\?.*)?$/);
  await binh.getByRole('button', { name: 'Not on the list? Join as Binh' }).click();

  await expect(binh.getByText('"Binh" looks like "Bình", who\'s already in this trip.')).toBeVisible();
  await binh.getByRole('button', { name: 'No, add me' }).click();

  await expect(binh).toHaveURL(new RegExp(`/t/${tripId}$`));
  await expect(binh.getByRole('heading', { name: 'Trip 1C' })).toBeVisible();

  await binhContext.close();
  await minhContext.close();
});

test('1D & 2E: signed-in user matching existing member name joins directly and member row is non-interactive', async ({ browser }) => {
  const minhContext = await englishContext(browser);
  const minh = await minhContext.newPage();
  await loginAndConsent(minh, 'jgl-1d-minh1', 'Minh');
  const { tripId, token } = await createTripViaApi(minh, { name: 'Trip 1D', people: ['Chi'] });

  const otherMinhContext = await englishContext(browser);
  const otherMinh = await otherMinhContext.newPage();
  await loginAndConsent(otherMinh, 'jgl-1d-minh2', 'Minh');

  await otherMinh.goto(`/j/${token}`);
  await expect(otherMinh).toHaveURL(/\/who(\?.*)?$/);

  // 2E: Existing member row is non-interactive "Has an account" when signed in.
  const memberRow = otherMinh.locator('.fsl-who__row--member');
  await expect(memberRow).toHaveCount(1);
  await expect(memberRow).toHaveAttribute('aria-disabled', 'true');
  await expect(memberRow.getByText('Has an account', { exact: true })).toBeVisible();
  await expect(otherMinh.getByRole('link', { name: /Minh/ })).toHaveCount(0);
  await expect(otherMinh.getByRole('button', { name: /^Minh$/ })).toHaveCount(0);

  await memberRow.click();
  await expect(otherMinh.getByRole('dialog', { name: 'Sign in' })).toHaveCount(0);

  // 1D: Clicking "Not on the list? Join as Minh" joins directly without claim prompt or 403.
  await otherMinh.getByRole('button', { name: 'Not on the list? Join as Minh' }).click();
  await expect(otherMinh).toHaveURL(new RegExp(`/t/${tripId}$`));
  await expect(otherMinh.getByRole('heading', { name: 'Trip 1D' })).toBeVisible();

  await otherMinhContext.close();
  await minhContext.close();
});

test('2A: signed-in non-member claims guest via "Continue as ..." (look-alike & non-matching) surviving reload', async ({ browser }) => {
  const minhContext = await englishContext(browser);
  const minh = await minhContext.newPage();
  await loginAndConsent(minh, 'jgl-2a-minh', 'Minh');
  const { tripId, token, meId, peopleByName } = await createTripViaApi(minh, {
    name: 'Trip 2A',
    people: ['Bình', 'Chi'],
    withBank: true,
  });
  await addEqualExpenseViaApi(minh, tripId, 'Coffee', 200000, meId, [meId, peopleByName['Chi']!]);

  // Auto-matched look-alike Binh -> Bình (settled -> /owe)
  const binhContext = await englishContext(browser);
  const binh = await binhContext.newPage();
  await loginAndConsent(binh, 'jgl-2a-binh', 'Binh');

  await binh.goto(`/j/${token}`);
  await expect(binh).toHaveURL(/\/who(\?.*)?$/);
  await binh.getByRole('radio', { name: /Bình/ }).click();
  await binh.getByRole('button', { name: 'Continue as Bình' }).click();

  await expect(binh).toHaveURL(new RegExp(`/j/${token}/owe$`));
  await expect(binh.getByText('You asked to claim Bình. A member will approve it.')).toBeVisible();
  await expect(binh.getByRole('link', { name: 'Join the group' })).toHaveCount(0);
  await expect(binh.getByRole('button', { name: 'Join the group' })).toHaveCount(0);
  await binh.reload();
  await expect(binh.getByText('You asked to claim Bình. A member will approve it.')).toBeVisible();
  await expect(binh.getByRole('link', { name: 'Join the group' })).toHaveCount(0);

  // Non-matching nickname Nickname -> Chi (owes Minh -> /pay/:toId)
  const nickContext = await englishContext(browser);
  const nick = await nickContext.newPage();
  await loginAndConsent(nick, 'jgl-2a-nick', 'Nickname');

  await nick.goto(`/j/${token}`);
  await expect(nick).toHaveURL(/\/who(\?.*)?$/);
  await nick.getByRole('radio', { name: /Chi/ }).click();
  await nick.getByRole('button', { name: 'Continue as Chi' }).click();

  await expect(nick).toHaveURL(new RegExp(`/j/${token}/pay/${meId}`));
  await expect(nick.getByText('You asked to claim Chi. A member will approve it.')).toBeVisible();
  await expect(nick.getByRole('link', { name: 'Join the group' })).toHaveCount(0);
  await expect(nick.getByRole('button', { name: 'Join the group' })).toHaveCount(0);
  await nick.reload();
  await expect(nick.getByText('You asked to claim Chi. A member will approve it.')).toBeVisible();
  await expect(nick.getByRole('link', { name: 'Join the group' })).toHaveCount(0);

  await nickContext.close();
  await binhContext.close();
  await minhContext.close();
});

test('2B: "Not on the list? Join as Binh" -> "Yes, I\'m Bình" sends claim and shows waiting banner', async ({ browser }) => {
  const minhContext = await englishContext(browser);
  const minh = await minhContext.newPage();
  await loginAndConsent(minh, 'jgl-2b-minh', 'Minh');
  const { token } = await createTripViaApi(minh, { name: 'Trip 2B', people: ['Bình'] });

  const binhContext = await englishContext(browser);
  const binh = await binhContext.newPage();
  await loginAndConsent(binh, 'jgl-2b-binh', 'Binh');

  await binh.goto(`/j/${token}`);
  await expect(binh).toHaveURL(/\/who(\?.*)?$/);
  await binh.getByRole('button', { name: 'Not on the list? Join as Binh' }).click();

  await expect(binh.getByText('"Binh" looks like "Bình", who\'s already in this trip.')).toBeVisible();
  await binh.getByRole('button', { name: "Yes, I'm Bình" }).click();

  await expect(binh).toHaveURL(new RegExp(`/j/${token}/(owe|pay/)`));
  await expect(binh.getByText('You asked to claim Bình. A member will approve it.')).toBeVisible();

  await binhContext.close();
  await minhContext.close();
});

test('2C: admin approves one claimant and rejects another on /t/:tripId/approvals', async ({ browser }) => {
  const minhContext = await englishContext(browser);
  const minh = await minhContext.newPage();
  await loginAndConsent(minh, 'jgl-2c-minh', 'Minh');
  const { tripId, token } = await createTripViaApi(minh, { name: 'Trip 2C', people: ['Bình', 'Chi'] });

  const binhContext = await englishContext(browser);
  const binh = await binhContext.newPage();
  await loginAndConsent(binh, 'jgl-2c-binh', 'Binh');
  await binh.goto(`/j/${token}`);
  await binh.getByRole('radio', { name: /Bình/ }).click();
  await binh.getByRole('button', { name: 'Continue as Bình' }).click();
  await expect(binh).toHaveURL(new RegExp(`/j/${token}/owe$`));
  await expect(binh.getByText('You asked to claim Bình. A member will approve it.')).toBeVisible();

  const nickContext = await englishContext(browser);
  const nick = await nickContext.newPage();
  await loginAndConsent(nick, 'jgl-2c-nick', 'Nick');
  await nick.goto(`/j/${token}`);
  await nick.getByRole('radio', { name: /Chi/ }).click();
  await nick.getByRole('button', { name: 'Continue as Chi' }).click();
  await expect(nick).toHaveURL(new RegExp(`/j/${token}/owe$`));
  await expect(nick.getByText('You asked to claim Chi. A member will approve it.')).toBeVisible();

  // Admin approves Bình and rejects Chi on /t/:tripId/approvals.
  await minh.goto(`/t/${tripId}/approvals`);
  const binhItem = minh.locator('.fsl-approvals__item', { hasText: 'Bình wants to become a member' });
  await expect(binhItem).toBeVisible();
  await binhItem.getByRole('button', { name: 'Approve' }).click();
  await expect(binhItem).toHaveCount(0);

  const chiItem = minh.locator('.fsl-approvals__item', { hasText: 'Chi wants to become a member' });
  await expect(chiItem).toBeVisible();
  await chiItem.getByRole('button', { name: 'Reject' }).click();
  await expect(minh).toHaveURL(new RegExp(`/t/${tripId}$`));

  // Approved claimant reloads /j/:token/owe and opens /t/:tripId.
  await binh.reload();
  await expect(binh).toHaveURL(new RegExp(`/t/${tripId}/owe$`));
  await binh.getByRole('link', { name: 'See the group' }).click();
  await expect(binh).toHaveURL(new RegExp(`/t/${tripId}$`));
  await expect(binh.getByRole('heading', { name: 'Trip 2C' })).toBeVisible();

  // Rejected claimant reloads /j/:token/owe and stays guest without pending banner.
  await nick.reload();
  await expect(nick).toHaveURL(new RegExp(`/j/${token}/owe$`));
  await expect(nick.getByText('Viewing as Chi')).toBeVisible();
  await expect(nick.getByText(/You asked to claim/)).toHaveCount(0);
  await expect(nick.getByRole('link', { name: 'Join the group' })).toBeVisible();

  await nickContext.close();
  await binhContext.close();
  await minhContext.close();
});

test('2D: contested claim keeps User 2 on /who with alert and does not bind device pick', async ({ browser }) => {
  const minhContext = await englishContext(browser);
  const minh = await minhContext.newPage();
  await loginAndConsent(minh, 'jgl-2d-minh', 'Minh');
  const { token } = await createTripViaApi(minh, { name: 'Trip 2D', people: ['Bình'] });

  const user1Context = await englishContext(browser);
  const user1 = await user1Context.newPage();
  await loginAndConsent(user1, 'jgl-2d-u1', 'UserOne');
  await user1.goto(`/j/${token}`);
  await user1.getByRole('radio', { name: /Bình/ }).click();
  await user1.getByRole('button', { name: 'Continue as Bình' }).click();
  await expect(user1).toHaveURL(new RegExp(`/j/${token}/owe$`));

  const user2Context = await englishContext(browser);
  const user2 = await user2Context.newPage();
  await loginAndConsent(user2, 'jgl-2d-u2', 'UserTwo');
  await user2.goto(`/j/${token}`);
  await expect(user2).toHaveURL(/\/who(\?.*)?$/);
  await user2.getByRole('radio', { name: /Bình/ }).click();
  await user2.getByRole('button', { name: 'Continue as Bình' }).click();

  await expect(user2).toHaveURL(new RegExp(`/j/${token}/who(\\?.*)?$`));
  await expect(user2.getByRole('alert')).toContainText('Someone else already asked to be this person. Ask a group admin.');

  // Revisiting /j/:token still routes to /who (device pick was NOT bound to Bình).
  await user2.goto(`/j/${token}`);
  await expect(user2).toHaveURL(new RegExp(`/j/${token}/who(\\?.*)?$`));

  await user2Context.close();
  await user1Context.close();
  await minhContext.close();
});

test('3A & 3B: guest single debt shows QR + LanguageButton, "I\'ve paid" waiting card persists on reload and /j/:token', async ({ browser }) => {
  const minhContext = await englishContext(browser);
  const minh = await minhContext.newPage();
  await loginAndConsent(minh, 'jgl-3ab-minh', 'Minh');
  const { tripId, token, meId, peopleByName } = await createTripViaApi(minh, {
    name: 'Trip 3AB',
    people: ['Chi'],
    withBank: true,
  });
  await addEqualExpenseViaApi(minh, tripId, 'Dinner', 300000, meId, [meId, peopleByName['Chi']!]);

  const guestContext = await englishContext(browser);
  const guest = await guestContext.newPage();

  await guest.goto(`/j/${token}`);
  await expect(guest).toHaveURL(/\/who(\?.*)?$/);
  await guest.getByRole('radio', { name: /Chi/ }).click();
  await guest.getByRole('button', { name: 'Continue as Chi' }).click();

  await expect(guest).toHaveURL(new RegExp(`/j/${token}/pay/${meId}`));
  await expect(guest.getByRole('img', { name: /VietQR code to pay Minh/ })).toBeVisible();
  await expect(guest.locator('header').getByRole('button', { name: 'Switch to Tiếng Việt' })).toBeVisible();
  await noSidewaysScroll(guest);

  await guest.getByRole('button', { name: "I've paid" }).click();
  await expect(guest.getByText('Payment sent · 150.000₫', { exact: true })).toBeVisible();
  await expect(guest.getByText('Paid by mistake? Ask Minh to tap "Didn\'t arrive".')).toBeVisible();
  await expect(guest.getByRole('link', { name: /Back to (group|trip)/i })).toHaveCount(0);
  await expect(guest.getByRole('button', { name: /Back to (group|trip)/i })).toHaveCount(0);
  await noSidewaysScroll(guest);

  await guest.reload();
  await expect(guest.getByText('Payment sent · 150.000₫', { exact: true })).toBeVisible();
  await expect(guest.getByText('Paid by mistake? Ask Minh to tap "Didn\'t arrive".')).toBeVisible();

  // Revisiting /j/:token remembers Chi and shows the waiting payment card/row.
  await guest.goto(`/j/${token}`);
  await expect(guest).toHaveURL(new RegExp(`/j/${token}/owe$`));
  await expect(guest.getByText('Viewing as Chi')).toBeVisible();
  await expect(guest.getByText('Waiting for Minh to confirm')).toBeVisible();

  await guestContext.close();
  await minhContext.close();
});

test('3C-3E: multi-debt, settled 0₫, return visit without /who, and Switch guest', async ({ browser }) => {
  const minhContext = await englishContext(browser);
  const minh = await minhContext.newPage();
  await loginAndConsent(minh, 'jgl-3ce-minh', 'Minh');
  const { tripId, token, meId, peopleByName } = await createTripViaApi(minh, {
    name: 'Trip 3CE',
    people: ['An', 'Bình', 'Chi'],
    withBank: true,
  });
  await addEqualExpenseViaApi(minh, tripId, 'Hotel', 200000, meId, [meId, peopleByName['An']!]);
  await addEqualExpenseViaApi(minh, tripId, 'Taxi', 200000, peopleByName['Bình']!, [peopleByName['Bình']!, peopleByName['An']!]);

  const guestContext = await englishContext(browser);
  const guest = await guestContext.newPage();

  // 3C: Multi-debt as An.
  await guest.goto(`/j/${token}`);
  await guest.getByRole('radio', { name: /An/ }).click();
  await guest.getByRole('button', { name: 'Continue as An' }).click();

  await expect(guest).toHaveURL(new RegExp(`/j/${token}/owe$`));
  await expect(guest.getByText('Viewing as An')).toBeVisible();
  await expect(guest.getByRole('link', { name: 'Switch' })).toBeVisible();
  await expect(guest.getByRole('link', { name: 'Pay Minh' })).toBeVisible();
  await expect(guest.getByRole('link', { name: 'Pay Bình' })).toBeVisible();
  await noSidewaysScroll(guest);

  // 3E: Return visit /j/:token remembers An without asking /who.
  await guest.goto(`/j/${token}`);
  await expect(guest).toHaveURL(new RegExp(`/j/${token}/owe$`));
  await expect(guest.getByText('Viewing as An')).toBeVisible();

  // 3E + 3D: Switch to settled guest Chi (0₫).
  await guest.getByRole('link', { name: 'Switch' }).click();
  await expect(guest).toHaveURL(new RegExp(`/j/${token}/who$`));
  await guest.getByRole('radio', { name: /Chi/ }).click();
  await guest.getByRole('button', { name: 'Continue as Chi' }).click();

  await expect(guest).toHaveURL(new RegExp(`/j/${token}/owe$`));
  await expect(guest.getByText('Viewing as Chi')).toBeVisible();
  await expect(guest.getByRole('link', { name: 'Switch' })).toBeVisible();
  await expect(guest.getByText("You're all set")).toBeVisible();
  await noSidewaysScroll(guest);

  await guestContext.close();
  await minhContext.close();
});

test('4A-i & 4A-ii: guest signs in from /who footer (fresh, returning, and existing member)', async ({ browser }) => {
  const minhContext = await englishContext(browser);
  const minh = await minhContext.newPage();
  await loginAndConsent(minh, 'jgl-4a-minh', 'Minh');
  const { tripId, token } = await createTripViaApi(minh, { name: 'Trip 4A', people: ['Chi', 'An'] });

  // 4A-i: Fresh guest signs in via footer "Log in" as non-member -> stays on /who signed in.
  const freshContext = await englishContext(browser);
  const fresh = await freshContext.newPage();
  await fresh.goto(`/j/${token}`);
  await expect(fresh).toHaveURL(/\/who(\?.*)?$/);
  await fresh.getByRole('button', { name: 'Log in' }).click();
  await signInViaSheet(fresh, { sub: 'jgl-4a-dung', name: 'Dũng' });
  await expect(fresh).toHaveURL(new RegExp(`/j/${token}/who(\\?.*)?$`));
  await expect(fresh.getByRole('button', { name: 'Not on the list? Join as Dũng' })).toBeVisible();
  await freshContext.close();

  // 4A-ii: Returning guest who already picked Chi signs in via footer "Log in" -> stays on /who with Continue as Chi + Join.
  const returningContext = await englishContext(browser);
  const returning = await returningContext.newPage();
  await returning.goto(`/j/${token}`);
  await returning.getByRole('radio', { name: /Chi/ }).click();
  await returning.getByRole('button', { name: 'Continue as Chi' }).click();
  await expect(returning).toHaveURL(new RegExp(`/j/${token}/owe$`));

  await returning.getByRole('link', { name: 'Switch' }).click();
  await expect(returning).toHaveURL(new RegExp(`/j/${token}/who$`));
  await returning.getByRole('button', { name: 'Log in' }).click();
  await signInViaSheet(returning, { sub: 'jgl-4a-lan', name: 'Lan' });
  await expect(returning).toHaveURL(new RegExp(`/j/${token}/who(\\?.*)?$`));
  await expect(returning.getByRole('radio', { name: /Chi/ })).toHaveAttribute('aria-checked', 'true');
  await expect(returning.getByRole('button', { name: 'Continue as Chi' })).toBeVisible();
  await expect(returning.getByRole('button', { name: 'Not on the list? Join as Lan' })).toBeVisible();
  await returningContext.close();

  // Existing member signs in on /who via footer "Log in" -> auto-redirects to /t/:tripId.
  const memberFooterContext = await englishContext(browser);
  const memberFooter = await memberFooterContext.newPage();
  await memberFooter.goto(`/j/${token}`);
  await expect(memberFooter).toHaveURL(/\/who(\?.*)?$/);
  await memberFooter.getByRole('button', { name: 'Log in' }).click();
  await signInViaSheet(memberFooter, { sub: 'jgl-4a-minh', name: 'Minh' });
  await expect(memberFooter).toHaveURL(new RegExp(`/t/${tripId}$`));
  await memberFooterContext.close();

  // Existing member signs in on /who via clicking member row -> auto-redirects to /t/:tripId.
  const memberRowContext = await englishContext(browser);
  const memberRowPage = await memberRowContext.newPage();
  await memberRowPage.goto(`/j/${token}`);
  await expect(memberRowPage).toHaveURL(/\/who(\?.*)?$/);
  await memberRowPage.getByRole('link', { name: /Minh/ }).click();
  await signInViaSheet(memberRowPage, { sub: 'jgl-4a-minh', name: 'Minh' });
  await expect(memberRowPage).toHaveURL(new RegExp(`/t/${tripId}$`));
  await memberRowContext.close();

  await minhContext.close();
});

test('4B-i to 4B-iii: guest on /owe or /pay/:toId clicks "Log in" -> member, claim pre-selected, or join new', async ({ browser }) => {
  const minhContext = await englishContext(browser);
  const minh = await minhContext.newPage();
  await loginAndConsent(minh, 'jgl-4b-minh', 'Minh');
  const { tripId, token, meId, peopleByName } = await createTripViaApi(minh, {
    name: 'Trip 4B',
    people: ['Chi', 'An'],
    withBank: true,
  });
  await addEqualExpenseViaApi(minh, tripId, 'Dinner', 200000, meId, [meId, peopleByName['Chi']!]);

  // 4B-i: Guest on /pay/:toId signs in as existing member -> lands on /t/:tripId.
  const c1 = await englishContext(browser);
  const p1 = await c1.newPage();
  await p1.goto(`/j/${token}`);
  await p1.getByRole('radio', { name: /Chi/ }).click();
  await p1.getByRole('button', { name: 'Continue as Chi' }).click();
  await expect(p1).toHaveURL(new RegExp(`/j/${token}/pay/${meId}`));
  await p1.getByRole('button', { name: 'Log in' }).click();
  await signInViaSheet(p1, { sub: 'jgl-4b-minh', name: 'Minh' });
  await expect(p1).toHaveURL(new RegExp(`/t/${tripId}$`));
  await c1.close();

  // 4B-ii: Guest on /pay/:toId signs in as non-member -> /who?next=... with Chi pre-selected -> Continue as Chi claims.
  const c2 = await englishContext(browser);
  const p2 = await c2.newPage();
  await p2.goto(`/j/${token}`);
  await p2.getByRole('radio', { name: /Chi/ }).click();
  await p2.getByRole('button', { name: 'Continue as Chi' }).click();
  await expect(p2).toHaveURL(new RegExp(`/j/${token}/pay/${meId}`));
  await p2.getByRole('button', { name: 'Log in' }).click();
  await signInViaSheet(p2, { sub: 'jgl-4b-chinh', name: 'Chinh' });
  await expect(p2).toHaveURL(new RegExp(`/j/${token}/who\\?next=`));
  await expect(p2.getByRole('radio', { name: /Chi/ })).toHaveAttribute('aria-checked', 'true');
  await p2.getByRole('button', { name: 'Continue as Chi' }).click();
  await expect(p2).toHaveURL(new RegExp(`/j/${token}/pay/${meId}`));
  await expect(p2.getByText('You asked to claim Chi. A member will approve it.')).toBeVisible();
  await c2.close();

  // 4B-iii: Guest on /owe signs in as non-member -> /who?next=... with An pre-selected -> Join as Huy -> /t/:tripId.
  const c3 = await englishContext(browser);
  const p3 = await c3.newPage();
  await p3.goto(`/j/${token}`);
  await p3.getByRole('radio', { name: /An/ }).click();
  await p3.getByRole('button', { name: 'Continue as An' }).click();
  await expect(p3).toHaveURL(new RegExp(`/j/${token}/owe$`));
  await p3.getByRole('button', { name: 'Log in' }).click();
  await signInViaSheet(p3, { sub: 'jgl-4b-huy', name: 'Huy' });
  await expect(p3).toHaveURL(new RegExp(`/j/${token}/who\\?next=`));
  await expect(p3.getByRole('radio', { name: /An/ })).toHaveAttribute('aria-checked', 'true');
  await p3.getByRole('button', { name: 'Not on the list? Join as Huy' }).click();
  await expect(p3).toHaveURL(new RegExp(`/t/${tripId}$`));
  await c3.close();

  await minhContext.close();
});

test('ConsentSheet: brand-new user on Link nhóm, /privacy hide & back restore, and Device B per-device consent', async ({ browser }) => {
  const minhContext = await englishContext(browser);
  const minh = await minhContext.newPage();
  await loginAndConsent(minh, 'jgl-consent-minh', 'Minh');
  const { token } = await createTripViaApi(minh, { name: 'Consent Trip', people: ['An'] });

  // Device A: Brand-new user (consentRes NOT called) signs in via Link nhóm.
  const deviceAContext = await englishContext(browser);
  const deviceA = await deviceAContext.newPage();
  await deviceA.goto(`/j/${token}`);
  await expect(deviceA).toHaveURL(/\/who(\?.*)?$/);
  await deviceA.getByRole('button', { name: 'Log in' }).click();
  const { userId } = await signInViaSheet(deviceA, { sub: 'jgl-consent-linh', name: 'Linh', consent: false });

  const consentDialogA = deviceA.getByRole('dialog', { name: 'Before you start' });
  await expect(consentDialogA).toBeVisible();
  await expect(consentDialogA.getByRole('checkbox', { name: 'I agree to the privacy notice' })).toBeVisible();
  await noSidewaysScroll(deviceA);

  // Navigate to /privacy -> sheet hides so notice is readable -> goBack -> sheet reappears.
  await consentDialogA.getByRole('link', { name: 'Read the privacy notice' }).click();
  await expect(deviceA).toHaveURL(/\/privacy$/);
  await expect(deviceA.getByRole('dialog', { name: 'Before you start' })).toHaveCount(0);
  await expect(deviceA.getByRole('heading', { name: 'Privacy notice' })).toBeVisible();
  await noSidewaysScroll(deviceA);

  await deviceA.goBack();
  await expect(deviceA).toHaveURL(new RegExp(`/j/${token}/who(\\?.*)?$`));
  await expect(consentDialogA).toBeVisible();

  await consentDialogA.getByRole('checkbox', { name: 'I agree to the privacy notice' }).check();
  await consentDialogA.getByRole('button', { name: 'Continue' }).click();
  await expect(deviceA.getByRole('dialog', { name: 'Before you start' })).toHaveCount(0);
  expect(await deviceA.evaluate((uid: string) => localStorage.getItem(`cc.consent.${uid}`), userId)).toBe('1');

  await deviceA.reload();
  await expect(deviceA.getByRole('dialog', { name: 'Before you start' })).toHaveCount(0);
  await expect(deviceA.getByRole('button', { name: 'Not on the list? Join as Linh' })).toBeVisible();

  // Device B: Same consented user on a second browser context sees ConsentSheet once on Device B.
  const deviceBContext = await englishContext(browser);
  const deviceB = await deviceBContext.newPage();
  await deviceB.goto(`/j/${token}`);
  await expect(deviceB).toHaveURL(/\/who(\?.*)?$/);
  await deviceB.getByRole('button', { name: 'Log in' }).click();
  const { userId: userIdB } = await signInViaSheet(deviceB, { sub: 'jgl-consent-linh', name: 'Linh', consent: false });

  const consentDialogB = deviceB.getByRole('dialog', { name: 'Before you start' });
  await expect(consentDialogB).toBeVisible();
  await consentDialogB.getByRole('checkbox', { name: 'I agree to the privacy notice' }).check();
  await consentDialogB.getByRole('button', { name: 'Continue' }).click();
  await expect(deviceB.getByRole('dialog', { name: 'Before you start' })).toHaveCount(0);
  expect(await deviceB.evaluate((uid: string) => localStorage.getItem(`cc.consent.${uid}`), userIdB)).toBe('1');

  await deviceB.reload();
  await expect(deviceB.getByRole('dialog', { name: 'Before you start' })).toHaveCount(0);

  await deviceBContext.close();
  await deviceAContext.close();
  await minhContext.close();
});

test('Group theme (pink): guest visiting /j/:token/who directly sees pink across hard reload without sideways scroll', async ({ browser }) => {
  const minhContext = await englishContext(browser);
  const minh = await minhContext.newPage();
  await loginAndConsent(minh, 'jgl-theme-minh', 'Minh');
  const { token } = await createTripViaApi(minh, {
    name: 'Pink Trip',
    people: ['Chi'],
    theme: 'pink',
  });

  const guestContext = await englishContext(browser);
  const guest = await guestContext.newPage();

  await guest.goto(`/j/${token}/who`);
  await expect(guest.getByRole('heading', { name: 'Who are you?' })).toBeVisible();
  await expect(guest.locator('html')).toHaveAttribute('data-theme', 'pink');
  await noSidewaysScroll(guest);

  await guest.reload();
  await expect(guest.getByRole('heading', { name: 'Who are you?' })).toBeVisible();
  await expect(guest.locator('html')).toHaveAttribute('data-theme', 'pink');
  await noSidewaysScroll(guest);

  await guest.getByRole('radio', { name: /Chi/ }).click();
  await guest.getByRole('button', { name: 'Continue as Chi' }).click();
  await expect(guest).toHaveURL(new RegExp(`/j/${token}/owe$`));
  await expect(guest.locator('html')).toHaveAttribute('data-theme', 'pink');
  await noSidewaysScroll(guest);

  await guestContext.close();
  await minhContext.close();
});
