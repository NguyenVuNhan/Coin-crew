import { useKeyboard } from './useKeyboard';

/**
 * Returns how many px of the layout viewport the on-screen keyboard covers.
 * Updates on visualViewport resize and scroll. Returns 0 without visualViewport
 * or when enabled is false.
 */
export function useKeyboardInset(enabled: boolean = true): number {
  return useKeyboard(enabled).inset;
}
