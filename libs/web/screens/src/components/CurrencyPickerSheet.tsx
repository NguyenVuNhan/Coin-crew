import { useEffect, useMemo, useState, type JSX, type RefObject } from 'react';
import {
  CURRENCIES,
  CURRENCY_CODES,
  searchCurrencies,
  type CurrencyCode,
} from '@cc/core';
import { useLang, useT } from '@cc/web-i18n';
import { Icon } from '@cc/web-ui/components/icons';
import { Sheet } from '@cc/web-ui/components/Sheet';
import { Input } from '@cc/web-ui/components/ui/input';
import { cn } from '@cc/web-ui/lib/utils';
import { CurrencyBadge } from './CurrencyBadge';

const POPULAR_CODES: readonly CurrencyCode[] = CURRENCY_CODES.filter(
  (code) => CURRENCIES[code].popular,
);
const OTHER_CODES: readonly CurrencyCode[] = CURRENCY_CODES.filter(
  (code) => !CURRENCIES[code].popular,
);

export interface CurrencyPickerListProps {
  value: CurrencyCode;
  onSelect: (code: CurrencyCode) => void;
  /** Codes shown first under `pinnedTitle` (e.g. currencies already used in a group); left out of the lists below. */
  pinnedCodes?: readonly CurrencyCode[];
  pinnedTitle?: string;
  /** Extra line per code (e.g. the group's last rate), shown in place of `CODE · symbol`. */
  codeMeta?: Partial<Record<CurrencyCode, string>>;
  /** Clears the search whenever this changes to a truthy value (the sheet opening). */
  resetKey?: unknown;
  searchRef?: RefObject<HTMLInputElement | null>;
}

/** The searchable 55-currency list, shared by `CurrencyPickerSheet` and `CurrencyRateSheet`. */
export function CurrencyPickerList({
  value,
  onSelect,
  pinnedCodes = [],
  pinnedTitle,
  codeMeta,
  resetKey,
  searchRef,
}: CurrencyPickerListProps): JSX.Element {
  const t = useT();
  const [lang] = useLang();
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (resetKey) setQuery('');
  }, [resetKey]);

  const trimmedQuery = query.trim();
  const matches = useMemo(
    () => (trimmedQuery ? searchCurrencies(trimmedQuery) : []),
    [trimmedQuery],
  );
  const pinned = useMemo(() => new Set(pinnedCodes), [pinnedCodes]);
  const popular = pinned.size ? POPULAR_CODES.filter((c) => !pinned.has(c)) : POPULAR_CODES;
  const others = pinned.size ? OTHER_CODES.filter((c) => !pinned.has(c)) : OTHER_CODES;

  const renderRow = (code: CurrencyCode) => {
    const info = CURRENCIES[code];
    const selected = code === value;
    const label = lang === 'vi' ? info.nameVi : info.nameEn;
    const meta = codeMeta?.[code];

    return (
      <button
        key={code}
        type="button"
        data-testid={`currency-option-${code}`}
        aria-pressed={selected}
        onClick={() => onSelect(code)}
        className={cn(
          'w-full min-h-11 px-3 py-2.5 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
          selected && 'bg-secondary/40',
        )}
      >
        <div className="flex items-center gap-3 min-w-0">
          <CurrencyBadge code={code} selected={selected} size="md" />
          <div className="flex flex-col min-w-0">
            <span className="text-sm font-semibold text-foreground truncate">{label}</span>
            <span className="text-xs text-muted-foreground tabular-nums">
              {meta ? `${code} · ${meta}` : `${code} · ${info.symbol}`}
            </span>
          </div>
        </div>
        {selected && <Icon name="check" size={18} className="text-primary shrink-0" />}
      </button>
    );
  };

  const section = (title: string, codes: readonly CurrencyCode[], testId?: string) => (
    <section className="flex flex-col gap-1.5" data-testid={testId}>
      <h3 className="m-0 px-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        {title}
      </h3>
      <div className="rounded-xl border border-border bg-card divide-y divide-border overflow-hidden">
        {codes.map(renderRow)}
      </div>
    </section>
  );

  return (
    <div className="flex flex-col gap-4 pb-2">
      <Input
        ref={searchRef}
        type="search"
        enterKeyHint="search"
        data-testid="currency-picker-search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          const onlyMatch = matches.length === 1 ? matches[0] : undefined;
          if (e.key === 'Enter' && onlyMatch) {
            e.preventDefault();
            onSelect(onlyMatch);
          }
        }}
        placeholder={t('walletForm.searchCurrency')}
        aria-label={t('walletForm.searchCurrency')}
        autoComplete="off"
        className="min-h-11 text-base"
      />

      {trimmedQuery ? (
        matches.length === 0 ? (
          <p className="m-0 py-8 text-center text-sm text-muted-foreground">
            {t('walletForm.noCurrencyMatch')}
          </p>
        ) : (
          <div className="rounded-xl border border-border bg-card divide-y divide-border overflow-hidden">
            {matches.map(renderRow)}
          </div>
        )
      ) : (
        <div className="flex flex-col gap-4">
          {pinnedCodes.length > 0 && section(pinnedTitle ?? '', pinnedCodes, 'currency-pinned')}
          {section(t('walletForm.popularCurrencies'), popular)}
          {section(t('walletForm.allCurrencies'), others)}
        </div>
      )}
    </div>
  );
}

export interface CurrencyPickerSheetProps {
  open: boolean;
  onClose: () => void;
  value: CurrencyCode;
  onSelect: (code: CurrencyCode) => void;
  pinnedCodes?: readonly CurrencyCode[];
  pinnedTitle?: string;
  codeMeta?: Partial<Record<CurrencyCode, string>>;
  /** Close after a pick (default). */
  closeOnSelect?: boolean;
  title?: string;
}

/** Searchable sheet for choosing a currency from the 55-currency catalog. */
export function CurrencyPickerSheet({
  open,
  onClose,
  value,
  onSelect,
  pinnedCodes,
  pinnedTitle,
  codeMeta,
  closeOnSelect = true,
  title,
}: CurrencyPickerSheetProps): JSX.Element {
  const t = useT();
  return (
    <Sheet open={open} onClose={onClose} title={title ?? t('walletForm.pickCurrency')}>
      <CurrencyPickerList
        value={value}
        onSelect={(code) => {
          onSelect(code);
          if (closeOnSelect) onClose();
        }}
        pinnedCodes={pinnedCodes}
        pinnedTitle={pinnedTitle}
        codeMeta={codeMeta}
        resetKey={open}
      />
    </Sheet>
  );
}
