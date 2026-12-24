import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { setLang } from '@cc/web-i18n';
import { DanhMucSheet } from '../sharedExpense';

beforeEach(() => setLang('vi', false));

describe('DanhMucSheet investment-only categories', () => {
  it('renders no Phí đầu tư option in groups', () => {
    render(<DanhMucSheet open onClose={vi.fn()} value={null} onChange={vi.fn()} />);

    const list = screen.getByTestId('danh-muc-list');
    expect(within(list).queryByText('Phí đầu tư')).toBeNull();
    expect(within(list).queryByTestId('danh-muc-option-investment-fee')).toBeNull();
  });

  it('renders no Phí đầu tư option in personal mode either', () => {
    render(
      <DanhMucSheet
        open
        onClose={vi.fn()}
        value={null}
        onChange={vi.fn()}
        personal={{ categories: [] }}
      />,
    );

    const list = screen.getByTestId('danh-muc-list');
    expect(within(list).queryByText('Phí đầu tư')).toBeNull();
    expect(within(list).queryByTestId('danh-muc-option-investment-fee')).toBeNull();
  });
});
