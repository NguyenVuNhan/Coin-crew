import { type EventMatch } from '@cc/core';

export function eventRowTagState(
  match: EventMatch,
  {
    override,
    isEdit,
    hasExistingTag,
  }: {
    override: boolean | undefined;
    isEdit: boolean;
    hasExistingTag: boolean;
  },
): { on: boolean; shouldRemove: boolean } {
  const startedOn = isEdit ? hasExistingTag : match.mode === 'on';
  const on = override !== undefined ? override : startedOn;
  const shouldRemove = override === false || (startedOn && !on);
  return { on, shouldRemove };
}

export function applyEventTagIds({
  baseTagIds,
  matches,
  isOn,
  shouldRemove,
}: {
  baseTagIds: string[];
  matches: EventMatch[];
  isOn: (match: EventMatch) => boolean;
  shouldRemove: (match: EventMatch) => boolean;
}): string[] {
  if (matches.length === 0) return baseTagIds;
  let next = [...baseTagIds];
  for (const match of matches) {
    const evTagId = match.event.tagId;
    if (!evTagId) continue;
    if (isOn(match)) {
      if (!next.includes(evTagId)) next.push(evTagId);
    } else if (shouldRemove(match)) {
      next = next.filter((tid) => tid !== evTagId);
    }
  }
  return next;
}

export function applyEventTagNames({
  baseTagNames,
  matches,
  resolveTagName,
  isOn,
  shouldRemove,
}: {
  baseTagNames: string[];
  matches: EventMatch[];
  resolveTagName: (match: EventMatch) => string | null;
  isOn: (match: EventMatch) => boolean;
  shouldRemove: (match: EventMatch) => boolean;
}): string[] {
  if (matches.length === 0) return baseTagNames;
  let next = [...baseTagNames];
  for (const match of matches) {
    const tagName = resolveTagName(match);
    if (!tagName) continue;
    const needle = tagName.trim().toLowerCase();
    if (isOn(match)) {
      const already = next.some((n) => n.trim().toLowerCase() === needle);
      if (!already) next.push(tagName);
    } else if (shouldRemove(match)) {
      next = next.filter((n) => n.trim().toLowerCase() !== needle);
    }
  }
  return next;
}
