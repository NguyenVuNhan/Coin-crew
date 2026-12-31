import type { SharingPurpose } from '@cc/core';

// Google sign-in goes out inside `arctic`.
export type NeededReceiver =
  | 'zaloToken' | 'zaloProfile' | 'zaloRelay' | 'email' | 'push' | 'feedbackSheet'
  | 'exchangeRates' | 'cloudflareUsage' | 'opsAlert';
export type OptionalReceiver = 'gemini' | 'groq' | 'samplesSheet';
export const OPTIONAL_USES: Record<OptionalReceiver, readonly SharingPurpose[]> = {
  gemini: ['messages', 'bookingPictures'],
  groq: ['messages'],
  samplesSheet: ['samples'],
};

export interface SharingPermit {
  readonly userId: string;
  readonly purpose: SharingPurpose;
  readonly issuedAt: number;
}

export const PERMIT_MS = 60_000;
const issued = new WeakSet<SharingPermit>();

/** Only @cc/api-db/sharing issues permits after checking the stored answer. */
export function issuePermit(userId: string, purpose: SharingPurpose): SharingPermit {
  const permit = Object.freeze({ userId, purpose, issuedAt: Date.now() });
  issued.add(permit);
  return permit;
}

export class SharingRefused extends Error {}

type GeminiEnv = { GEMINI_API_KEY?: string; GEMINI_PLAN?: string };

export function geminiReady(env: GeminiEnv): boolean {
  return !!env.GEMINI_API_KEY && env.GEMINI_PLAN === 'paid';
}

export function sendNeeded(_receiver: NeededReceiver, url: string | URL, init?: RequestInit): Promise<Response> {
  return globalThis.fetch(url, init);
}

export async function sendShared(
  receiver: OptionalReceiver,
  permits: readonly SharingPermit[],
  env: GeminiEnv,
  url: string | URL,
  init?: RequestInit,
): Promise<Response> {
  const now = Date.now();
  if (!permits.length || (receiver === 'gemini' && !geminiReady(env))) throw new SharingRefused();
  for (const permit of permits) {
    if (!issued.has(permit) || !OPTIONAL_USES[receiver].includes(permit.purpose)
      || now - permit.issuedAt > PERMIT_MS) {
      throw new SharingRefused();
    }
  }
  return globalThis.fetch(url, init);
}
