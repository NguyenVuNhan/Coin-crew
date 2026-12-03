import { useMemo, useState, type JSX } from 'react';
import {
  readRows,
  type AssetView,
  type CategoryView,
  type ImportField,
  type ImportMapping,
  type WalletDetailView,
} from '@cc/core';
import { useT } from '@cc/web-i18n';
import type { SheetCell } from '@cc/web-util/readSheetFile';
import { Button } from '@cc/web-ui/components/Button';
import { Icon } from '@cc/web-ui/components/icons';
import { InlineError, ownError } from '@cc/web-ui/components/InlineError';
import { Pill } from '@cc/web-ui/components/Pill';
import { Label } from '@cc/web-ui/components/ui/label';
import { NativeSelect, NativeSelectOption } from '@cc/web-ui/components/ui/native-select';
import type { ImportPreviewContext } from '../../lib/importPreview';
import { ImportPreviewList } from './ImportPreviewSection';

export interface ImportMappingProps {
  grid: SheetCell[][];
  headers: string[];
  mapping: ImportMapping;
  wallets: WalletDetailView[];
  categories?: CategoryView[];
  assets?: AssetView[];
  error?: string | null;
  onChange: (next: ImportMapping) => void;
  onContinue: () => void;
}

const OPTIONAL_FIELDS: readonly ImportField[] = [
  'time',
  'type',
  'currency',
  'to_wallet',
  'category',
  'asset',
  'quantity',
];

const PREVIEW_PAGE_SIZE = 10;
const UNREADABLE_SCAN_LIMIT_LINE = 21;

