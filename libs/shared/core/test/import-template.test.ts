import { describe, expect, it } from 'vitest';
import {
  GEMINI_INSTRUCTION,
  TEMPLATE_HEADERS,
  isTemplateHeader,
} from '../src/import/template';

describe('template', () => {
  it('requests Shopee item details without splitting a payment into multiple rows', () => {
    expect(GEMINI_INSTRUCTION).toContain('Shopee order details in Gmail by exact order ID');
    expect(GEMINI_INSTRUCTION).toContain('product names in the original language');
    expect(GEMINI_INSTRUCTION).toContain('one row per actual payment or refund');
    expect(GEMINI_INSTRUCTION).toContain('Keep item counts in description');
  });

  it('GEMINI_INSTRUCTION starts with expected text and includes exact header line', () => {
    expect(
      GEMINI_INSTRUCTION.startsWith(
        'Search my Gmail for every email about money moving',
      ),
    ).toBe(true);
    expect(GEMINI_INSTRUCTION).toContain(
      'date, time, type, amount, currency, wallet, to_wallet, category, description, asset, quantity, reference',
    );
    expect(GEMINI_INSTRUCTION.trimEnd().endsWith('When done, reply with the link to the sheet.')).toBe(
      true,
    );
  });

  it('isTemplateHeader accepts exact headers in upper-case and trailing empty cells', () => {
    const upper = TEMPLATE_HEADERS.map((h) => `  ${h.toUpperCase()}  `);
    expect(isTemplateHeader(upper)).toBe(true);
    expect(isTemplateHeader([...upper, '', '   '])).toBe(true);
  });

  it('isTemplateHeader rejects missing column or extra non-empty column', () => {
    const missing = TEMPLATE_HEADERS.slice(0, -1).map(String);
    expect(isTemplateHeader(missing)).toBe(false);
    expect(isTemplateHeader([...TEMPLATE_HEADERS, 'extra'])).toBe(false);
  });
});
