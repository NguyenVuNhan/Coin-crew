import { describe, expect, it } from 'vitest';
import type { ActivityItem } from '@cc/core';
import { t } from '@cc/web-i18n';
import { activityLine } from '../activityText';

const item = (action: string, details: Record<string, unknown>): ActivityItem =>
  ({ id: 'a1', action, actorName: 'Chi', details, createdAt: '2026-12-01T10:00:00Z' }) as unknown as ActivityItem;

describe('activityLine for group_renamed', () => {
  it('shows the old and new group names', () => {
    const line = activityLine(item('group_renamed', { from: 'Đà Lạt', to: 'Đà Lạt 2026' }), undefined, t);
    expect(line).toBe(t('activity.groupRenamed', { actor: 'Chi', from: 'Đà Lạt', to: 'Đà Lạt 2026' }));
    expect(line).toContain('Đà Lạt → Đà Lạt 2026');
  });

  it('falls back to the generic action line when details are missing', () => {
    const line = activityLine(item('group_renamed', {}), undefined, t);
    expect(line).toBe(t('activity.line', { actor: 'Chi', action: t('activity.action.group_renamed') }));
  });
});
