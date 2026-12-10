import { expect } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

/**
 * The Android guide opens one phase at a time; other steps start collapsed behind their
 * "Xem lại" chevron. Open a step (no-op when it is already open) before reaching inside it.
 */
export async function openStep(testId: string, user = userEvent.setup()): Promise<void> {
  // The status row renders once the setup has loaded, so phases are settled by then.
  await screen.findByTestId('android-status');
  await screen.findByTestId(testId);
  const review = screen.queryByTestId(`${testId}-review`);
  if (review && review.getAttribute('aria-expanded') !== 'true') {
    await user.click(review);
    await waitFor(() => expect(review).toHaveAttribute('aria-expanded', 'true'));
  }
}
