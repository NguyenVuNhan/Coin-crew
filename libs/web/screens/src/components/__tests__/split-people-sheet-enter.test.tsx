import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { PersonView } from '@cc/core';
import { setLang } from '@cc/web-i18n';
import { SplitPeopleSheet } from '../SplitPeopleSheet';

const person = (id: string, name: string): PersonView => ({
  id,
  name,
  status: 'active',
  isMember: false,
  bank: 'none',
});

const PEOPLE: PersonView[] = [
  person('p-minh', 'Minh'),
  person('p-an', 'An'),
];

const CANDIDATES = [
  { id: 'cand-linh', name: 'Linh', meta: 'Coffee trip' },
];

beforeEach(() => {
  setLang('en');
});

describe('SplitPeopleSheet Enter key behaviour', () => {
  it('calls extra.onAddName when pressing Enter with a name nobody has', async () => {
    const onChange = vi.fn();
    const onPickCandidate = vi.fn().mockResolvedValue('p-cand');
    const onAddName = vi.fn().mockResolvedValue('p-new');

    render(
      <SplitPeopleSheet
        open
        onClose={() => {}}
        people={PEOPLE}
        chosen={new Set(['p-minh'])}
        onChange={onChange}
        me="p-minh"
        recent={[]}
        extra={{
          candidates: CANDIDATES,
          onPickCandidate,
          onAddName,
        }}
      />,
    );

    const input = screen.getByRole('textbox', { name: 'Add people' });
    await userEvent.type(input, 'Khoa{Enter}');

    await waitFor(() => {
      expect(onAddName).toHaveBeenCalledTimes(1);
    });
    expect(onAddName).toHaveBeenCalledWith('Khoa');
    expect(onPickCandidate).not.toHaveBeenCalled();
    expect(onChange).toHaveBeenCalledWith(new Set(['p-minh', 'p-new']));
  });

  it('calls extra.onPickCandidate when pressing Enter with a name matching a candidate and no person', async () => {
    const onChange = vi.fn();
    const onPickCandidate = vi.fn().mockResolvedValue('p-linh');
    const onAddName = vi.fn().mockResolvedValue('p-new');

    render(
      <SplitPeopleSheet
        open
        onClose={() => {}}
        people={PEOPLE}
        chosen={new Set(['p-minh'])}
        onChange={onChange}
        me="p-minh"
        recent={[]}
        extra={{
          candidates: CANDIDATES,
          onPickCandidate,
          onAddName,
        }}
      />,
    );

    const input = screen.getByRole('textbox', { name: 'Add people' });
    await userEvent.type(input, 'Linh{Enter}');

    await waitFor(() => {
      expect(onPickCandidate).toHaveBeenCalledTimes(1);
    });
    expect(onPickCandidate).toHaveBeenCalledWith('cand-linh');
    expect(onAddName).not.toHaveBeenCalled();
    expect(onChange).toHaveBeenCalledWith(new Set(['p-minh', 'p-linh']));
  });

  it('adds the matching person and does not call onAddName when pressing Enter with a person name', async () => {
    const onChange = vi.fn();
    const onPickCandidate = vi.fn().mockResolvedValue('p-cand');
    const onAddName = vi.fn().mockResolvedValue('p-new');

    render(
      <SplitPeopleSheet
        open
        onClose={() => {}}
        people={PEOPLE}
        chosen={new Set(['p-minh'])}
        onChange={onChange}
        me="p-minh"
        recent={[]}
        extra={{
          candidates: CANDIDATES,
          onPickCandidate,
          onAddName,
        }}
      />,
    );

    const input = screen.getByRole('textbox', { name: 'Add people' });
    await userEvent.type(input, 'An{Enter}');

    expect(onChange).toHaveBeenCalledTimes(1);
    const nextChosen = onChange.mock.calls[0]![0] as Set<string>;
    expect(nextChosen.has('p-an')).toBe(true);
    expect(onAddName).not.toHaveBeenCalled();
    expect(onPickCandidate).not.toHaveBeenCalled();
  });
});
