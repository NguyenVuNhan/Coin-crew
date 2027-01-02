import { describe, expect, it, vi } from 'vitest';
import { recognise, readBoxes, toRect } from '../ocr';
import { picture } from '../pixels';

/** A recogniser that answers the given (class, value) steps. Class 0 is the CTC blank. */
function fakeOrt(chars: string[], steps: [string, number][]) {
  const classes = chars.length + 2; // blank, the characters, space
  const data = new Float32Array(steps.length * classes);
  steps.forEach(([char, value], step) => {
    const index = char === '' ? 0 : char === ' ' ? classes - 1 : chars.indexOf(char) + 1;
    data[step * classes + index] = value;
  });
  const ort = { Tensor: class { dispose() {} } };
  const session = {
    inputNames: ['x'],
    outputNames: ['y'],
    run: async () => ({ y: { data, dims: [1, steps.length, classes], dispose() {} } }),
  };
  return { ort: ort as never, session: session as never };
}

const box = { cx: 100, cy: 24, w: 200, h: 48, angle: 0 };

describe('recognise', () => {
  it('releases the input even if inference fails', async () => {
    const dispose = vi.fn();
    const ort = { Tensor: class { dispose = dispose; } };
    const session = { inputNames: ['x'], run: async () => { throw new Error('lost'); } };
    await expect(recognise(ort as never, session as never, [], picture(200, 48), box)).rejects.toThrow('lost');
    expect(dispose).toHaveBeenCalledOnce();
  });

  it('gives one certainty per character, also after repeats and blanks are dropped and ends are trimmed', async () => {
    const chars = ['a', 'b'];
    const { ort, session } = fakeOrt(chars, [
      [' ', 0.5], ['a', 0.9], ['a', 0.1], ['', 1], ['a', 0.8], [' ', 0.7], ['b', 0.6], [' ', 0.4], ['', 1],
    ]);
    const line = await recognise(ort, session, chars, picture(200, 48), box);
    expect(line.text).toBe('aa b');
    expect(line.certainty.map((value) => Math.round(value * 10) / 10)).toEqual([0.9, 0.8, 0.7, 0.6]);
  });

  it('counts certainty by UTF-16 unit', async () => {
    const chars = ['𝐀'];
    const { ort, session } = fakeOrt(chars, [['𝐀', 0.5]]);
    const line = await recognise(ort, session, chars, picture(200, 48), box);
    expect(line.text).toHaveLength(2);
    expect(line.certainty).toHaveLength(2);
  });
});

describe('boxes', () => {
  it('maps boxes back to the pixels of the original picture', () => {
    expect(toRect({ cx: 100, cy: 50, w: 40, h: 20, angle: 0 }, 3, 2)).toEqual({ x: 240, y: 80, w: 120, h: 40 });
  });

  it('takes the upright rectangle round a tilted box', () => {
    const rect = toRect({ cx: 100, cy: 100, w: 100, h: 20, angle: Math.PI / 6 }, 1, 1);
    expect(rect.w).toBeCloseTo(96.6, 1);
    expect(rect.h).toBeCloseTo(67.3, 1);
  });

  it('returns boxes, not joined rows, and leaves out empty ones', async () => {
    const chars = ['a'];
    const { ort, session } = fakeOrt(chars, [['a', 0.9]]);
    const found = await readBoxes(ort, session, chars, picture(400, 100), [box, { ...box, cx: 300 }]);
    expect(found).toHaveLength(2);
    const empty = fakeOrt(chars, [['', 1]]);
    expect(await readBoxes(empty.ort, empty.session, chars, picture(400, 100), [box])).toEqual([]);
  });
});
