import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockMedia } from '../../test/media';
import { AccountMenu } from '../AccountMenu';
import { mockApi, renderAt } from '../../test/render';

const me = {
  user: { id: 'u1', name: 'Minh', email: 'minh@example.com', gender: 'M', providers: ['zalo', 'google'] },
  signIn: { zalo: true },
  mergeRequests: { incoming: [], outgoing: [] },
};

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

async function openAccount() {
  renderAt(<AccountMenu />);
  await userEvent.click(await screen.findByRole('button', { name: 'Account' }));
}

describe('Account pages', () => {
  it.each([false, true])('shows no fields and restores focus to each opener (wide=%s)', async (wide) => {
    mockMedia({ wide });
    mockApi({ 'GET /api/me': me });
    await openAccount();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('radio')).toBeNull();
    expect(screen.getByRole('button', { name: /Sign-in methods/ })).toHaveTextContent('Google, Zalo');
    for (const name of [/Edit profile/, /Sign-in methods/]) {
      await userEvent.click(screen.getByRole('button', { name }));
      expect(await screen.findByRole('dialog', { name })).toBeVisible();
      expect(screen.queryByTestId('account-book')).toBeNull();
      await userEvent.click(screen.getByRole('button', { name: 'Close' }));
      await waitFor(() => expect(screen.getByRole('button', { name })).toHaveFocus());
    }
  });

  it('keeps failed edits, and reopens with saved values after dismissing the draft', async () => {
    mockApi({
      'GET /api/me': me,
      'PATCH /api/me': () =>
        Response.json({ error: { code: 'INVALID', message: 'Invalid' } }, { status: 400 }),
    });
    await openAccount();
    const edit = () => userEvent.click(screen.getByRole('button', { name: 'Edit profile' }));
    await edit();
    await userEvent.type(screen.getByRole('textbox'), ' Anh');
    await userEvent.click(screen.getByRole('radio', { name: 'Male' }));
    expect(screen.getByRole('radio', { name: 'Male' })).not.toBeChecked();
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toBeVisible();
    expect(screen.getByRole('textbox')).toHaveValue('Minh Anh');
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    await edit();
    expect(screen.getByRole('textbox')).toHaveValue('Minh');
    expect(screen.getByRole('radio', { name: 'Male' })).toBeChecked();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('clears the chosen gender with Space and reopens with the values saved', async () => {
    let user = me.user;
    mockApi({
      'GET /api/me': () => Response.json({ ...me, user }),
      'PATCH /api/me': (init: RequestInit) => {
        user = { ...user, ...JSON.parse(String(init.body)) };
        return Response.json({ user });
      },
    });
    await openAccount();
    const edit = async () => userEvent.click(await screen.findByRole('button', { name: 'Edit profile' }));
    await edit();
    const male = screen.getByRole('radio', { name: 'Male' });
    expect(male).toBeChecked();
    male.focus();
    await userEvent.keyboard(' ');
    expect(male).not.toBeChecked();
    await userEvent.type(screen.getByRole('textbox'), ' Anh');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await edit();
    expect(screen.getByRole('textbox')).toHaveValue('Minh Anh');
    expect(screen.getByRole('radio', { name: 'Male' })).not.toBeChecked();
    expect(screen.getByRole('radio', { name: 'Female' })).not.toBeChecked();
  });

  it.each([
    ['pending', 'Waiting to confirm'],
    ['accepted', 'Merged'],
    ['declined', 'Declined'],
  ])('shows a %s outgoing merge in place of providers', async (status, text) => {
    mockApi({
      'GET /api/me': {
        ...me,
        mergeRequests: { incoming: [], outgoing: [{ id: 'req', provider: 'zalo', status }] },
      },
    });
    await openAccount();
    const row = screen.getByRole('button', { name: /Sign-in methods/ });
    expect(row).toHaveTextContent(text);
    expect(row).not.toHaveTextContent('Google');
  });
});
