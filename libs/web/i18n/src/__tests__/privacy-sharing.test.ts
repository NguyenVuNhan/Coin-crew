import { describe, expect, it } from 'vitest';
import { en } from '../en';
import { vi } from '../vi';

describe.each([
  ['vi', vi],
  ['en', en],
])('%s privacy and feedback text', (_lang, texts) => {
  it('names everyone who can receive data', () => {
    for (const name of ['Google', 'Groq', 'Resend', 'Cloudflare']) {
      expect(texts['privacy.sections.processors.body']).toContain(name);
    }
  });

  it('no longer claims only names and bank numbers are stored', () => {
    expect(texts['privacy.summary.lead']).not.toMatch(/chỉ lưu|only stores/);
  });

  it('says feedback contact shares the email', () => {
    expect(texts['feedback.contactMe']).toContain('email');
  });
});
