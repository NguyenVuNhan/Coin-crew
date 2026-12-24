// @vitest-environment jsdom
import '@cc/web-shared/test/setup';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act } from '@testing-library/react';
import { setLang } from '@cc/web-i18n';
import type { InstallContext } from '@cc/web-platform/install';
import type { PushState } from '@cc/web-platform/push';
import { mockApi, renderAt } from '@cc/web-shared/test/render';
import { fakePlatform } from '@cc/web-shared/test/fakePlatform';

const installMock = vi.hoisted(() => ({
  context: 'standalone' as InstallContext,
  mobile: true,
  installed: true,
  prompt: vi.fn(),
}));

const pushMock = vi.hoisted(() => ({
  state: 'not-asked' as PushState,
}));

vi.mock('@cc/web-platform/install', async (orig) => {
  const actual = await orig<typeof import('@cc/web-platform/install')>();
  return {
    ...actual,
    useInstallPrompt: () => ({
      context: installMock.context,
      mobile: installMock.mobile,
      installed: installMock.installed,
      prompt: installMock.prompt,
    }),
  };
});

vi.mock('@cc/web-platform/push', async (orig) => {
  const actual = await orig<typeof import('@cc/web-platform/push')>();
  return {
    ...actual,
    usePushState: () => pushMock.state,
  };
});

import { __resetInstallVisitForTests } from '@cc/web-shared/components/InstallPill';
import { PushPill } from '../PushPill';
import { PushSettingsGroup } from '@cc/web-shared/components/PushSettingsGroup';

const USER = { user: { id: 'u1', name: 'An', email: null, avatarUrl: null } };

beforeEach(() => {
  localStorage.clear();
  __resetInstallVisitForTests();
  installMock.context = 'standalone';
  installMock.mobile = true;
  installMock.installed = true;
  pushMock.state = 'not-asked';
  act(() => {
    setLang('vi');
  });
});

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('PushPill push key gating (ON-9)', () => {
  it('(e) PushPill in zmp does not call GET /api/push/key', async () => {
    localStorage.setItem('cc.install.visits', '2');
    const { calls } = mockApi({
      'GET /api/me': USER,
      'GET /api/push/key': { publicKey: 'AQAB' },
    });

    renderAt(<PushPill />, { platform: fakePlatform({ kind: 'zmp' }) });

    await new Promise((r) => setTimeout(r, 50));
    expect(calls.some((c) => c.path === '/api/push/key')).toBe(false);
  });

  it('PushPill on web with hidden or unsupported pushState does not call GET /api/push/key', async () => {
    localStorage.setItem('cc.install.visits', '2');
    for (const state of ['hidden', 'unsupported'] as const) {
      pushMock.state = state;
      const { calls } = mockApi({
        'GET /api/me': USER,
        'GET /api/push/key': { publicKey: 'AQAB' },
      });

      const view = renderAt(<PushPill />);
      await new Promise((r) => setTimeout(r, 50));
      expect(calls.some((c) => c.path === '/api/push/key')).toBe(false);
      view.unmount();
    }
  });

  it('PushSettingsGroup in zmp or hidden state does not call GET /api/push/key', async () => {
    const zmpApi = mockApi({
      'GET /api/push/key': { publicKey: 'AQAB' },
    });
    const zmpView = renderAt(<PushSettingsGroup />, { platform: fakePlatform({ kind: 'zmp' }) });
    await new Promise((r) => setTimeout(r, 50));
    expect(zmpApi.calls.some((c) => c.path === '/api/push/key')).toBe(false);
    zmpView.unmount();

    pushMock.state = 'hidden';
    const hiddenApi = mockApi({
      'GET /api/push/key': { publicKey: 'AQAB' },
    });
    const hiddenView = renderAt(<PushSettingsGroup />);
    await new Promise((r) => setTimeout(r, 50));
    expect(hiddenApi.calls.some((c) => c.path === '/api/push/key')).toBe(false);
    hiddenView.unmount();
  });
});
