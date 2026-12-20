import { resetKeyboardBaselineForTests } from '@cc/web-util/useKeyboard';
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ResponsiveSheet } from '../ui/responsive-sheet';

function createMatchMediaStub(initialMatches: boolean) {
  let matches = initialMatches;
  let lastQuery = '';
  const listeners = new Set<() => void>();

  vi.stubGlobal('matchMedia', (query: string) => {
    lastQuery = query;
    return {
      get matches() {
        return matches;
      },
      media: query,
      onchange: null,
      addEventListener: (_event: string, cb: () => void) => {
        listeners.add(cb);
      },
      removeEventListener: (_event: string, cb: () => void) => {
        listeners.delete(cb);
      },
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    };
  });

  return {
    get lastQuery() {
      return lastQuery;
    },
    setMatches(next: boolean) {
      matches = next;
      act(() => {
        for (const cb of listeners) cb();
      });
    },
  };
}

/** A fake visualViewport whose height the test controls. */
function stubVisualViewport(initialHeight = window.innerHeight) {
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

beforeEach(() => {
  resetKeyboardBaselineForTests();
  setInnerHeight(800);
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

describe('ResponsiveSheet compact mode, expanded styling, and layout lock', () => {
  it('keeps the footer inside the scroll body while the keyboard is up, at any height, and pins it again once it closes', async () => {
    createMatchMediaStub(false);
    const vv = stubVisualViewport(800);

    render(
      <ResponsiveSheet
        open
        onOpenChange={() => {}}
        title="Sự kiện mới"
        footer={<button type="button">Lưu</button>}
      >
        <input aria-label="Tên" />
      </ResponsiveSheet>,
    );

    const drawer = await screen.findByRole('dialog', { name: 'Sự kiện mới' });
    const input = screen.getByLabelText('Tên');
    const scrollBody = input.parentElement!;

    act(() => {
      input.focus();
    });

    // Shrink innerHeight and visualViewport.height together (Firefox-style) to 300px available.
    setInnerHeight(300);
    vv.setHeight(300);

    expect(drawer).toHaveAttribute('data-keyboard-open');
    expect(drawer).toHaveAttribute('data-compact');
    expect(drawer.className).toContain('before:inset-x-0');
    expect(drawer.className).not.toContain('transition-[top,bottom]');

    const compactFooter = drawer.querySelector('.fsl-sheet__footer');
    expect(compactFooter).not.toBeNull();
    expect(scrollBody).toContainElement(compactFooter as HTMLElement);

    // Increase available height to 476px (still keyboard-open since 800 - 476 = 324 > 150): still compact, so the
    // body keeps the whole space above the keyboard.
    setInnerHeight(476);
    vv.setHeight(476);

    expect(drawer).toHaveAttribute('data-keyboard-open');
    expect(drawer).toHaveAttribute('data-compact');
    expect(scrollBody).toContainElement(drawer.querySelector('.fsl-sheet__footer') as HTMLElement);

    // Keyboard closed: the footer is pinned after the body again.
    act(() => {
      input.blur();
    });
    setInnerHeight(800);
    vv.setHeight(800);

    expect(drawer).not.toHaveAttribute('data-keyboard-open');
    expect(drawer).not.toHaveAttribute('data-compact');

    const pinnedFooter = drawer.querySelector('.fsl-sheet__footer');
    expect(pinnedFooter).not.toBeNull();
    expect(scrollBody).not.toContainElement(pinnedFooter as HTMLElement);
    expect(scrollBody.compareDocumentPosition(pinnedFooter!)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
  });

  it('requires both min-width 640px and min-height 500px for dialog layout', async () => {
    const mm = createMatchMediaStub(false);
    stubVisualViewport(800);

    render(
      <ResponsiveSheet open onOpenChange={() => {}} title="Sự kiện mới">
        <p>Nội dung</p>
      </ResponsiveSheet>,
    );

    await screen.findByRole('dialog', { name: 'Sự kiện mới' });
    expect(mm.lastQuery).toBe('(min-width: 640px) and (min-height: 500px)');
  });

  it('keeps the drawer mounted when matchMedia flips to wide while open, and switches only after closing', async () => {
    const mm = createMatchMediaStub(false);
    stubVisualViewport(800);

    const { rerender } = render(
      <ResponsiveSheet open onOpenChange={() => {}} title="Sự kiện mới">
        <input aria-label="Tên" defaultValue="Đã gõ" />
      </ResponsiveSheet>,
    );

    const drawer = await screen.findByRole('dialog', { name: 'Sự kiện mới' });
    expect(drawer).toHaveAttribute('data-slot', 'drawer-content');
    expect(document.querySelector('[data-slot="dialog-content"]')).toBeNull();

    // Flip matchMedia to wide and fire its change listener while still open.
    mm.setMatches(true);

    expect(document.querySelector('[data-slot="drawer-content"]')).not.toBeNull();
    expect(document.querySelector('[data-slot="dialog-content"]')).toBeNull();
    expect(screen.getByLabelText('Tên')).toHaveValue('Đã gõ');

    // Close and reopen: now it should pick up the wide layout.
    rerender(
      <ResponsiveSheet open={false} onOpenChange={() => {}} title="Sự kiện mới">
        <input aria-label="Tên" defaultValue="Đã gõ" />
      </ResponsiveSheet>,
    );
    rerender(
      <ResponsiveSheet open onOpenChange={() => {}} title="Sự kiện mới">
        <input aria-label="Tên" defaultValue="Đã gõ" />
      </ResponsiveSheet>,
    );

    const dialog = await screen.findByRole('dialog', { name: 'Sự kiện mới' });
    expect(dialog).toHaveAttribute('data-slot', 'dialog-content');
  });
});
