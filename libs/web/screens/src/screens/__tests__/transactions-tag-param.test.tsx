import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { act, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter, useLocation } from 'react-router';
import { renderHook } from '@testing-library/react';
import { useTxParams } from '../../components/transactions/useTxParams';

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

function wrapperAt(route: string) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return <MemoryRouter initialEntries={[route]}>{children}</MemoryRouter>;
  };
}

function SearchProbe() {
  const { search } = useLocation();
  return <div data-testid="search-probe">{search}</div>;
}

describe('transactions ?tag= (spec §18.4)', () => {
  it('reads ?tag=<id> as the tag filter and counts as a search', () => {
    const { result } = renderHook(() => useTxParams(), {
      wrapper: wrapperAt('/transactions?tag=tag-loan'),
    });
    expect(result.current.filters.tagId).toBe('tag-loan');
    expect(result.current.isSearching).toBe(true);
    expect(result.current.hasAnyFilter).toBe(true);
  });

  it('?tagId= still wins over ?tag=', () => {
    const { result } = renderHook(() => useTxParams(), {
      wrapper: wrapperAt('/transactions?tag=tag-a&tagId=tag-b'),
    });
    expect(result.current.filters.tagId).toBe('tag-b');
  });

  it('the next change rewrites ?tag= as the usual tagId param', () => {
    let api: ReturnType<typeof useTxParams> | null = null;
    function Probe() {
      api = useTxParams();
      return <SearchProbe />;
    }
    const { rerender } = renderHook(() => null, {
      wrapper: ({ children }: { children: ReactNode }) => (
        <MemoryRouter initialEntries={['/transactions?tag=tag-loan']}>
          <Probe />
          {children}
        </MemoryRouter>
      ),
    });
    act(() => {
      api!.set({ type: 'expense' });
    });
    rerender();
    const search = screen.getByTestId('search-probe').textContent ?? '';
    expect(search).toContain('tagId=tag-loan');
    expect(search).not.toMatch(/[?&]tag=/);
  });
});
