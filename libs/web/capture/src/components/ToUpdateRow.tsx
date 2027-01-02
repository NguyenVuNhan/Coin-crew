import type { JSX } from 'react';
import { Link } from 'react-router';
import { useMe } from '@cc/web-data-access/hooks';
import { Icon } from '@cc/web-ui/components/icons';
import { Item, ItemContent, ItemMedia, ItemTitle } from '@cc/web-ui/components/ui/item';
import { cn } from '@cc/web-ui/lib/utils';
import { useT } from '../copy';
import { useToUpdate } from '../data/bankImports';

/** The quiet way to the "Other, to update" list: shown only while it has something. */
export function ToUpdateRow({ inHub = false }: {
  /** The import page's rows have bigger icons and no line between them; the spending page's the opposite. */
  inHub?: boolean;
}): JSX.Element | null {
  const t = useT();
  const me = useMe();
  const query = useToUpdate(Boolean(me.data?.pictureImport));
  const count = query.data?.items.length ?? 0;
  if (!me.data?.pictureImport || query.isError || !count) return null;

  return (
    <Item
      asChild
      className={cn('min-h-14 flex-nowrap gap-3 rounded-none border-0 py-3 hover:bg-accent focus-visible:ring-inset', !inHub && 'border-border not-last:border-b')}
    >
      <Link to="/import/to-update" data-testid="to-update-row">
        <ItemMedia className={cn('self-center bg-secondary text-secondary-foreground', inHub ? 'size-10 rounded-xl' : 'size-9 rounded-full')}>
          <Icon name="edit" size={18} />
        </ItemMedia>
        <ItemContent className="min-w-0">
          <ItemTitle className="font-semibold tabular-nums">{t('pictures.toUpdate', { count })}</ItemTitle>
        </ItemContent>
        <Icon name="chevronRight" size={16} className="shrink-0 text-muted-foreground" />
      </Link>
    </Item>
  );
}
