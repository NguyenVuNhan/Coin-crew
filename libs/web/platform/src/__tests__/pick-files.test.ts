import { afterEach, describe, expect, it, vi } from 'vitest';
import { browserPlatform } from '../browser';

afterEach(() => vi.restoreAllMocks());

/** Answers the picker the way a person would, and hands back the input it showed. */
function answer(act: (input: HTMLInputElement) => void) {
  const shown: HTMLInputElement[] = [];
  vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function (this: HTMLInputElement) {
    shown.push(this);
    expect(this.isConnected).toBe(true);
    queueMicrotask(() => act(this));
  });
  return shown;
}

describe('pickFiles', () => {
  it('several files come back in order, from an input that allows several and is removed afterwards', async () => {
    const files = [new File(['1'], 'made-up-1.png'), new File(['2'], 'made-up-2.png')];
    const shown = answer((input) => {
      Object.defineProperty(input, 'files', { value: files });
      input.dispatchEvent(new Event('change'));
    });
    expect(await browserPlatform.pickFiles!('image/*')).toEqual(files);
    expect(shown[0]!.multiple).toBe(true);
    expect(shown[0]!.accept).toBe('image/*');
    expect(shown[0]!.isConnected).toBe(false);
  });

  it('cancel gives []', async () => {
    const shown = answer((input) => input.dispatchEvent(new Event('cancel')));
    expect(await browserPlatform.pickFiles!('image/*')).toEqual([]);
    expect(shown[0]!.isConnected).toBe(false);
  });

  it('pickFile still takes one file', async () => {
    const shown = answer((input) => input.dispatchEvent(new Event('cancel')));
    expect(await browserPlatform.pickFile('image/*')).toBeNull();
    expect(shown[0]!.multiple).toBe(false);
  });
});
