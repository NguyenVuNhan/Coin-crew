import type { QueryClient } from '@tanstack/react-query';
import type { MeResponse } from '@cc/core';
import { PEOPLE_SUMMARY_QUERY_KEY } from './people';
import { readPersonalHint } from '@cc/web-data-access/personalHint';
import { requestGroupCopySync } from '@cc/web-data-access/txCopy/hooks';

export interface InvalidateTripMutationOptions {
  refetchType?: 'active' | 'inactive' | 'all' | 'none';
}

function isPersonalAreaOn(queryClient: QueryClient): boolean {
  const me = queryClient.getQueryData<MeResponse>(['me']);
  if (me !== undefined) {
    return me.user != null && me.personalArea === true;
  }
  return readPersonalHint();
}

/**
 * Refreshes every client cache affected by a mutation inside a group (expense, payment, approval, archive):
 * the group itself, the groups list, my activity, people views, pay screens, and the personal group-copy sync
 * when the personal area is turned on.
 */
export async function invalidateTripMutation(
  queryClient: QueryClient,
  tripId: string,
  opts?: InvalidateTripMutationOptions,
): Promise<void> {
  const tasks: Promise<unknown>[] = [
    queryClient.invalidateQueries({
      queryKey: ['trip', tripId],
      ...(opts?.refetchType ? { refetchType: opts.refetchType } : {}),
    }),
    queryClient.invalidateQueries({ queryKey: ['trips'] }),
    queryClient.invalidateQueries({ queryKey: ['me', 'activity'] }),
    queryClient.invalidateQueries({ queryKey: ['me', 'people'] }),
    queryClient.invalidateQueries({ queryKey: PEOPLE_SUMMARY_QUERY_KEY }),
    queryClient.invalidateQueries({ queryKey: ['pay'] }),
  ];

  if (isPersonalAreaOn(queryClient)) {
    tasks.push(requestGroupCopySync());
  }

  await Promise.all(tasks);
}
