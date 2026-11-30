import type { JSX } from 'react';
import {
  CURRENCIES,
  isCurrencyCode,
  timeBucket,
  type CaptureMeta,
  type CategoryView,
  type CurrencyCode,
  type ListRow,
  type TimeBucket,
  type WalletDetailView,
} from '@cc/core';
import { useT } from '@cc/web-i18n';
import { useInboxRaw } from '@cc/web-data-access/inbox';
import { Icon } from '@cc/web-ui/components/icons';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { Sheet } from '@cc/web-ui/components/Sheet';
import { SkeletonList } from '@cc/web-ui/components/Skeleton';
import { cn } from '@cc/web-ui/lib/utils';

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;

export function isoToVnDateTime(
  iso: string | null | undefined,
  fallbackDate: string,
): { date: string; time: string | null; dateTime: string } {
  if (!iso) {
    return { date: fallbackDate, time: null, dateTime: `${fallbackDate}T00:00` };
  }
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) {
    return { date: fallbackDate, time: null, dateTime: `${fallbackDate}T00:00` };
  }
  const vn = new Date(ms + VN_OFFSET_MS);
  const y = String(vn.getUTCFullYear()).padStart(4, '0');
  const mo = String(vn.getUTCMonth() + 1).padStart(2, '0');
  const da = String(vn.getUTCDate()).padStart(2, '0');
  const hh = String(vn.getUTCHours()).padStart(2, '0');
  const mm = String(vn.getUTCMinutes()).padStart(2, '0');
  const date = `${y}-${mo}-${da}`;
  const time = `${hh}:${mm}`;
  return { date, time, dateTime: `${date}T${time}` };
}

export function formatForeignOriginal(minor: number, currency: string): string {
  const code = currency.toUpperCase();
  const decimals = isCurrencyCode(code) ? CURRENCIES[code].decimals : 2;
  const abs = Math.abs(Math.trunc(minor));
  if (decimals === 0) {
    return `${abs} ${code}`;
  }
  const whole = Math.floor(abs / 100);
  const frac = String(abs % 100).padStart(2, '0');
  return `${whole}.${frac} ${code}`;
}

export function appendForeignNote(base: string, original: string): string {
  const trimmed = base.trim();
  if (!trimmed) return original;
  if (trimmed.includes(original)) return trimmed;
  return `${trimmed} · ${original}`;
}

function parseNoteForeignAmount(note: string, currency: string): number | null {
  const escaped = currency.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`\\b(\\d+(?:[.,]\\d{1,2})?)\\s+${escaped}\\b`, 'i');
  const match = re.exec(note);
  if (!match?.[1]) return null;
  const normalized = match[1].replace(',', '.');
  const value = Number(normalized);
  return Number.isFinite(value) && value > 0 ? value : null;
}

export function estimateForeignToWallet(args: {
  foreignMinor: number | null;
  fromCurrency: string | null | undefined;
  toCurrency: CurrencyCode;
  recentRows?: ListRow[];
  wallets?: WalletDetailView[];
}): { estimatedMinor: number } | null {
  const { foreignMinor, fromCurrency, toCurrency, recentRows, wallets } = args;
  if (foreignMinor === null || foreignMinor <= 0 || !fromCurrency) return null;
  const fromCode = fromCurrency.toUpperCase();
  if (fromCode === toCurrency) return null;
  const fromDecimals = isCurrencyCode(fromCode) ? CURRENCIES[fromCode].decimals : 2;
  const foreignMajor = foreignMinor / 10 ** fromDecimals;

  // 1. Check the wallet's most recent entries whose note carries an amount in fromCurrency.
  if (recentRows) {
    for (const row of recentRows) {
      if (row.kind !== 'entry') continue;
      const entry = row.entry;
      if (entry.currency !== toCurrency || entry.amount <= 0 || !entry.note) continue;
      const prevForeignMajor = parseNoteForeignAmount(entry.note, fromCode);
      if (prevForeignMajor !== null && prevForeignMajor > 0) {
        const ratePerMajor = entry.amount / prevForeignMajor;
        const estimatedMinor = Math.round(foreignMajor * ratePerMajor);
        if (estimatedMinor > 0 && Number.isSafeInteger(estimatedMinor)) {
          return { estimatedMinor };
        }
      }
    }
  }

  // 2. Fallback: a wallet held in fromCurrency that already has an implied VND valuation.
  if (toCurrency === 'VND' && wallets) {
    for (const w of wallets) {
      if (w.currency === fromCode && w.balance !== 0 && w.vndValue !== null && w.vndValue !== 0) {
        const wMajor = Math.abs(w.balance) / 10 ** fromDecimals;
        if (wMajor > 0) {
          const ratePerMajor = Math.abs(w.vndValue) / wMajor;
          const estimatedMinor = Math.round(foreignMajor * ratePerMajor);
          if (estimatedMinor > 0 && Number.isSafeInteger(estimatedMinor)) {
            return { estimatedMinor };
          }
        }
      }
    }
  }

  return null;
}

