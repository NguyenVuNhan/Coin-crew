import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
  type UseQueryResult,
} from '@tanstack/react-query';
import type {
  ContractLoanDisbursementDeleteResponse,
  ContractLoanDisbursementInput,
  ContractLoanDisbursementResponse,
  ContractLoanFigureDeleteResponse,
  ContractLoanFigureInput,
  ContractLoanFigureResponse,
  ContractLoanFundInput,
  ContractLoanFundView,
  ContractLoanInput,
  ContractLoanPartDefaultsResponse,
  ContractLoanPaymentDeleteResponse,
  ContractLoanPaymentInput,
  ContractLoanPaymentResponse,
  ContractLoanPlannerResponse,
  ContractLoanRateInput,
  ContractLoanRateResponse,
  ContractLoanResponse,
  ContractLoansResponse,
} from '@cc/core';
import { ALLOC_PLANS_KEY, ALLOC_SUGGEST_KEY } from './allocation';
import { apiFetch, apiSend, type ApiClientError } from './client';
import { WALLETS_KEY } from './personal';
import {
  PERSONAL_BUDGETS_KEY,
  PERSONAL_ENTRY_KEY,
  PERSONAL_HOLDINGS_KEY,
  PERSONAL_LIST_KEY,
  PERSONAL_REPORT_KEY,
  PERSONAL_SUMMARY_KEY,
} from './personalMoney';

export const LOANS_KEY = ['me', 'personal', 'loans'] as const;

export interface SaveContractLoanInput {
  id?: string;
  input: ContractLoanInput;
}

function invalidatePaymentQueries(queryClient: QueryClient): Promise<unknown> {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: LOANS_KEY }),
    queryClient.invalidateQueries({ queryKey: WALLETS_KEY }),
    queryClient.invalidateQueries({ queryKey: PERSONAL_SUMMARY_KEY }),
    queryClient.invalidateQueries({ queryKey: PERSONAL_LIST_KEY }),
    queryClient.invalidateQueries({ queryKey: PERSONAL_ENTRY_KEY }),
    queryClient.invalidateQueries({ queryKey: PERSONAL_HOLDINGS_KEY }),
    queryClient.invalidateQueries({ queryKey: PERSONAL_REPORT_KEY }),
    queryClient.invalidateQueries({ queryKey: PERSONAL_BUDGETS_KEY }),
  ]);
}

function invalidateAllocationLinkQueries(queryClient: QueryClient): Promise<unknown> {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: LOANS_KEY }),
    queryClient.invalidateQueries({ queryKey: ALLOC_PLANS_KEY }),
    queryClient.invalidateQueries({ queryKey: ALLOC_SUGGEST_KEY }),
  ]);
}

export function useLoans(opts?: {
  enabled?: boolean;
}): UseQueryResult<ContractLoansResponse, ApiClientError> {
  return useQuery<ContractLoansResponse, ApiClientError>({
    queryKey: LOANS_KEY,
    queryFn: () => apiFetch<ContractLoansResponse>('/api/me/personal/loans'),
    enabled: opts?.enabled ?? true,
  });
}

export function useLoan(
  id: string | null | undefined,
  opts?: { enabled?: boolean },
): UseQueryResult<ContractLoanResponse, ApiClientError> {
  return useQuery<ContractLoanResponse, ApiClientError>({
    queryKey: [...LOANS_KEY, 'detail', id],
    queryFn: () => apiFetch<ContractLoanResponse>(`/api/me/personal/loans/${encodeURIComponent(id!)}`),
    enabled: Boolean(id) && (opts?.enabled ?? true),
  });
}

export function useSaveLoan() {
  const queryClient = useQueryClient();

  return useMutation<ContractLoanResponse, ApiClientError, SaveContractLoanInput>({
    mutationFn: ({ id, input }) =>
      id
        ? apiSend<ContractLoanResponse>(
            `/api/me/personal/loans/${encodeURIComponent(id)}`,
            'PUT',
            input,
          )
        : apiSend<ContractLoanResponse>('/api/me/personal/loans', 'POST', input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: LOANS_KEY }),
  });
}

export function useDeleteLoan() {
  const queryClient = useQueryClient();

  return useMutation<{ ok: true }, ApiClientError, string>({
    mutationFn: (id) =>
      apiSend<{ ok: true }>(`/api/me/personal/loans/${encodeURIComponent(id)}`, 'DELETE'),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: LOANS_KEY }),
  });
}

export function useAddLoanRate(id: string) {
  const queryClient = useQueryClient();

  return useMutation<ContractLoanRateResponse, ApiClientError, ContractLoanRateInput>({
    mutationFn: (input) =>
      apiSend<ContractLoanRateResponse>(
        `/api/me/personal/loans/${encodeURIComponent(id)}/rates`,
        'POST',
        input,
      ),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: LOANS_KEY }),
  });
}

export function useAddBankFigure(id: string) {
  const queryClient = useQueryClient();

  return useMutation<ContractLoanFigureResponse, ApiClientError, ContractLoanFigureInput>({
    mutationFn: (input) =>
      apiSend<ContractLoanFigureResponse>(
        `/api/me/personal/loans/${encodeURIComponent(id)}/figures`,
        'POST',
        input,
      ),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: LOANS_KEY }),
  });
}

