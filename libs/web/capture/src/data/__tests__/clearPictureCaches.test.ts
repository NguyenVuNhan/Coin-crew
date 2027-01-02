import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import { PERSONAL_INBOX_KEY, PERSONAL_PLANNED_KEY } from '@cc/web-data-access/inbox';
import { clearPictureCaches } from '../../data/bankImports';

describe('clearPictureCaches', () => {
  const planned = (meta: object | null) => ({ items: [{ id: 'i1', kind: 'recurring_occurrence', meta }] });
  const inbox = (source: string) => ({
    days: [{ date: '2026-09-01', fineCount: 0, items: [{ id: 'i1', status: 'waiting', capture: { draft: {}, meta: { source } } }] }],
    dismissed: [], notPayment: [], oldestWaitingDays: 0, imports: [],
  });

  it('leaves the lists of someone without any picture alone, so they stay usable offline', () => {
    const client = new QueryClient();
    client.setQueryData(PERSONAL_PLANNED_KEY, planned(null));
    client.setQueryData(PERSONAL_INBOX_KEY, inbox('android:com.VCB'));
    clearPictureCaches(client);
    expect(client.getQueryData(PERSONAL_PLANNED_KEY)).toEqual(planned(null));
    expect(client.getQueryState(PERSONAL_INBOX_KEY)?.isInvalidated).toBe(false);
  });

  it('still removes bank words and picture labels', () => {
    const client = new QueryClient();
    client.setQueryData(PERSONAL_PLANNED_KEY, planned({ source: 'picture:VCB', bankWords: 'CANARY' }));
    client.setQueryData(PERSONAL_INBOX_KEY, inbox('picture:VCB'));
    clearPictureCaches(client);
    expect(client.getQueryData(PERSONAL_PLANNED_KEY)).toBeUndefined();
    expect(JSON.stringify(client.getQueryData(PERSONAL_INBOX_KEY))).not.toContain('picture:');
    expect(client.getQueryState(PERSONAL_INBOX_KEY)?.isInvalidated).toBe(true);
  });
});
