// @vitest-environment jsdom
import '../../test/setup';
import { useState } from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { UserNotificationSettings } from '@cc/core';
import { mockApi, renderAt } from '../../test/render';
import { NotificationSettingsModal } from '../NotificationSettingsModal';

beforeEach(() => {
  vi.stubGlobal('__APP_VERSION__', 'test-1.0.0');
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
});

const savingWallet = { id: 'w-s', name: 'Tiết kiệm', currency: 'VND', kind: 'saving', archived: false };

/** The modal with a host button that closes it, the way a screen does. */
function ClosableModal({ email }: { email: string | null }) {
  const [open, setOpen] = useState(true);
  return (
    <>
      <button type="button" data-testid="close-host" onClick={() => setOpen(false)}>
        close
      </button>
      <NotificationSettingsModal open={open} onClose={() => setOpen(false)} user={{ name: 'Alice', email }} />
    </>
  );
}

function setup(
  overrides: Partial<UserNotificationSettings> = {},
  email: string | null = 'a@example.com',
  {
    personal = true,
    wallets = [savingWallet],
    controlled = false,
  }: { personal?: boolean; wallets?: unknown[]; controlled?: boolean } = {},
) {
  if (personal) localStorage.setItem('personalArea', '1');
  let settings: UserNotificationSettings = {
    transactionCrud: true,
    loanReminders: true,
    monthlyNotice: true,
    depositReminders: true,
    depositReminderDays: 5,
    ...overrides,
  };
  const api = mockApi({
    'GET /api/me/notifications': () => Response.json({ settings }),
    'GET /api/me/personal/wallets': { wallets },
    'PATCH /api/me/notifications': (init?: RequestInit) => {
      settings = { ...settings, ...JSON.parse(String(init?.body ?? '{}')) };
      return Response.json({ settings });
    },
  });
  const view = renderAt(
    controlled ? (
      <ClosableModal email={email} />
    ) : (
      <NotificationSettingsModal open={true} onClose={vi.fn()} user={{ name: 'Alice', email }} />
    ),
  );
  const patches = () => api.calls.filter((c) => c.method === 'PATCH').map((c) => c.body);
  const fetched = (path: string) => api.calls.some((c) => c.method === 'GET' && c.path === path);
  return { patches, fetched, view };
}

describe('NotificationSettingsModal deposit reminders', () => {
  it('shows the switch, the lead days and the hint', async () => {
    setup();
    expect(await screen.findByRole('switch', { name: /Deposit end dates/i })).toBeChecked();
    expect(screen.getByTestId('deposit-lead-days')).toHaveTextContent('5 days');
    expect(
      screen.getByText('5 days by default. You always get one on the day.'),
    ).toBeInTheDocument();
  });

  it('− and + change the number at once and save once, 500 ms after the last tap', async () => {
    const user = userEvent.setup();
    const { patches } = setup();
    const minus = await screen.findByRole('button', { name: 'One day fewer' });
    await user.click(minus);
    await user.click(minus);
    expect(screen.getByTestId('deposit-lead-days')).toHaveTextContent('3 days');
    // Still enabled while the change waits to be saved.
    expect(minus).not.toHaveAttribute('aria-disabled');
    await user.click(screen.getByRole('button', { name: 'One day more' }));
    expect(screen.getByTestId('deposit-lead-days')).toHaveTextContent('4 days');
    expect(patches()).toEqual([]);
    await waitFor(() => expect(patches()).toEqual([{ depositReminderDays: 4 }]), { timeout: 2000 });
    await new Promise((res) => setTimeout(res, 600));
    expect(patches()).toHaveLength(1);
    expect(screen.getByTestId('deposit-lead-days')).toHaveTextContent('4 days');
  });

  it('marks − unavailable at 1 day and does nothing on tap', async () => {
    const user = userEvent.setup();
    const { patches } = setup({ depositReminderDays: 1 });
    const minus = await screen.findByRole('button', { name: 'One day fewer' });
    expect(minus).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('button', { name: 'One day more' })).not.toHaveAttribute('aria-disabled');
    await user.click(minus);
    await new Promise((res) => setTimeout(res, 600));
    expect(patches()).toEqual([]);
    expect(screen.getByTestId('deposit-lead-days')).toHaveTextContent('1 days');
  });

  it('marks + unavailable at 30 days', async () => {
    setup({ depositReminderDays: 30 });
    expect(await screen.findByRole('button', { name: 'One day more' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    expect(screen.getByRole('button', { name: 'One day fewer' })).not.toHaveAttribute('aria-disabled');
  });

  it('hides the deposit card without a saving wallet', async () => {
    const { fetched } = setup({}, 'a@example.com', {
      wallets: [{ ...savingWallet, kind: 'everyday' }],
    });
    await waitFor(() => expect(fetched('/api/me/personal/wallets')).toBe(true));
    await new Promise((res) => setTimeout(res, 50));
    expect(screen.queryByRole('switch', { name: /Deposit end dates/i })).toBeNull();
  });

  it('hides the deposit card when the personal area is off', async () => {
    const { fetched } = setup({}, 'a@example.com', { personal: false });
    await waitFor(() => expect(fetched('/api/me/notifications')).toBe(true));
    await new Promise((res) => setTimeout(res, 50));
    expect(fetched('/api/me/personal/wallets')).toBe(false);
    expect(screen.queryByRole('switch', { name: /Deposit end dates/i })).toBeNull();
  });

  it('turning the switch off saves it and hides the lead row', async () => {
    const user = userEvent.setup();
    const { patches } = setup();
    await user.click(await screen.findByRole('switch', { name: /Deposit end dates/i }));
    await waitFor(() => expect(patches()).toEqual([{ depositReminders: false }]));
    expect(screen.queryByRole('button', { name: 'One day fewer' })).toBeNull();
  });

  it('is available without a linked email, since the reminder is a push', async () => {
    setup({}, null);
    expect(await screen.findByRole('switch', { name: /Deposit end dates/i })).toBeEnabled();
  });

  it('puts the deposit card under a "Savings" label', async () => {
    setup();
    await screen.findByRole('switch', { name: /Deposit end dates/i });
    expect(screen.getByText('Savings')).toHaveClass('fsl-notification-settings__section-label');
  });

  it('closing the sheet sends a waiting change at once', async () => {
    const user = userEvent.setup();
    const { patches } = setup({}, 'a@example.com', { controlled: true });
    await user.click(await screen.findByRole('button', { name: 'One day more' }));
    expect(patches()).toEqual([]);
    // The host closes the sheet: `open` goes false while the component stays mounted.
    // The open sheet makes the page behind it inert to the pointer, so click it directly.
    fireEvent.click(screen.getByTestId('close-host'));
    await waitFor(() => expect(screen.queryByTestId('deposit-lead-days')).toBeNull());
    await waitFor(() => expect(patches()).toEqual([{ depositReminderDays: 6 }]), { timeout: 400 });
  });

  it('leaving the screen sends a waiting change instead of dropping it', async () => {
    const user = userEvent.setup();
    const { patches, view } = setup();
    await user.click(await screen.findByRole('button', { name: 'One day fewer' }));
    view.unmount();
    await waitFor(() => expect(patches()).toEqual([{ depositReminderDays: 4 }]), { timeout: 400 });
  });
});
