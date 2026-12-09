import { describe, expect, it } from 'vitest';
import { parseWithBuiltins } from '../src/capture/builtins';
import { learnCapture, type CaptureTemplate } from '../src/capture/templates';
import { CAPTURE_SAMPLES } from '../src/capture/__fixtures__/samples';

const sample = CAPTURE_SAMPLES.find((s) => s.id === 'vcb-debit-verbatim')!;

function templateFor(id: string): CaptureTemplate {
  const { template } = learnCapture({
    source: sample.source,
    text: sample.text,
    existing: null,
    confirmed: {
      amount: sample.expect.amount!,
      currency: sample.expect.currency!,
      direction: sample.expect.direction!,
      merchant: null,
    },
    walletHasLimit: false,
  });
  return { ...template, id, uses: 10, streak: 10 };
}

describe('parseWithBuiltins', () => {
  it('reads a sample with an injected built-in for a user with no templates, never trusted', () => {
    const builtin = templateFor(`builtin:${sample.source}:1`);
    const parsed = parseWithBuiltins(sample.source, sample.text, [], [builtin]);
    expect(parsed.templateId).toBe(builtin.id);
    expect(parsed.amount).toBe(sample.expect.amount);
    expect(parsed.direction).toBe(sample.expect.direction);
    expect(parsed.currency).toBe(sample.expect.currency);
    expect(parsed.trusted).toBe(false);
  });

  it('a user template for the same fingerprint wins over the built-in', () => {
    const builtin = templateFor(`builtin:${sample.source}:1`);
    const user = templateFor('user-tpl-1');
    expect(user.fingerprint).toBe(builtin.fingerprint);
    const parsed = parseWithBuiltins(sample.source, sample.text, [user], [builtin]);
    expect(parsed.templateId).toBe('user-tpl-1');
    expect(parsed.amount).toBe(sample.expect.amount);
  });

  it('ignores built-ins for another source', () => {
    const builtin = templateFor(`builtin:${sample.source}:1`);
    const parsed = parseWithBuiltins('android:com.other', sample.text, [], [builtin]);
    expect(parsed.templateId).toBeNull();
  });
});
