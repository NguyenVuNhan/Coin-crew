import { useEffect, useMemo, useState, type JSX } from 'react';
import {
  nameKey,
  type ImportAnswers,
  type ImportAssetCreate,
  type ImportCheckResult,
  type ImportUnreadable,
} from '@cc/core-capture';
import { type AssetView, type CategoryView, type ImportRow, type WalletDetailView } from '@cc/core';
import { useT } from '../../copy';
import { Button } from '@cc/web-ui/components/Button';
import { Icon } from '@cc/web-ui/components/icons';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { Sheet } from '@cc/web-ui/components/Sheet';
import { SkeletonList } from '@cc/web-ui/components/Skeleton';
import { Input } from '@cc/web-ui/components/ui/input';
import { Label } from '@cc/web-ui/components/ui/label';
import { NativeSelect, NativeSelectOption } from '@cc/web-ui/components/ui/native-select';
import { GroupedList } from '@cc/web-ui/components/GroupedList';
import { CategoryPicker } from '@cc/web-shared/components/CategoryPicker';
import { categoryIconName } from '@cc/web-shared/lib/categoryIcon';
import { formatImportCount } from '../../lib/importFormat';
import type { ImportPreviewContext } from '../../lib/importPreview';
import { ImportPreviewList } from './ImportPreviewSection';

export interface ImportCheckProps {
  rows: ImportRow[];
  unreadable: ImportUnreadable[];
  checkResult: ImportCheckResult | null;
  loading: boolean;
  checkProgress?: { checked: number; total: number };
  error: unknown;
  wallets: WalletDetailView[];
  categories: CategoryView[];
  assets: AssetView[];
  provider?: 'gemini' | 'sheet';
  onRetry: () => void;
  onCopyUnreadable: (text: string) => void;
  onSend: (rowsToSend: ImportRow[], answers: ImportAnswers) => void;
}

const FOLD_LIMIT = 4;
const PREVIEW_INITIAL_LIMIT = 10;
const UNREADABLE_VISIBLE_LIMIT = 50;

function maxDecimalsForAsset(rows: ImportRow[], assetName: string): number {
  const lower = assetName.trim().toLowerCase();
  let maxDec = -1;
  for (const row of rows) {
    if (!row.asset || row.asset.trim().toLowerCase() !== lower) continue;
    if (!row.quantity) continue;
    const normalized = row.quantity.trim().replace(',', '.');
    const dot = normalized.indexOf('.');
    const dec = dot === -1 ? 0 : normalized.slice(dot + 1).replace(/0+$/, '').length;
    if (dec > maxDec) maxDec = dec;
  }
  if (maxDec < 0) return 2;
  return Math.min(8, maxDec);
}

