import { describe, it, expect } from 'vitest';
import type { UserNotificationSettings } from '@cc/core';
import { call, json, memberSid } from './helpers';

const get = (sid: string) => call('/api/me/notifications', { headers: { Cookie: `sid=${sid}` } });

const patch = (sid: string, body: unknown) =>
  call('/api/me/notifications', {
    method: 'PATCH',
    headers: { Cookie: `sid=${sid}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

async function settingsOf(res: Response): Promise<UserNotificationSettings> {
  expect(res.status).toBe(200);
  return (await json<{ settings: UserNotificationSettings }>(res)).settings;
}

describe('deposit reminder settings', () => {
  it('GET defaults to reminders on, 5 days before', async () => {
    const sid = await memberSid('u-notif-dep-default', 'Dep Default');
    const settings = await settingsOf(await get(sid));
    expect(settings.depositReminders).toBe(true);
    expect(settings.depositReminderDays).toBe(5);
  });

  it('PATCH depositReminderDays persists and keeps the other settings', async () => {
    const sid = await memberSid('u-notif-dep-days', 'Dep Days');
    const patched = await settingsOf(await patch(sid, { depositReminderDays: 7 }));
    expect(patched).toEqual({
      transactionCrud: true,
      loanReminders: true,
      monthlyNotice: true,
      depositReminders: true,
      depositReminderDays: 7,
    });
    const again = await settingsOf(await get(sid));
    expect(again.depositReminderDays).toBe(7);

    // A later patch of another field keeps the stored days.
    const off = await settingsOf(await patch(sid, { depositReminders: false }));
    expect(off.depositReminders).toBe(false);
    expect(off.depositReminderDays).toBe(7);
    const final = await settingsOf(await get(sid));
    expect(final.depositReminders).toBe(false);
    expect(final.depositReminderDays).toBe(7);
  });

  it('accepts the bounds 1 and 30', async () => {
    const sid = await memberSid('u-notif-dep-bounds', 'Dep Bounds');
    expect((await settingsOf(await patch(sid, { depositReminderDays: 1 }))).depositReminderDays).toBe(1);
    expect((await settingsOf(await patch(sid, { depositReminderDays: 30 }))).depositReminderDays).toBe(30);
  });

  it('rejects days outside 1-30 or not an integer, and a non-boolean switch', async () => {
    const sid = await memberSid('u-notif-dep-bad', 'Dep Bad');
    for (const bad of [0, 31, 7.5, '7', null]) {
      const res = await patch(sid, { depositReminderDays: bad });
      expect(res.status).toBe(422);
      const body = await json<{ error: { code: string; message: string } }>(res);
      expect(body.error.code).toBe('VALIDATION');
      expect(body.error.message).toBe('depositReminderDays must be 1-30');
    }
    const res = await patch(sid, { depositReminders: 'yes' });
    expect(res.status).toBe(422);
    expect((await json<{ error: { message: string } }>(res)).error.message).toBe(
      'depositReminders must be a boolean',
    );
    // Nothing was stored.
    expect((await settingsOf(await get(sid))).depositReminderDays).toBe(5);
  });
});
