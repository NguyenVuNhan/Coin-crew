// Every bank line beside its record: the balances on top, then the lines, filtered.
import { useEffect, useMemo, useRef, useState, type JSX } from 'react';
import { Link } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { formatMoney, type CurrencyCode } from '@cc/core';
import type { BankCheckView, CheckedLine, SavedGap } from '@cc/core-capture';
import { useInbox } from '@cc/web-data-access/inbox';
import { useCategories, useWalletDetails } from '@cc/web-data-access/personalMoney';
import { usePlatform } from '@cc/web-platform';
import { categoryLabel } from '@cc/web-shared/lib/categoryLabel';
import { formatDayMonth } from '@cc/web-shared/lib/scheduleWords';
import { Amount } from '@cc/web-ui/components/Amount';
import { Button } from '@cc/web-ui/components/Button';
import { GroupedList } from '@cc/web-ui/components/GroupedList';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { Modal } from '@cc/web-ui/components/Modal';
import { Pill } from '@cc/web-ui/components/Pill';
import { Snackbar } from '@cc/web-ui/components/Snackbar';
import { Card, CardContent } from '@cc/web-ui/components/ui/card';
import { Item, ItemContent, ItemDescription, ItemTitle } from '@cc/web-ui/components/ui/item';
import { ToggleGroup, ToggleGroupItem } from '@cc/web-ui/components/ui/toggle-group';
import { cn } from '@cc/web-ui/lib/utils';
import { useIsWide } from '@cc/web-util/media';
import { useT, type MessageKey } from '../../copy';
import { CHECK_GOAL, countCompared, loadCheck } from '../../lib/amountCheck';
import type { AuditNumbers } from '../../lib/auditNumbers';
import { accountsOf, savedReasons, type AuditReason } from '../../lib/bankAudit';
import { formatImportCount } from '../../lib/importFormat';
import { matchesRecord } from '../../lib/lineGroups';
import type { PictureImport } from '../../lib/pictureImport';
import { groupWords, recordTitle } from '../../lib/recordTitle';
import { lineTitle } from '../../lib/transferTitle';
import { useDropLine } from '../../lib/useDropLine';
import { InboxItemSheet } from '../inbox/InboxItemSheet';
import { CheckFooter } from './CheckFooter';
import { DOUBT_WORDS } from './doubtWords';
import { LineSheet } from './LineSheet';
import { PairBody, PairSheet } from './PairSheet';
import { AMOUNT_CHECK_KEY, RowCrop, useCheckMode } from './WrongAmount';

type Filter = 'all' | 'different' | 'group' | 'added' | 'unsure';

const FILTERS: Record<Filter, { label: MessageKey; has(line: CheckedLine): boolean }> = {
  all: { label: 'pictures.filterAll', has: () => true },
  different: { label: 'pictures.filterDiff', has: (l) => l.state === 'different_date' || l.state === 'different_wallet' },
  group: { label: 'pictures.filterGroup', has: (l) => Boolean(l.match?.group) },
  added: { label: 'pictures.filterAdded', has: (l) => l.added && !l.corrected },
  unsure: { label: 'pictures.filterUnsure', has: (l) => l.state === 'unsure' },
};

const REASONS: Record<AuditReason['kind'], MessageKey> = {
  gap: 'pictures.reasonGap',
  missing: 'pictures.reasonMissing',
  wallet: 'pictures.reasonWallet',
  unexplained: 'pictures.reasonUnexplained',
};

const when = (moment: string) => `${formatDayMonth(moment.slice(0, 10))}, ${moment.slice(11, 16)}`;

function Line({ label, children }: { label: string; children: JSX.Element | string }): JSX.Element {
  return (
    <div className="flex justify-between gap-3">
      <span className="text-muted-foreground">{label}</span>
      <span className="font-semibold tabular-nums">{children}</span>
    </div>
  );
}

