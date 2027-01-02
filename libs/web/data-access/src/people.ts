import { useQuery } from '@tanstack/react-query';
import type { PeopleSummaryResponse } from '@cc/core-groups';
import { apiFetch, type ApiClientError } from './client';

export const PEOPLE_SUMMARY_QUERY_KEY = ['me', 'people', 'summary'] as const;

/** Who owes whom across the person's groups. `incomplete`: the server is still adding things up. */
export function usePeopleSummaryQuery(opts?: { enabled?: boolean }) {
  return useQuery<PeopleSummaryResponse, ApiClientError>({
    enabled: opts?.enabled ?? true,
    queryKey: PEOPLE_SUMMARY_QUERY_KEY,
    queryFn: () => apiFetch<PeopleSummaryResponse>('/api/me/people/summary'),
  });
}
