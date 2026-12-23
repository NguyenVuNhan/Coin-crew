import { useInfiniteQuery } from '@tanstack/react-query';
import type { ActivityFilter, MyActivityItem, MyActivityPage } from '@cc/core';
import { apiFetch, type ApiClientError } from './client';

export function useMyActivity(opts?: { enabled?: boolean; filter?: ActivityFilter }): {
  items: MyActivityItem[];
  isLoading: boolean;
  isFetchingNextPage: boolean;
  error: ApiClientError | null;
  fetchNextPage(): void;
  refetch(): void;
  hasNextPage: boolean;
} {
  const filter: ActivityFilter = opts?.filter ?? 'all';
  const query = useInfiniteQuery({
    enabled: opts?.enabled ?? true,
    queryKey: ['me', 'activity', filter] as const,
    queryFn: ({ pageParam }) => {
      const parts: string[] = [];
      if (filter !== 'all') parts.push(`filter=${encodeURIComponent(filter)}`);
      if (pageParam) parts.push(`before=${encodeURIComponent(pageParam)}`);
      const url = parts.length > 0 ? `/api/me/activity?${parts.join('&')}` : '/api/me/activity';
      return apiFetch<MyActivityPage>(url);
    },
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage: MyActivityPage) => lastPage.next ?? undefined,
  });

  const items = query.data ? query.data.pages.flatMap((page) => page.items) : [];

  return {
    items,
    isLoading: query.isLoading,
    isFetchingNextPage: query.isFetchingNextPage,
    error: (query.error as ApiClientError | null) ?? null,
    fetchNextPage: () => {
      void query.fetchNextPage();
    },
    refetch: () => {
      void query.refetch();
    },
    hasNextPage: query.hasNextPage,
  };
}
