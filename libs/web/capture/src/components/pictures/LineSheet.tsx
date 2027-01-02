import { useEffect, useRef, useState, type JSX, type RefObject } from 'react';
import { useNavigate } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { formatMoney, type CategoryView, type CurrencyCode, type EntryInput } from '@cc/core';
import type { CheckedLine } from '@cc/core-capture';
import { PEOPLE_SUMMARY_QUERY_KEY, usePeopleSummaryQuery } from '@cc/web-data-access/people';
import { useCategories, useUpdateGroupLink, useWalletDetails } from '@cc/web-data-access/personalMoney';
import { CategoryPicker } from '@cc/web-shared/components/CategoryPicker';
import { RecentCategoryStrip } from '@cc/web-shared/components/RecentCategoryStrip';
import { WalletPickerSheet } from '@cc/web-shared/components/WalletPickerSheet';
import { categoryIconName } from '@cc/web-shared/lib/categoryIcon';
import { categoryLabel } from '@cc/web-shared/lib/categoryLabel';
import { Amount } from '@cc/web-ui/components/Amount';
import { Button } from '@cc/web-ui/components/Button';
import { InlineError, ownError } from '@cc/web-ui/components/InlineError';
import { Sheet } from '@cc/web-ui/components/Sheet';
import { formatDayMonthYear, todayLocal } from '@cc/web-util/localDate';
import { useT, type MessageKey } from '../../copy';
import { CHECK_KEY, usePaidBack } from '../../data/bankImports';
import { lineClue, type LineClue } from '../../lib/lineClue';
import { matchesRecord } from '../../lib/lineGroups';
import type { PictureImport } from '../../lib/pictureImport';
import { isConflict, useSaveLines } from '../../lib/saveLines';
import { recordTitle } from '../../lib/recordTitle';
import { lineTitle } from '../../lib/transferTitle';
import { DoubtFields } from './DoubtFields';
import { WrongAmount } from './WrongAmount';

export interface LineSheetProps {
  p: PictureImport;
  importId: string;
  /** The line being answered; null keeps the sheet closed. */
  line: CheckedLine | null;
  onClose(): void;
  /** The line was saved: open the next one. */
  onDone(line: CheckedLine): void;
  /** The person removes the line: as a copy, or because it was only partly read. */
  onDrop(line: CheckedLine, doubt: 'overlap' | 'partial'): void;
  /** Called before leaving for the entry form, which is not leaving the check. */
  onStay(): void;
  finalFocusRef?: RefObject<HTMLElement | null>;
}

export function LineSheet({ line, ...props }: LineSheetProps): JSX.Element {
  const t = useT();
  // The last line stays in the sheet while it closes.
  const [shown, setShown] = useState(line);
  if (line && line !== shown) setShown(line);
  const current = line ?? shown;

  return current ? (
    <LineBody key={current.id} {...props} line={current} open={line !== null} />
  ) : (
    <Sheet open={false} title={t('pictures.lineTitle')}>{null}</Sheet>
  );
}

function ClueText({ clue, categories }: { clue: LineClue; categories: CategoryView[] }): JSX.Element | null {
  const t = useT();
  if (!clue) return null;
  let text: string | null = null;
  if (clue.kind === 'usual') {
    const category = categories.find((c) => c.id === clue.categoryId);
    text = category ? t('pictures.usual', { count: clue.count, category: categoryLabel(category, t) }) : null;
  } else if (clue.kind === 'before') {
    text = t('pictures.before', { title: clue.title });
  } else if (clue.kind === 'nearby') {
    text = t('pictures.nearby', { entries: clue.entries.map((e) => `${e.title} ${e.time}`).join(', ') });
  } else if (clue.kind === 'nobody') {
    text = t('pictures.nobody');
  }
  return text ? (
    <p className="m-0 rounded-xl bg-secondary p-3 text-sm text-secondary-foreground" data-testid="line-clue">{text}</p>
  ) : null;
}

