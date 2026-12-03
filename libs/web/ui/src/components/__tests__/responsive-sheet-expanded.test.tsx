import { resetKeyboardBaselineForTests } from '@cc/web-util/useKeyboard';
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ResponsiveSheet } from '../ui/responsive-sheet';

function setMatchMedia(matches: boolean) {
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

function setNarrow() {
  setMatchMedia(false);
}

function setWide() {
  setMatchMedia(true);
}

/** A fake visualViewport whose height the test controls. */
function stubVisualViewport() {
  const target = new EventTarget();
  let height = window.innerHeight;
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
  setInnerHeight(initialInnerHeight);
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

describe('ResponsiveSheet expanded keyboard layout, footer, and autoFocusField', () => {
  it('expands with 8px top strip and 0px bottom when innerHeight shrinks with the viewport (Firefox/WebView)', async () => {
    setNarrow();
    const vv = stubVisualViewport();
    render(
      <ResponsiveSheet open onOpenChange={() => {}} title="Sự kiện mới">
        <input aria-label="Tên" />
      </ResponsiveSheet>,
    );
    const drawer = await screen.findByRole('dialog', { name: 'Sự kiện mới' });
    expect(drawer).not.toHaveAttribute('data-expanded');

    act(() => {
      screen.getByLabelText('Tên').focus();
    });
    const nextHeight = initialInnerHeight - 336;
    setInnerHeight(nextHeight);
    vv.setHeight(nextHeight);

    expect(drawer).toHaveAttribute('data-expanded');
    expect(drawer).toHaveAttribute('data-keyboard-open');
    expect(drawer.style.top).toContain('8px');
    expect(drawer.style.bottom).toBe('0px');
  });

  it('expands with 8px top strip and 336px bottom when only visualViewport shrinks (Chrome)', async () => {
    setNarrow();
    const vv = stubVisualViewport();
    render(
      <ResponsiveSheet open onOpenChange={() => {}} title="Sự kiện mới">
        <input aria-label="Tên" />
      </ResponsiveSheet>,
    );
    const drawer = await screen.findByRole('dialog', { name: 'Sự kiện mới' });

    act(() => {
      screen.getByLabelText('Tên').focus();
    });
    vv.setHeight(initialInnerHeight - 336);

    expect(drawer).toHaveAttribute('data-expanded');
    expect(drawer).toHaveAttribute('data-keyboard-open');
    expect(drawer.style.top).toContain('8px');
    expect(drawer.style.bottom).toBe('336px');
  });

  it('clears data-expanded and inline top/bottom once the keyboard closes', async () => {
    setNarrow();
    const vv = stubVisualViewport();
    render(
      <ResponsiveSheet open onOpenChange={() => {}} title="Sự kiện mới">
        <input aria-label="Tên" />
      </ResponsiveSheet>,
    );
    const drawer = await screen.findByRole('dialog', { name: 'Sự kiện mới' });

    act(() => {
      screen.getByLabelText('Tên').focus();
    });
    vv.setHeight(initialInnerHeight - 336);
    expect(drawer).toHaveAttribute('data-expanded');

    vv.setHeight(initialInnerHeight);
    expect(drawer).not.toHaveAttribute('data-expanded');
    expect(drawer).not.toHaveAttribute('data-keyboard-open');
    expect(drawer.style.top).toBe('');
    expect(drawer.style.bottom).toBe('');
  });

  it('renders footer after the body inside the dialog with fsl-sheet__footer on narrow viewports', async () => {
    setNarrow();
    stubVisualViewport();
    render(
      <ResponsiveSheet
        open
        onOpenChange={() => {}}
        title="Sự kiện mới"
        footer={<button type="button">Lưu</button>}
      >
        <p data-testid="sheet-body">Nội dung</p>
      </ResponsiveSheet>,
    );
    const dialog = await screen.findByRole('dialog', { name: 'Sự kiện mới' });
    const body = screen.getByTestId('sheet-body');
    const footer = dialog.querySelector('.fsl-sheet__footer');
    expect(footer).not.toBeNull();
    expect(footer).toContainElement(screen.getByRole('button', { name: 'Lưu' }));
    expect(body.compareDocumentPosition(footer!)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it('renders footer after the body inside the dialog with fsl-sheet__footer on wide viewports', async () => {
    setWide();
    render(
      <ResponsiveSheet
        open
        onOpenChange={() => {}}
        title="Sự kiện mới"
        footer={<button type="button">Lưu</button>}
      >
        <p data-testid="sheet-body">Nội dung</p>
      </ResponsiveSheet>,
    );
    const dialog = await screen.findByRole('dialog', { name: 'Sự kiện mới' });
    const body = screen.getByTestId('sheet-body');
    const footer = dialog.querySelector('.fsl-sheet__footer');
    expect(footer).not.toBeNull();
    expect(footer).toContainElement(screen.getByRole('button', { name: 'Lưu' }));
    expect(body.compareDocumentPosition(footer!)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it('focuses the first input on open when autoFocusField is true, and not without it', async () => {
    setNarrow();
    stubVisualViewport();

    const { unmount } = render(
      <ResponsiveSheet open onOpenChange={() => {}} title="Không tự động">
        <input aria-label="Tên" />
      </ResponsiveSheet>,
    );
    await screen.findByRole('dialog', { name: 'Không tự động' });
    expect(screen.getByLabelText('Tên')).not.toHaveFocus();
    unmount();

    render(
      <ResponsiveSheet open onOpenChange={() => {}} title="Tự động" autoFocusField>
        <input aria-label="Tên" />
      </ResponsiveSheet>,
    );
    await screen.findByRole('dialog', { name: 'Tự động' });
    expect(screen.getByLabelText('Tên')).toHaveFocus();
  });
});
