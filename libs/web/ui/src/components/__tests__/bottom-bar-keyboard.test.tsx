import { resetKeyboardBaselineForTests } from '@cc/web-util/useKeyboard';
import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BottomBar } from '../BottomBar';

function stubMatchMedia(matches: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  }));
}

function stubVisualViewport(initialHeight = 800) {
  const target = new EventTarget();
  let height = initialHeight;
  Object.defineProperty(target, 'height', { get: () => height });
  Object.defineProperty(target, 'offsetTop', { get: () => 0 });
  vi.stubGlobal('visualViewport', target);
  return {
    setHeight(next: number) {
      height = next;
      act(() => {
        target.dispatchEvent(new Event('resize'));
      });
    },
  };
}

const initialInnerHeight = window.innerHeight;

function setInnerHeight(next: number) {
  Object.defineProperty(window, 'innerHeight', {
    configurable: true,
    writable: true,
    value: next,
  });
}

describe('BottomBar keyboard visibility', () => {
  beforeEach(() => {
    resetKeyboardBaselineForTests();
    setInnerHeight(800);
    vi.stubGlobal('screen', {
      width: 384,
      height: 832,
      orientation: { type: 'portrait-primary' },
    });
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      cb(0);
      return 1;
    });
    vi.stubGlobal('cancelAnimationFrame', () => {});
  });

  afterEach(() => {
    setInnerHeight(initialInnerHeight);
    vi.unstubAllGlobals();
  });

  it('hides with data-keyboard-open and class hidden when the keyboard opens, then shows again on blur and restore', () => {
    stubMatchMedia(false);
    const vv = stubVisualViewport(800);

    const { container } = render(
      <>
        <input aria-label="Note" />
        <BottomBar>
          <button type="button">Save</button>
        </BottomBar>
      </>,
    );

    const input = container.querySelector('input')!;
    const bar = container.querySelector('.fsl-bottom-bar') as HTMLElement;

    expect(bar).not.toHaveAttribute('data-keyboard-open');
    expect(bar).not.toHaveClass('hidden');

    act(() => {
      input.focus();
    });
    vv.setHeight(400);

    expect(bar).toHaveAttribute('data-keyboard-open');
    expect(bar).toHaveClass('hidden');

    act(() => {
      input.blur();
    });
    vv.setHeight(800);

    expect(bar).not.toHaveAttribute('data-keyboard-open');
    expect(bar).not.toHaveClass('hidden');
  });

  it('never hides when keyboardAware is true', () => {
    stubMatchMedia(false);
    const vv = stubVisualViewport(800);

    const { container } = render(
      <>
        <input aria-label="Note" />
        <BottomBar keyboardAware>
          <button type="button">Save</button>
        </BottomBar>
      </>,
    );

    const input = container.querySelector('input')!;
    const bar = container.querySelector('.fsl-bottom-bar') as HTMLElement;

    act(() => {
      input.focus();
    });
    vv.setHeight(400);

    expect(bar).not.toHaveAttribute('data-keyboard-open');
    expect(bar).not.toHaveClass('hidden');
  });
});
