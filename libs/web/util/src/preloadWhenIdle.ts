/** Warm a likely next route after the current screen has settled. */
export function preloadWhenIdle(load: () => Promise<unknown>) {
  const { connection } = navigator as Navigator & { connection?: { saveData?: boolean } };
  if (connection?.saveData) return;

  const run = () => {
    // Navigation handles errors if the speculative import fails.
    if (!document.hidden && !connection?.saveData) void load().catch(() => {});
  };
  let idle: number | undefined;
  const timer = window.setTimeout(() => {
    if (window.requestIdleCallback) idle = window.requestIdleCallback(run);
    else run();
  }, 500);
  return () => {
    window.clearTimeout(timer);
    if (idle !== undefined) window.cancelIdleCallback(idle);
  };
}
