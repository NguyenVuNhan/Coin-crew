import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import {
  useKeyboard,
  isTextEntry,
  resetKeyboardBaselineForTests,
} from '../useKeyboard';

class MockVisualViewport extends EventTarget {
  height: number;
  offsetTop: number;

  constructor(height = 800, offsetTop = 0) {
    super();
    this.height = height;
    this.offsetTop = offsetTop;
  }
}

describe('useKeyboard', () => {
  let originalInnerHeight: number;
  let originalVisualViewport: VisualViewport | null | undefined;

  beforeEach(() => {
    resetKeyboardBaselineForTests();
    originalInnerHeight = window.innerHeight;
    originalVisualViewport = window.visualViewport;
    Object.defineProperty(window, 'innerHeight', {
      writable: true,
      configurable: true,
      value: 800,
    });
  });

  afterEach(() => {
    document.body.innerHTML = '';
    Object.defineProperty(window, 'innerHeight', {
      writable: true,
      configurable: true,
      value: originalInnerHeight,
    });
    Object.defineProperty(window, 'visualViewport', {
      writable: true,
      configurable: true,
      value: originalVisualViewport,
    });
  });

  function setViewport({
    height = 800,
    offsetTop = 0,
  }: { height?: number; offsetTop?: number } = {}): MockVisualViewport {
    const vv = new MockVisualViewport(height, offsetTop);
    Object.defineProperty(window, 'visualViewport', {
      writable: true,
      configurable: true,
      value: vv,
    });
    return vv;
  }

  it('detects Chrome-style keyboard (innerHeight stays 800, vv.height 800 -> 450)', () => {
    const vv = setViewport({ height: 800, offsetTop: 0 });
    const input = document.createElement('input');
    document.body.appendChild(input);

    const { result } = renderHook(() => useKeyboard());
    expect(result.current).toEqual({ open: false, inset: 0, viewportTop: 0 });

    act(() => {
      input.focus();
      vv.height = 450;
      vv.dispatchEvent(new Event('resize'));
    });

    expect(result.current).toEqual({ open: true, inset: 350, viewportTop: 0 });
  });

  it('detects Firefox/WebView-style keyboard (innerHeight and vv.height both 800 -> 450)', () => {
    const vv = setViewport({ height: 800, offsetTop: 0 });
    const input = document.createElement('input');
    document.body.appendChild(input);

    const { result } = renderHook(() => useKeyboard());
    expect(result.current).toEqual({ open: false, inset: 0, viewportTop: 0 });

    act(() => {
      input.focus();
      Object.defineProperty(window, 'innerHeight', {
        writable: true,
        configurable: true,
        value: 450,
      });
      vv.height = 450;
      vv.dispatchEvent(new Event('resize'));
      window.dispatchEvent(new Event('resize'));
    });

    expect(result.current).toEqual({ open: true, inset: 0, viewportTop: 0 });
  });

  it('ignores a 70px drop with an input focused (address bar chrome)', () => {
    const vv = setViewport({ height: 800, offsetTop: 0 });
    const input = document.createElement('input');
    document.body.appendChild(input);

    const { result } = renderHook(() => useKeyboard());

    act(() => {
      input.focus();
      vv.height = 730;
      vv.dispatchEvent(new Event('resize'));
    });

    expect(result.current.open).toBe(false);
  });

  it('stays closed on a 350px drop while a button is focused', () => {
    const vv = setViewport({ height: 800, offsetTop: 0 });
    const button = document.createElement('button');
    document.body.appendChild(button);

    const { result } = renderHook(() => useKeyboard());

    act(() => {
      button.focus();
      vv.height = 450;
      vv.dispatchEvent(new Event('resize'));
    });

    expect(result.current.open).toBe(false);
  });

  it('returns all zeros when enabled is false', () => {
    const vv = setViewport({ height: 450, offsetTop: 20 });
    const input = document.createElement('input');
    document.body.appendChild(input);
    input.focus();

    const { result } = renderHook(() => useKeyboard(false));
    expect(result.current).toEqual({ open: false, inset: 0, viewportTop: 0 });

    act(() => {
      vv.dispatchEvent(new Event('resize'));
    });

    expect(result.current).toEqual({ open: false, inset: 0, viewportTop: 0 });
  });

  it('returns all zeros without visualViewport', () => {
    Object.defineProperty(window, 'visualViewport', {
      writable: true,
      configurable: true,
      value: undefined,
    });
    const { result } = renderHook(() => useKeyboard());
    expect(result.current).toEqual({ open: false, inset: 0, viewportTop: 0 });
  });
});

describe('isTextEntry', () => {
  it('returns true for text, number, email inputs and textarea', () => {
    for (const type of ['text', 'number', 'email']) {
      const input = document.createElement('input');
      input.type = type;
      expect(isTextEntry(input)).toBe(true);
    }

    const textarea = document.createElement('textarea');
    expect(isTextEntry(textarea)).toBe(true);
  });

  it('returns false for checkbox, button, radio inputs and null', () => {
    for (const type of ['checkbox', 'button', 'radio']) {
      const input = document.createElement('input');
      input.type = type;
      expect(isTextEntry(input)).toBe(false);
    }

    expect(isTextEntry(null)).toBe(false);
  });
});
