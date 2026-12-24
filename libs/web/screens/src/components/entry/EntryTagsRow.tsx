import type { Dispatch, JSX, SetStateAction } from 'react';
import { TagInput } from '@cc/web-shared/components/TagInput';
import { Icon } from '@cc/web-ui/components/icons';
import { cn } from '@cc/web-ui/lib/utils';
import { useT } from '../../copy';

export interface EntryTagsRowProps {
  tagsExpanded: boolean;
  setTagsExpanded: Dispatch<SetStateAction<boolean>>;
  tags: string[];
  setTags: Dispatch<SetStateAction<string[]>>;
}

/** The tags of this entry, folded until opened. */
export function EntryTagsRow({ tagsExpanded, setTagsExpanded, tags, setTags }: EntryTagsRowProps): JSX.Element {
  const t = useT();
  return (
    <div>
      <button
        type="button"
        data-testid="entry-row-field-tags"
        aria-expanded={tagsExpanded}
        onClick={() => setTagsExpanded((curr) => !curr)}
        className="flex w-full min-h-11 items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none cursor-pointer bg-transparent border-0"
      >
        <span className="flex items-center gap-2 text-sm font-medium text-muted-foreground shrink-0">
          <Icon name="tag" size={18} className="text-muted-foreground shrink-0" />
          <span>{t('personalEntry.tags')}</span>
        </span>
        <span className="flex min-w-0 items-center gap-1 text-base font-medium">
          <span
            className={cn(
              'truncate',
              tags.length > 0 ? 'text-foreground' : 'text-muted-foreground',
            )}
          >
            {tags.length > 0
              ? tags.map((n) => `#${n}`).join(' ')
              : t('personalEntry.tagsEmpty')}
          </span>
          <Icon
            name="chevronDown"
            size={18}
            className={cn(
              'shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none',
              tagsExpanded && 'rotate-180',
            )}
          />
        </span>
      </button>

      {tagsExpanded && (
        <div className="border-t border-border px-4 py-3">
          <TagInput value={tags} onChange={setTags} />
        </div>
      )}
    </div>
  );
}
