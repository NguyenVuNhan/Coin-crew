import type { QueryClient } from '@tanstack/react-query';
import type { MeResponse } from '@cc/core';
import { PEOPLE_SUMMARY_QUERY_KEY } from './people';
import { currentFinancialOwner } from '@cc/web-data-access/financialCommands';
import { readPersonalHint } from '@cc/web-data-access/personalHint';
import { invalidatePersonalAfterGroupLink } from '@cc/web-data-access/quickShare';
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

/**
 * Refreshes caches after saving a group expense in `ExpenseForm`: waits only for the group's
 * own view (`['trip', tripId]`) once so the trip page opens with fresh expenses and transfers,
 * while every secondary and personal-book refresh runs in the background.
 */
export async function refreshAfterGroupExpenseSave(
  queryClient: QueryClient,
  tripId: string,
  opts?: InvalidateTripMutationOptions & { linkedPersonal?: boolean },
): Promise<void> {
  const owner = currentFinancialOwner(queryClient);
  const backgroundTasks: Promise<unknown>[] = [
    queryClient.invalidateQueries({ queryKey: ['trips'] }),
    queryClient.invalidateQueries({ queryKey: ['me', 'activity'] }),
    queryClient.invalidateQueries({ queryKey: ['me', 'people'] }),
    queryClient.invalidateQueries({ queryKey: PEOPLE_SUMMARY_QUERY_KEY }),
    queryClient.invalidateQueries({ queryKey: ['pay'] }),
  ];

  if (opts?.linkedPersonal) {
    backgroundTasks.push(invalidatePersonalAfterGroupLink(queryClient, owner));
  } else if (isPersonalAreaOn(queryClient)) {
    backgroundTasks.push(requestGroupCopySync());
  }

  void Promise.allSettled(backgroundTasks);

  await queryClient.cancelQueries({ queryKey: ['trip', tripId] }).catch(() => {});
  await queryClient
    .invalidateQueries({
      queryKey: ['trip', tripId],
      ...(opts?.refetchType ? { refetchType: opts.refetchType } : {}),
    })
    .catch(() => {});
}
