import { describe, it, expect, afterEach, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { useLocation } from 'react-router';
import { renderAt, mockApi } from '../../test/render';
import { viewerView } from '../../test/fixtures';
import { App } from '../../App';

function FullUrlProbe() {
  const { pathname, search, hash } = useLocation();
  return <div data-testid="full-url">{`${pathname}${search}${hash}`}</div>;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Legacy /g/:token/* redirect', () => {
  it('redirects /g/abc?x=1#settle to /j/abc?x=1#settle', async () => {
    mockApi({
      'GET /api/links/abc': { tripId: 't-1', tripName: 'Đà Lạt · Oct 2026', access: 'view' },
      'GET /api/trips/t-1': viewerView(),
      'GET /api/trips/t-1/version': { version: 3 },
    });

    renderAt(
      <>
        <App />
        <FullUrlProbe />
      </>,
      { route: '/g/abc?x=1#settle' },
    );

    await waitFor(() => {
      expect(screen.getByTestId('location')).toHaveTextContent('/j/abc');
    });
    expect(screen.getByTestId('full-url')).toHaveTextContent('/j/abc?x=1#settle');
  });

  it('preserves sub-paths when redirecting /g/abc/owe?x=1#settle', async () => {
    mockApi({
      'GET /api/links/abc': { tripId: 't-1', tripName: 'Đà Lạt · Oct 2026', access: 'view' },
      'GET /api/trips/t-1': viewerView(),
      'GET /api/trips/t-1/version': { version: 3 },
    });

    renderAt(
      <>
        <App />
        <FullUrlProbe />
      </>,
      { route: '/g/abc/owe?x=1#settle' },
    );

    await waitFor(() => {
      expect(screen.getByTestId('location')).toHaveTextContent('/j/abc/owe');
    });
    expect(screen.getByTestId('full-url')).toHaveTextContent('/j/abc/owe?x=1#settle');
  });
});