export function ImportMapping({
  grid,
  headers,
  mapping,
  wallets,
  categories = [],
  assets = [],
  error = null,
  onChange,
  onContinue,
}: ImportMappingProps): JSX.Element {
  const t = useT();
  const [visibleReadableCount, setVisibleReadableCount] = useState(PREVIEW_PAGE_SIZE);
  const activeWallets = useMemo(() => wallets.filter((w) => !w.archived), [wallets]);

  const setColumn = (field: ImportField, value: string) => {
    const nextCols = { ...mapping.columns };
    if (value === '') {
      delete nextCols[field];
    } else {
      nextCols[field] = Number(value);
    }
    onChange({ ...mapping, columns: nextCols });
  };

  const setAmountStyle = (style: 'signed' | 'in_out') => {
    if (style === mapping.amountStyle) return;
    const next: ImportMapping = { ...mapping, amountStyle: style };
    if (style === 'signed') {
      delete next.inColumn;
      delete next.outColumn;
    } else {
      const nextCols = { ...next.columns };
      delete nextCols.amount;
      next.columns = nextCols;
    }
    onChange(next);
  };

  const setWalletMode = (value: string) => {
    if (value === '__by_column__') {
      onChange({ ...mapping, walletForAll: null });
    } else {
      const nextCols = { ...mapping.columns };
      delete nextCols.wallet;
      onChange({ ...mapping, columns: nextCols, walletForAll: value });
    }
  };

  const hasDate = mapping.columns.date !== undefined;
  const hasAmount =
    mapping.amountStyle === 'signed'
      ? mapping.columns.amount !== undefined
      : mapping.inColumn !== undefined || mapping.outColumn !== undefined;
  const canContinue = hasDate && hasAmount;

  const { allReadable, previewUnreadable } = useMemo(() => {
    const { rows, unreadable } = readRows(grid, mapping, { headerRow: 0 });
    return {
      allReadable: rows,
      previewUnreadable: unreadable.filter((u) => u.line <= UNREADABLE_SCAN_LIMIT_LINE),
    };
  }, [grid, mapping]);

  const visibleReadable = useMemo(
    () => allReadable.slice(0, visibleReadableCount),
    [allReadable, visibleReadableCount],
  );
  const remainingReadable = allReadable.length - visibleReadable.length;

  const previewCtx = useMemo<ImportPreviewContext>(
    () => ({
      walletIdByNameKey: {},
      noWalletId: null,
      toWalletIdByFromKey: {},
      categoryIdByKey: {},
      assetIdByName: {},
      wallets,
      categories,
      assets,
      provider: 'sheet',
    }),
    [wallets, categories, assets],
  );

  const renderColumnOptions = () => (
    <>
      <NativeSelectOption value="">{t('import.noColumn')}</NativeSelectOption>
      {headers.map((h, idx) => (
        <NativeSelectOption key={idx} value={String(idx)}>
          {h || `#${idx + 1}`}
        </NativeSelectOption>
      ))}
    </>
  );

  return (
    <div className="fsl-import-mapping flex flex-col gap-5">
      {error !== null && <InlineError error={ownError(error)} />}

      <div className="rounded-xl bg-card divide-y divide-border overflow-hidden">
        <div className="flex flex-col gap-1.5 px-4 py-3">
          <Label htmlFor="import-map-date" className="text-sm font-semibold text-foreground">
            {t('import.field.date')}
          </Label>
          <NativeSelect
            id="import-map-date"
            data-testid="import-map-field-date"
            value={mapping.columns.date !== undefined ? String(mapping.columns.date) : ''}
            onChange={(e) => setColumn('date', e.target.value)}
          >
            {renderColumnOptions()}
          </NativeSelect>
        </div>

        <div className="flex flex-col gap-1.5 px-4 py-3">
          <Label htmlFor="import-map-amount-style" className="text-sm font-semibold text-foreground">
            {t('import.field.amountStyle')}
          </Label>
          <NativeSelect
            id="import-map-amount-style"
            data-testid="import-map-amount-style"
            value={mapping.amountStyle}
            onChange={(e) => setAmountStyle(e.target.value as 'signed' | 'in_out')}
          >
            <NativeSelectOption value="signed">{t('import.amountStyleSigned')}</NativeSelectOption>
            <NativeSelectOption value="in_out">{t('import.amountStyleInOut')}</NativeSelectOption>
          </NativeSelect>
        </div>

        {mapping.amountStyle === 'signed' ? (
          <div className="flex flex-col gap-1.5 px-4 py-3">
            <Label htmlFor="import-map-amount" className="text-sm font-semibold text-foreground">
              {t('import.field.amountColumn')}
            </Label>
            <NativeSelect
              id="import-map-amount"
              data-testid="import-map-field-amount"
              value={mapping.columns.amount !== undefined ? String(mapping.columns.amount) : ''}
              onChange={(e) => setColumn('amount', e.target.value)}
            >
              {renderColumnOptions()}
            </NativeSelect>
          </div>
        ) : (
          <>
            <div className="flex flex-col gap-1.5 px-4 py-3">
              <Label htmlFor="import-map-out" className="text-sm font-semibold text-foreground">
                {t('import.field.outColumn')}
              </Label>
              <NativeSelect
                id="import-map-out"
                data-testid="import-map-field-out"
                value={mapping.outColumn !== undefined ? String(mapping.outColumn) : ''}
                onChange={(e) =>
                  onChange({
                    ...mapping,
                    outColumn: e.target.value === '' ? undefined : Number(e.target.value),
                  })
                }
              >
                {renderColumnOptions()}
              </NativeSelect>
            </div>
            <div className="flex flex-col gap-1.5 px-4 py-3">
              <Label htmlFor="import-map-in" className="text-sm font-semibold text-foreground">
                {t('import.field.inColumn')}
              </Label>
              <NativeSelect
                id="import-map-in"
                data-testid="import-map-field-in"
                value={mapping.inColumn !== undefined ? String(mapping.inColumn) : ''}
                onChange={(e) =>
                  onChange({
                    ...mapping,
                    inColumn: e.target.value === '' ? undefined : Number(e.target.value),
                  })
                }
              >
                {renderColumnOptions()}
              </NativeSelect>
            </div>
          </>
        )}

        <div className="flex flex-col gap-1.5 px-4 py-3">
          <Label htmlFor="import-map-description" className="text-sm font-semibold text-foreground">
            {t('import.field.description')}
          </Label>
          <NativeSelect
            id="import-map-description"
            data-testid="import-map-field-description"
            value={mapping.columns.description !== undefined ? String(mapping.columns.description) : ''}
            onChange={(e) => setColumn('description', e.target.value)}
          >
            {renderColumnOptions()}
          </NativeSelect>
        </div>

        <div className="flex flex-col gap-1.5 px-4 py-3">
          <Label htmlFor="import-map-reference" className="text-sm font-semibold text-foreground">
            {t('import.field.reference')}
          </Label>
          <NativeSelect
            id="import-map-reference"
            data-testid="import-map-field-reference"
            value={mapping.columns.reference !== undefined ? String(mapping.columns.reference) : ''}
            onChange={(e) => setColumn('reference', e.target.value)}
          >
            {renderColumnOptions()}
          </NativeSelect>
        </div>

        <div className="flex flex-col gap-1.5 px-4 py-3">
          <Label htmlFor="import-map-wallet-mode" className="text-sm font-semibold text-foreground">
            {t('import.field.wallet')}
          </Label>
          <NativeSelect
            id="import-map-wallet-mode"
            data-testid="import-map-wallet-mode"
            value={mapping.walletForAll ?? '__by_column__'}
            onChange={(e) => setWalletMode(e.target.value)}
          >
            <NativeSelectOption value="__by_column__">{t('import.walletByColumn')}</NativeSelectOption>
            {activeWallets.map((w) => (
              <NativeSelectOption key={w.id} value={w.name}>
                {t('import.walletAllOption', { wallet: w.name })}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </div>

        {mapping.walletForAll === null && (
          <div className="flex flex-col gap-1.5 px-4 py-3">
            <Label htmlFor="import-map-wallet" className="text-sm font-semibold text-foreground">
              {t('import.field.walletColumn')}
            </Label>
            <NativeSelect
              id="import-map-wallet"
              data-testid="import-map-field-wallet"
              value={mapping.columns.wallet !== undefined ? String(mapping.columns.wallet) : ''}
              onChange={(e) => setColumn('wallet', e.target.value)}
            >
              {renderColumnOptions()}
            </NativeSelect>
          </div>
        )}
      </div>

      <details className="group flex flex-col gap-2">
        <summary className="min-h-11 px-1 flex items-center justify-between gap-2 text-sm font-semibold text-muted-foreground cursor-pointer select-none list-none [&::-webkit-details-marker]:hidden">
          <span>{t('import.mappingOptionalFold')}</span>
          <Icon
            name="chevronRight"
            size={16}
            className="text-muted-foreground transition-transform duration-150 group-open:rotate-90 motion-reduce:transition-none shrink-0"
          />
        </summary>
        <div className="rounded-xl bg-card divide-y divide-border overflow-hidden">
          {OPTIONAL_FIELDS.map((field) => (
            <div key={field} className="flex flex-col gap-1.5 px-4 py-3">
              <Label
                htmlFor={`import-map-${field}`}
                className="text-sm font-semibold text-foreground"
              >
                {t(`import.field.${field}`)}
              </Label>
              <NativeSelect
                id={`import-map-${field}`}
                data-testid={`import-map-field-${field}`}
                value={mapping.columns[field] !== undefined ? String(mapping.columns[field]) : ''}
                onChange={(e) => setColumn(field, e.target.value)}
              >
                {renderColumnOptions()}
              </NativeSelect>
            </div>
          ))}
        </div>
      </details>

      <section className="flex flex-col gap-2">
        <h2 className="m-0 px-1 text-sm font-semibold text-muted-foreground">
          {t('import.previewTitle')}
        </h2>

        {visibleReadable.length > 0 && (
          <ImportPreviewList
            rows={visibleReadable}
            ctx={previewCtx}
            rowTestId="import-map-preview-row"
          />
        )}

        {remainingReadable > 0 && (
          <Button
            variant="ghost"
            block
            data-testid="import-map-preview-more"
            onClick={() => setVisibleReadableCount((c) => c + PREVIEW_PAGE_SIZE)}
            className="text-primary"
          >
            {t('import.previewShowMore')}
          </Button>
        )}

        {previewUnreadable.length > 0 && (
          <div className="rounded-xl bg-card divide-y divide-border overflow-hidden">
            {previewUnreadable.map((u) => (
              <div
                key={u.line}
                data-testid="import-map-preview-row"
                className="flex items-center justify-between gap-3 px-4 py-3 text-sm"
              >
                <span className="truncate text-muted-foreground">{u.text}</span>
                <Pill tone="warning" className="shrink-0">
                  {t(`import.reason.${u.reason}`, { value: u.value ?? '' })}
                </Pill>
              </div>
            ))}
          </div>
        )}

        <div className="grid grid-cols-2 gap-2.5 pt-1">
          <div className="flex flex-col gap-1">
            <Label
              htmlFor="import-map-number-style"
              className="px-1 text-xs font-semibold text-muted-foreground"
            >
              {t('import.numberStyleLabel')}
            </Label>
            <NativeSelect
              id="import-map-number-style"
              data-testid="import-map-number-style"
              value={mapping.numberStyle}
              onChange={(e) =>
                onChange({
                  ...mapping,
                  numberStyle: e.target.value as ImportMapping['numberStyle'],
                })
              }
            >
              <NativeSelectOption value="vi">{t('import.numberStyleVi')}</NativeSelectOption>
              <NativeSelectOption value="en">{t('import.numberStyleEn')}</NativeSelectOption>
            </NativeSelect>
          </div>
          <div className="flex flex-col gap-1">
            <Label
              htmlFor="import-map-date-order"
              className="px-1 text-xs font-semibold text-muted-foreground"
            >
              {t('import.dateOrderLabel')}
            </Label>
            <NativeSelect
              id="import-map-date-order"
              data-testid="import-map-date-order"
              value={mapping.dateOrder}
              onChange={(e) =>
                onChange({
                  ...mapping,
                  dateOrder: e.target.value as ImportMapping['dateOrder'],
                })
              }
            >
              <NativeSelectOption value="dmy">{t('import.dateOrderDmy')}</NativeSelectOption>
              <NativeSelectOption value="ymd">{t('import.dateOrderYmd')}</NativeSelectOption>
              <NativeSelectOption value="mdy">{t('import.dateOrderMdy')}</NativeSelectOption>
            </NativeSelect>
          </div>
        </div>
      </section>

      <div className="flex flex-col gap-1.5">
        {!canContinue && (
          <p
            data-testid="import-map-hint"
            className="m-0 text-center text-xs text-muted-foreground"
          >
            {t('import.mappingNeedDateAndAmount')}
          </p>
        )}
        <Button
          variant="primary"
          block
          data-testid="import-map-continue"
          disabled={!canContinue}
          onClick={onContinue}
        >
          {t('common.continue')}
        </Button>
      </div>
    </div>
  );
}
