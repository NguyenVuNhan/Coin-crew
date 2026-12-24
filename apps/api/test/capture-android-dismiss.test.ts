import { describe, expect, it } from 'vitest';
import { env } from 'cloudflare:test';
import { CAPTURE_LINE_MAGIC, CAPTURE_TEST_SOURCE, type CaptureKeyCreated } from '@cc/core-capture';
import { type CaptureItemResult } from '@cc/api-domain';
import { call, json, memberSid } from './helpers';
import { postJson, seedLegacyStarters, switchOn } from './personal-helpers';

// #121: a MacroDroid test arrival never teaches a layout, even when dismissed as "not a payment".
describe('dismissing a test capture item', () => {
  it('as not_payment stores no template', async () => {
    const userId = 'u-dismiss-test-item';
    const sid = await memberSid(userId, 'Nhân');
    await switchOn(userId, 1);
    await seedLegacyStarters(userId);
    const { secret } = await json<CaptureKeyCreated>(
      await postJson('/api/me/personal/capture/keys', sid, { name: 'MacroDroid · 09/12' }),
    );

    const body = [CAPTURE_LINE_MAGIC, CAPTURE_TEST_SOURCE, String(Date.UTC(2026, 11, 9, 2, 0, 0)), 'CoinCrew', 'Gửi thử từ MacroDroid'].join('\n');
    const res = await call('/api/capture/items', {
      method: 'POST',
      headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'text/plain' },
      body,
    });
    expect(res.status).toBe(200);
    const { id } = await json<CaptureItemResult>(res);

    const dismissed = await postJson(`/api/me/personal/inbox/${id}/dismiss`, sid, { reason: 'not_payment' });
    expect(dismissed.status).toBe(200);

    const templates = await env.DB.prepare('SELECT COUNT(*) AS n FROM personal_capture_templates WHERE user_id = ?')
      .bind(userId)
      .first<{ n: number }>();
    expect(templates?.n).toBe(0);
  });
});
