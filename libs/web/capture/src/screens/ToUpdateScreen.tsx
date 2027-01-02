// Entries saved as Other from a bank check, waiting for a better category.
import { useEffect, useRef, type JSX } from 'react';
import { Link, Navigate } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { useMe } from '@cc/web-data-access/hooks';
import type { CurrencyCode } from '@cc/core';
import type { ToUpdateItem } from '@cc/core-capture';
import { useCategories, useWalletDetails } from '@cc/web-data-access/personalMoney';
import { Screen } from '@cc/web-shared/components/Screen';
import { categoryLabel } from '@cc/web-shared/lib/categoryLabel';
import { formatDayMonth } from '@cc/web-shared/lib/scheduleWords';
import { Amount } from '@cc/web-ui/components/Amount';
import { Button } from '@cc/web-ui/components/Button';
import { EmptyState } from '@cc/web-ui/components/EmptyState';
import { GroupedList } from '@cc/web-ui/components/GroupedList';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { SkeletonList } from '@cc/web-ui/components/Skeleton';
import { Item, ItemContent, ItemDescription, ItemTitle } from '@cc/web-ui/components/ui/item';
import { useT } from '../copy';
import { clearPictureCaches, useLeaveAsOther, useToUpdate } from '../data/bankImports';
import { isDeadlinePassed, useDeadlineNow } from '../lib/bankDeadline';
import { lineTitle } from '../lib/transferTitle';

export function ToUpdateScreen(): JSX.Element {
  const t = useT();
  const client = useQueryClient();
  const me = useMe();
  const accessOff = Boolean(me.data && !me.data.pictureImport);
  const query = useToUpdate(Boolean(me.data?.pictureImport));
  const leave = useLeaveAsOther();
  const categoryList = useCategories();
  const categories = categoryList.data?.categories ?? [];
  const wallets = useWalletDetails().data?.wallets ?? [];
  const list = useRef<HTMLDivElement>(null);
  const now = useDeadlineNow((query.data?.items ?? []).map((item) => item.keptUntil));

  useEffect(() => {
    if (accessOff) clearPictureCaches(client);
  }, [accessOff, client]);

  if (accessOff) return <Navigate to="/import" replace />;
  if (!me.data) return <SkeletonList rows={3} />;

  const other = (item: ToUpdateItem) => {
    const key = item.type === 'income' ? 'other-income' : 'general';
    const category = categories.find((c) => c.systemKey === key);
    return category ? categoryLabel(category, t) : '';
  };

  const title = (item: ToUpdateItem) => {
    const liveWords = item.bankWords && !isDeadlinePassed(item.keptUntil, now) ? item.bankWords : null;
    return liveWords
      ? lineTitle({
          words: liveWords,
          direction: item.type === 'income' ? 'in' : 'out',
          last4: item.last4 ?? null,
          doubts: [],
        })
      : other(item);
  };

  return (
    <Screen title={t('pictures.toUpdateTitle')} back="/import">
      <div ref={list} tabIndex={-1} className="flex flex-col gap-3 focus:outline-none">
        {leave.isError && <InlineError error={leave.error} />}
        {/* The categories name an entry whose bank words are gone. */}
        {query.isPending || categoryList.isPending ? (
          <SkeletonList rows={3} />
        ) : query.isError ? (
          <InlineError error={query.error} onRetry={() => void query.refetch()} />
        ) : !query.data.items.length ? (
          <EmptyState title={t('pictures.toUpdateEmpty')} />
        ) : (
          <GroupedList>
            {query.data.items.map((item) => {
              const id = item.transactionId;
              const when = `${formatDayMonth(item.date)}${item.time ? `, ${item.time.slice(0, 5)}` : ''}`;
              const wallet = wallets.find((w) => w.id === item.walletId)?.name;
              return (
                <div key={id} data-testid={`to-update-${id}`}>
                  <Item asChild className="min-h-11 flex-nowrap gap-3 rounded-none border-0 pt-3 pb-1 hover:bg-accent focus-visible:ring-inset">
                    <Link to={`/entries/${encodeURIComponent(id)}/edit`}>
                      <ItemContent className="min-w-0">
                        <ItemTitle id={`to-update-title-${id}`} className="line-clamp-2 wrap-anywhere font-semibold">
                          {title(item)}
                        </ItemTitle>
                        <ItemDescription className="tabular-nums">{[when, wallet].filter(Boolean).join(' · ')}</ItemDescription>
                      </ItemContent>
                      <Amount
                        value={item.type === 'income' ? item.amount : -item.amount}
                        currency={item.currency as CurrencyCode}
                        tone={item.type === 'income' ? 'success' : 'neutral'}
                        className="shrink-0 font-semibold tabular-nums"
                      />
                    </Link>
                  </Item>
                  <div className="px-1 pb-1">
                    <Button
                      variant="ghost"
                      className="min-h-11"
                      aria-describedby={`to-update-title-${id}`}
                      loading={leave.isPending && leave.variables === id}
                      onClick={() => leave.mutate(id, { onSuccess: () => list.current?.focus() })}
                    >
                      {t('pictures.leaveAsOther')}
                    </Button>
                  </div>
                </div>
              );
            })}
          </GroupedList>
        )}
      </div>
    </Screen>
  );
}

export default ToUpdateScreen;
