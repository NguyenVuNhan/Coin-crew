import type { JSX } from 'react';
import { parseAllocTargetKey, type AssetView, type CategoryView } from '@cc/core';
import { Icon } from '@cc/web-ui/components/icons';
import { AssetIcon } from '@cc/web-shared/components/AssetIcon';
import { categoryIconName } from '@cc/web-shared/lib/categoryIcon';
import { WalletIcon } from '@cc/web-shared/components/WalletIcon';

/** What a plan line's key (`category:<id>`, `asset:<id>`, `wallet:<id>`) is named and drawn from (spec §11c). */
export interface AllocTargetLookup {
  categoriesById: ReadonlyMap<string, CategoryView>;
  assetsById: ReadonlyMap<string, AssetView>;
  walletsById: ReadonlyMap<string, { name: string; icon?: string | null }>;
}

/** The line's name from its key type; an unknown target falls back to the raw id. */
export function allocTargetName(key: string, lookup: AllocTargetLookup): string {
  const target = parseAllocTargetKey(key);
  if (!target) return key;
  switch (target.type) {
    case 'category':
      return lookup.categoriesById.get(target.id)?.name ?? target.id;
    case 'asset':
      return lookup.assetsById.get(target.id)?.name ?? target.id;
    case 'wallet':
      return lookup.walletsById.get(target.id)?.name ?? target.id;
  }
}

/** Category icon / AssetIcon / WalletIcon for a plan line, sized like an `xs` list icon. */
export function AllocTargetIcon({
  targetKey,
  lookup,
}: {
  targetKey: string;
  lookup: AllocTargetLookup;
}): JSX.Element | null {
  const target = parseAllocTargetKey(targetKey);
  if (!target) return null;
  if (target.type === 'asset') {
    const asset = lookup.assetsById.get(target.id);
    return (
      <AssetIcon
        asset={asset ?? { id: target.id, name: target.id }}
        size="xs"
        className="shrink-0"
      />
    );
  }
  if (target.type === 'wallet') {
    return (
      <WalletIcon icon={lookup.walletsById.get(target.id)?.icon ?? undefined} size="xs" />
    );
  }
  const cat = lookup.categoriesById.get(target.id);
  return (
    <span className="size-7 rounded-lg bg-secondary text-secondary-foreground grid place-items-center shrink-0">
      <Icon name={categoryIconName(cat?.icon, cat?.type ?? 'expense')} size={16} />
    </span>
  );
}