export function useDeleteBankFigure(id: string) {
  const queryClient = useQueryClient();

  return useMutation<ContractLoanFigureDeleteResponse, ApiClientError, string>({
    mutationFn: (figureId) =>
      apiSend<ContractLoanFigureDeleteResponse>(
        `/api/me/personal/loans/${encodeURIComponent(id)}/figures/${encodeURIComponent(figureId)}`,
        'DELETE',
      ),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: LOANS_KEY }),
  });
}

export function useRecordLoanPayment(id: string) {
  const queryClient = useQueryClient();

  return useMutation<ContractLoanPaymentResponse, ApiClientError, ContractLoanPaymentInput>({
    mutationFn: (input) =>
      apiSend<ContractLoanPaymentResponse>(
        `/api/me/personal/loans/${encodeURIComponent(id)}/payments`,
        'POST',
        input,
      ),
    onSuccess: () => invalidatePaymentQueries(queryClient),
  });
}

export function useDeleteLoanPayment(id: string) {
  const queryClient = useQueryClient();

  return useMutation<ContractLoanPaymentDeleteResponse, ApiClientError, string>({
    mutationFn: (paymentId) =>
      apiSend<ContractLoanPaymentDeleteResponse>(
        `/api/me/personal/loans/${encodeURIComponent(id)}/payments/${encodeURIComponent(paymentId)}`,
        'DELETE',
      ),
    onSuccess: () => invalidatePaymentQueries(queryClient),
  });
}

export function useRecordLoanDisbursement(id: string) {
  const queryClient = useQueryClient();

  return useMutation<ContractLoanDisbursementResponse, ApiClientError, ContractLoanDisbursementInput>({
    mutationFn: (input) =>
      apiSend<ContractLoanDisbursementResponse>(
        `/api/me/personal/loans/${encodeURIComponent(id)}/disbursements`,
        'POST',
        input,
      ),
    onSuccess: () => invalidatePaymentQueries(queryClient),
  });
}

/**
 * Deletes a disbursement. Pass `{ loanId, disbursementId }` when the call can
 * outlive the render that made it (an Undo after the form reset): the loan id
 * bound to the hook may be blank by then.
 */
export function useDeleteLoanDisbursement(id: string) {
  const queryClient = useQueryClient();

  return useMutation<
    ContractLoanDisbursementDeleteResponse,
    ApiClientError,
    string | { loanId: string; disbursementId: string }
  >({
    mutationFn: (vars) => {
      const loanId = typeof vars === 'string' ? id : vars.loanId;
      const disbursementId = typeof vars === 'string' ? vars : vars.disbursementId;
      return apiSend<ContractLoanDisbursementDeleteResponse>(
        `/api/me/personal/loans/${encodeURIComponent(loanId)}/disbursements/${encodeURIComponent(disbursementId)}`,
        'DELETE',
      );
    },
    onSuccess: () => invalidatePaymentQueries(queryClient),
  });
}

export function useLoanPartDefaults(
  id: string | null | undefined,
  opts?: { enabled?: boolean },
): UseQueryResult<ContractLoanPartDefaultsResponse, ApiClientError> {
  return useQuery<ContractLoanPartDefaultsResponse, ApiClientError>({
    queryKey: [...LOANS_KEY, 'part-defaults', id],
    queryFn: () =>
      apiFetch<ContractLoanPartDefaultsResponse>(
        `/api/me/personal/loans/${encodeURIComponent(id!)}/part-defaults`,
      ),
    enabled: Boolean(id) && (opts?.enabled ?? true),
  });
}

export function useLoanPlanner(opts?: {
  enabled?: boolean;
}): UseQueryResult<ContractLoanPlannerResponse, ApiClientError> {
  return useQuery<ContractLoanPlannerResponse, ApiClientError>({
    queryKey: [...LOANS_KEY, 'planner'],
    queryFn: () => apiFetch<ContractLoanPlannerResponse>('/api/me/personal/loans/planner'),
    enabled: opts?.enabled ?? true,
  });
}

export function useLoanFund(
  walletId: string | null | undefined,
  opts?: { enabled?: boolean },
): UseQueryResult<ContractLoanFundView, ApiClientError> {
  return useQuery<ContractLoanFundView, ApiClientError>({
    queryKey: [...LOANS_KEY, 'funds', walletId],
    queryFn: () =>
      apiFetch<ContractLoanFundView>(
        `/api/me/personal/loans/funds/${encodeURIComponent(walletId!)}`,
      ),
    enabled: Boolean(walletId) && (opts?.enabled ?? true),
  });
}

export function useSaveLoanFund(walletId: string) {
  const queryClient = useQueryClient();

  return useMutation<ContractLoanFundView, ApiClientError, ContractLoanFundInput>({
    mutationFn: (input) =>
      apiSend<ContractLoanFundView>(
        `/api/me/personal/loans/funds/${encodeURIComponent(walletId)}`,
        'PUT',
        input,
      ),
    onSuccess: () => invalidateAllocationLinkQueries(queryClient),
  });
}
