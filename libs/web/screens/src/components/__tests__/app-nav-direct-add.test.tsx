import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useLocation } from 'react-router';
import { mockApi, renderAt } from '../../test/render';
import { AppNav } from '../AppNav';

function FullLocationProbe() {
  const location = useLocation();
  return <div data-testid="full-location">{`${location.pathname}${location.search}`}</div>;
}

const mePersonal = {
  user: { id: 'u-1', email: 'a@b.com', name: 'A', consentAt: '2026-01-01T00:00:00Z' },
  personalArea: true,
  signIn: { zalo: true },
  mergeRequests: { incoming: [], outgoing: [] },
};

describe('AppNav direct expense add (PM-7)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it('tapping nav-add on phone layout lands on /entries/new?type=expense with no popover', async () => {
    const user = userEvent.setup();
    mockApi({ 'GET /api/me': mePersonal });

    renderAt(
      <>
        <AppNav section="home" addHref="/t/t-led/expenses/new" />
        <FullLocationProbe />
      </>,
      { route: '/trips' },
    );

    const bar = screen.getByTestId('app-nav-bar');
    const phoneAdd = within(bar).getByTestId('nav-add');

    await waitFor(() => expect(phoneAdd).toHaveAttribute('href', '/entries/new?type=expense'));
    expect(phoneAdd).toHaveAttribute('aria-label', 'Add transaction');
    expect(phoneAdd).not.toHaveAttribute('aria-haspopup');

    await user.click(phoneAdd);

    expect(screen.getByTestId('full-location')).toHaveTextContent('/entries/new?type=expense');
    expect(screen.queryByTestId('add-menu-expense')).toBeNull();
    expect(screen.queryByTestId('add-menu-income')).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('tapping nav-add on wide layout lands on /entries/new?type=expense with no popover', async () => {
    const user = userEvent.setup();
    mockApi({ 'GET /api/me': mePersonal });

    renderAt(
      <>
        <AppNav section="home" addHref="/t/t-led/expenses/new" />
        <FullLocationProbe />
      </>,
      { route: '/trips' },
    );

    const side = screen.getByTestId('app-nav-side');
    const wideAdd = within(side).getByTestId('nav-add');

    await waitFor(() => expect(wideAdd).toHaveAttribute('href', '/entries/new?type=expense'));
    expect(wideAdd).not.toHaveAttribute('aria-haspopup');

    await user.click(wideAdd);

    expect(screen.getByTestId('full-location')).toHaveTextContent('/entries/new?type=expense');
    expect(screen.queryByTestId('add-menu-expense')).toBeNull();
    expect(screen.queryByTestId('add-menu-income')).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('keeps non-personal and in-group addHref behaviour', async () => {
    mockApi({
      'GET /api/me': { ...mePersonal, personalArea: false },
    });

    // B9: Book off on home → /add (the last place used, or a picker).
    const { unmount: unmountHome } = renderAt(<AppNav section="home" addHref="/t/t-1/expenses/new" />, {
      route: '/trips',
    });
    expect(within(screen.getByTestId('app-nav-bar')).getByTestId('nav-add')).toHaveAttribute('href', '/add');
    expect(within(screen.getByTestId('app-nav-side')).getByTestId('nav-add')).toHaveAttribute('href', '/add');
    unmountHome();

    // Book off elsewhere keeps the page's own addHref.
    const { unmount } = renderAt(<AppNav section="activity" addHref="/t/t-1/expenses/new" />, {
      route: '/activity',
    });

    expect(within(screen.getByTestId('app-nav-bar')).getByTestId('nav-add')).toHaveAttribute(
      'href',
      '/t/t-1/expenses/new',
    );
    expect(within(screen.getByTestId('app-nav-side')).getByTestId('nav-add')).toHaveAttribute(
      'href',
      '/t/t-1/expenses/new',
    );
    unmount();

    mockApi({ 'GET /api/me': mePersonal });
    renderAt(<AppNav section="groups" addHref="/t/t-1/expenses/new" />, {
      route: '/t/t-1',
    });

    expect(within(screen.getByTestId('app-nav-bar')).getByTestId('nav-add')).toHaveAttribute(
      'href',
      '/t/t-1/expenses/new',
    );
    expect(within(screen.getByTestId('app-nav-side')).getByTestId('nav-add')).toHaveAttribute(
      'href',
      '/t/t-1/expenses/new',
    );
  });
});
