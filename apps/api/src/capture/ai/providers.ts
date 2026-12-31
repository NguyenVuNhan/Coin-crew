import { geminiReady, sendShared, SharingRefused, type SharingPermit } from '@cc/api-util/outgoing';
import type { Env } from '@cc/api-db/env';

export type AiProviderId = 'gemini' | 'groq';
export type AiErrorCode = 'quota' | 'rate_limit' | 'auth' | 'timeout' | 'bad_output' | 'network' | 'other';
export type ProviderResult = { ok: true; text: string } | { ok: false; error: AiErrorCode };

export const PROVIDER_TIMEOUT_MS = 20_000;
const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';

/** A provider with no key is skipped by the chain. */
export function providerConfigured(id: AiProviderId, env: Env): boolean {
  return id === 'gemini' ? geminiReady(env) : Boolean(env.GROQ_API_KEY);
}

async function httpError(res: Response): Promise<ProviderResult> {
  const body = await res.text().catch(() => '');
  if (res.status === 429) return { ok: false, error: /quota/i.test(body) ? 'quota' : 'rate_limit' };
  if (res.status === 401 || res.status === 403) return { ok: false, error: 'auth' };
  return { ok: false, error: 'other' };
}

function geminiRequest(env: Env, system: string, prompt: string): [string, RequestInit] {
  const model = env.GEMINI_MODEL || 'gemini-2.5-flash-lite';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  return [
    url,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY ?? '' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0, responseMimeType: 'application/json' },
      }),
    },
  ];
}

function groqRequest(env: Env, system: string, prompt: string): [string, RequestInit] {
  return [
    GROQ_URL,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.GROQ_API_KEY ?? ''}` },
      body: JSON.stringify({
        model: env.GROQ_MODEL || 'llama-3.3-70b-versatile',
        temperature: 0,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: prompt },
        ],
      }),
    },
  ];
}

function extractText(id: AiProviderId, data: unknown): string | null {
  if (id === 'gemini') {
    const parts = (data as { candidates?: { content?: { parts?: { text?: unknown }[] } }[] })
      ?.candidates?.[0]?.content?.parts;
    if (!Array.isArray(parts)) return null;
    const text = parts.map((p) => (typeof p.text === 'string' ? p.text : '')).join('');
    return text.trim() ? text : null;
  }
  const content = (data as { choices?: { message?: { content?: unknown } }[] })?.choices?.[0]?.message
    ?.content;
  return typeof content === 'string' && content.trim() ? content : null;
}

/** One call to one provider, with a 20 s timeout. Never throws. */
export async function callProvider(
  id: AiProviderId,
  env: Env,
  permit: SharingPermit,
  system: string,
  prompt: string,
  signal?: AbortSignal,
): Promise<ProviderResult> {
  const timeout = AbortSignal.timeout(PROVIDER_TIMEOUT_MS);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
  const [url, init] = id === 'gemini' ? geminiRequest(env, system, prompt) : groqRequest(env, system, prompt);
  let res: Response;
  try {
    res = await sendShared(id, [permit], env, url, { ...init, signal: combined });
  } catch (err) {
    if (err instanceof SharingRefused) return { ok: false, error: 'auth' };
    if (timeout.aborted || (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError'))) {
      return { ok: false, error: 'timeout' };
    }
    return { ok: false, error: 'network' };
  }
  if (!res.ok) return httpError(res);
  try {
    const text = extractText(id, await res.json());
    return text === null ? { ok: false, error: 'bad_output' } : { ok: true, text };
  } catch {
    return { ok: false, error: timeout.aborted ? 'timeout' : 'bad_output' };
  }
}