/** One box for each account, from this device's balances or from the saved difference. */
function Balances({ view, numbers }: { view: BankCheckView; numbers: AuditNumbers }): JSX.Element {
  const t = useT();
  const accounts = accountsOf(view);
  const cards = [...new Set(view.lines.flatMap((l) => (l.kind === 'card' && l.last4 ? [l.last4] : [])))];
  const money = (n: number) => <Amount value={n} currency="VND" />;
  const noBalance = (key: string, name: string) => (
    <p key={key} className="m-0 px-1 text-sm text-muted-foreground" data-testid="audit-no-balance">
      {t('pictures.noBalance', { name })}
    </p>
  );
  return (
    <>
      {accounts.map((last4) => {
        if (numbers.failed?.has(last4)) return null;
        const name = t('pictures.accountNumber', { last4 });
        const live = numbers.summaries.find((s) => s.last4 === last4);
        const saved = view.differences.find((d) => d.last4 === last4);
        if (!live && !saved) return noBalance(last4, name);
        const difference = live ? live.difference : saved!.amount;
        const reasons = live ? live.reasons : savedReasons(view, saved!);
        const untimed = live ? numbers.untimed.get(last4) ?? 0 : 0;
        return (
          <Card key={last4} size="sm" className="ring-0" data-testid={`audit-balance-${last4}`}>
            <CardContent className="flex flex-col gap-1 text-sm">
              <p className="m-0 font-semibold">{`${name} · ${when(live ? live.at : saved!.at)}`}</p>
              {live && (
                <>
                  <Line label={t('pictures.bankShows')}>{formatMoney(live.bank, 'VND')}</Line>
                  <Line label={t('pictures.appShows')}>{formatMoney(live.coinCrew, 'VND')}</Line>
                </>
              )}
              <div className="border-t border-border pt-1 text-base">
                <Line label={t('pictures.difference')}>{money(difference)}</Line>
              </div>
              {difference === 0 && <p className="m-0 text-success">{t('pictures.agrees')}</p>}
              {reasons.length > 0 && <p className="m-0 pt-1 font-semibold">{t('pictures.reasons')}</p>}
              {reasons.map((reason) => (
                <div key={reason.kind} data-testid={`audit-reason-${reason.kind}`}>
                  <Line label={t(REASONS[reason.kind])}>{formatMoney(reason.amount, 'VND')}</Line>
                </div>
              ))}
              {untimed > 0 && difference !== 0 && (
                <p className="m-0 text-muted-foreground">{t('pictures.untimed', { count: untimed })}</p>
              )}
            </CardContent>
          </Card>
        );
      })}
      {cards.map((last4) => noBalance(`card-${last4}`, t('pictures.cardNumber', { last4 })))}
    </>
  );
}

