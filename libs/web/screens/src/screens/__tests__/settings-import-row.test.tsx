import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { setLang } from '@cc/web-i18n';
import { renderAt, mockApi } from '../../test/render';
import { PersonalSettingsMenu } from '../../components/PersonalSettingsMenu';

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  setLang('en');
});

describe('PersonalSettingsMenu Nhập từ bảng tính row', () => {
  it('opens the spreadsheet import even when the inbox is empty', async () => {
    const user = userEvent.setup();
    mockApi({
      'GET /api/me/personal/group-settings': {
        settings: { defaultGroupCategoryId: null, countLoans: false },
      },
      'GET /api/me/personal/categories': { categories: [] },
      'GET /api/me/personal/budgets': { budgets: [] },
    });

    renderAt(<PersonalSettingsMenu />, { route: '/transactions' });
    setLang('vi', false);

    await user.click(screen.getByTestId('personal-settings-btn'));

    const row = await screen.findByTestId('personal-settings-import');
    expect(row).toHaveTextContent('Nhập từ bảng tính');

    await user.click(row);
    expect(screen.getByTestId('location')).toHaveTextContent('/inbox/import');
  });
});
