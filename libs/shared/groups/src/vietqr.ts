import { normalizeName } from '@cc/core';

export function toTransferNote(text: string, maxLen = 25): string {
  return normalizeName(text).toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, maxLen).trim();
}
