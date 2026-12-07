import type { PlatformBridge } from '@cc/web-platform';

export const DEVICE_CONSENT_PREFIX = 'cc.consent.';
export const ZALO_PENDING_CONSENT_KEY = 'cc.consent.zaloPending';

/** Storage key used on the client device to remember privacy consent for a given user. */
export function deviceConsentKey(userId: string): string {
  return `${DEVICE_CONSENT_PREFIX}${userId}`;
}

/** Synchronous web check for whether this browser has already accepted privacy consent for `userId`. */
export function readWebDeviceConsent(userId: string): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(deviceConsentKey(userId)) === '1';
  } catch {
    return false;
  }
}

/** Async platform-storage check (web localStorage or ZMP nativeStorage), promoting pending Zalo consent once known. */
export async function hasDeviceConsent(platform: PlatformBridge, userId: string): Promise<boolean> {
  const key = deviceConsentKey(userId);
  if ((await platform.storage.get(key)) === '1') {
    return true;
  }
  if ((await platform.storage.get(ZALO_PENDING_CONSENT_KEY)) === '1') {
    await platform.storage.set(key, '1');
    await platform.storage.remove(ZALO_PENDING_CONSENT_KEY);
    return true;
  }
  return false;
}

/** Persists privacy consent on the current device for `userId` and clears any pending Zalo consent marker. */
export async function recordClientDeviceConsent(platform: PlatformBridge, userId: string): Promise<void> {
  await platform.storage.set(deviceConsentKey(userId), '1');
  await platform.storage.remove(ZALO_PENDING_CONSENT_KEY);
}

/** Marks that the user explicitly tapped Zalo sign-in consent before `/api/me` resolved their user id. */
export async function markPendingZaloDeviceConsent(platform: PlatformBridge): Promise<void> {
  await platform.storage.set(ZALO_PENDING_CONSENT_KEY, '1');
}

/** Clears the pre-user-id pending Zalo consent marker on sign-out while preserving per-user device consent keys. */
export async function clearPendingZaloDeviceConsent(platform: PlatformBridge): Promise<void> {
  await platform.storage.remove(ZALO_PENDING_CONSENT_KEY);
}