function Gaps({ p, view, onAccepted }: { p: PictureImport; view: BankCheckView; onAccepted(): void }): JSX.Element {
  const t = useT();
  const [asking, setAsking] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const span = (g: SavedGap) =>
    g.from.slice(0, 10) === g.to.slice(0, 10) ? `${when(g.from)}–${g.to.slice(11, 16)}` : `${when(g.from)} – ${when(g.to)}`;

  const accept = async () => {
    setBusy(true);
    setError(null);
    try {
      await p.decide({ action: 'accept_gap', gapId: asking! });
      setAsking(null);
      onAccepted();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {view.gaps.map((gap) => (
        <div key={gap.id} className={cn('flex flex-col items-start gap-2 rounded-xl p-4', gap.accepted ? 'bg-card text-muted-foreground' : 'bg-warning-soft text-warning-foreground')} data-testid="audit-gap">
          <span className="text-sm tabular-nums">
            {t(gap.hint ? 'pictures.gapHint' : 'pictures.gapBody', { when: span(gap), amount: formatMoney(Math.abs(gap.amount), 'VND') })}
          </span>
          {gap.accepted ? (
            <Pill tone="neutral">{t('pictures.gapAccepted')}</Pill>
          ) : (
            <Button variant="secondary" className="h-auto min-h-11 max-w-full whitespace-normal py-2" aria-haspopup="dialog" onClick={() => setAsking(gap.id)}>
              {t('pictures.gapAccept')}
            </Button>
          )}
        </div>
      ))}
      <Modal
        open={asking !== null}
        onClose={() => setAsking(null)}
        title={t('pictures.gapAccept')}
        footer={
          <div className="flex flex-col gap-2">
            {error !== null && <InlineError error={error} />}
            <Button variant="primary" block loading={busy} data-testid="gap-accept-confirm" onClick={() => void accept()}>
              {t('pictures.gapAccept')}
            </Button>
            <Button variant="secondary" block onClick={() => setAsking(null)}>
              {t('common.cancel')}
            </Button>
          </div>
        }
      >
        <p className="m-0 text-sm text-foreground">{t('pictures.gapAcceptAsk')}</p>
      </Modal>
    </>
  );
}

/** Check mode: the count so far, and counting the amounts of this check once. */
function Compared({ p, view }: { p: PictureImport; view: BankCheckView }): JSX.Element | null {
  const t = useT();
  const { storage } = usePlatform();
  const client = useQueryClient();
  const kind = view.import.kind ?? 'pictures';
  const id = view.import.id;
  const state = useQuery({ queryKey: [...AMOUNT_CHECK_KEY, kind, id], queryFn: () => loadCheck(storage, kind, id) });
  const here = view.lines.filter((l) => p.hasCrop(l.refKey)).length;
  if (!state.data) return null;
  return (
    <div className="flex flex-col gap-2 px-1" data-testid="audit-compared">
      <p role="status" className="m-0 text-sm tabular-nums">
        {t('pictures.compared', { count: state.data.check.compared, goal: CHECK_GOAL })}
      </p>
      {here > 0 && !state.data.counted && (
        <Button
          variant="secondary"
          block
          onClick={() => {
            void countCompared(storage, kind, id, here).then(() => client.invalidateQueries({ queryKey: AMOUNT_CHECK_KEY }));
          }}
        >
          {t('pictures.compareThese', { count: here })}
        </Button>
      )}
    </div>
  );
}

function Row({
  p, line, selected, refs, onOpen,
}: {
  p: PictureImport;
  line: CheckedLine;
  selected: boolean;
  refs: Map<string, HTMLElement>;
  onOpen(): void;
}): JSX.Element {
  const t = useT();
  const wallets = useWalletDetails().data?.wallets ?? [];
  const categories = useCategories().data?.categories ?? [];
  const { match } = line;
  const signed = line.direction === 'out' ? -line.amount : line.amount;
  const category = categories.find((c) => c.id === match?.categoryId);
  const record = !match
    ? null
    : match.group
      ? groupWords(match, t)
      : [recordTitle(match, categories, t), category ? categoryLabel(category, t) : null, match.walletName ?? wallets.find((w) => w.id === match.walletId)?.name]
          .filter((part, i, all) => part && all.indexOf(part) === i)
          .join(' · ');
  const state: MessageKey | null =
    line.state === 'missing' ? 'pictures.stateMissing'
      : line.state === 'waiting' ? 'pictures.stateWaiting'
        : line.state === 'different_date' ? 'pictures.stateDate'
          : line.state === 'different_wallet' ? 'pictures.stateWallet'
            : line.state === 'unsure' && !line.doubts.length ? 'pictures.stateUnsure'
              : null;
  return (
    <div>
      <Item asChild className={cn('min-h-11 gap-x-3 gap-y-1 rounded-none border-0 py-3 hover:bg-accent focus-visible:ring-inset', selected && 'bg-accent')}>
        <button
          type="button"
          aria-haspopup={selected ? undefined : 'dialog'}
          aria-current={selected || undefined}
          data-testid={`audit-line-${line.id}`}
          ref={(el) => {
            if (el) refs.set(line.id, el);
            else refs.delete(line.id);
          }}
          onClick={onOpen}
          className="w-full cursor-pointer text-left"
        >
          <ItemContent className="min-w-0 basis-36">
            <ItemTitle className="line-clamp-2 wrap-anywhere font-semibold">{lineTitle(line) || t('pictures.noWords')}</ItemTitle>
            <ItemDescription className="tabular-nums">{when(`${line.date}T${line.time}`)}</ItemDescription>
            {record && <ItemDescription className="tabular-nums">{record}</ItemDescription>}
            <div className="flex flex-wrap gap-1">
              {line.doubts.map((doubt) => (
                <Pill key={doubt} tone="warning">{t(DOUBT_WORDS[doubt])}</Pill>
              ))}
              {state && <Pill tone={state === 'pictures.stateWaiting' ? 'neutral' : 'warning'}>{t(state)}</Pill>}
              {(line.added || line.corrected) && (
                <Pill tone="success">{t(line.corrected ? 'pictures.stateCorrected' : 'pictures.stateAdded')}</Pill>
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

/** What is left once the bank lines are removed: counts and the entries this import made. */
function Removed({ view }: { view: BankCheckView }): JSX.Element {
  const t = useT();
  const { check } = view.import;
  const read = check?.read ?? 0;
  const there = Math.max(0, read - (check?.missing ?? 0) - (check?.waiting ?? 0));
  return (
    <>
      {/* Deleted by the person: the counts are gone too. */}
      {read > 0 && <Card size="sm" className="ring-0">
        <CardContent className="flex flex-col gap-1 tabular-nums">
          <p className="m-0 text-base">{t('pictures.summary', { count: formatImportCount(read), there: formatImportCount(there) })}</p>
          {!!check?.missing && <p className="m-0 text-sm">{t('pictures.missingCount', { count: check.missing })}</p>}
          {!!check?.waiting && <p className="m-0 text-sm">{t('pictures.waiting', { count: check.waiting })}</p>}
        </CardContent>
      </Card>}
      {!!view.entries?.length && (
        <section>
          <h3 className="mb-2 px-1 text-sm font-semibold text-muted-foreground">{t('pictures.fromCheck')}</h3>
          <GroupedList>
            {view.entries.map((entry) => (
              <Item key={entry.transactionId} asChild className="min-h-11 flex-nowrap gap-3 rounded-none border-0 py-3 focus-visible:ring-inset">
                <Link to={`/entries/${encodeURIComponent(entry.transactionId)}`}>
                  <ItemContent className="min-w-0">
                    <ItemTitle className="line-clamp-1 font-semibold">{entry.title ?? '—'}</ItemTitle>
                    <ItemDescription className="tabular-nums">
                      {`${formatDayMonth(entry.date)}${entry.time ? `, ${entry.time.slice(0, 5)}` : ''}`}
                    </ItemDescription>
                  </ItemContent>
                  <Amount value={entry.direction === 'in' ? entry.amount : -entry.amount} currency={entry.currency as CurrencyCode} className="shrink-0 font-semibold tabular-nums" />
                </Link>
              </Item>
            ))}
          </GroupedList>
        </section>
      )}
      <p className="m-0 px-1 text-sm text-muted-foreground">{t('pictures.removed')}</p>
    </>
  );
}

export function AuditStep({
  p, view, numbers, onStay,
}: {
  p: PictureImport;
  view: BankCheckView;
  numbers: AuditNumbers;
  onStay(): void;
}): JSX.Element {
  const t = useT();
  const wide = useIsWide();
  const checkMode = useCheckMode();
  const importId = view.import.id;
  const [filter, setFilter] = useState<Filter>('all');
  const [pairId, setPairId] = useState<string | null>(null);
  const [lineId, setLineId] = useState<string | null>(null);
  const [inboxId, setInboxId] = useState<string | null>(null);
  const [announced, setAnnounced] = useState('');
  const [error, setError] = useState<unknown>(null);
  const dropping = useDropLine(p.decide, setError);
  const inbox = useInbox({ enabled: view.lines.some((l) => l.state === 'waiting') });
  const inboxItems = useMemo(
    () => new Map((inbox.data?.days ?? []).flatMap((d) => d.items).map((i) => [i.id, i])),
    [inbox.data],
  );

  const lines = view.lines.filter((l) => l.id !== dropping.droppedId);
  const count = (key: Filter) => lines.filter(FILTERS[key].has).length;
  const shownFilter = filter === 'unsure' && !count('unsure') ? 'all' : filter;
  const shown = lines.filter(FILTERS[shownFilter].has);
  const filters = (Object.keys(FILTERS) as Filter[]).filter((key) => key !== 'unsure' || count('unsure') > 0);
  const pair = lines.find((l) => l.id === pairId) ?? null;

  const rows = useRef(new Map<string, HTMLElement>());
  const heading = useRef<HTMLHeadingElement>(null);
  const lastOpen = useRef<string | null>(null);
  if (pairId ?? lineId) lastOpen.current = pairId ?? lineId;
  /** Focus goes back to the line's row, or to the heading once the row is gone. */
  const finalFocus = useMemo(
    () => ({
      get current() {
        return rows.current.get(lastOpen.current ?? '') ?? heading.current;
      },
    }),
    [],
  );

  // Beside the lines no sheet closes to hand focus back, so the answered line takes it here.
  const [answers, setAnswers] = useState(0);
  useEffect(() => {
    if (answers && wide) finalFocus.current?.focus();
  }, [answers]);

  const open = (line: CheckedLine) => {
    setAnnounced('');
    if (line.unlinkedPayments?.length) {
      setLineId(line.id);
    } else if (line.state === 'waiting') {
      const item = line.match?.kind === 'item' ? inboxItems.get(line.match.id) : undefined;
      // This import's own item is finished here; any other one in the inbox's own sheet.
      if (item && item.capture?.meta.importId !== importId) setInboxId(item.id);
      else setLineId(line.id);
    } else if (line.state === 'matched' || matchesRecord(line)) setPairId(line.id);
    else setLineId(line.id);
  };

  const pairProps = {
    p,
    importId,
    onStay,
    onAnswered: () => {
      setAnnounced(t('pictures.saved'));
      setPairId(null);
      setAnswers((n) => n + 1);
    },
    onDrop: (line: CheckedLine, doubt: 'overlap' | 'partial') => {
      dropping.drop(line.id, doubt);
      setPairId(null);
      setAnswers((n) => n + 1);
    },
  };

  return (
    <div className="flex flex-col gap-4" data-testid="pictures-audit">
      <h3 ref={heading} tabIndex={-1} className="m-0 px-1 text-xl font-semibold focus:outline-none">{t('pictures.auditTitle')}</h3>
      <p role="status" aria-live="polite" className="sr-only">{announced}</p>

      {view.removed ? (
        <Removed view={view} />
      ) : (
        <>
          <Balances view={view} numbers={numbers} />
          <Gaps p={p} view={view} onAccepted={() => setAnnounced(t('pictures.gapAccepted'))} />
          {checkMode && <Compared p={p} view={view} />}

          <ToggleGroup
            type="single"
            value={shownFilter}
            onValueChange={(next) => next && setFilter(next as Filter)}
            aria-label={t('pictures.filters')}
            className="w-full flex-wrap"
          >
            {filters.map((key) => (
              <ToggleGroupItem
                key={key}
                value={key}
                variant="outline"
                className="min-h-11 rounded-full bg-card px-4 font-semibold tabular-nums data-[state=on]:border-primary data-[state=on]:bg-secondary"
              >
                {t(FILTERS[key].label, { count: count(key) })}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <p role="status" className="sr-only">{t('pictures.shown', { count: shown.length })}</p>
          {error !== null && <InlineError error={error} />}

          <div className={cn(wide && 'grid grid-cols-2 items-start gap-4')}>
            {shown.length ? (
              <GroupedList>
                {shown.map((line) => (
                  <Row key={line.id} p={p} line={line} refs={rows.current} selected={wide && line.id === pairId} onOpen={() => open(line)} />
                ))}
              </GroupedList>
            ) : (
              <p className="m-0 px-1 text-sm text-muted-foreground">{t('pictures.filterEmpty')}</p>
            )}
            {wide && (
              <Card size="sm" className="sticky top-[4.5rem] ring-0" data-testid="audit-pair-panel">
                <CardContent>
                  {pair ? (
                    <PairBody key={pair.id} {...pairProps} line={pair} />
                  ) : (
                    <p className="m-0 text-sm text-muted-foreground">{t('pictures.pickPair')}</p>
                  )}
                </CardContent>
              </Card>
            )}
          </div>
        </>
      )}

      <CheckFooter view={view} onStay={onStay} />

      {!wide && <PairSheet {...pairProps} line={pair} onClose={() => setPairId(null)} finalFocusRef={finalFocus} />}
      <LineSheet
        p={p}
        importId={importId}
        line={lines.find((l) => l.id === lineId) ?? null}
        onClose={() => setLineId(null)}
        onDone={() => {
          setAnnounced(t('pictures.saved'));
          setLineId(null);
        }}
        onDrop={(line, doubt) => {
          dropping.drop(line.id, doubt);
          setLineId(null);
        }}
        onStay={onStay}
        finalFocusRef={finalFocus}
      />
      <InboxItemSheet item={inboxId ? inboxItems.get(inboxId) ?? null : null} onClose={() => setInboxId(null)} onConfirmed={() => setInboxId(null)} />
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
