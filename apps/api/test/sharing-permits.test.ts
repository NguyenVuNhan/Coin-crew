import { env } from 'cloudflare:test';
import { expect, it } from 'vitest';
import { getDb } from '@cc/api-db/client';
import { readSharing, sharingPermit, sharingPermits } from '@cc/api-db/sharing';
import { seedUser } from './helpers';

const db = getDb(env);

async function seed(userId: string, choice: string | null, version: number | null) {
  await seedUser(userId, 'Test');
  if (choice) {
    await env.DB.prepare(
      'INSERT INTO personal_capture_consent (user_id, choice, messages_text_version) VALUES (?, ?, ?)',
    ).bind(userId, choice, version).run();
  }
}

it.each([
  ['no row', null, null, null],
  ['no', 'no', null, 'no'],
  ['a yes from before the versions', 'yes', null, null],
  ['a yes for an older text', 'yes', 0, null],
  ['a yes for this text', 'yes', 1, 'yes'],
] as const)('%s', async (_, choice, version, expected) => {
  const userId = 'permit';
  await seed(userId, choice, version);
  const view = await readSharing(db, userId);
  expect(view.answers.messages).toBe(expected);
  expect(view.outdated).toEqual(choice === 'yes' && expected === null ? ['messages'] : []);
  expect(await sharingPermit(db, userId, 'messages')).toEqual(
    expected === 'yes' ? expect.objectContaining({ userId, purpose: 'messages' }) : null,
  );
});

it('a yes for messages gives no permit for samples or booking pictures', async () => {
  await seed('one', 'yes', 1);
  expect(await sharingPermit(db, 'one', 'samples')).toBeNull();
  expect(await sharingPermit(db, 'one', 'bookingPictures')).toBeNull();
});

it('returns permits only for requested people with a current yes', async () => {
  await seed('one', 'yes', 1);
  await seed('two', 'yes', 0);
  await seed('three', 'yes', 1);
  const permits = await sharingPermits(db, ['one', 'two', 'missing'], 'messages');
  expect([...permits.keys()]).toEqual(['one']);
  expect(permits.get('one')).toMatchObject({ userId: 'one', purpose: 'messages' });
});
