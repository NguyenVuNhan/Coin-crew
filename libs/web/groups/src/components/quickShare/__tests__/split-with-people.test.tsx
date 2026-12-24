import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { act, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { PersonView } from '@cc/core';
import { setLang } from '@cc/web-i18n';
import { renderAt } from '@cc/web-shared/test/render';
import { OutcomeSentence } from '../OutcomeSentence';
import { SplitWithPeople } from '../SplitWithPeople';
import type { QuickSplit } from '../useQuickSplit';

const ME = 'p-me';
const MINH = 'p-minh';
const LAN = 'p-lan';
const HUNG = 'p-hung';

const PEOPLE: PersonView[] = [
  { id: ME, name: 'Nhân', status: 'active', isMember: true, bank: 'none' },
  { id: MINH, name: 'Minh', status: 'active', isMember: false, bank: 'none' },
  { id: LAN, name: 'Lan', status: 'active', isMember: false, bank: 'none' },
  { id: HUNG, name: 'Hùng', status: 'active', isMember: false, bank: 'none' },
];

const NAMES = new Map(PEOPLE.map((p) => [p.id, p.name]));

function makeSplit(overrides: Partial<QuickSplit> = {}): QuickSplit {
  return {
    people: PEOPLE,
    chipIds: [LAN, MINH, HUNG],
    chosen: new Set<string>(),
    toggle: vi.fn(),
    setChosen: vi.fn(),
    flipped: false,
    setFlipped: vi.fn(),
    payerId: ME,
    setPayerId: vi.fn(),
    mode: 'equal',
    setMode: vi.fn(),
    inputs: {},
    setInput: vi.fn(),
    splitParticipants: [],
    result: null,
    outcome: null,
    canFlip: false,
    splitExtra: undefined,
    isDirty: false,
    reset: vi.fn(),
    loadExpense: vi.fn(),
    ...overrides,
  };
}

describe('SplitWithPeople', () => {
  // Owner, 2026-11-21: the entry page picks people with the group form's "Chia cho" line, not chips,
  // and shows only "Chưa chọn ai" (no "Chia cho" label) when empty, or "Chia cho N người" when picked.
  it('shows only "Chưa chọn ai" without a "Chia cho" label or error when nobody is chosen, including after clearing all in the sheet', async () => {
    const user = userEvent.setup();
    renderAt(
      <SplitWithPeople
        split={makeSplit({ chosen: new Set([MINH]) })}
        label="Chia với ai? (không bắt buộc)"
        me={ME}
        kind="shared"
      />,
    );
    act(() => {
      setLang('vi');
    });

    await user.click(screen.getByRole('button', { name: /Chia cho/ }));
    await user.click(await screen.findByRole('button', { name: 'Bỏ chọn hết' }));
    expect(screen.queryByRole('alert')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Xong' }));

    renderAt(<SplitWithPeople split={makeSplit()} label="Chia với ai? (không bắt buộc)" me={ME} kind="shared" />);
    act(() => {
      setLang('vi');
    });

    const sections = screen.getAllByTestId('entry-people');
    const emptySection = sections[1]!;
    expect(emptySection).toHaveTextContent('Chia với ai? (không bắt buộc)');
    expect(emptySection.querySelector('.fsl-split-between')).not.toBeNull();
    expect(emptySection.querySelector('.fsl-split-between__label')).toBeNull();
    expect(emptySection).not.toHaveTextContent('Chia cho');
    expect(emptySection).toHaveTextContent('Chưa chọn ai');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('on Chi counts you in once someone is picked, shows "Chia cho 2 người", and never stores you', async () => {
    const user = userEvent.setup();

    function Controlled() {
      const [chosen, setChosen] = useState<Set<string>>(() => new Set());
      const split = makeSplit({ chosen, setChosen: (next) => setChosen(new Set(next)) });
      return (
        <>
          <SplitWithPeople split={split} label="Chia với ai?" me={ME} kind="shared" />
          <output data-testid="stored">{[...chosen].join(',')}</output>
        </>
      );
    }

    renderAt(<Controlled />);
    act(() => {
      setLang('vi');
    });

    await user.click(screen.getByRole('button', { name: /Chia cho/ }));
    await user.click(await screen.findByRole('button', { name: 'Thêm Minh' }));
    await user.click(screen.getByRole('button', { name: 'Xong' }));

    const section = screen.getByTestId('entry-people');
    expect(section.querySelector('.fsl-split-between__label')).toHaveTextContent(/^Chia cho 2 người$/);
    expect(section).toHaveTextContent('Bạn, Minh');
    expect(screen.getByTestId('stored')).toHaveTextContent(/^p-minh$/);
  });

  it('on a loan (me left out) restates it as lent and lists only the people picked', () => {
    renderAt(
      <SplitWithPeople split={makeSplit({ chosen: new Set([MINH]) })} label="Chia với ai?" me={ME} kind="loan" />,
    );
    act(() => {
      setLang('vi');
    });

    const section = screen.getByTestId('entry-people');
    expect(section.querySelector('.fsl-split-between__label')).toHaveTextContent(
      /^Cho vay · không tính vào chi tiêu$/,
    );
    expect(section).toHaveTextContent('Minh');
    expect(section).not.toHaveTextContent('Bạn');
  });

  it('lists the most recently used people in the sheet, never you', async () => {
    const user = userEvent.setup();
    renderAt(<SplitWithPeople split={makeSplit()} label="Chia với ai?" me={ME} kind="shared" />);
    act(() => {
      setLang('vi');
    });

    await user.click(screen.getByRole('button', { name: /Chia cho/ }));
    const adds = await screen.findAllByRole('button', { name: /^Thêm / });
    expect(adds.map((b) => b.getAttribute('aria-label'))).toEqual([
      'Thêm Lan',
      'Thêm Minh',
      'Thêm Hùng',
    ]);
  });
});

describe('OutcomeSentence', () => {
  it('reads exact Vietnamese sentence for shared 50k with Minh', () => {
    const split = makeSplit({
      chosen: new Set([MINH]),
      payerId: ME,
      canFlip: true,
      outcome: {
        myShare: 25_000,
        lines: [{ personId: MINH, amount: 25_000, direction: 'owesMe' }],
      },
    });

    renderAt(<OutcomeSentence split={split} kind="shared" names={NAMES} onFlip={vi.fn()} />);
    act(() => {
      setLang('vi');
    });

    const el = screen.getByTestId('entry-outcome');
    expect(el).toHaveClass('fsl-outcome', 'bg-success-soft');
    expect(el).toHaveAttribute('aria-live', 'polite');
    expect(el).toHaveTextContent('Phần bạn 25.000₫ · Minh nợ bạn 25.000₫');
  });

  it('reads exact Vietnamese sentence for flipped shared 50k with Minh', () => {
    const split = makeSplit({
      chosen: new Set([MINH]),
      flipped: true,
      payerId: MINH,
      canFlip: true,
      outcome: {
        myShare: 25_000,
        lines: [{ personId: MINH, amount: 25_000, direction: 'iOwe' }],
      },
    });

    renderAt(<OutcomeSentence split={split} kind="shared" names={NAMES} onFlip={vi.fn()} />);
    act(() => {
      setLang('vi');
    });

    expect(screen.getByTestId('entry-outcome')).toHaveTextContent('Minh trả · Bạn nợ Minh 25.000₫');
  });

  it('reads exact Vietnamese sentence for 100k loan with Minh and Lan and omits flip button', () => {
    const split = makeSplit({
      chosen: new Set([MINH, LAN]),
      payerId: ME,
      canFlip: false,
      outcome: {
        myShare: 0,
        lines: [
          { personId: MINH, amount: 50_000, direction: 'owesMe' },
          { personId: LAN, amount: 50_000, direction: 'owesMe' },
        ],
      },
    });

    renderAt(<OutcomeSentence split={split} kind="loan" names={NAMES} onFlip={vi.fn()} />);
    act(() => {
      setLang('vi');
    });

    const el = screen.getByTestId('entry-outcome');
    expect(el).toHaveTextContent('Minh, Lan mỗi người nợ bạn 50.000₫');
    expect(el).not.toHaveTextContent('Phần bạn');
    expect(screen.queryByTestId('entry-flip')).not.toBeInTheDocument();
  });

  it('calls onFlip when flip button is clicked', async () => {
    const user = userEvent.setup();
    const onFlip = vi.fn();
    const split = makeSplit({
      chosen: new Set([MINH]),
      payerId: ME,
      canFlip: true,
      outcome: {
        myShare: 25_000,
        lines: [{ personId: MINH, amount: 25_000, direction: 'owesMe' }],
      },
    });

    renderAt(<OutcomeSentence split={split} kind="shared" names={NAMES} onFlip={onFlip} />);

    await user.click(screen.getByTestId('entry-flip'));
    expect(onFlip).toHaveBeenCalledTimes(1);
  });
});
