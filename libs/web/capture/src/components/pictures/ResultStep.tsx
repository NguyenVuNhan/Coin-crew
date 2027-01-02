import { useMemo, useRef, useState, type JSX, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import { formatMoney, type CurrencyCode } from '@cc/core';
import type { BankCheckView, CheckedLine, SavedGap } from '@cc/core-capture';
import { useInbox } from '@cc/web-data-access/inbox';
import { useCategories, useWalletDetails } from '@cc/web-data-access/personalMoney';
import { usePlatform } from '@cc/web-platform';
import { WalletPickerSheet } from '@cc/web-shared/components/WalletPickerSheet';
import { formatDayMonth } from '@cc/web-shared/lib/scheduleWords';
import { Amount } from '@cc/web-ui/components/Amount';
import { Button } from '@cc/web-ui/components/Button';
import { GroupedList } from '@cc/web-ui/components/GroupedList';
import { Icon } from '@cc/web-ui/components/icons';
import { InlineError, ownError } from '@cc/web-ui/components/InlineError';
import { Pill } from '@cc/web-ui/components/Pill';
import { Snackbar } from '@cc/web-ui/components/Snackbar';
import { Card, CardContent } from '@cc/web-ui/components/ui/card';
import { Item, ItemContent, ItemDescription, ItemTitle } from '@cc/web-ui/components/ui/item';
import { cn } from '@cc/web-ui/lib/utils';
import { useT, type MessageKey } from '../../copy';
import { formatImportCount } from '../../lib/importFormat';
import { allAgree, groupLines, looksFine, matchesRecord, movesOnLeave } from '../../lib/lineGroups';
import { lineTitle } from '../../lib/transferTitle';
import { useDropLine } from '../../lib/useDropLine';
import { CheckFooter } from './CheckFooter';
import type { PictureImport } from '../../lib/pictureImport';
import { DOUBT_WORDS } from './doubtWords';
import { isConflict, useSaveLines } from '../../lib/saveLines';
import { InboxItemSheet } from '../inbox/InboxItemSheet';
import { UnreadMessages } from './UnreadMessages';
import { ChooseStep } from './ChooseStep';
import { LineSheet } from './LineSheet';
import { RowCrop } from './WrongAmount';

/** A long label wraps inside its box when the text is large. */
const WRAP = 'h-auto min-h-11 max-w-full whitespace-normal py-2';

const when = (date: string, time: string) => `${formatDayMonth(date)}, ${time.slice(0, 5)}`;

function Row({ p, line, onOpen, refs }: { p: PictureImport; line: CheckedLine; onOpen(): void; refs: Map<string, HTMLElement> }): JSX.Element {
  const t = useT();
  // Without a sign while it is open whether the money came in or went out.
  const signed = line.direction === 'out' ? -line.amount : line.amount;
  return (
    <div>
    <Item asChild className="min-h-11 gap-x-3 gap-y-1 rounded-none border-0 py-3 hover:bg-accent focus-visible:ring-inset">
      <button
        type="button"
        aria-haspopup="dialog"
        data-testid={`bank-line-${line.id}`}
        ref={(el) => {
          if (el) refs.set(line.id, el);
          else refs.delete(line.id);
        }}
        onClick={onOpen}
        className="w-full cursor-pointer text-left"
      >
        <ItemContent className="min-w-0 basis-36">
          <ItemTitle className="line-clamp-2 wrap-anywhere font-semibold">{lineTitle(line) || t('pictures.noWords')}</ItemTitle>
          <ItemDescription className="tabular-nums">{when(line.date, line.time)}</ItemDescription>
          <div className="flex flex-wrap gap-1">
            {line.doubts.map((doubt) => (
              <Pill key={doubt} tone="warning">{t(DOUBT_WORDS[doubt])}</Pill>
            ))}
            {!line.doubts.length && line.state === 'missing' && (
              <Pill tone={line.walletId && line.usual && line.currency === 'VND' ? 'success' : 'neutral'}>
                {t(
                  line.currency !== 'VND' ? 'pictures.sendInbox'
                    : !line.walletId ? 'pictures.whichWallet'
                      : line.usual ? 'pictures.fine' : 'pictures.chooseCategory',
                )}
              </Pill>
            )}
          </div>
        </ItemContent>
        <Amount value={signed} currency={line.currency as CurrencyCode} tone={line.direction === 'in' ? 'success' : 'neutral'} className="ml-auto shrink-0 font-semibold tabular-nums" />
      </button>
    </Item>
    <RowCrop p={p} line={line} />
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }): JSX.Element {
  return (
    <section>
      <h3 className="mb-2 px-1 text-sm font-semibold text-muted-foreground">{title}</h3>
      <GroupedList>{children}</GroupedList>
    </section>
  );
}

function Gap({ gap, p, canAdd }: { gap: SavedGap; p: PictureImport; canAdd: boolean }): JSX.Element {
  const t = useT();
  const [fromDay, fromTime] = gap.from.split('T') as [string, string];
  const [toDay, toTime] = gap.to.split('T') as [string, string];
  const span = fromDay === toDay
    ? `${when(fromDay, fromTime)}–${toTime.slice(0, 5)}`
    : `${when(fromDay, fromTime)} – ${when(toDay, toTime)}`;
  return (
    <div className="flex flex-col items-start gap-2 rounded-xl bg-warning-soft p-4 text-warning-foreground" data-testid="pictures-gap">
      <span className="text-sm font-semibold">{t('pictures.gapTitle')}</span>
      <span className="text-sm tabular-nums">
        {t(gap.hint ? 'pictures.gapHint' : 'pictures.gapBody', { when: span, amount: formatMoney(Math.abs(gap.amount), 'VND') })}
      </span>
      {canAdd && (
        <Button variant="secondary" className={WRAP} onClick={() => void p.choose()}>{t('pictures.gapAdd')}</Button>
      )}
    </div>
  );
}

export function ResultStep({ p, view, onStay }: { p: PictureImport; view: BankCheckView; onStay(): void }): JSX.Element {
  const t = useT();
  const [, setParams] = useSearchParams();
  const mini = usePlatform().kind === 'zmp';
  const importId = view.import.id;
  const [openId, setOpenId] = useState<string | null>(null);
  const [inboxId, setInboxId] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [walletFor, setWalletFor] = useState<string | null>(null);
  const [problem, setProblem] = useState<MessageKey | null>(null);
  const saving = useSaveLines(importId);
  const dropping = useDropLine(p.decide, setError);
  const drop = dropping.droppedId;
  const categories = useCategories().data?.categories;
  const wallets = useWalletDetails().data?.wallets ?? [];
  const inbox = useInbox({ enabled: !view.removed && view.lines.some((l) => l.state === 'waiting') });

  const lines = useMemo(() => view.lines.filter((l) => l.id !== drop), [view.lines, drop]);
  const groups = groupLines(lines);
  const { check } = view.import;
  const read = check?.read ?? lines.length;
  const missing = view.removed ? check?.missing ?? 0 : groups.missing;
  const waiting = view.removed ? check?.waiting ?? 0 : groups.waiting.length;
  const hasWallet = view.removed || lines.length === 0 || lines.some((l) => l.walletId !== null);
  const there = view.removed
    ? Math.max(0, read - missing - waiting)
    : lines.filter((l) => l.state === 'matched').length;
  const added = lines.filter((l) => l.added).length;
  const agree = allAgree(view, groups);
  /** Deleted by the person: no line and no count is left. */
  const gone = view.removed && read === 0;
  // Missing ones apart from those that may be in CoinCrew already, so the heading's number is the first list's length.
  const missingLines = groups.open.filter((l) => !l.unlinkedPayments?.length && (l.state === 'missing' || !matchesRecord(l)));
  const unclearLines = groups.open.filter((l) => !missingLines.includes(l));
  const openLines = [...missingLines, ...unclearLines];
  /** Accounts and cards without a wallet: each is asked once, here or in a line's sheet. */
  const unassigned = view.removed
    ? []
    : [...new Map(lines.flatMap((l) => (l.last4 && !l.walletId && l.currency === 'VND' && !l.doubts.includes('account') ? [[l.last4, l.kind] as const] : [])))];
  const categoryIds = new Set(categories?.filter((c) => !c.hidden).map((c) => c.id));
  const fine = groups.open.filter((l) => looksFine(l, categoryIds));
  const gaps = view.gaps.filter((g) => !g.accepted);
  const dates = lines.map((l) => `${l.date}T${l.time}`).sort();

  const inboxItems = useMemo(
    () => new Map((inbox.data?.days ?? []).flatMap((d) => d.items).map((i) => [i.id, i])),
    [inbox.data],
  );

  const rows = useRef(new Map<string, HTMLElement>());
  const heading = useRef<HTMLParagraphElement>(null);
  const lastOpen = useRef<string | null>(null);
  if (openId) lastOpen.current = openId;
  /** Focus goes back to the line's row, or to the heading once the row is gone. */
  const finalFocus = useMemo(
    () => ({
      get current() {
        return rows.current.get(lastOpen.current ?? '') ?? heading.current;
      },
    }),
    [],
  );

  const next = (from: CheckedLine) => {
    const at = openLines.findIndex((l) => l.id === from.id);
    const rest = [...openLines.slice(at + 1), ...openLines.slice(0, Math.max(at, 0))];
    return rest.find((l) => l.id !== from.id)?.id ?? null;
  };

  const saveFine = async () => {
    setBusy(true);
    setProblem(null);
    try {
      await saving.saveFine(fine);
      setSaved(true);
    } catch (e) {
      // 409: a record arrived meanwhile. The check was loaded again; nothing is saved anyway.
      setProblem(isConflict(e) ? 'pictures.changed' : 'pictures.savedSome');
    } finally {
      setBusy(false);
    }
  };

  const title = gone
    ? t('pictures.removed')
    : view.removed && !missing
    ? t('import.groupCount', { count: formatImportCount(read) })
    : missing > 0
      ? t('pictures.missingCount', { count: formatImportCount(missing) })
      : waiting > 0
        ? t('pictures.waiting', { count: waiting })
        : !hasWallet
          ? t('pictures.chooseWallet')
          : agree
            ? t('pictures.allAgree')
            : added > 0
              ? t('pictures.allSorted', { count: added })
              : t('pictures.nothingMissing');

  const waitingItem = inboxId ? inboxItems.get(inboxId) ?? null : null;

  return (
    <div className="flex flex-col gap-4" data-testid="pictures-result">
      <Card size="sm" className="ring-0">
        <CardContent className="flex flex-col gap-1 tabular-nums">
          <p ref={heading} tabIndex={-1} role="status" aria-live="polite" className={cn('m-0 font-bold focus:outline-none', gone ? 'text-xl' : 'text-3xl')} data-testid="pictures-heading">
            {title}
          </p>
          {!gone && <p className="m-0 text-base">
            {hasWallet
              ? t('pictures.summary', { count: formatImportCount(read), there: formatImportCount(there) })
              : t('pictures.readOnly', { count: formatImportCount(read) })}
          </p>}
          {!hasWallet && <p className="m-0 text-sm text-muted-foreground">{t('pictures.walletNeeded')}</p>}
          {dates.length > 0 && (
            <p className="m-0 text-sm text-muted-foreground">
              {[...new Set([dates[0]!, dates.at(-1)!].map((d) => when(...(d.split('T') as [string, string]))))].join(' – ')}
            </p>
          )}
          {hasWallet && groups.differ > 0 && (
            <p className="m-0 text-sm font-semibold text-warning-foreground">{t('pictures.differs', { count: groups.differ })}</p>
          )}
          {hasWallet && groups.uncompared > 0 && (
            <p className="m-0 text-sm text-muted-foreground">{t('pictures.needWallet', { count: formatImportCount(groups.uncompared) })}</p>
          )}
          {missing > 0 && waiting > 0 && <p className="m-0 text-sm text-muted-foreground">{t('pictures.waiting', { count: waiting })}</p>}
          {view.unknownPictures > 0 && p.unknown.length === 0 && (
            <p className="m-0 text-sm text-muted-foreground">{t('pictures.unknownCount', { count: view.unknownPictures })}</p>
          )}
          {p.tooMany !== null && <p className="m-0 text-sm text-muted-foreground">{t('pictures.tooMany', { count: p.tooMany })}</p>}
          {unassigned.map(([last4, kind]) => (
            <Button key={last4} variant="secondary" block className="mt-2" aria-haspopup="dialog" data-testid={`result-wallet-${last4}`} onClick={() => setWalletFor(last4)}>
              {t('pictures.walletFor', { account: t(kind === 'card' ? 'pictures.cardNumber' : 'pictures.accountNumber', { last4 }) })}
            </Button>
          ))}
        </CardContent>
      </Card>

      {view.unreadCards > 0 && (
        <UnreadMessages count={view.unreadCards} messages={p.unreadDetails} onStay={onStay} />
      )}

      {gaps.map((gap) => (
        <Gap key={gap.id} gap={gap} p={p} canAdd={!view.removed && !mini && p.support?.ok === true} />
      ))}

      {!view.removed && missingLines.length > 0 && (
        <div className="flex flex-col gap-2">
          <Section title={t('pictures.missingList')}>
            {missingLines.map((line) => (
              <Row key={line.id} p={p} line={line} refs={rows.current} onOpen={() => setOpenId(line.id)} />
            ))}
          </Section>
          {fine.length > 0 && (
            <Button variant="primary" block loading={busy} data-testid="pictures-save-fine" onClick={() => void saveFine()}>
              {t('pictures.fineAll', { count: fine.length })}
            </Button>
          )}
          {lines.some(movesOnLeave) && <p className="m-0 px-1 text-sm text-muted-foreground">{t('pictures.leaveNote')}</p>}
        </div>
      )}
      {!view.removed && unclearLines.length > 0 && (
        <Section title={t('pictures.unclearList')}>
          {unclearLines.map((line) => (
            <Row key={line.id} p={p} line={line} refs={rows.current} onOpen={() => setOpenId(line.id)} />
          ))}
        </Section>
      )}
      <p role="status" aria-live="polite" className="sr-only">{saved ? t('pictures.saved') : ''}</p>
      {problem && <InlineError error={ownError(t(problem))} />}
      {error !== null && <InlineError error={error} />}

      {!view.removed && groups.waiting.length > 0 && (
        <Section title={t('pictures.waitingList')}>
          {groups.waiting.map((line) => (
            <Row
              p={p}
              key={line.id}
              line={line}
              refs={rows.current}
              onOpen={() => {
                const itemId = line.match?.kind === 'item' ? line.match.id : null;
                const item = itemId ? inboxItems.get(itemId) : undefined;
                // This import's own item is finished here; any other one in the inbox's own sheet.
                if (item && item.capture?.meta.importId !== importId) setInboxId(item.id);
                else setOpenId(line.id);
              }}
            />
          ))}
        </Section>
      )}

      {(lines.length > 0 || (view.removed && (!gone || !!view.entries?.length))) && (
        <GroupedList>
          <Item asChild className="min-h-11 flex-nowrap rounded-none border-0 py-3 hover:bg-accent focus-visible:ring-inset">
            <button type="button" className="w-full cursor-pointer text-left" data-testid="pictures-check-all" onClick={() => setParams({ view: 'audit' })}>
              <ItemContent>
                <ItemTitle className="font-semibold">{gone ? t('pictures.fromCheck') : t('pictures.checkAll', { count: formatImportCount(read) })}</ItemTitle>
                {!view.removed && (
                  <ItemDescription className="line-clamp-none">
                    {t('pictures.checkAllBody')}
                  </ItemDescription>
                )}
              </ItemContent>
              <Icon name="chevronRight" size={20} />
            </button>
          </Item>
        </GroupedList>
      )}

      {gone ? null : view.removed ? (
        <p className="m-0 px-1 text-sm text-muted-foreground">{t('pictures.removed')}</p>
      ) : mini ? (
        <p className="m-0 px-1 text-sm text-muted-foreground">{t('pictures.mini')}</p>
      ) : (
        <ChooseStep p={p} adding onStay={onStay} />
      )}

      <CheckFooter view={view} onStay={onStay} />

      <LineSheet
        p={p}
        importId={importId}
        line={lines.find((l) => l.id === openId) ?? null}
        onClose={() => setOpenId(null)}
        onDone={(line) => {
          setSaved(true);
          setOpenId(next(line));
        }}
        onDrop={(line, doubt) => {
          dropping.drop(line.id, doubt);
          setOpenId(next(line));
        }}
        onStay={onStay}
        finalFocusRef={finalFocus}
      />
      <WalletPickerSheet
        open={walletFor !== null}
        onClose={() => setWalletFor(null)}
        wallets={wallets.filter((w) => !w.archived && w.currency === 'VND')}
        selectedId={null}
        onPick={(walletId) => {
          const last4 = walletFor!;
          setWalletFor(null);
          setError(null);
          p.decide({ action: 'wallet', last4, walletId }).catch(setError);
        }}
      />
      <InboxItemSheet item={waitingItem} onClose={() => setInboxId(null)} onConfirmed={() => setInboxId(null)} />
      {dropping.undoable && (
        <Snackbar
          message={t(dropping.undoable === 'partial' ? 'pictures.partialDropped' : 'pictures.copyDropped')}
          actionLabel={t('common.undo')}
          onAction={dropping.undo}
          onDismiss={dropping.send}
          onHold={dropping.setHeld}
        />
      )}
    </div>
  );
}
