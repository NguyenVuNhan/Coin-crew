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
  LoanHistoryCommand,
  LoanHistoryPayment,
  LoanHistoryView,
  LoanObligationsInput,
  LoanObligationsResponse,
  LoanOverview,
  ManualLoanInput,
  ManualLoanResponse,
} from '@cc/core';
import { ALLOC_PLANS_KEY, ALLOC_SUGGEST_KEY } from './allocation';
import { apiFetch, apiSend, type ApiClientError } from './client';
import { useFinancialCommand, useFinancialQuery, type WithOptionalRequestId } from './financialCommands';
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

const LOANS_PATH = '/api/me/personal/loans';

function loanPath(id: string | null | undefined): string {
  return `${LOANS_PATH}/${encodeURIComponent(id ?? '')}`;
}

export function useCreateManualLoan() {
  return useFinancialCommand<ManualLoanResponse, WithOptionalRequestId<ManualLoanInput>>(
    'create-manual-loan',
    (body) => ({ path: `${LOANS_PATH}/manual`, method: 'POST', body }),
  );
}

export interface UpdateManualLoanInput {
  revision: number;
  name: string;
  monthlyTarget: number;
  scheduledEndDate: string | null;
  confirmReview?: boolean;
  requestId?: string;
}

export interface SettleManualLoanInput {
  revision: number;
  confirmSettlement: true;
  cancelFutureDues: boolean;
  surplus: 'keep' | 'release';
  requestId?: string;
}

type ManualLoanChangeResponse = { loanId: string; revision: number };

export function useUpdateManualLoan(id: string) {
  const path = `${loanPath(id)}/manual`;
  return useFinancialCommand<ManualLoanChangeResponse, UpdateManualLoanInput>(
    path,
    (body) => ({ path, method: 'PATCH', body }),
  );
}

export function useSettleManualLoan(id: string) {
  const path = `${loanPath(id)}/settle`;
  return useFinancialCommand<ManualLoanChangeResponse, SettleManualLoanInput>(
    path,
    (body) => ({ path, method: 'POST', body }),
  );
}

export function useLoanObligations(id: string | null | undefined, opts?: { enabled?: boolean }) {
  return useFinancialQuery<LoanObligationsResponse>(
    [...LOANS_KEY, 'obligations', id],
    `${loanPath(id)}/obligations`,
    Boolean(id) && (opts?.enabled ?? true),
  );
}

export function useSaveLoanObligations(id: string) {
  const path = `${loanPath(id)}/obligations`;
  return useFinancialCommand<LoanObligationsResponse, WithOptionalRequestId<LoanObligationsInput>>(
    path,
    (body) => ({ path, method: 'PUT', body }),
  );
}

export function useLoanReadiness(
  id: string | null | undefined,
  opts?: { enabled?: boolean; startDate?: string },
) {
  const query = opts?.startDate ? `?startDate=${encodeURIComponent(opts.startDate)}` : '';
  return useFinancialQuery<LoanOverview>(
    [...LOANS_KEY, 'readiness', id, opts?.startDate],
    `${loanPath(id)}/readiness${query}`,
    Boolean(id) && (opts?.enabled ?? true),
  );
}

export function useLoanHistory(
  id: string | null | undefined,
  opts?: { enabled?: boolean; asOf?: string },
) {
  const query = opts?.asOf ? `?asOf=${encodeURIComponent(opts.asOf)}` : '';
  return useFinancialQuery<LoanHistoryView>(
    [...LOANS_KEY, 'history', id, opts?.asOf],
    `${loanPath(id)}/history${query}`,
    Boolean(id) && (opts?.enabled ?? true),
  );
}

export type ConfirmedLoanAction = WithOptionalRequestId<LoanHistoryCommand>;

export type LoanBalanceCorrectionInput = ConfirmedLoanAction & Pick<ContractLoanFigureInput, 'date' | 'principalLeft'>;
export type ManualLoanDrawInput = ConfirmedLoanAction & ContractLoanDisbursementInput;
export type ManualLoanPaymentInput = ConfirmedLoanAction &
  Partial<Pick<LoanHistoryPayment, 'obligationId' | 'principal' | 'extraPrincipal' | 'interest' | 'fee'>> &
  Omit<ContractLoanPaymentInput, 'part' | 'amount'> & { transactionId?: string | null; reservedAmount?: number };

type LoanActionResult = { history: LoanHistoryView };

export function useAddLoanBalanceCorrection(id: string) {
  const path = `${loanPath(id)}/figures`;
  return useFinancialCommand<LoanActionResult & Pick<ContractLoanFigureResponse, 'figure'>, LoanBalanceCorrectionInput>(
    path,
    (body) => ({ path, method: 'POST', body }),
  );
}

export function useRecordManualLoanDraw(id: string) {
  const path = `${loanPath(id)}/disbursements`;
  return useFinancialCommand<
    LoanActionResult & Pick<ContractLoanDisbursementResponse, 'disbursement' | 'entry'>,
    ManualLoanDrawInput
  >(path, (body) => ({ path, method: 'POST', body }));
}

export function useRecordManualLoanPayment(id: string) {
  const path = `${loanPath(id)}/payments`;
  return useFinancialCommand<
    LoanActionResult & { payment: LoanHistoryPayment; entry: ContractLoanPaymentResponse['entry'] },
    ManualLoanPaymentInput
  >(path, (body) => ({ path, method: 'POST', body }));
}

export type ReverseLoanActionInput = ConfirmedLoanAction & {
  kind: 'figures' | 'disbursements' | 'payments';
  actionId: string;
};

export function useReverseLoanAction(id: string) {
  const path = loanPath(id);
  return useFinancialCommand<LoanActionResult & { ok: true }, ReverseLoanActionInput>(
    `${path}/reverse`,
    ({ kind, actionId, ...body }) => ({
      path: `${path}/${kind}/${encodeURIComponent(actionId)}`,
      method: 'DELETE',
      body,
    }),
  );
}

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
  return useFinancialQuery<ContractLoansResponse>(LOANS_KEY, LOANS_PATH, opts?.enabled);
}

export function useLoan(
  id: string | null | undefined,
  opts?: { enabled?: boolean },
): UseQueryResult<ContractLoanResponse, ApiClientError> {
  return useFinancialQuery<ContractLoanResponse>(
    [...LOANS_KEY, 'detail', id],
    loanPath(id),
    Boolean(id) && (opts?.enabled ?? true),
  );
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
