import { render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buttonVariants } from '../ui/button';
import { Dialog, DialogContent } from '../ui/dialog';
import { Drawer, DrawerContent, DrawerTitle } from '../ui/drawer';

function stubMatchMedia() {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  }));
}

afterEach(() => vi.unstubAllGlobals());

describe('reduced-motion classes on UI primitives', () => {
  it('buttonVariants uses explicit transition properties and reduced-motion utilities', () => {
    const classes = buttonVariants();
    expect(classes).not.toContain('transition-all');
    expect(classes).toContain('motion-reduce:transition-none');
    expect(classes).toContain('motion-reduce:active:translate-y-0');
  });

  it('DialogOverlay and DialogContent apply motion-reduce:animate-none', () => {
    render(
      <Dialog open>
        <DialogContent>Hi</DialogContent>
      </Dialog>
    );
    const overlay = document.querySelector('[data-slot="dialog-overlay"]');
    const content = document.querySelector('[data-slot="dialog-content"]');
    expect(overlay).toHaveClass('motion-reduce:animate-none');
    expect(content).toHaveClass('motion-reduce:animate-none');
  });

  it('DrawerOverlay applies motion-reduce:animate-none', () => {
    stubMatchMedia();
    render(
      <Drawer open>
        <DrawerContent>
          <DrawerTitle>Title</DrawerTitle>
          Hi
        </DrawerContent>
      </Drawer>
    );
    const overlay = document.querySelector('[data-slot="drawer-overlay"]');
    expect(overlay).toHaveClass('motion-reduce:animate-none');
  });
});
