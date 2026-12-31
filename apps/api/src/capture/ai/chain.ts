import type { SharingPermit } from '@cc/api-util/outgoing';
import type { Env } from '@cc/api-db/env';
import { parseAiCaptureResults, type AiCaptureResult } from '@cc/api-domain';
import { callProvider, providerConfigured, type AiErrorCode, type AiProviderId } from './providers';

const CHAIN: AiProviderId[] = ['gemini', 'groq'];

export interface ChainAttempt {
  provider: AiProviderId;
  ok: boolean;
  error: AiErrorCode | null;
  latencyMs: number;
}

/**
 * Gemini, then Groq (#121 §5 R2). An unconfigured provider is skipped; an HTTP failure or an
 * answer with no usable entry counts as a failed attempt and moves on to the next provider.
 */
export async function runChain(
  env: Env,
  permit: SharingPermit,
  system: string,
  prompt: string,
  count: number,
): Promise<{ results: Map<number, AiCaptureResult> | null; attempts: ChainAttempt[] }> {
  const attempts: ChainAttempt[] = [];
  for (const provider of CHAIN) {
    if (!providerConfigured(provider, env)) continue;
    const started = Date.now();
    const res = await callProvider(provider, env, permit, system, prompt);
    const latencyMs = Date.now() - started;
    if (!res.ok) {
      attempts.push({ provider, ok: false, error: res.error, latencyMs });
      continue;
    }
    const results = parseAiCaptureResults(res.text, count);
    if (results.size === 0) {
      attempts.push({ provider, ok: false, error: 'bad_output', latencyMs });
      continue;
    }
    attempts.push({ provider, ok: true, error: null, latencyMs });
    return { results, attempts };
  }
  return { results: null, attempts };
}
