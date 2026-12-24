import { describe, it, expect, vi, afterEach } from 'vitest';
import { screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { t } from '@cc/web-i18n';
import { renderAt } from '@cc/web-shared/test/render';
import { BankFields, type BankFieldsValue } from '../BankFields';

function stubMinWidth640(matches: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: /min-width:\s*640px/.test(query) ? matches : false,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  }));
}

const emptyValue: BankFieldsValue = {
  bin: '',
  accountNumber: '',
  holderName: '',
};

describe('BankFields sheet polish (narrow layout)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('has aria-haspopup="dialog" on the phone trigger', () => {
    stubMinWidth640(false);
    renderAt(<BankFields value={emptyValue} onChange={vi.fn()} />);

    const trigger = document.getElementById('fsl-bank-select')!;
    expect(trigger).toBeInTheDocument();
    expect(trigger).toHaveAttribute('aria-haspopup', 'dialog');
  });

  it('hides the popular group while searching and restores it when search is cleared', async () => {
    stubMinWidth640(false);
    renderAt(<BankFields value={emptyValue} onChange={vi.fn()} />);

    await userEvent.click(document.getElementById('fsl-bank-select')!);
    const dialog = await screen.findByRole('dialog', { name: t('bank.choose') });

    expect(within(dialog).getByText(t('bank.popular'))).toBeInTheDocument();

    const searchInput = within(dialog).getByPlaceholderText(t('bank.search'));
    await userEvent.type(searchInput, 'techcom');

    expect(within(dialog).queryByText(t('bank.popular'))).not.toBeInTheDocument();
    const techcomOptions = within(dialog).getAllByRole('option', { name: /Techcombank/i });
    expect(techcomOptions).toHaveLength(1);

    await userEvent.clear(searchInput);
    expect(within(dialog).getByText(t('bank.popular'))).toBeInTheDocument();
  });

  it('closes the sheet and focuses the account-number input after picking a bank', async () => {
    stubMinWidth640(false);
    const onChange = vi.fn();
    renderAt(<BankFields value={emptyValue} onChange={onChange} />);

    await userEvent.click(document.getElementById('fsl-bank-select')!);
    const dialog = await screen.findByRole('dialog', { name: t('bank.choose') });

    const searchInput = within(dialog).getByPlaceholderText(t('bank.search'));
    await userEvent.type(searchInput, 'techcom');

    const techcomOption = within(dialog).getByRole('option', { name: /Techcombank/i });
    await userEvent.click(techcomOption);

    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: t('bank.choose') })).not.toBeInTheDocument();
    });

    const accountInput = document.getElementById('fsl-bank-account-number')!;
    await waitFor(() => {
      expect(accountInput).toHaveFocus();
    });
  });
});
