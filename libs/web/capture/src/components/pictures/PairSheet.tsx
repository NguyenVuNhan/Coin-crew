// A bank line beside the record it was paired with, and what can be done about the pair.
import { useState, type JSX, type ReactNode, type RefObject } from 'react';
import { useNavigate } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { formatMoney, type CurrencyCode } from '@cc/core';
import type { BankCandidate, CheckedLine } from '@cc/core-capture';
import { useCategories, useWalletDetails } from '@cc/web-data-access/personalMoney';
import { WalletPickerSheet } from '@cc/web-shared/components/WalletPickerSheet';
import { categoryLabel } from '@cc/web-shared/lib/categoryLabel';
import { formatDayMonth } from '@cc/web-shared/lib/scheduleWords';
import { Amount } from '@cc/web-ui/components/Amount';
import { Button } from '@cc/web-ui/components/Button';
import { InlineError, ownError } from '@cc/web-ui/components/InlineError';
import { Pill } from '@cc/web-ui/components/Pill';
import { Sheet } from '@cc/web-ui/components/Sheet';
import { cn } from '@cc/web-ui/lib/utils';
import { useT } from '../../copy';
import { CHECK_KEY, useCorrectEntry } from '../../data/bankImports';
import type { PictureImport } from '../../lib/pictureImport';
import { isConflict } from '../../lib/saveLines';
import { groupWords, recordTitle } from '../../lib/recordTitle';
import { lineTitle } from '../../lib/transferTitle';
import type { DropDoubt } from '../../lib/useDropLine';
import { DoubtFields } from './DoubtFields';
import { WrongAmount } from './WrongAmount';

export interface PairProps {
  p: PictureImport;
  importId: string;
  /** Closes the pair after an answer, and says so. */
  onAnswered(): void;
  onDrop(line: CheckedLine, doubt: DropDoubt): void;
  /** Called before opening an entry, which is not leaving the check. */
  onStay(): void;
}

const atWords = (c: BankCandidate) => `${formatDayMonth(c.at.slice(0, 10))}${c.hasTime ? `, ${c.at.slice(11, 16)}` : ''}`;

type CompareRow = [name: string, bank: ReactNode, app: ReactNode, differs?: boolean];

