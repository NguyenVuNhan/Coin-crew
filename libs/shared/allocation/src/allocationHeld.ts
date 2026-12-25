import type { AllocTarget } from '@cc/core';

/** The line's key wherever a "kind" id travels (suggestion lines, earmarks, rows): `type:id`. */
export function allocTargetKey(t: AllocTarget): string {
  return `${t.type}:${t.id}`;
}
