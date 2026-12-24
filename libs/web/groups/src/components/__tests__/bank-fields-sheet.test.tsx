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

describe('BankFields responsive chooser', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('opens a bottom sheet on narrow screens (< 640px), filters, selects Techcombank, and closes', async () => {
    stubMinWidth640(false);
    const onChange = vi.fn();

    renderAt(<BankFields value={emptyValue} onChange={onChange} />);

    const combobox = document.getElementById('fsl-bank-select')!;
    expect(combobox).toBeInTheDocument();
    await userEvent.click(combobox);

    const dialog = await screen.findByRole('dialog', { name: t('bank.choose') });
    expect(dialog).toBeInTheDocument();

    const searchInput = within(dialog).getByPlaceholderText(t('bank.search'));
    await userEvent.type(searchInput, 'techcom');

    const techcomOptions = within(dialog).getAllByRole('option', { name: /Techcombank/i });
    expect(techcomOptions.length).toBeGreaterThan(0);

    await userEvent.click(techcomOptions[0]!);

    expect(onChange).toHaveBeenCalledWith({
      ...emptyValue,
      bin: '970407',
    });

    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: t('bank.choose') })).not.toBeInTheDocument();
    });
  });

  it('opens a popover on wide screens (>= 640px) with the search input and no sheet dialog', async () => {
    stubMinWidth640(true);
    const onChange = vi.fn();

    renderAt(<BankFields value={emptyValue} onChange={onChange} />);

    const combobox = document.getElementById('fsl-bank-select')!;
    expect(combobox).toBeInTheDocument();
    await userEvent.click(combobox);

    const searchInput = await screen.findByPlaceholderText(t('bank.search'));
    expect(searchInput).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: t('bank.choose') })).not.toBeInTheDocument();
  });
});
