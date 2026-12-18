import { describe, it, expect } from 'vitest';
import { screen } from '@testing-library/react';
import type { IncomingMergeRequest } from '@cc/core';
import { renderAt } from '../../test/render';
import { MergeConfirmSheet } from '../MergeConfirmSheet';

const baseRequest: IncomingMergeRequest = {
  id: 'mr-1',
  provider: 'zalo',
  expiresAt: '2026-12-20T00:00:00.000Z',
  survivor: { name: 'Noah', avatarUrl: null, email: null, providers: ['google'] },
  groups: { survivor: 2, merged: 1 },
  released: [],
  hasPersonalData: false,
};

describe('MergeConfirmSheet Spending Book warning (ON-1)', () => {
  it('shows a destructive warning when request.hasPersonalData is true', async () => {
    renderAt(
      <MergeConfirmSheet request={{ ...baseRequest, hasPersonalData: true }} open onClose={() => {}} />,
    );
    const warning = await screen.findByTestId('merge-book-warning');
    expect(warning).toHaveTextContent("It does not move to Noah's account.");
    expect(warning).toHaveTextContent('permanently deleted');
    expect(warning).toHaveClass('bg-danger-soft', 'text-danger');
    expect(warning.querySelector('svg')).not.toBeNull();
  });

  it('shows no warning when request.hasPersonalData is false', async () => {
    renderAt(<MergeConfirmSheet request={baseRequest} open onClose={() => {}} />);
    await screen.findByText(/move to Noah's account/);
    expect(screen.queryByTestId('merge-book-warning')).not.toBeInTheDocument();
  });
});