function Compare({ rows }: { rows: CompareRow[] }): JSX.Element {
  const t = useT();
  return (
    <table className="w-full table-fixed border-collapse text-sm" data-testid="pair-table">
      <thead>
        <tr className="text-left text-muted-foreground">
          <th className="w-1/4 py-1 font-normal"><span className="sr-only">{t('pictures.fieldName')}</span></th>
          <th className="py-1 pr-2 font-semibold">{t('pictures.bankSide')}</th>
          <th className="py-1 font-semibold wrap-anywhere">{t('pictures.appSide')}</th>
        </tr>
      </thead>
      <tbody className="tabular-nums">
        {rows.map(([name, bank, app, differs]) => (
          <tr key={name} className={cn('border-t border-border align-top', differs && 'font-semibold')}>
            <th scope="row" className="py-2 pr-2 text-left font-normal break-words text-muted-foreground">{name}</th>
            <td className="py-2 pr-2 break-words">{bank}</td>
            <td className="py-2 break-words">{app}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function PairBody({ p, importId, line, onAnswered, onDrop, onStay }: PairProps & { line: CheckedLine }): JSX.Element {
  const t = useT();
  const navigate = useNavigate();
  const client = useQueryClient();
  const wallets = useWalletDetails().data?.wallets ?? [];
  const categories = useCategories().data?.categories ?? [];
  const correct = useCorrectEntry(importId);
  const [walletOpen, setWalletOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const { match } = line;
  const group = match?.group ?? null;
  const different = line.state === 'different_date' || line.state === 'different_wallet';
  const title = lineTitle(line);
  const signed = line.direction === 'out' ? -line.amount : line.amount;
  const walletName = (id: string | null) => wallets.find((w) => w.id === id)?.name ?? null;
  const categoryName = (id: string | null) => {
    const found = categories.find((c) => c.id === id);
    return found ? categoryLabel(found, t) : null;
  };
  const titleOf = (c: BankCandidate) => recordTitle(c, categories, t);
  const appWallet = (c: BankCandidate) => c.walletName ?? walletName(c.walletId) ?? t('pictures.noWallet');

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
      onAnswered();
    } catch (e) {
      // 409: the record changed meanwhile. The check is loaded again; nothing is changed anyway.
      if (isConflict(e)) await client.invalidateQueries({ queryKey: CHECK_KEY(importId) });
      setError(isConflict(e) ? ownError(t('pictures.changed')) : e);
    } finally {
      setBusy(false);
    }
  };
  const answer = (action: 'same' | 'not_same' | 'keep_mine', c: BankCandidate) =>
    p.decide({ action, lineId: line.id, matchKind: c.kind, matchId: c.id });

  const rows: CompareRow[] = [];
  if (match) {
    rows.push(
      [t('pictures.fieldWhat'), line.words || t('pictures.noWords'), titleOf(match) ?? '—'],
      [t('pictures.fieldWhen'), `${formatDayMonth(line.date)}, ${line.time.slice(0, 5)}`, atWords(match), line.state === 'different_date'],
    );
    if (group) {
      rows.push([
        t('pictures.fieldGroup'),
        '—',
        groupWords(match, t)!,
      ]);
    }
    rows.push([
      t('pictures.fieldWallet'),
      walletName(line.walletId) ?? (line.last4 ? t(line.kind === 'card' ? 'pictures.cardNumber' : 'pictures.accountNumber', { last4: line.last4 }) : t('pictures.noWallet')),
      appWallet(match),
      line.state === 'different_wallet',
    ]);
    const category = categoryName(match.categoryId);
    if (category) rows.push([t('pictures.fieldCategory'), '—', category]);
  }

  return (
    <div className="flex flex-col gap-3" data-testid="pair">
      <div className="flex flex-col gap-0.5">
        <Amount value={signed} currency={line.currency as CurrencyCode} tone={line.direction === 'in' ? 'success' : 'neutral'} size="xl" className="tabular-nums" />
        <p className="m-0 break-words text-base font-semibold">{title || t('pictures.noWords')}</p>
        {/* With a record the table below holds the bank's full words. */}
        {!match && title !== line.words && <p className="m-0 break-words text-sm text-muted-foreground">{line.words}</p>}
      </div>

      {different && (
        <Pill tone="warning" className="self-start">{t(line.state === 'different_date' ? 'pictures.stateDate' : 'pictures.stateWallet')}</Pill>
      )}

      <WrongAmount p={p} line={line} />
      <DoubtFields p={p} line={line} onDrop={(doubt) => onDrop(line, doubt)} />

      {match && <Compare rows={rows} />}

      {!match && line.options.length > 0 && (
        <div className="flex flex-col gap-2">
          <p className="m-0 text-sm font-semibold">{t('pictures.pickOne')}</p>
          {line.options.map((c) => (
            <div key={`${c.kind}:${c.id}`} className="flex items-center gap-3 rounded-xl border border-border bg-card p-3">
              <span className="min-w-0 flex-1 text-sm">
                <span className="block font-semibold break-words">{titleOf(c) ?? '—'}</span>
                <span className="block text-muted-foreground tabular-nums">{`${atWords(c)} · ${appWallet(c)}`}</span>
              </span>
              <Button variant="secondary" disabled={busy} data-testid={`pair-pick-${c.id}`} onClick={() => void run(() => answer('same', c))}>
                {t('pictures.thisOne')}
              </Button>
            </div>
          ))}
          <Button
            variant="ghost"
            block
            disabled={busy}
            data-testid="pair-none"
            onClick={() => void run(async () => { for (const c of line.options) await answer('not_same', c); })}
          >
            {t('pictures.noneOfThese')}
          </Button>
        </div>
      )}

      {match && (
        <div className="flex flex-col gap-1">
          {!line.walletId && line.last4 && (
            <Button variant="secondary" block aria-haspopup="dialog" data-testid="pair-wallet" onClick={() => setWalletOpen(true)}>
              {t('pictures.chooseWallet')}
            </Button>
          )}
          {group ? (
            <Button
              variant="secondary"
              block
              data-testid="pair-group"
              onClick={() => {
                onStay();
                navigate(`/t/${encodeURIComponent(group.tripId)}`);
              }}
            >
              {t('pictures.openGroup', { group: group.name })}
            </Button>
          ) : (
            <>
              {different && match.editable && (
                <Button
                  variant="primary"
                  block
                  loading={busy}
                  data-testid="pair-correct"
                  onClick={() => void run(async () => {
                    await correct.mutateAsync({ lineId: line.id, use: line.state === 'different_date' ? 'date' : 'wallet' });
                  })}
                >
                  {t(line.state === 'different_date' ? 'pictures.useDate' : 'pictures.useWallet')}
                </Button>
              )}
              {!(different && match.editable) && match.kind === 'transaction' && (
                <Button
                  variant="secondary"
                  block
                  data-testid="pair-edit"
                  onClick={() => {
                    onStay();
                    navigate(`/entries/${encodeURIComponent(match.id)}${match.editable ? '/edit' : ''}`);
                  }}
                >
                  {t('pictures.edit')}
                </Button>
              )}
            </>
          )}
          {different && (
            <Button variant="secondary" block disabled={busy} data-testid="pair-keep" onClick={() => void run(() => answer('keep_mine', match))}>
              {t('pictures.keepMine')}
            </Button>
          )}
          <Button variant="ghost" block disabled={busy} data-testid="pair-not-same" onClick={() => void run(() => answer('not_same', match))}>
            {t('pictures.notSame')}
          </Button>
        </div>
      )}
      {error !== null && <InlineError error={error} />}

      <WalletPickerSheet
        open={walletOpen}
        onClose={() => setWalletOpen(false)}
        wallets={wallets.filter((w) => !w.archived && w.currency === line.currency)}
        selectedId={line.walletId}
        onPick={(walletId) => {
          setWalletOpen(false);
          void run(() => p.decide({ action: 'wallet', last4: line.last4!, walletId }));
        }}
      />
    </div>
  );
}

export function PairSheet({
  line, onClose, finalFocusRef, ...props
}: PairProps & { line: CheckedLine | null; onClose(): void; finalFocusRef?: RefObject<HTMLElement | null> }): JSX.Element {
  const t = useT();
  // The last line stays in the sheet while it closes.
  const [shown, setShown] = useState(line);
  if (line && line !== shown) setShown(line);
  const current = line ?? shown;
  return (
    <Sheet open={line !== null} onClose={onClose} title={t('pictures.pairTitle')} finalFocusRef={finalFocusRef}>
      {current ? <PairBody key={current.id} {...props} line={current} /> : null}
    </Sheet>
  );
}
