import { fixedCategory } from '@cc/core';
import type { t as i18nT } from '@cc/web-i18n';

type MessageKey = Parameters<typeof i18nT>[0];

/**
 * Returns the localised label for a stock category when it has not been renamed
 * by the user; otherwise returns `c.name`.
 */
export function categoryLabel(
  c: { name: string; systemKey?: string | null; id: string },
  t: (key: MessageKey) => string,
): string {
  const colonIdx = c.id.lastIndexOf(':');
  const key = c.systemKey || (colonIdx >= 0 ? c.id.slice(colonIdx + 1) : null);
  const fixed = key ? fixedCategory(key) : undefined;
  if (fixed && c.name === fixed.name) {
    return t(`category.${fixed.key}` as MessageKey);
  }
  return c.name;
}
