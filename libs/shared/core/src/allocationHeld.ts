
/** What a plan line points at (spec §11c, B1): a category, an asset, or a whole wallet. */
export type AllocTargetType = 'category' | 'asset' | 'wallet';

export const ALLOC_TARGET_TYPES: readonly AllocTargetType[] = ['category', 'asset', 'wallet'];

export interface AllocTarget {
  type: AllocTargetType;
  id: string;
}

export function parseAllocTargetKey(key: string): AllocTarget | null {
  const i = key.indexOf(':');
  if (i <= 0) return null;
  const type = key.slice(0, i) as AllocTargetType;
  const id = key.slice(i + 1);
  if (!ALLOC_TARGET_TYPES.includes(type) || id.length === 0) return null;
  return { type, id };
}