const BUCKET_KEYS: Record<
  TimeBucket,
  'inbox.bucket.morning' | 'inbox.bucket.midday' | 'inbox.bucket.evening' | 'inbox.bucket.night'
> = {
  morning: 'inbox.bucket.morning',
  midday: 'inbox.bucket.midday',
  evening: 'inbox.bucket.evening',
  night: 'inbox.bucket.night',
};

export interface CaptureClueProps {
  clue: CaptureMeta['clue'];
  merchantKey: string | null;
  occurredAt?: string | null;
  categories: CategoryView[];
  className?: string;
}

export function CaptureClue({
  clue,
  merchantKey,
  occurredAt,
  categories,
  className,
}: CaptureClueProps): JSX.Element | null {
  const t = useT();
  if (!clue || !merchantKey) return null;

  const categoryName = categories.find((c) => c.id === clue.categoryId)?.name ?? null;
  if (!categoryName) return null;

  let text: string;
  if (clue.byBucket && occurredAt) {
    const { time } = isoToVnDateTime(occurredAt, '');
    const bucket = timeBucket(time);
    text = bucket
      ? t('inbox.clueLineBucket', {
          total: clue.total,
          bucket: t(BUCKET_KEYS[bucket]),
          merchant: merchantKey,
          category: categoryName,
        })
      : t('inbox.clueLine', {
          total: clue.total,
          merchant: merchantKey,
          category: categoryName,
        });
  } else {
    text = t('inbox.clueLine', {
      total: clue.total,
      merchant: merchantKey,
      category: categoryName,
    });
  }

  return (
    <div
      data-testid="capture-clue"
      className={cn(
        'fsl-capture-clue rounded-xl bg-secondary text-secondary-foreground px-3.5 py-2.5 text-sm font-medium flex items-center gap-2',
        className,
      )}
    >
      <Icon name="history" size={16} className="shrink-0" />
      <span>{text}</span>
    </div>
  );
}

export interface CaptureRawSheetProps {
  itemId: string | null;
  open: boolean;
  onClose: () => void;
}

export function CaptureRawSheet({ itemId, open, onClose }: CaptureRawSheetProps): JSX.Element {
  const t = useT();
  const rawQuery = useInboxRaw(itemId, { enabled: open && Boolean(itemId) });

  return (
    <Sheet open={open} onClose={onClose} title={t('inbox.rawSheetTitle')}>
      <div data-testid="capture-raw-sheet" className="fsl-capture-raw flex flex-col gap-3">
        {rawQuery.isPending ? (
          <SkeletonList rows={2} />
        ) : rawQuery.error ? (
          <InlineError error={rawQuery.error} onRetry={() => void rawQuery.refetch()} />
        ) : rawQuery.data?.text ? (
          <pre
            data-testid="capture-raw-text"
            className="m-0 rounded-xl bg-muted px-3.5 py-3 text-sm text-foreground whitespace-pre-wrap break-words font-sans leading-relaxed"
          >
            {rawQuery.data.text}
          </pre>
        ) : (
          <p className="m-0 text-sm text-muted-foreground">{t('inbox.rawUnavailable')}</p>
        )}
      </div>
    </Sheet>
  );
}
