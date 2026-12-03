import { Label } from '@cc/web-ui/components/ui/label';
import { NativeSelect, NativeSelectOption } from '@cc/web-ui/components/ui/native-select';
import { useEffect, useMemo, useState, type JSX } from 'react';
import {
  type AssetView,
  type CategoryView,
  type ImportAnswers,
  type ImportCheckResult,
  type ImportRow,
  type ImportUnreadable,
  type WalletDetailView,
} from '@cc/core';
import { useT } from '@cc/web-i18n';
import { Button } from '@cc/web-ui/components/Button';
import { Icon } from '@cc/web-ui/components/icons';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { SkeletonList } from '@cc/web-ui/components/Skeleton';

export interface ImportCheckProps {
  rows: ImportRow[];
  unreadable: ImportUnreadable[];
  checkResult: ImportCheckResult | null;
  loading: boolean;
  error: unknown;
  wallets: WalletDetailView[];
  categories: CategoryView[];
  assets: AssetView[];
  onRetry: () => void;
  onCopyUnreadable: (text: string) => void;
  onSend: (rowsToSend: ImportRow[], answers: ImportAnswers) => void;
}

const SELECT_CLASS =
  'min-h-11 max-w-[200px] rounded-full border border-input bg-card px-3 text-base text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

export function ImportCheck({
  rows,
  unreadable,
  checkResult,
  loading,
  error,
  wallets,
  categories,
  assets,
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
  }, [checkResult]);

  const activeWallets = useMemo(() => wallets.filter((w) => !w.archived), [wallets]);
  const activeCategories = useMemo(() => categories.filter((c) => !c.hidden), [categories]);
  const activeAssets = useMemo(() => assets.filter((a) => !a.hidden), [assets]);

  if (loading) {
    return <SkeletonList rows={4} />;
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

  const { unknown, allowance } = checkResult;
  const hasQuestions =
    unknown.wallets.length > 0 ||
    unknown.noWalletCount > 0 ||
    unknown.transferNoDestination.length > 0 ||
    unknown.categories.length > 0 ||
    unknown.assets.length > 0;

  const effectiveLeft = Math.max(0, Math.min(allowance.userLeft, allowance.appLeft));
  const totalToSend = sendableRows.length;
  const overLimit = totalToSend > effectiveLeft;
  const countToSend = overLimit ? effectiveLeft : totalToSend;

  const buildAnswers = (): ImportAnswers => {
    const wOut: Record<string, string> = {};
    for (const [k, v] of Object.entries(walletAnswers)) {
      if (v) wOut[k] = v;
    }

    const tdOut: Record<string, string> = {};
    for (const [k, v] of Object.entries(transferDestAnswers)) {
      if (v) tdOut[k] = v;
    }

    const cOut: Record<string, string> = {};
    for (const c of unknown.categories) {
      const val = categoryAnswers[`${c.type}:${c.nameKey}`];
      if (val) cOut[c.nameKey] = val;
    }

    const aOut: ImportAnswers['assets'] = {};
    for (const a of unknown.assets) {
      const val = assetAnswers[a.name];
      if (!val) continue;
      if (val === '__create__') {
        aOut[a.name] = {
          create: {
            name: a.name,
            unit: 'đv',
            decimals: 2,
            groupName: 'Khác',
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

  return (
    <div className="fsl-import-check flex flex-col gap-5">
      <div className="grid grid-cols-3 gap-2">
        <div
          data-testid="import-count-new"
          className="rounded-xl bg-card p-3.5 flex flex-col gap-0.5"
        >
          <span className="text-xl font-bold text-foreground tabular-nums">{newCount}</span>
          <span className="text-xs text-muted-foreground">{t('import.countNew')}</span>
        </div>
        <div
          data-testid="import-count-duplicate"
          className="rounded-xl bg-card p-3.5 flex flex-col gap-0.5"
        >
          <span className="text-xl font-bold text-foreground tabular-nums">{duplicateCount}</span>
          <span className="text-xs text-muted-foreground">{t('import.countDuplicate')}</span>
        </div>
        <div
          data-testid="import-count-unreadable"
          className="rounded-xl bg-card p-3.5 flex flex-col gap-0.5"
        >
          <span className="text-xl font-bold text-foreground tabular-nums">
            {unreadable.length}
          </span>
          <span className="text-xs text-muted-foreground">{t('import.countUnreadable')}</span>
        </div>
      </div>

      {seenCount > 0 && (
        <p className="m-0 px-1 text-sm text-muted-foreground tabular-nums">
          {t('import.countSeen', { count: seenCount })}
        </p>
      )}

      {hasQuestions && (
        <section className="flex flex-col gap-3">
          <h2 className="m-0 px-1 text-sm font-semibold text-muted-foreground">
            {t('import.questionsTitle')}
          </h2>

          {unknown.wallets.length > 0 && (
            <div className="rounded-xl bg-card divide-y divide-border overflow-hidden">
              {unknown.wallets.map((w) => (
                <div
                  key={w.nameKey}
                  className="flex items-center justify-between gap-3 min-h-14 px-4 py-2.5"
                >
                  <Label
                    htmlFor={`import-q-wallet-${w.nameKey}`}
                    className="text-sm font-medium text-foreground min-w-0"
                  >
                    {t('import.questionWallet', { name: w.name, count: w.count })}
                  </Label>
                  <NativeSelect
                    id={`import-q-wallet-${w.nameKey}`}
                    data-testid={`import-question-wallet-${w.nameKey}`}
                    value={walletAnswers[w.nameKey] ?? ''}
                    onChange={(e) =>
                      setWalletAnswers((prev) => ({ ...prev, [w.nameKey]: e.target.value }))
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
              ))}
            </div>
          )}

          {unknown.noWalletCount > 0 && (
            <div className="rounded-xl bg-card px-4 py-2.5 flex items-center justify-between gap-3 min-h-14">
              <Label
                htmlFor="import-q-no-wallet"
                className="text-sm font-medium text-foreground min-w-0"
              >
                {t('import.questionNoWallet', { count: unknown.noWalletCount })}
              </Label>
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
          )}

          {unknown.transferNoDestination.length > 0 && (
            <div className="rounded-xl bg-card divide-y divide-border overflow-hidden">
              {unknown.transferNoDestination.map((td) => (
                <div
                  key={td.fromNameKey}
                  className="flex items-center justify-between gap-3 min-h-14 px-4 py-2.5"
                >
                  <Label
                    htmlFor={`import-q-transfer-${td.fromNameKey}`}
                    className="text-sm font-medium text-foreground min-w-0"
                  >
                    {t('import.questionTransferDest', {
                      name: td.fromNameKey,
                      count: td.count,
                    })}
                  </Label>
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
              ))}
            </div>
          )}

          {unknown.categories.length > 0 && (
            <div className="rounded-xl bg-card divide-y divide-border overflow-hidden">
              {unknown.categories.map((c) => {
                const key = `${c.type}:${c.nameKey}`;
                const matchingCats = activeCategories.filter((cat) => cat.type === c.type);
                return (
                  <div
                    key={key}
                    className="flex items-center justify-between gap-3 min-h-14 px-4 py-2.5"
                  >
                    <Label
                      htmlFor={`import-q-cat-${key}`}
                      className="text-sm font-medium text-foreground min-w-0"
                    >
                      {t('import.questionCategory', { name: c.name, count: c.count })}
                    </Label>
                    <NativeSelect
                      id={`import-q-cat-${key}`}
                      data-testid={`import-question-category-${c.type}-${c.nameKey}`}
                      value={categoryAnswers[key] ?? ''}
                      onChange={(e) =>
                        setCategoryAnswers((prev) => ({ ...prev, [key]: e.target.value }))
                      }
                    >
                      <NativeSelectOption value="">{t('import.leaveForLater')}</NativeSelectOption>
                      {matchingCats.map((cat) => (
                        <NativeSelectOption key={cat.id} value={cat.id}>
                          {cat.name}
                        </NativeSelectOption>
                      ))}
                    </NativeSelect>
                  </div>
                );
              })}
            </div>
          )}

          {unknown.assets.length > 0 && (
            <div className="rounded-xl bg-card divide-y divide-border overflow-hidden">
              {unknown.assets.map((a) => (
                <div
                  key={a.name}
                  className="flex items-center justify-between gap-3 min-h-14 px-4 py-2.5"
                >
                  <Label
                    htmlFor={`import-q-asset-${a.name}`}
                    className="text-sm font-medium text-foreground min-w-0"
                  >
                    {t('import.questionAsset', { name: a.name, count: a.count })}
                  </Label>
                  <NativeSelect
                    id={`import-q-asset-${a.name}`}
                    data-testid={`import-question-asset-${a.name}`}
                    value={assetAnswers[a.name] ?? ''}
                    onChange={(e) =>
                      setAssetAnswers((prev) => ({ ...prev, [a.name]: e.target.value }))
                    }
                  >
                    <NativeSelectOption value="">{t('import.leaveForLater')}</NativeSelectOption>
                    <NativeSelectOption value="__create__">{t('import.createNewAsset')}</NativeSelectOption>
                    {activeAssets.map((asset) => (
                      <NativeSelectOption key={asset.id} value={asset.id}>
                        {asset.name}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {unreadable.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="m-0 px-1 text-sm font-semibold text-muted-foreground">
            {t('import.unreadableTitle')}
          </h2>
          <div className="rounded-xl bg-card divide-y divide-border overflow-hidden">
            {unreadable.map((u) => {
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
          </div>
          <Button
            variant="ghost"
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
            <span>{t('import.allowanceExceeded', { left: effectiveLeft })}</span>
          </div>
        ) : (
          <p className="m-0 px-1 text-xs text-muted-foreground tabular-nums">
            {t('import.allowanceLeft', { count: effectiveLeft })}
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
            ? t('import.sendFirstN', { count: effectiveLeft })
            : t('import.sendToInbox', { count: totalToSend })}
        </Button>
        <p className="m-0 text-center text-xs text-muted-foreground">
          {t('import.noBalanceChangeNote')}
        </p>
      </div>
    </div>
  );
}
