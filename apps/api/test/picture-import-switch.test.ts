import { env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import type { MeResponse } from '@cc/core';
import { app, memberSid } from './helpers';
import { switchOn } from './personal-helpers';

async function pictureImport(userId: string, list: string | undefined, book: 0 | 1 = 1): Promise<MeResponse> {
  const sid = await memberSid(userId);
  await switchOn(userId, book);
  const res = await app.request('/api/me', { headers: { Cookie: `sid=${sid}` } }, { ...env, PICTURE_IMPORT_USERS: list });
  return res.json();
}

describe('picture import switch', () => {
  it.each([
    ['unset', undefined, undefined],
    ['empty', '', undefined],
    ['not listed', 'u-other', undefined],
    ['listed', 'u-other, u-switch', 'check'],
    ['everyone', '*', 'on'],
    ['listed beside everyone', 'u-switch,*', 'check'],
    ['not listed beside everyone', 'u-other,*', 'on'],
  ])('%s', async (_name, list, expected) => {
    const me = await pictureImport('u-switch', list);
    expect(me.pictureImport).toBe(expected);
    expect('pictureImport' in me).toBe(expected !== undefined);
  });

  it('is not sent with the spending book off', async () => {
    const me = await pictureImport('u-switch', 'u-switch,*', 0);
    expect('pictureImport' in me).toBe(false);
  });
});
