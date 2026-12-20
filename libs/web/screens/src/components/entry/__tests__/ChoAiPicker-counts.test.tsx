import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { setLang } from '@cc/web-i18n';
import { renderAt } from '../../../test/render';
import {
  ChoAiPicker,
  type ChoAiGroupOption,
  type ChoAiPickerProps,
} from '../ChoAiPicker';

const GROUPS: ChoAiGroupOption[] = [
  { tripId: 't-null', name: 'Đà Lạt', kindLabel: 'Trip', peopleCount: null, multiCurrency: false },
  { tripId: 't-zero', name: 'Tokyo', kindLabel: 'Trip', peopleCount: 0, multiCurrency: true },
  { tripId: 't-some', name: 'Cầu lông', kindLabel: 'Sport', peopleCount: 4, multiCurrency: false },
];

function renderPicker(overrides: Partial<ChoAiPickerProps> = {}) {
  renderAt(
    <ChoAiPicker
      open={true}
      onOpenChange={vi.fn()}
      value={{ kind: 'me' }}
      onPick={vi.fn()}
      allowMe={true}
      groups={GROUPS}
      people={[]}
      {...overrides}
    />,
  );
}

beforeEach(() => {
  setLang('en', false);
});

describe('ChoAiPicker peopleCount and me avatar', () => {
  it('hides the people count when peopleCount is null or 0', () => {
    renderPicker();

    const gNull = screen.getByTestId('choai-group-t-null');
    expect(gNull).toHaveTextContent('Trip');
    expect(gNull.textContent).not.toMatch(/people|người/);

    const gZero = screen.getByTestId('choai-group-t-zero');
    expect(gZero).toHaveTextContent('Trip · several currencies');
    expect(gZero.textContent).not.toMatch(/people|người/);

    const gSome = screen.getByTestId('choai-group-t-some');
    expect(gSome).toHaveTextContent('Sport · 4 people');
  });

  it('uses localized avatar text instead of hard-coded Tôi', () => {
    renderPicker();
    const me = screen.getByTestId('choai-me');
    expect(me).toHaveTextContent('You');
    expect(me.textContent).not.toContain('Tôi');
  });
});
