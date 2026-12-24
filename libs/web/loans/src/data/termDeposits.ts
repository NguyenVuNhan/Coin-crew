import type { TermDepositCloseInput, TermDepositInput, TermDepositsResponse, TermDepositView } from '@cc/core';
import { DEPOSITS_KEY } from '@cc/web-data-access/financialKeys';
import { useFinancialCommand, useFinancialQuery } from '@cc/web-data-access/financialCommands';

const DEPOSITS_PATH = '/api/me/personal/deposits';

export interface CreateDepositInput extends TermDepositInput {
  renewalFunding?: 'automatic' | 'selected';
}

export interface CloseDepositInput extends TermDepositCloseInput {
  id: string;
}

export interface UpdateDepositInput {
  id: string;
  input: Partial<Omit<TermDepositInput, 'walletId'>>;
}

export interface AssignDepositInput {
  id: string;
  reservationId: string | null;
  requestId?: string;
}

type DepositResponse = { deposit: TermDepositView };

function depositPath(id: string): string {
  return `${DEPOSITS_PATH}/${encodeURIComponent(id)}`;
}

export function useDeposits(
  walletId?: string,
  opts?: { enabled?: boolean; status?: 'active' | 'all' },
) {
  const status = opts?.status ?? 'active';
  const query = new URLSearchParams({ status });
  if (walletId) query.set('walletId', walletId);
  return useFinancialQuery<TermDepositsResponse>(
    [...DEPOSITS_KEY, walletId ?? 'all', status],
    `${DEPOSITS_PATH}?${query}`,
    opts?.enabled,
  );
}

export function useCreateDeposit() {
  return useFinancialCommand<DepositResponse, CreateDepositInput>(
    DEPOSITS_PATH,
    ({ renewalFunding, ...body }) => {
      const { fundingLots, ...deposit } = body;
      const retryIntent = renewalFunding === 'automatic' ? { ...deposit, renewalFunding }
        : renewalFunding === 'selected' ? { ...deposit, renewalFunding, fundingLots }
          : undefined;
      return { path: DEPOSITS_PATH, method: 'POST', body, retryIntent };
    },
  );
}

export function useUpdateDeposit() {
  return useFinancialCommand<DepositResponse, UpdateDepositInput>(
    'update-deposit',
    ({ id, input: body }) => ({ path: depositPath(id), method: 'PATCH', body }),
  );
}

export function useAssignDeposit() {
  return useFinancialCommand<DepositResponse, AssignDepositInput>(
    'assign-deposit',
    ({ id, ...body }) => ({ path: depositPath(id), method: 'PATCH', body }),
  );
}

export function useCloseDeposit() {
  return useFinancialCommand<DepositResponse, CloseDepositInput>(
    'close-deposit',
    ({ id, ...body }) => ({ path: `${depositPath(id)}/close`, method: 'POST', body }),
  );
}

export function useDeleteDeposit() {
  return useFinancialCommand<void, string | { id: string; requestId?: string }>(
    'delete-deposit',
    (input) => {
      const { id, ...body } = typeof input === 'string' ? { id: input } : input;
      return { path: depositPath(id), method: 'DELETE', body, requestIdInQuery: true };
    },
  );
}
