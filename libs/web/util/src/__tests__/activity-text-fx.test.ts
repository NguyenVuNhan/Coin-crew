import { describe, expect, it } from 'vitest';
import type { ActivityItem } from '@cc/core';
import { t } from '@cc/web-i18n';
import { activityLine } from '../activityText';

const item = (action: string, details: Record<string, unknown>): ActivityItem =>
  ({ id: 'a1', action, actorName: 'Chi', details, createdAt: '2026-12-01T10:00:00Z' }) as unknown as ActivityItem;

describe('activityLine with foreign currency', () => {
  it('shows the paid amount and the VND equivalent', () => {
    const line = activityLine(
      item('expense_added', { description: 'Hotpot', amount: 668450, fxCurrency: 'CNY', fxAmount: 18500 }),
      undefined,
      t,
    );
    expect(line).toContain('185,00 CNY');
    expect(line).toContain('668.450₫');
  });

  it('falls back to VND when the foreign details are invalid', () => {
    const line = activityLine(item('expense_edited', { description: 'Hotpot', amount: 668450, fxCurrency: 'XXX', fxAmount: 1 }), undefined, t);
    expect(line).toContain('668.450₫');
    expect(line).not.toContain('≈');
  });

  it('says when multi-currency was turned on or off', () => {
    const on = activityLine(item('multi_currency_changed', { multiCurrency: true }), undefined, t);
    const off = activityLine(item('multi_currency_changed', { multiCurrency: false }), undefined, t);
    expect(on).toBe(t('activity.multiCurrencyEnabled', { actor: 'Chi' }));
    expect(off).toBe(t('activity.multiCurrencyDisabled', { actor: 'Chi' }));
    expect(on).not.toBe(off);
  });
});
