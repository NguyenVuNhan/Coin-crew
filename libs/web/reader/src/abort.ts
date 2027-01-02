export const aborted = () => new DOMException('Stopped', 'AbortError');

// Browser decoders and adapter probes do not take a signal. Stop waiting immediately,
// but consume any late rejection and release resources returned after cancellation.
export function untilStopped<T>(pending: Promise<T>, signal?: AbortSignal, release?: (value: T) => void): Promise<T> {
  if (!signal) return pending;
  return new Promise((resolve, reject) => {
    const stop = () => reject(aborted());
    if (signal.aborted) stop();
    else signal.addEventListener('abort', stop, { once: true });
    pending.then((value) => {
      signal.removeEventListener('abort', stop);
      if (signal.aborted) release?.(value);
      else resolve(value);
    }, (error) => {
      signal.removeEventListener('abort', stop);
      reject(error);
    });
  });
}
