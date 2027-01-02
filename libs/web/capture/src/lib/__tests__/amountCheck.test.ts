import { describe, expect, it } from 'vitest';
import { fakePlatform } from '@cc/web-shared/test/fakePlatform';
import { addCompared, addWrong, countCompared, countWrong, forgetCounted, loadCheck } from '../amountCheck';

describe('the amounts compared in check mode', () => {
  it('adds up, and an unmarked mistake starts again', () => {
    const counted = addCompared({ compared: 10, wrongUnmarked: 0 }, 5);
    expect(counted).toEqual({ compared: 15, wrongUnmarked: 0 });
    expect(addWrong(counted, true)).toBe(counted);
    expect(addWrong(counted, false)).toEqual({ compared: 0, wrongUnmarked: 1 });
  });

  it('counts an import once, apart for recordings, and again after its check was deleted', async () => {
    const { storage, store } = fakePlatform();
    await countCompared(storage, 'pictures', 'one', 12);
    await countCompared(storage, 'pictures', 'one', 12);
    expect(await loadCheck(storage, 'pictures', 'one')).toEqual({ check: { compared: 12, wrongUnmarked: 0 }, counted: true });
    expect((await loadCheck(storage, 'video', 'one')).check.compared).toBe(0);
    await countWrong(storage, 'pictures', false);
    expect((await loadCheck(storage, 'pictures', 'one')).check.compared).toBe(0);
    await forgetCounted(storage, 'one');
    await countCompared(storage, 'pictures', 'one', 3);
    expect((await loadCheck(storage, 'pictures', 'one')).check).toEqual({ compared: 3, wrongUnmarked: 1 });
    expect([...store.values()].join()).not.toMatch(/\d{6}/);
  });
});