function LineBody({
  p, importId, line, open, onClose, onDone, onDrop, onStay, finalFocusRef,
}: Omit<LineSheetProps, 'line'> & { line: CheckedLine; open: boolean }): JSX.Element {
  const t = useT();
  const navigate = useNavigate();
  const client = useQueryClient();
  const wallets = useWalletDetails().data?.wallets ?? [];
  const categoryData = useCategories().data;
  const categories = categoryData?.categories ?? [];
  const moneyIn = line.direction === 'in';
  const summary = usePeopleSummaryQuery({ enabled: moneyIn && line.currency === 'VND' });
  const saving = useSaveLines(importId);
  const paid = usePaidBack(importId);
  const link = useUpdateGroupLink();

  const [pickedWallet, setPickedWallet] = useState<string | null>(null);
  const [pickedCategory, setPickedCategory] = useState<string | null>(null);
  const [walletOpen, setWalletOpen] = useState(false);
  const [categoryOpen, setCategoryOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  /** Payment ids recorded on the server but not yet put in the wallet. */
  const [localUnlinked, setLocalUnlinked] = useState<string[] | null>(null);
  const wasOpen = useRef(open);
  useEffect(() => {
    if (!wasOpen.current && open) {
      setLocalUnlinked(null);
      setError(null);
    }
    wasOpen.current = open;
  }, [open]);
  const unlinked = localUnlinked ?? line.unlinkedPayments ?? [];

  const title = lineTitle(line);
  const foreign = line.currency !== 'VND';
  const walletId = line.walletId ?? pickedWallet;
  const wallet = wallets.find((w) => w.id === walletId);
  const type = moneyIn ? 'income' : 'expense';
  const shownCategories = categories.filter((c) => c.type === type && !c.hidden);
  const usual = shownCategories.find((c) => c.id === line.usual?.categoryId)?.id ?? null;
  const categoryId = pickedCategory ?? usual;
  const other = shownCategories.find((c) => c.systemKey === (moneyIn ? 'other-income' : 'general'));
  const chipIds = [...new Set([...(categoryId ? [categoryId] : []), ...(categoryData?.recentIds ?? [])])];
  const chips = chipIds
    .flatMap((id) => shownCategories.filter((c) => c.id === id))
    .slice(0, 3)
    .map((c) => ({ id: c.id, label: categoryLabel(c, t), icon: categoryIconName(c.icon, type) }));

  const waiting = line.state === 'waiting';
  const doubtful = line.doubts.length > 0;
  /** The line has a record by now, so nothing is saved from here. */
  const taken = !doubtful && !waiting && matchesRecord(line);
  /** It may have a record: the doubt is answered first, then there is nothing to save or it turns out missing. */
  const maybeThere = doubtful && !waiting && matchesRecord(line);
  const ready = !doubtful && !taken && line.direction !== null && walletId !== null;
  const matchTitle = line.match && recordTitle(line.match, categories, t);
  const clue = taken || maybeThere ? null : lineClue(line, summary.data?.people ?? []);
  const debts =
    clue?.kind === 'owes'
      ? [{ ...clue, name: clue.person, exact: true }]
      : clue?.kind === 'maybe' ? clue.people : [];
  const canPay =
    moneyIn && !foreign && !doubtful && line.date <= todayLocal() && (waiting || !matchesRecord(line));

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (e) {
      // 409: someone or something got there first. The check is loaded again; nothing is saved anyway.
      setError(isConflict(e) ? ownError(t('pictures.changed')) : e);
    } finally {
      setBusy(false);
    }
  };

  const entry = (category: string): EntryInput => ({
    type,
    walletId: walletId!,
    categoryId: category,
    amount: line.amount,
    date: line.date,
    time: line.time.slice(0, 5),
    // A shop's name becomes the note; a transfer's words hold people's names and stay with the check.
    note: line.kind === 'card' && !moneyIn ? line.words || null : null,
    tags: [],
  });

  const save = (category: string, toUpdate: boolean) =>
    run(async () => {
      await saving.saveOne(line, entry(category), toUpdate);
      onDone(line);
    });

  /** Puts the recorded payments in the wallet the money reached. */
  const linkPayments = async (paymentIds: string[]) => {
    const failed: string[] = [];
    for (const paymentId of paymentIds) {
      try {
        await link.mutateAsync({ rootId: paymentId, input: { walletId: walletId! } });
      } catch {
        failed.push(paymentId);
      }
    }
    setLocalUnlinked(failed);
    // The wallet came after the payment: without this the line keeps showing none.
    void client.invalidateQueries({ queryKey: CHECK_KEY(importId) });
    if (!failed.length) onDone(line);
  };

  const paidBack = (personKey: (typeof debts)[number]['personKey'], tripId: string | null) =>
    run(async () => {
      try {
        const { payments } = await paid.mutateAsync({ lineId: line.id, personKey, tripId });
        void client.invalidateQueries({ queryKey: PEOPLE_SUMMARY_QUERY_KEY });
        await linkPayments(payments.map((payment) => payment.paymentId));
      } catch (e) {
        if (!isConflict(e)) throw e;
        await Promise.all([
          client.invalidateQueries({ queryKey: CHECK_KEY(importId) }),
          client.invalidateQueries({ queryKey: PEOPLE_SUMMARY_QUERY_KEY }),
        ]);
        setError(ownError(t('pictures.handled')));
      }
    });

  const editMore = () =>
    run(async () => {
      const id = await saving.sendToInbox(line, { walletId, categoryId });
      onStay();
      navigate(`/entries/new?planned=${encodeURIComponent(id)}`, { state: { fromCheck: true } });
    });

  /** Why Confirm is off. */
  const reason: MessageKey | null = doubtful
    ? 'pictures.answerFirst'
    : !walletId ? 'inbox.reasonNeedWallet' : !categoryId ? 'inbox.reasonNeedCategory' : null;

  const footer = unlinked.length ? (
    <Button
      variant="primary"
      block
      loading={busy}
      disabled={!walletId}
      data-testid="line-link-retry"
      onClick={() => void run(() => linkPayments(unlinked))}
    >
      {t('common.retry')}
    </Button>
  ) : taken || maybeThere ? (
    <Button variant="secondary" block onClick={onClose}>{t('common.close')}</Button>
  ) : foreign ? (
    <Button
      variant="primary"
      block
      loading={busy}
      disabled={doubtful}
      data-testid="line-send-inbox"
      onClick={() => void run(async () => { await saving.sendToInbox(line); onDone(line); })}
    >
      {t('pictures.sendInbox')}
    </Button>
  ) : (
    <div className="flex flex-col gap-1">
      {reason && <p className="m-0 text-center text-sm text-muted-foreground" id={`why-${line.id}`}>{t(reason)}</p>}
      <Button
        aria-describedby={reason ? `why-${line.id}` : undefined}
        variant={debts.length && canPay ? 'secondary' : 'primary'}
        block
        loading={busy}
        disabled={!ready || !categoryId}
        data-testid="line-confirm"
        onClick={() => void save(categoryId!, false)}
      >
        {t('inbox.confirmOne')}
      </Button>
      <Button variant="ghost" block disabled={!ready || busy} data-testid="line-edit" onClick={() => void editMore()}>
        {t('inbox.editMore')}
      </Button>
      <Button variant="ghost" block disabled={!ready || !other || busy} data-testid="line-other" onClick={() => void save(other!.id, true)}>
        {t(moneyIn ? 'pictures.asOtherIn' : 'pictures.asOther')}
      </Button>
    </div>
  );

  return (
    <Sheet open={open} onClose={onClose} title={t('pictures.lineTitle')} finalFocusRef={finalFocusRef} footer={footer}>
      <div className="flex flex-col gap-3" data-testid="line-sheet">
        <div className="flex flex-col gap-0.5">
          <Amount
            value={line.direction === 'out' ? -line.amount : line.amount}
            currency={line.currency as CurrencyCode}
            tone={moneyIn ? 'success' : 'neutral'}
            size="xl"
            className="tabular-nums"
          />
          <p className="m-0 break-words text-base font-semibold">{title || t('pictures.noWords')}</p>
          {title !== line.words && <p className="m-0 break-words text-sm text-muted-foreground">{line.words}</p>}
          <p className="m-0 text-sm text-muted-foreground tabular-nums">
            {[
              `${formatDayMonthYear(line.date)} ${line.time.slice(0, 5)}`,
              wallet?.name ??
                (line.last4 ? t(line.kind === 'card' ? 'pictures.cardNumber' : 'pictures.accountNumber', { last4: line.last4 }) : null),
            ].filter(Boolean).join(' · ')}
          </p>
        </div>

        <WrongAmount p={p} line={line} />

        {unlinked.length > 0 ? (
          <>
            <InlineError error={ownError(t('pictures.linkFailed'))} />
            {!walletId && (
              <div className="flex flex-col gap-2">
                <p className="m-0 text-sm text-muted-foreground">{t('pictures.walletAsk')}</p>
                <Button variant="secondary" block aria-haspopup="dialog" data-testid="line-wallet" onClick={() => setWalletOpen(true)}>
                  {t('pictures.chooseWallet')}
                </Button>
              </div>
            )}
          </>
        ) : (
          <>
            <DoubtFields p={p} line={line} onDrop={(doubt) => onDrop(line, doubt)} />

            {taken ? (
              <p role="status" className="m-0 rounded-xl bg-secondary p-3 text-sm text-secondary-foreground" data-testid="line-taken">
                {matchTitle ? t('pictures.matched', { title: matchTitle }) : t('pictures.maybeMatched')}
              </p>
            ) : maybeThere ? (
              <p className="m-0 rounded-xl bg-secondary p-3 text-sm text-secondary-foreground" data-testid="line-maybe-there">
                {matchTitle ? t('pictures.maybeThere', { title: matchTitle }) : t('pictures.maybeThereUnnamed')}
              </p>
            ) : (
              <>
                {!walletId && line.direction !== null && !foreign && (
                  <div className="flex flex-col gap-2">
                    <p className="m-0 text-sm text-muted-foreground">{t('pictures.walletAsk')}</p>
                    <Button variant="secondary" block aria-haspopup="dialog" data-testid="line-wallet" onClick={() => setWalletOpen(true)}>
                      {t('pictures.chooseWallet')}
                    </Button>
                  </div>
                )}

                <ClueText clue={clue} categories={categories} />

                {debts.length > 0 && canPay && (
                  <div className="flex flex-col gap-2" data-testid="line-debts">
                    {clue?.kind === 'maybe' && <p className="m-0 text-sm text-muted-foreground">{t('pictures.maybePaid')}</p>}
                    {debts.map((debt) => {
                      const key = `${debt.personKey}:${debt.tripId ?? 'all'}`;
                      return debt.exact ? (
                        <div key={key} className="flex flex-col gap-1">
                          <p id={`owes-${key}`} className="m-0 rounded-xl bg-secondary p-3 text-sm text-secondary-foreground">
                            {debt.group
                              ? t('pictures.owes', { person: debt.name, amount: formatMoney(line.amount, 'VND'), group: debt.group })
                              : t('pictures.owesAll', { person: debt.name, amount: formatMoney(line.amount, 'VND') })}
                          </p>
                          <Button
                            variant={clue?.kind === 'owes' ? 'primary' : 'secondary'}
                            block
                            disabled={!walletId || busy}
                            aria-describedby={`owes-${key}`}
                            data-testid={`line-paid-${key}`}
                            onClick={() => void paidBack(debt.personKey, debt.tripId)}
                          >
                            {t('pictures.paidMe', { person: debt.name })}
                          </Button>
                        </div>
                      ) : (
                        <p key={key} className="m-0 text-sm text-muted-foreground">
                          {t('pictures.close', { person: debt.name, group: debt.group ?? '' })}
                        </p>
                      );
                    })}
                    <p className="m-0 text-xs text-muted-foreground">{t('pictures.paidWhy')}</p>
                  </div>
                )}

                {!foreign && line.direction !== null && (
                  <div className="flex flex-col gap-2">
                    {debts.length > 0 && canPay && <span className="text-sm font-semibold">{t('pictures.orElse')}</span>}
                    {chips.length ? (
                      <RecentCategoryStrip
                        categories={chips}
                        selectedId={categoryId}
                        onPick={setPickedCategory}
                        onAll={() => setCategoryOpen(true)}
                        testIdPrefix="line"
                      />
                    ) : (
                      <Button variant="secondary" block aria-haspopup="dialog" onClick={() => setCategoryOpen(true)}>
                        {t('pictures.chooseCategory')}
                      </Button>
                    )}
                  </div>
                )}
              </>
            )}
          </>
        )}
        {error !== null && <InlineError error={error} />}
      </div>

      <WalletPickerSheet
        open={walletOpen}
        onClose={() => setWalletOpen(false)}
        wallets={wallets.filter((w) => !w.archived && w.currency === line.currency)}
        selectedId={walletId}
        onPick={(id) => {
          setWalletOpen(false);
          // Asked once for the account: the server remembers it for every line with these digits.
          if (line.last4) void run(() => p.decide({ action: 'wallet', last4: line.last4!, walletId: id }));
          else setPickedWallet(id);
        }}
      />
      <Sheet open={categoryOpen} onClose={() => setCategoryOpen(false)} title={t('pictures.chooseCategory')}>
        <CategoryPicker
          type={type}
          categories={categories}
          recentIds={categoryData?.recentIds ?? []}
          wallet={wallet ? { id: wallet.id, kind: wallet.kind } : undefined}
          value={categoryId}
          onChange={(id) => {
            setPickedCategory(id);
            setCategoryOpen(false);
          }}
        />
      </Sheet>
    </Sheet>
  );
}
