import { BANKS } from '../banks';
import { foldVi } from '../capture/tokens';

interface BankAlias {
  alias: string;
  code: string;
}

const BANK_ALIASES: BankAlias[] = (() => {
  const seen = new Map<string, string>();
  for (const bank of BANKS) {
    const code = bank.code.trim().toUpperCase();
    const shortAlias = foldVi(bank.shortName).toUpperCase().replace(/\s+/g, ' ').trim();
    if (shortAlias && !seen.has(shortAlias)) {
      seen.set(shortAlias, code);
    }
  }
  return Array.from(seen.entries())
    .map(([alias, code]) => ({ alias, code }))
    .sort((a, b) => b.alias.length - a.alias.length);
})();

/**
 * Normalise a wallet, category, or asset name into a stable lookup key:
 * ASCII-folded, upper-cased, collapsed whitespace, and leading bank alias
 * replaced with its bank code (e.g. "Vietcombank 1111" -> "VCB 1111").
 */
export function nameKey(name: string): string {
  const folded = foldVi(name).toUpperCase().replace(/\s+/g, ' ').trim();
  if (!folded) return '';

  for (const { alias, code } of BANK_ALIASES) {
    if (folded === alias) {
      return code;
    }
    if (folded.startsWith(`${alias} `)) {
      return `${code}${folded.slice(alias.length)}`;
    }
  }

  return folded;
}
