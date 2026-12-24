import { describe, it, expect } from 'vitest';
import { screen } from '@testing-library/react';
import { mockApi, renderAt } from '@cc/web-shared/test/render';
import { fakePlatform } from '@cc/web-shared/test/fakePlatform';
import { AndroidSetupScreen } from '../AndroidSetupScreen';

describe('AndroidSetupScreen limits import link', () => {
  it('points at the real import route', async () => {
    mockApi({
      'GET /api/me/personal/capture/setup': { consent: null, apps: [], lastTestAt: null },
      'GET /api/me/personal/capture/keys': { keys: [] },
    });
    renderAt(<AndroidSetupScreen />, {
      route: '/settings/capture/android',
      path: '/settings/capture/android',
      platform: fakePlatform({ kind: 'web' }),
    });

    const link = await screen.findByTestId('android-limits-import');
    expect(link).toHaveAttribute('href', '/inbox/import');
  });
});
