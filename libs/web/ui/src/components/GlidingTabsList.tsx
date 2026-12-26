import { useLayoutEffect, useRef, type ComponentProps } from 'react';
import { cn } from '../lib/utils';
import { TabsList } from './ui/tabs';

type GlidingTabsListProps = Omit<ComponentProps<typeof TabsList>, 'variant' | 'asChild' | 'ref'>;

/** Horizontal Radix tab list with a shared pill. Place TabsTrigger children directly in the list. */
export function GlidingTabsList({ className, children, ...props }: GlidingTabsListProps) {
  const list = useRef<HTMLDivElement>(null);
  const pill = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const root = list.current;
    const indicator = pill.current;
    if (!root || !indicator) return;

    const triggerSelector = ':scope > [data-slot="tabs-trigger"]';
    const measure = () => {
      const tab = root.querySelector<HTMLElement>(`${triggerSelector}[aria-selected="true"]`);
      indicator.hidden = !tab;
      if (!tab) return;
      indicator.style.transform = `translateX(${tab.offsetLeft}px)`;
      indicator.style.width = `${tab.offsetWidth}px`;
      indicator.style.top = `${tab.offsetTop}px`;
      indicator.style.height = `${tab.offsetHeight}px`;
    };
    const resize = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(measure);
    const observeTabs = () => {
      resize?.disconnect();
      resize?.observe(root);
      root.querySelectorAll(triggerSelector).forEach((tab) => resize?.observe(tab));
      measure();
    };
    observeTabs();
    const changes = new MutationObserver((records) => {
      if (records.some((record) => record.type === 'childList' && record.target === root)) {
        observeTabs();
      } else {
        measure();
      }
    });
    changes.observe(root, { attributes: true, attributeFilter: ['aria-selected'], childList: true, subtree: true });
    return () => {
      changes.disconnect();
      resize?.disconnect();
    };
  }, []);

  return (
    <TabsList
      ref={list}
      className={cn(
        'relative isolate [&>[data-slot=tabs-trigger]]:z-10 [&>[data-slot=tabs-trigger]]:rounded-full [&>[data-slot=tabs-trigger]]:bg-transparent! [&>[data-slot=tabs-trigger]]:transition-colors motion-reduce:[&>[data-slot=tabs-trigger]]:transition-none',
        className,
      )}
      {...props}
    >
      <span
        ref={pill}
        aria-hidden="true"
        hidden
        data-slot="tab-indicator"
        className="pointer-events-none absolute left-0 rounded-full bg-background shadow-xs motion-safe:transition-[transform,width,top,height] motion-safe:duration-200 motion-safe:ease-out"
      />
      {children}
    </TabsList>
  );
}
