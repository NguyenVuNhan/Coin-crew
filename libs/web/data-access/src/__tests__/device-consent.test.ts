import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlatformBridge } from '@cc/web-platform';
import {
  clearPendingZaloDeviceConsent,
  deviceConsentKey,
  hasDeviceConsent,
  markPendingZaloDeviceConsent,
  readWebDeviceConsent,
  recordClientDeviceConsent,
  ZALO_PENDING_CONSENT_KEY,
} from '../deviceConsent';

function makePlatform(kind: 'web' | 'zmp' = 'zmp'): PlatformBridge & { store: Map<string, string> } {
  const store = new Map<string, string>();
  return {
    kind,
    apiBase: 'https://api.test',
    store,
    storage: {
      async get(key) {
        return store.get(key) ?? null;
      },
      async set(key, value) {
        store.set(key, value);
      },
      async remove(key) {
        store.delete(key);
      },
    },
    share: async () => 'copied',
    saveImage: async () => 'saved',
    openExternal: async () => 'opened',
    zaloAccessToken: async () => 'zalo-token',
    zaloUserInfo: async () => ({ name: 'An', avatar: 'https://avatar.test/an.png' }),
    chatContext: async () => null,
    pickZaloFriends: async () => null,
    pickFile: async () => null,
  };
}

describe('deviceConsent helpers', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it('readWebDeviceConsent reads per-user key and survives throwing localStorage', () => {
    expect(readWebDeviceConsent('u-1')).toBe(false);

    localStorage.setItem(deviceConsentKey('u-1'), '1');
    expect(readWebDeviceConsent('u-1')).toBe(true);
    expect(readWebDeviceConsent('u-2')).toBe(false);

    vi.stubGlobal('localStorage', {
      getItem() {
        throw new Error('blocked');
      },
    });
    expect(readWebDeviceConsent('u-1')).toBe(false);
  });

  it('recordClientDeviceConsent & hasDeviceConsent isolate consent per user id', async () => {
    const platform = makePlatform('zmp');
    await recordClientDeviceConsent(platform, 'u-1');

    expect(await hasDeviceConsent(platform, 'u-1')).toBe(true);
    expect(await hasDeviceConsent(platform, 'u-2')).toBe(false);
  });

  it('markPendingZaloDeviceConsent promotes pending consent to the resolved user id and removes pending marker', async () => {
    const platform = makePlatform('zmp');
    await markPendingZaloDeviceConsent(platform);
    expect(platform.store.get(ZALO_PENDING_CONSENT_KEY)).toBe('1');

    expect(await hasDeviceConsent(platform, 'u-zalo')).toBe(true);
    expect(platform.store.get(deviceConsentKey('u-zalo'))).toBe('1');
    expect(platform.store.has(ZALO_PENDING_CONSENT_KEY)).toBe(false);
  });

  it('clearPendingZaloDeviceConsent removes pending marker on sign-out while preserving per-user consent keys', async () => {
    const platform = makePlatform('zmp');
    await recordClientDeviceConsent(platform, 'u-1');
    await markPendingZaloDeviceConsent(platform);

    await clearPendingZaloDeviceConsent(platform);

    expect(platform.store.has(ZALO_PENDING_CONSENT_KEY)).toBe(false);
    expect(platform.store.get(deviceConsentKey('u-1'))).toBe('1');
    expect(await hasDeviceConsent(platform, 'u-1')).toBe(true);
  });
});
