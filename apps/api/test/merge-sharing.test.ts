import { env } from 'cloudflare:test';
import { expect, it } from 'vitest';
import { getDb } from '@cc/api-db/client';
import { accountMergeRequests } from '@cc/api-db/schema';
import { readSharing } from '@cc/api-db/sharing';
import { mergeUsers } from '../src/auth/mergeUsers';
import { seedUser } from './helpers';
import { setSharing } from './personal-helpers';

async function seed() {
  await seedUser('a', 'A');
  await seedUser('b', 'B');
  await env.DB.prepare("UPDATE users SET google_sub = NULL, zalo_sub = 'z-b' WHERE id = 'b'").run();
  const db = getDb(env);
  const [request] = await db.insert(accountMergeRequests).values({
    id: 'merge', survivorUserId: 'a', mergedUserId: 'b', provider: 'zalo', providerSub: 'z-b',
    status: 'pending', createdAt: new Date().toISOString(), expiresAt: '2099-01-01T00:00:00.000Z',
  }).returning();
  return async () => {
    await mergeUsers(db, request!, 'dev');
    return (await readSharing(db, 'a')).answers;
  };
}

it.each([
  ['yes', 'no', 'no'],
  ['no', 'yes', 'no'],
  [null, 'yes', null],
  ['yes', null, 'yes'],
] as const)('A %s and B %s give %s for each purpose', async (a, b, expected) => {
  const merge = await seed();
  if (a) await setSharing('a', { messages: a, samples: a, bookingPictures: a });
  else await env.DB.prepare("INSERT INTO personal_capture_consent (user_id) VALUES ('a')").run();
  if (b) await setSharing('b', { messages: b, samples: b, bookingPictures: b });
  expect(await merge()).toEqual({ messages: expected, samples: expected, bookingPictures: expected });
});

it('a survivor with no row takes only no answers', async () => {
  const merge = await seed();
  await setSharing('b', { messages: 'no', samples: 'yes', bookingPictures: 'no' });
  expect(await merge()).toEqual({ messages: 'no', samples: null, bookingPictures: 'no' });
});

it('a refusal on merge removes waiting samples before a later yes can revive them', async () => {
  const merge = await seed();
  await setSharing('a', { samples: 'yes' });
  await setSharing('b', { samples: 'no' });
  await env.DB.prepare(
    `INSERT INTO capture_samples (id, source, fingerprint, masked_text, reason, created_at, owner_user_id)
     VALUES ('waiting', 'test', 'test', 'masked', 'unknown', '2026-12-01', 'a')`,
  ).run();
  await merge();
  expect(await env.DB.prepare('SELECT id FROM capture_samples').first()).toBeNull();
});