export function ImportCheck({
  rows,
  unreadable,
  checkResult,
  loading,
  checkProgress,
  error,
  wallets,
  categories,
  assets,
  provider = 'sheet',
  onRetry,
  onCopyUnreadable,
  onSend,
}: ImportCheckProps): JSX.Element {
  const t = useT();

  const [walletAnswers, setWalletAnswers] = useState<Record<string, string>>({});
  const [noWalletAnswer, setNoWalletAnswer] = useState<string>('');
  const [transferDestAnswers, setTransferDestAnswers] = useState<Record<string, string>>({});
  const [categoryAnswers, setCategoryAnswers] = useState<Record<string, string>>({});
  const [assetAnswers, setAssetAnswers] = useState<Record<string, string>>({});
  const [createdAssetSpecs, setCreatedAssetSpecs] = useState<Record<string, ImportAssetCreate>>({});

  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
  const [showAllPreview, setShowAllPreview] = useState(false);
  const [categorySheetTarget, setCategorySheetTarget] = useState<{
    name: string;
    nameKey: string;
    type: 'expense' | 'income';
  } | null>(null);
  const [assetSheetTarget, setAssetSheetTarget] = useState<{
    name: string;
    prevValue: string;
  } | null>(null);
  const [sheetUnit, setSheetUnit] = useState('');
  const [sheetDecimals, setSheetDecimals] = useState('2');

  useEffect(() => {
    if (!checkResult) return;
    const initWallets: Record<string, string> = {};
    for (const w of checkResult.unknown.wallets) {
      initWallets[w.nameKey] = w.suggestedWalletId ?? '';
    }
    setWalletAnswers(initWallets);
    setNoWalletAnswer('');

    const initTransfer: Record<string, string> = {};
    for (const td of checkResult.unknown.transferNoDestination) {
      initTransfer[td.fromNameKey] = td.suggestedWalletId ?? '';
    }
    setTransferDestAnswers(initTransfer);

    const initCategories: Record<string, string> = {};
    for (const c of checkResult.unknown.categories) {
      initCategories[`${c.type}:${c.nameKey}`] = c.suggestedCategoryId ?? '';
    }
    setCategoryAnswers(initCategories);

    const initAssets: Record<string, string> = {};
    for (const a of checkResult.unknown.assets) {
      initAssets[a.name] = a.suggestedAssetId ?? '';
    }
    setAssetAnswers(initAssets);
    setCreatedAssetSpecs({});
    setExpandedGroups({});
    setShowAllPreview(false);
    setCategorySheetTarget(null);
  }, [checkResult]);

  const activeWallets = useMemo(() => wallets.filter((w) => !w.archived), [wallets]);
  const activeCategories = useMemo(() => categories.filter((c) => !c.hidden), [categories]);
  const activeAssets = useMemo(() => assets.filter((a) => !a.hidden), [assets]);
  const categoriesById = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories],
  );

  const previewAssets = useMemo<AssetView[]>(() => {
    const extras: AssetView[] = [];
    for (const [assetName, spec] of Object.entries(createdAssetSpecs)) {
      if (assetAnswers[assetName] !== '__create__') continue;
      extras.push({
        id: assetName,
        name: spec.name,
        unit: spec.unit,
        groupName: spec.groupName,
        decimals: spec.decimals,
        hidden: false,
        sortOrder: 999,
        entryCount: 0,
      });
    }
    return extras.length > 0 ? [...assets, ...extras] : assets;
  }, [assets, createdAssetSpecs, assetAnswers]);

  const previewCtx = useMemo<ImportPreviewContext>(
    () => ({
      walletIdByNameKey: walletAnswers,
      noWalletId: noWalletAnswer || null,
      toWalletIdByFromKey: transferDestAnswers,
      categoryIdByKey: categoryAnswers,
      assetIdByName: assetAnswers,
      wallets,
      categories,
      assets: previewAssets,
      provider,
    }),
    [
      walletAnswers,
      noWalletAnswer,
      transferDestAnswers,
      categoryAnswers,
      assetAnswers,
      wallets,
      categories,
      previewAssets,
      provider,
    ],
  );

  const creatingCategoryKeys = useMemo(() => {
    const set = new Set<string>();
    for (const [k, v] of Object.entries(categoryAnswers)) {
      if (v === '__create__') set.add(k);
    }
    return set;
  }, [categoryAnswers]);

  const duplicateLines = useMemo(() => {
    const set = new Set<number>();
    if (checkResult) {
      for (const r of checkResult.rows) {
        if (r.status === 'duplicate') set.add(r.line);
      }
    }
    return set;
  }, [checkResult]);

  const walletDisplayByKey = useMemo(() => {
    const map = new Map<string, string>();
    if (checkResult) {
      for (const w of checkResult.unknown.wallets) {
        map.set(w.nameKey, w.name);
      }
    }
    for (const row of rows) {
      if (row.wallet) {
        const k = nameKey(row.wallet);
        if (k && !map.has(k)) map.set(k, row.wallet.trim());
      }
      if (row.toWallet) {
        const k = nameKey(row.toWallet);
        if (k && !map.has(k)) map.set(k, row.toWallet.trim());
      }
    }
    return map;
  }, [checkResult, rows]);

  if (loading || (!checkResult && !error)) {
    const checked = checkProgress?.checked ?? 0;
    const total = checkProgress?.total || rows.length;
    const pct = total > 0 ? Math.min(100, Math.round((checked / total) * 100)) : 0;
    const progressLabel =
      total > 0
        ? t('import.checkingProgress', {
            checked: formatImportCount(checked),
            total: formatImportCount(total),
          })
        : t('import.checkingLabel');

    return (
      <div className="fsl-import-check-loading flex flex-col gap-4" data-testid="import-check-progress">
        <div className="rounded-xl bg-card p-5 flex flex-col gap-3">
          <div className="text-sm font-semibold text-foreground tabular-nums" aria-live="polite">
            {progressLabel}
          </div>
          <div
            role="progressbar"
            aria-label={t('import.checkingLabel')}
            aria-valuenow={pct}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuetext={
              total > 0
                ? `${formatImportCount(checked)} / ${formatImportCount(total)}`
                : undefined
            }
            className="h-2 w-full rounded-full bg-muted overflow-hidden"
          >
            <div
              className="h-full rounded-full bg-primary transition-all duration-150 motion-reduce:transition-none"
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>
        <SkeletonList rows={3} />
      </div>
    );
  }

  if (error) {
    return <InlineError error={error} onRetry={onRetry} />;
  }

  if (!checkResult) {
    return <SkeletonList rows={4} />;
  }

  const statusByLine = new Map(checkResult.rows.map((r) => [r.line, r.status]));
  let newCount = 0;
  let duplicateCount = 0;
  let seenCount = 0;
  for (const r of checkResult.rows) {
    if (r.status === 'new') newCount++;
    else if (r.status === 'duplicate') duplicateCount++;
    else if (r.status === 'seen' || r.status === 'in_file_repeat') seenCount++;
  }

  const sendableRows = rows.filter((row) => {
    const status = statusByLine.get(row.line);
    return status === undefined || status === 'new' || status === 'duplicate';
  });

  // Repeats within the file count too: with the reference lost, two identical payments look like one.
  const changedReferenceCount = rows.filter(
    (row) => row.warnings.includes('reference_mangled') && statusByLine.get(row.line) !== 'seen',
  ).length;

  const { unknown, allowance } = checkResult;
  const sortedWallets = [...unknown.wallets].sort((a, b) => b.count - a.count);
  const sortedTransfers = [...unknown.transferNoDestination].sort((a, b) => b.count - a.count);
  const sortedCategories = [...unknown.categories].sort((a, b) => b.count - a.count);
  const sortedAssets = [...unknown.assets].sort((a, b) => b.count - a.count);

  const hasQuestions =
    sortedWallets.length > 0 ||
    unknown.noWalletCount > 0 ||
    sortedTransfers.length > 0 ||
    sortedCategories.length > 0 ||
    sortedAssets.length > 0;

  const effectiveLeft = Math.max(0, Math.min(allowance.userLeft, allowance.appLeft));
  const totalToSend = sendableRows.length;
  const overLimit = totalToSend > effectiveLeft;
  const countToSend = overLimit ? effectiveLeft : totalToSend;

  // Rows (not wallet names) whose source wallet is still unanswered; destination-only names don't count.
  const knownWalletKeys = new Set(sortedWallets.map((w) => w.nameKey));
  const needWalletLaterCount = sendableRows.filter((r) => {
    const raw = r.wallet?.trim();
    if (!raw) return !noWalletAnswer;
    const key = nameKey(raw);
    return knownWalletKeys.has(key) && !walletAnswers[key];
  }).length;

  const openAssetSheet = (assetName: string, prevValue: string) => {
    const existing = createdAssetSpecs[assetName];
    const defaultDec = existing?.decimals ?? maxDecimalsForAsset(rows, assetName);
    const defaultUnit = existing?.unit ?? t('import.defaultAssetFundUnit');
    setSheetUnit(defaultUnit);
    setSheetDecimals(String(defaultDec));
    setAssetSheetTarget({ name: assetName, prevValue });
  };

  const handleCloseAssetSheet = () => {
    if (assetSheetTarget && !createdAssetSpecs[assetSheetTarget.name]) {
      setAssetAnswers((prev) => ({
        ...prev,
        [assetSheetTarget.name]: assetSheetTarget.prevValue,
      }));
    }
    setAssetSheetTarget(null);
  };

  const handleConfirmAssetSheet = () => {
    if (!assetSheetTarget) return;
    const parsedDec = Number.parseInt(sheetDecimals, 10);
    const decimals = Number.isFinite(parsedDec) ? Math.max(0, Math.min(8, parsedDec)) : 2;
    const unit = sheetUnit.trim() || t('import.defaultAssetUnit');
    setCreatedAssetSpecs((prev) => ({
      ...prev,
      [assetSheetTarget.name]: {
        name: assetSheetTarget.name,
        unit,
        decimals,
        groupName: t('import.defaultAssetGroup'),
      },
    }));
    setAssetAnswers((prev) => ({
      ...prev,
      [assetSheetTarget.name]: '__create__',
    }));
    setAssetSheetTarget(null);
  };

  const buildAnswers = (): ImportAnswers => {
    const investmentWalletKeys = new Set<string>();
    for (const row of rows) {
      if ((row.type === 'buy' || row.type === 'sell') && row.wallet?.trim()) {
        const key = nameKey(row.wallet);
        if (key) investmentWalletKeys.add(key);
      }
    }

    const wOut: ImportAnswers['wallets'] = {};
    for (const w of unknown.wallets) {
      const val = walletAnswers[w.nameKey];
      if (!val) continue;
      if (val === '__create__') {
        wOut[w.nameKey] = {
          create: {
            name: w.name,
            ...(investmentWalletKeys.has(w.nameKey) ? { kind: 'investment' } : {}),
          },
        };
      } else {
        wOut[w.nameKey] = val;
      }
    }

    const tdOut: Record<string, string> = {};
    for (const [k, v] of Object.entries(transferDestAnswers)) {
      if (v) tdOut[k] = v;
    }

    const cOut: ImportAnswers['categories'] = {};
    for (const c of unknown.categories) {
      const key = `${c.type}:${c.nameKey}`;
      const val = categoryAnswers[key];
      if (!val) continue;
      if (val === '__create__') {
        cOut[key] = { create: { name: c.name, type: c.type } };
      } else {
        cOut[key] = val;
      }
    }

    const aOut: ImportAnswers['assets'] = {};
    for (const a of unknown.assets) {
      const val = assetAnswers[a.name];
      if (!val) continue;
      if (val === '__create__') {
        aOut[a.name] = {
          create: createdAssetSpecs[a.name] ?? {
            name: a.name,
            unit: t('import.defaultAssetUnit'),
            decimals: maxDecimalsForAsset(rows, a.name),
            groupName: t('import.defaultAssetGroup'),
          },
        };
      } else {
        aOut[a.name] = val;
      }
    }

    return {
      wallets: wOut,
      noWallet: noWalletAnswer || null,
      transferDestinations: tdOut,
      categories: cOut,
      assets: aOut,
    };
  };

  const handleCopyUnreadable = () => {
    const lines = unreadable.map((u) => {
      const reason = t(`import.reason.${u.reason}`, { value: u.value ?? '' });
      return `${t('import.lineNumber', { line: u.line })} · ${reason} · ${u.text}`;
    });
    onCopyUnreadable(lines.join('\n'));
  };

  const handleSendClick = () => {
    const slice = overLimit ? sendableRows.slice(0, effectiveLeft) : sendableRows;
    onSend(slice, buildAnswers());
  };

  const visibleWallets = expandedGroups.wallets
    ? sortedWallets
    : sortedWallets.slice(0, FOLD_LIMIT);
  const hiddenWalletsCount = sortedWallets.length - visibleWallets.length;

  const visibleTransfers = expandedGroups.transfers
    ? sortedTransfers
    : sortedTransfers.slice(0, FOLD_LIMIT);
  const hiddenTransfersCount = sortedTransfers.length - visibleTransfers.length;

  const visibleCategories = expandedGroups.categories
    ? sortedCategories
    : sortedCategories.slice(0, FOLD_LIMIT);
  const hiddenCategoriesCount = sortedCategories.length - visibleCategories.length;

  const visibleAssets = expandedGroups.assets
    ? sortedAssets
    : sortedAssets.slice(0, FOLD_LIMIT);
  const hiddenAssetsCount = sortedAssets.length - visibleAssets.length;

  const visibleUnreadable = unreadable.slice(0, UNREADABLE_VISIBLE_LIMIT);
  const hiddenUnreadableCount = unreadable.length - visibleUnreadable.length;

  return (
    <div className="fsl-import-check flex flex-col gap-5">
      <div className="grid grid-cols-3 gap-2">
        <div
          data-testid="import-count-new"
          className="rounded-xl bg-card p-3.5 flex flex-col gap-0.5"
        >
          <span className="text-xl font-bold text-foreground tabular-nums">
            {formatImportCount(newCount)}
          </span>
          <span className="text-xs text-muted-foreground">{t('import.countNew')}</span>
        </div>
        <div
          data-testid="import-count-duplicate"
          className="rounded-xl bg-card p-3.5 flex flex-col gap-0.5"
        >
          <span className="text-xl font-bold text-foreground tabular-nums">
            {formatImportCount(duplicateCount)}
          </span>
          <span className="text-xs text-muted-foreground">{t('import.countDuplicate')}</span>
        </div>
        <div
          data-testid="import-count-unreadable"
          className="rounded-xl bg-card p-3.5 flex flex-col gap-0.5"
        >
          <span className="text-xl font-bold text-foreground tabular-nums">
            {formatImportCount(unreadable.length)}
          </span>
          <span className="text-xs text-muted-foreground">{t('import.countUnreadable')}</span>
        </div>
      </div>

      {seenCount > 0 && (
        <p className="m-0 px-1 text-sm text-muted-foreground tabular-nums">
          {t('import.countSeen', { count: formatImportCount(seenCount) })}
        </p>
      )}

      {changedReferenceCount > 0 && (
        <div
          data-testid="import-reference-changed"
          className="rounded-xl bg-secondary text-secondary-foreground px-4 py-3 flex items-start gap-2 text-sm"
        >
          <Icon name="info" size={18} className="mt-px shrink-0" />
          <div className="flex flex-col gap-0.5">
            <p className="m-0 font-semibold tabular-nums">
              {t('import.referenceChanged', { count: formatImportCount(changedReferenceCount) })}
            </p>
            <p className="m-0">{t('import.referenceChangedNote')}</p>
          </div>
        </div>
      )}

      {sendableRows.length > 0 && (
        <section className="flex flex-col gap-2" data-testid="import-check-preview">
          <h2 className="m-0 px-1 text-sm font-semibold text-muted-foreground">
            {t('import.previewTitle')}
          </h2>
          <ImportPreviewList
            rows={
              showAllPreview
                ? sendableRows
                : sendableRows.slice(0, PREVIEW_INITIAL_LIMIT)
            }
            ctx={previewCtx}
            rowTestId="import-check-preview-row"
            duplicateLines={duplicateLines}
            creatingCategoryKeys={creatingCategoryKeys}
          />
          {!showAllPreview && sendableRows.length > PREVIEW_INITIAL_LIMIT && (
            <Button
              variant="ghost"
              block
              data-testid="import-check-preview-show-all"
              onClick={() => setShowAllPreview(true)}
              className="text-primary"
            >
              {t('import.previewShowAll', {
                count: formatImportCount(sendableRows.length),
              })}
            </Button>
          )}
        </section>
      )}

      {hasQuestions && (
        <section className="flex flex-col gap-4">
          <h2 className="m-0 px-1 text-sm font-semibold text-muted-foreground">
            {t('import.questionsTitle')}
          </h2>

          {sortedWallets.length > 0 && (
            <div className="flex flex-col gap-1.5" data-testid="import-group-wallets">
              <h3 className="m-0 px-1 text-xs font-semibold text-muted-foreground tabular-nums">
                {t('import.groupWallets', { count: formatImportCount(sortedWallets.length) })}
              </h3>
              <GroupedList>
                {visibleWallets.map((w) => (
                  <div key={w.nameKey} className="flex flex-col gap-1.5 px-4 py-3">
                    <div className="flex flex-col gap-0.5">
                      <Label
                        htmlFor={`import-q-wallet-${w.nameKey}`}
                        className="text-sm font-semibold text-foreground"
                      >
                        {t('import.questionWalletLabel', { name: w.name })}
                      </Label>
                      <span className="text-xs text-muted-foreground tabular-nums">
                        {t('import.rowCount', { count: formatImportCount(w.count) })}
                      </span>
                    </div>
                    <NativeSelect
                      id={`import-q-wallet-${w.nameKey}`}
                      data-testid={`import-question-wallet-${w.nameKey}`}
                      value={walletAnswers[w.nameKey] ?? ''}
                      onChange={(e) =>
                        setWalletAnswers((prev) => ({ ...prev, [w.nameKey]: e.target.value }))
                      }
                    >
                      <NativeSelectOption value="">{t('import.leaveForLater')}</NativeSelectOption>
                      <NativeSelectOption value="__create__">
                        {t('import.createWalletOption', { name: w.name })}
                      </NativeSelectOption>
                      {activeWallets.map((wallet) => (
                        <NativeSelectOption key={wallet.id} value={wallet.id}>
                          {wallet.name}
                        </NativeSelectOption>
                      ))}
                    </NativeSelect>
                  </div>
                ))}
                {hiddenWalletsCount > 0 && (
                  <div className="px-4 py-1.5">
                    <Button
                      variant="ghost"
                      block
                      data-testid="import-show-more-wallets"
                      onClick={() => setExpandedGroups((prev) => ({ ...prev, wallets: true }))}
                      className="text-primary"
                    >
                      {t('import.showMoreQuestions', {
                        count: formatImportCount(hiddenWalletsCount),
                      })}
                    </Button>
                  </div>
                )}
              </GroupedList>
            </div>
          )}

          {unknown.noWalletCount > 0 && (
            <div className="flex flex-col gap-1.5" data-testid="import-group-no-wallet">
              <h3 className="m-0 px-1 text-xs font-semibold text-muted-foreground">
                {t('import.groupNoWallet')}
              </h3>
              <div className="rounded-xl bg-card px-4 py-3 flex flex-col gap-1.5">
                <div className="flex flex-col gap-0.5">
                  <Label
                    htmlFor="import-q-no-wallet"
                    className="text-sm font-semibold text-foreground"
                  >
                    {t('import.questionNoWallet', {
                      count: formatImportCount(unknown.noWalletCount),
                    })}
                  </Label>
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {t('import.rowCount', { count: formatImportCount(unknown.noWalletCount) })}
                  </span>
                </div>
                <NativeSelect
                  id="import-q-no-wallet"
                  data-testid="import-question-no-wallet"
                  value={noWalletAnswer}
                  onChange={(e) => setNoWalletAnswer(e.target.value)}
                >
                  <NativeSelectOption value="">{t('import.leaveForLater')}</NativeSelectOption>
                  {activeWallets.map((wallet) => (
                    <NativeSelectOption key={wallet.id} value={wallet.id}>
                      {wallet.name}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </div>
            </div>
          )}

          {sortedTransfers.length > 0 && (
            <div className="flex flex-col gap-1.5" data-testid="import-group-transfers">
              <h3 className="m-0 px-1 text-xs font-semibold text-muted-foreground tabular-nums">
                {t('import.groupTransfers', { count: formatImportCount(sortedTransfers.length) })}
              </h3>
              <GroupedList>
                {visibleTransfers.map((td) => {
                  const displayName = walletDisplayByKey.get(td.fromNameKey) ?? td.fromNameKey;
                  return (
                    <div key={td.fromNameKey} className="flex flex-col gap-1.5 px-4 py-3">
                      <div className="flex flex-col gap-0.5">
                        <Label
                          htmlFor={`import-q-transfer-${td.fromNameKey}`}
                          className="text-sm font-semibold text-foreground"
                        >
                          {t('import.questionTransferDestLabel', { name: displayName })}
                        </Label>
                        <span className="text-xs text-muted-foreground tabular-nums">
                          {t('import.rowCount', { count: formatImportCount(td.count) })}
                        </span>
                      </div>
                      <NativeSelect
                        id={`import-q-transfer-${td.fromNameKey}`}
                        data-testid={`import-question-transfer-${td.fromNameKey}`}
                        value={transferDestAnswers[td.fromNameKey] ?? ''}
                        onChange={(e) =>
                          setTransferDestAnswers((prev) => ({
                            ...prev,
                            [td.fromNameKey]: e.target.value,
                          }))
                        }
                      >
                        <NativeSelectOption value="">{t('import.leaveForLater')}</NativeSelectOption>
                        {activeWallets.map((wallet) => (
                          <NativeSelectOption key={wallet.id} value={wallet.id}>
                            {wallet.name}
                          </NativeSelectOption>
                        ))}
                      </NativeSelect>
                    </div>
                  );
                })}
                {hiddenTransfersCount > 0 && (
                  <div className="px-4 py-1.5">
                    <Button
                      variant="ghost"
                      block
                      data-testid="import-show-more-transfers"
                      onClick={() => setExpandedGroups((prev) => ({ ...prev, transfers: true }))}
                      className="text-primary"
                    >
                      {t('import.showMoreQuestions', {
                        count: formatImportCount(hiddenTransfersCount),
                      })}
                    </Button>
                  </div>
                )}
              </GroupedList>
            </div>
          )}

          {sortedCategories.length > 0 && (
            <div className="flex flex-col gap-1.5" data-testid="import-group-categories">
              <h3 className="m-0 px-1 text-xs font-semibold text-muted-foreground tabular-nums">
                {t('import.groupCategories', { count: formatImportCount(sortedCategories.length) })}
              </h3>
              <GroupedList>
                {visibleCategories.map((c) => {
                  const key = `${c.type}:${c.nameKey}`;
                  const selectedVal = categoryAnswers[key] ?? '';
                  const chosenCat =
                    selectedVal && selectedVal !== '__create__'
                      ? categoriesById.get(selectedVal)
                      : undefined;
                  const catLabel =
                    c.type === 'expense'
                      ? t('import.questionCategoryExpense', { name: c.name })
                      : t('import.questionCategoryIncome', { name: c.name });
                  return (
                    <div key={key} className="flex flex-col gap-1.5 px-4 py-3">
                      <div className="flex flex-col gap-0.5">
                        <Label
                          htmlFor={`import-q-cat-${key}`}
                          className="text-sm font-semibold text-foreground"
                        >
                          {catLabel}
                        </Label>
                        <span className="text-xs text-muted-foreground tabular-nums">
                          {t('import.rowCount', { count: formatImportCount(c.count) })}
                        </span>
                      </div>
                      <button
                        type="button"
                        id={`import-q-cat-${key}`}
                        data-testid={`import-question-category-${c.type}-${c.nameKey}`}
                        onClick={() =>
                          setCategorySheetTarget({
                            name: c.name,
                            nameKey: c.nameKey,
                            type: c.type,
                          })
                        }
                        className="min-h-11 w-full rounded-xl border border-input bg-card px-3 py-2 flex items-center justify-between gap-2 text-left text-base text-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring transition-colors motion-reduce:transition-none cursor-pointer"
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          {chosenCat ? (
                            <>
                              <span className="size-7 rounded-lg bg-secondary text-secondary-foreground flex items-center justify-center shrink-0">
                                <Icon
                                  name={categoryIconName(chosenCat.icon, c.type)}
                                  size={16}
                                />
                              </span>
                              <span className="truncate font-medium text-foreground">
                                {chosenCat.name}
                              </span>
                            </>
                          ) : selectedVal === '__create__' ? (
                            <>
                              <Icon name="plus" size={16} className="shrink-0 text-primary" />
                              <span className="truncate font-medium text-foreground">
                                {t('import.createCategoryOption', { name: c.name })}
                              </span>
                            </>
                          ) : (
                            <span className="truncate text-muted-foreground">
                              {t('import.leaveForLater')}
                            </span>
                          )}
                        </span>
                        <Icon
                          name="chevronRight"
                          size={18}
                          className="shrink-0 text-muted-foreground"
                        />
                      </button>
                    </div>
                  );
                })}
                {hiddenCategoriesCount > 0 && (
                  <div className="px-4 py-1.5">
                    <Button
                      variant="ghost"
                      block
                      data-testid="import-show-more-categories"
                      onClick={() => setExpandedGroups((prev) => ({ ...prev, categories: true }))}
                      className="text-primary"
                    >
                      {t('import.showMoreQuestions', {
                        count: formatImportCount(hiddenCategoriesCount),
                      })}
                    </Button>
                  </div>
                )}
              </GroupedList>
            </div>
          )}

          {sortedAssets.length > 0 && (
            <div className="flex flex-col gap-1.5" data-testid="import-group-assets">
              <h3 className="m-0 px-1 text-xs font-semibold text-muted-foreground tabular-nums">
                {t('import.groupAssets', { count: formatImportCount(sortedAssets.length) })}
              </h3>
              <GroupedList>
                {visibleAssets.map((a) => {
                  const spec = createdAssetSpecs[a.name];
                  const createLabel = spec
                    ? t('import.createAssetConfigured', {
                        name: a.name,
                        unit: spec.unit,
                        decimals: spec.decimals,
                      })
                    : t('import.createAssetOption', { name: a.name });
                  return (
                    <div key={a.name} className="flex flex-col gap-1.5 px-4 py-3">
                      <div className="flex flex-col gap-0.5">
                        <Label
                          htmlFor={`import-q-asset-${a.name}`}
                          className="text-sm font-semibold text-foreground"
                        >
                          {t('import.questionAssetLabel', { name: a.name })}
                        </Label>
                        <span className="text-xs text-muted-foreground tabular-nums">
                          {t('import.rowCount', { count: formatImportCount(a.count) })}
                        </span>
                      </div>
                      <NativeSelect
                        id={`import-q-asset-${a.name}`}
                        data-testid={`import-question-asset-${a.name}`}
                        value={assetAnswers[a.name] ?? ''}
                        onChange={(e) => {
                          const nextVal = e.target.value;
                          const prevVal = assetAnswers[a.name] ?? '';
                          setAssetAnswers((prev) => ({ ...prev, [a.name]: nextVal }));
                          if (nextVal === '__create__') {
                            openAssetSheet(a.name, prevVal);
                          }
                        }}
                      >
                        <NativeSelectOption value="">{t('import.leaveForLater')}</NativeSelectOption>
                        <NativeSelectOption value="__create__">{createLabel}</NativeSelectOption>
                        {activeAssets.map((asset) => (
                          <NativeSelectOption key={asset.id} value={asset.id}>
                            {asset.name}
                          </NativeSelectOption>
                        ))}
                      </NativeSelect>
                    </div>
                  );
                })}
                {hiddenAssetsCount > 0 && (
                  <div className="px-4 py-1.5">
                    <Button
                      variant="ghost"
                      block
                      data-testid="import-show-more-assets"
                      onClick={() => setExpandedGroups((prev) => ({ ...prev, assets: true }))}
                      className="text-primary"
                    >
                      {t('import.showMoreQuestions', {
                        count: formatImportCount(hiddenAssetsCount),
                      })}
                    </Button>
                  </div>
                )}
              </GroupedList>
            </div>
          )}
        </section>
      )}

      {unreadable.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="m-0 px-1 text-sm font-semibold text-muted-foreground">
            {t('import.unreadableTitle')}
          </h2>
          <GroupedList>
            {visibleUnreadable.map((u) => {
              const reasonText = t(`import.reason.${u.reason}`, { value: u.value ?? '' });
              return (
                <div
                  key={u.line}
                  data-testid="import-unreadable-row"
                  className="px-4 py-3 flex flex-col gap-0.5"
                >
                  <div className="text-sm text-foreground">
                    <span className="tabular-nums">
                      {t('import.lineNumber', { line: u.line })}
                    </span>
                    {' · '}
                    <strong>{reasonText}</strong>
                  </div>
                  {u.text && (
                    <div className="text-xs text-muted-foreground break-words">{u.text}</div>
                  )}
                </div>
              );
            })}
            {hiddenUnreadableCount > 0 && (
              <div
                data-testid="import-unreadable-more"
                className="px-4 py-3 text-xs font-medium text-muted-foreground tabular-nums"
              >
                {t('import.unreadableMore', {
                  count: formatImportCount(hiddenUnreadableCount),
                })}
              </div>
            )}
          </GroupedList>
          <Button
            variant="ghost"
            data-testid="import-copy-unreadable"
            onClick={handleCopyUnreadable}
            className="self-start text-primary"
          >
            <Icon name="copy" size={16} />
            <span>{t('import.copyUnreadable')}</span>
          </Button>
        </section>
      )}

      <div className="flex flex-col gap-2">
        {overLimit ? (
          <div className="rounded-xl bg-warning-soft text-warning-foreground px-4 py-3 text-sm font-medium flex items-center gap-2">
            <Icon name="clock" size={18} className="shrink-0" />
            <span>
              {t('import.allowanceExceeded', { left: formatImportCount(effectiveLeft) })}
            </span>
          </div>
        ) : (
          <p className="m-0 px-1 text-xs text-muted-foreground tabular-nums">
            {t('import.allowanceLeft', { count: formatImportCount(effectiveLeft) })}
          </p>
        )}

        {needWalletLaterCount > 0 && (
          <p
            data-testid="import-need-wallet-note"
            className="m-0 px-1 text-xs text-muted-foreground tabular-nums"
          >
            {t('import.needWalletLaterNote', {
              count: formatImportCount(needWalletLaterCount),
            })}
          </p>
        )}

        <Button
          variant="primary"
          block
          data-testid="import-send"
          disabled={countToSend === 0}
          onClick={handleSendClick}
        >
          {overLimit
            ? t('import.sendFirstN', { count: formatImportCount(effectiveLeft) })
            : t('import.sendToInbox', { count: formatImportCount(totalToSend) })}
        </Button>
        <p className="m-0 text-center text-xs text-muted-foreground">
          {t('import.noBalanceChangeNote')}
        </p>
      </div>

      <Sheet
        open={categorySheetTarget !== null}
        onClose={() => setCategorySheetTarget(null)}
        title={
          categorySheetTarget
            ? categorySheetTarget.type === 'expense'
              ? t('import.questionCategoryExpense', { name: categorySheetTarget.name })
              : t('import.questionCategoryIncome', { name: categorySheetTarget.name })
            : ''
        }
      >
        {categorySheetTarget && (() => {
          const activeKey = `${categorySheetTarget.type}:${categorySheetTarget.nameKey}`;
          const currentVal = categoryAnswers[activeKey] ?? '';
          const pickedCategoryId =
            currentVal && currentVal !== '__create__' ? currentVal : null;
          return (
            <div
              data-testid="import-category-sheet"
              className="flex flex-col gap-4"
            >
              <CategoryPicker
                type={categorySheetTarget.type}
                categories={activeCategories}
                recentIds={[]}
                value={pickedCategoryId}
                onChange={(categoryId) => {
                  setCategoryAnswers((prev) => ({ ...prev, [activeKey]: categoryId }));
                  setCategorySheetTarget(null);
                }}
              />
              <div className="flex flex-col gap-2 pt-1">
                <Button
                  variant="secondary"
                  block
                  data-testid="import-category-create"
                  onClick={() => {
                    setCategoryAnswers((prev) => ({ ...prev, [activeKey]: '__create__' }));
                    setCategorySheetTarget(null);
                  }}
                >
                  {t('import.createCategoryOption', { name: categorySheetTarget.name })}
                </Button>
                <Button
                  variant="ghost"
                  block
                  data-testid="import-category-later"
                  onClick={() => {
                    setCategoryAnswers((prev) => ({ ...prev, [activeKey]: '' }));
                    setCategorySheetTarget(null);
                  }}
                >
                  {t('import.leaveForLater')}
                </Button>
              </div>
            </div>
          );
        })()}
      </Sheet>

      <Sheet
        open={assetSheetTarget !== null}
        onClose={handleCloseAssetSheet}
        title={
          assetSheetTarget
            ? t('import.createAssetTitle', { name: assetSheetTarget.name })
            : ''
        }
      >
        <div
          data-testid="import-create-asset-sheet"
          className="flex flex-col gap-4"
        >
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="import-asset-unit" className="text-sm font-semibold text-foreground">
              {t('import.createAssetUnit')}
            </Label>
            <Input
              id="import-asset-unit"
              data-testid="import-asset-unit-input"
              type="text"
              value={sheetUnit}
              onChange={(e) => setSheetUnit(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label
              htmlFor="import-asset-decimals"
              className="text-sm font-semibold text-foreground"
            >
              {t('import.createAssetDecimals')}
            </Label>
            <Input
              id="import-asset-decimals"
              data-testid="import-asset-decimals-input"
              type="number"
              inputMode="numeric"
              min={0}
              max={8}
              value={sheetDecimals}
              onChange={(e) => setSheetDecimals(e.target.value)}
            />
          </div>
          <Button
            variant="primary"
            block
            data-testid="import-asset-confirm"
            onClick={handleConfirmAssetSheet}
          >
            {t('import.createAssetConfirm')}
          </Button>
        </div>
      </Sheet>
    </div>
  );
}
