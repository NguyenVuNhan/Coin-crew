import type { JSX } from 'react';
import { useNavigate } from 'react-router';
import { addCarryState } from '@cc/web-shared/lib/addCarry';
import { formatDayMonth } from '@cc/web-shared/lib/scheduleWords';
import { Button } from '@cc/web-ui/components/Button';
import { GroupedList } from '@cc/web-ui/components/GroupedList';
import { Item, ItemContent, ItemDescription, ItemTitle } from '@cc/web-ui/components/ui/item';
import { useT } from '../../copy';
import type { UnreadMessage } from '../../lib/pictureImport';

interface Props {
  count: number;
  messages?: UnreadMessage[];
  onStay?(): void;
}

/** The server only knows the count. Positions and partial readings belong to this visit. */
export function UnreadMessages({ count, messages = [], onStay }: Props): JSX.Element {
  const t = useT();
  const navigate = useNavigate();
  function enter(message?: UnreadMessage) {
    onStay?.();
    const type = message?.direction === 'in' ? 'income' : 'expense';
    navigate(`/entries/new?type=${type}`, {
      state: {
        ...addCarryState({
          amountText: message?.amount?.toString() ?? '',
          currency: null,
          note: '',
          date: message?.date ?? null,
        }),
        fromPicture: true,
        pictureTime: message?.time,
      },
    });
  }

  return (
    <section>
      <h3 className="mb-2 px-1 text-sm font-semibold text-muted-foreground">{t('pictures.unreadCards', { count })}</h3>
      <GroupedList>
        {messages.map((message) => {
          const { picture, position, date, time } = message;
          const place = t('pictures.unreadPosition', { picture, position });
          const when = date ? (time ? `${formatDayMonth(date)}, ${time}` : formatDayMonth(date)) : null;
          return (
            <Item key={`${picture}-${position}`} className="gap-2 border-0 py-3">
              <ItemContent>
                <ItemTitle className="tabular-nums">{when ?? place}</ItemTitle>
                {when && <ItemDescription>{place}</ItemDescription>}
              </ItemContent>
              <Button variant="secondary" onClick={() => enter(message)}>{t('pictures.manual')}</Button>
            </Item>
          );
        })}
        {count > messages.length && (
          <Item className="gap-2 border-0 py-3">
            <ItemContent><ItemDescription className="line-clamp-none">{t('pictures.chooseAgain')}</ItemDescription></ItemContent>
            <Button variant="secondary" onClick={() => enter()}>{t('pictures.manual')}</Button>
          </Item>
        )}
      </GroupedList>
    </section>
  );
}
