import { afterEach, expect, it, vi } from 'vitest';
import {
  issuePermit, sendNeeded, sendShared, SharingRefused, type OptionalReceiver, type SharingPermit,
} from '@cc/api-util/outgoing';

const url = 'https://example.invalid/';
const init = { method: 'POST', body: 'test' };
const spy = () => vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('ok'));

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

async function refused(receiver: OptionalReceiver, permits: SharingPermit[], plan?: string) {
  const fetchSpy = spy();
  await expect(sendShared(receiver, permits, { GEMINI_API_KEY: 'test', GEMINI_PLAN: plan }, url))
    .rejects.toBeInstanceOf(SharingRefused);
  expect(fetchSpy).not.toHaveBeenCalled();
}

it('refuses an empty permit list', () => refused('groq', []));
it('refuses the wrong purpose', () => refused('groq', [issuePermit('a', 'bookingPictures')]));
it('refuses one wrong purpose among several', () =>
  refused('samplesSheet', [issuePermit('a', 'samples'), issuePermit('b', 'messages')]));
it('refuses a copied permit', () => refused('groq', [{ ...issuePermit('a', 'messages') }]));
it('refuses an expired permit', async () => {
  vi.useFakeTimers();
  const permit = issuePermit('a', 'messages');
  vi.advanceTimersByTime(60_001);
  await refused('groq', [permit]);
});
it.each([undefined, '', 'free', 'PAID'])('refuses Gemini plan %s', (plan) =>
  refused('gemini', [issuePermit('a', 'messages')], plan));

it('passes URL and init unchanged with a valid permit', async () => {
  const fetchSpy = spy();
  await sendShared('groq', [issuePermit('a', 'messages')], {}, url, init);
  expect(fetchSpy).toHaveBeenCalledExactlyOnceWith(url, init);
});

it('sends needed requests without a permit', async () => {
  const fetchSpy = spy();
  await sendNeeded('email', url, init);
  expect(fetchSpy).toHaveBeenCalledExactlyOnceWith(url, init);
});
