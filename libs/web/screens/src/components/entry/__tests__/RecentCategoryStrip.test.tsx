import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { setLang } from '@cc/web-i18n';
import { RecentCategoryStrip, type RecentCategoryChip } from '../RecentCategoryStrip';

const CHIPS: RecentCategoryChip[] = [
  { id: 'food', label: 'Ăn uống', icon: 'utensils' },
  { id: 'transport', label: 'Đi lại', icon: 'car' },
  { id: 'shopping', label: 'Mua sắm', icon: 'shopping-bag' },
  { id: 'bills', label: 'Hoá đơn', icon: 'receipt' },
];

beforeEach(() => {
  setLang('en');
});

describe('RecentCategoryStrip', () => {
  it('shows at most 3 chips plus "all", marks the selected chip pressed, and fires callbacks', async () => {
    const user = userEvent.setup();
    const onPick = vi.fn();
    const onAll = vi.fn();

    render(
      <RecentCategoryStrip
        categories={CHIPS}
        selectedId="transport"
        onPick={onPick}
        onAll={onAll}
      />,
    );

    const strip = screen.getByTestId('entry-recent-categories');
    expect(within(strip).getByTestId('entry-recent-category-food')).toHaveAttribute('aria-pressed', 'false');
    expect(within(strip).getByTestId('entry-recent-category-transport')).toHaveAttribute('aria-pressed', 'true');
    expect(within(strip).getByTestId('entry-recent-category-shopping')).toHaveAttribute('aria-pressed', 'false');
    expect(within(strip).queryByTestId('entry-recent-category-bills')).toBeNull();

    const allBtn = within(strip).getByTestId('entry-recent-all');
    expect(allBtn).toBeInTheDocument();

    await user.click(within(strip).getByTestId('entry-recent-category-food'));
    expect(onPick).toHaveBeenCalledWith('food');

    await user.click(allBtn);
    expect(onAll).toHaveBeenCalledTimes(1);
  });

  it('uses custom testIdPrefix when provided', () => {
    render(
      <RecentCategoryStrip
        categories={CHIPS.slice(0, 2)}
        selectedId={null}
        onPick={vi.fn()}
        onAll={vi.fn()}
        testIdPrefix="group"
      />,
    );

    expect(screen.getByTestId('group-recent-categories')).toBeInTheDocument();
    expect(screen.getByTestId('group-recent-category-food')).toBeInTheDocument();
    expect(screen.getByTestId('group-recent-all')).toBeInTheDocument();
  });
});
