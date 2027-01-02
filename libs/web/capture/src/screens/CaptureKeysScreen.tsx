import { useEffect, useId, useState, type FormEvent, type JSX } from 'react';
import { Link } from 'react-router';
import type { CaptureKeyView } from '@cc/core-capture';
import { useT } from '../copy';
import { usePlatform } from '@cc/web-platform';
import {
  useCaptureKeys,
  useCreateCaptureKey,
  useRevokeCaptureKey,
} from '../data/captureKeys';
import { useCaptureSetup } from '../data/captureSetup';
import { useMe } from '@cc/web-data-access/hooks';
import { useDeleteLearned, useLearned } from '@cc/web-data-access/inbox';
import { useCategories, useWalletDetails } from '@cc/web-data-access/personalMoney';
import { Button } from '@cc/web-ui/components/Button';
import { EmptyState } from '@cc/web-ui/components/EmptyState';
import { Icon } from '@cc/web-ui/components/icons';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { Modal } from '@cc/web-ui/components/Modal';
import { Pill } from '@cc/web-ui/components/Pill';
import { Sheet } from '@cc/web-ui/components/Sheet';
import { SkeletonList } from '@cc/web-ui/components/Skeleton';
import { Input } from '@cc/web-ui/components/ui/input';
import { Label } from '@cc/web-ui/components/ui/label';
import { GroupedList } from '@cc/web-ui/components/GroupedList';
import { Screen } from '@cc/web-shared/components/Screen';
import { DataSharingSheet } from '@cc/web-shared/components/DataSharingSheet';
import { formatInboxSource } from '../components/inbox/InboxRow';

function formatShortDate(iso: string): string {
  const datePart = iso.slice(0, 10);
  const [y, m, d] = datePart.split('-');
  if (!y || !m || !d) return datePart;
  return `${d}/${m}/${y}`;
}

export function CaptureKeysScreen(): JSX.Element {
  const t = useT();
  const platform = usePlatform();
  const keyNameId = useId();

  const keysQuery = useCaptureKeys();
  const createKey = useCreateCaptureKey();
  const revokeKey = useRevokeCaptureKey();
  const learnedQuery = useLearned();
  const deleteLearned = useDeleteLearned();
  const walletsQuery = useWalletDetails();
  const categoriesQuery = useCategories();
  const setupQuery = useCaptureSetup();

  const [createOpen, setCreateOpen] = useState(false);
  const [keyName, setKeyName] = useState('');
  const [createdSecret, setCreatedSecret] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [copiedEndpoint, setCopiedEndpoint] = useState(false);
  const [revoking, setRevoking] = useState<CaptureKeyView | null>(null);
  const [consentOpen, setConsentOpen] = useState(false);

  const origin =
    platform.apiBase || (typeof window !== 'undefined' ? window.location?.origin ?? '' : '');
  const endpointUrl = origin ? `${origin}/api/capture/items` : '/api/capture/items';

  useEffect(() => {
    if (!copied) return undefined;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  useEffect(() => {
    if (!copiedEndpoint) return undefined;
    const timer = setTimeout(() => setCopiedEndpoint(false), 2000);
    return () => clearTimeout(timer);
  }, [copiedEndpoint]);

  const openCreateSheet = () => {
    setKeyName('');
    setCreatedSecret(null);
    setCopied(false);
    createKey.reset();
    setCreateOpen(true);
  };

  const closeCreateSheet = () => {
    setCreateOpen(false);
    setCreatedSecret(null);
    setKeyName('');
    setCopied(false);
  };

  const handleCreate = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = keyName.trim();
    if (!trimmed || createKey.isPending) return;
    createKey.mutate(
      { name: trimmed },
      {
        onSuccess: (res) => {
          setCreatedSecret(res.secret);
        },
      },
    );
  };

  const copyTextToClipboard = async (text: string): Promise<boolean> => {
    try {
      const bridge = platform as { copyText?: (value: string) => Promise<void> };
      if (typeof bridge.copyText === 'function') {
        await bridge.copyText(text);
        return true;
      }
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      // Clipboard may be unavailable in restricted contexts; user can still select the text.
    }
    return false;
  };

  const handleCopySecret = async () => {
    if (!createdSecret) return;
    if (await copyTextToClipboard(createdSecret)) {
      setCopied(true);
    }
  };

  const handleCopyEndpoint = async () => {
    if (await copyTextToClipboard(endpointUrl)) {
      setCopiedEndpoint(true);
    }
  };

  const handleRevoke = () => {
    if (!revoking || revokeKey.isPending) return;
    revokeKey.mutate(revoking.id, {
      onSuccess: () => {
        setRevoking(null);
      },
    });
  };

  const me = useMe();
  const hidePictureAccounts = Boolean(me.data?.user && !me.data.pictureImport);
  const keys = keysQuery.data?.keys ?? [];
  const learned = learnedQuery.data;
  const templates = learned?.templates ?? [];
  const accounts = (learned?.accounts ?? []).filter(
    (acc) => !hidePictureAccounts || !acc.source.startsWith('picture:'),
  );
  const merchants = learned?.merchants ?? [];
  const hasAnyLearned = templates.length > 0 || accounts.length > 0 || merchants.length > 0;

  const walletMap = new Map((walletsQuery.data?.wallets ?? []).map((w) => [w.id, w.name]));
  const categoryMap = new Map((categoriesQuery.data?.categories ?? []).map((c) => [c.id, c.name]));

  const templateKindLabel = (kind: 'payment' | 'incoming' | 'not_payment') => {
    if (kind === 'payment') return t('captureKeys.templateKindPayment');
    if (kind === 'incoming') return t('captureKeys.templateKindIncoming');
    return t('captureKeys.templateKindNotPayment');
  };

  const consent = setupQuery.data?.consent ?? null;
  const samplesAnswer = setupQuery.data?.samples === undefined ? consent : setupQuery.data.samples;
  const onOff = (v: 'yes' | 'no' | null) => t(v === 'yes' ? 'androidSetup.answerOn' : 'androidSetup.answerOff');
  const consentLabel = !setupQuery.data
    ? ''
    : consent === null && samplesAnswer === null
      ? t('captureKeys.consentUnset')
      : t('androidSetup.consentPair', { ai: onOff(consent), samples: onOff(samplesAnswer) });
  const setupRowClass =
    'flex items-center gap-3 w-full min-h-14 px-4 py-3 text-left text-foreground no-underline bg-transparent border-0 cursor-pointer hover:bg-muted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset';

  return (
    <Screen title={t('captureKeys.title')} back="/import">
      <div
        className="fsl-capture-keys flex flex-col gap-6 py-4"
        data-testid="capture-keys-screen"
      >
        {/* Phone setup & consent */}
        <nav
          aria-label={t('captureKeys.setupNavLabel')}
          data-testid="capture-setup-rows"
          className="fsl-capture-keys__setup bg-card rounded-xl border border-border divide-y divide-border overflow-hidden"
        >
          <Link
            to="/settings/capture/android"
            data-testid="capture-android-row"
            className={setupRowClass}
          >
            <span
              aria-hidden="true"
              className="size-9 rounded-full bg-secondary text-secondary-foreground grid place-items-center shrink-0"
            >
              <Icon name="smartphone" size={18} />
            </span>
            <span className="flex flex-col min-w-0 flex-1">
              <span className="text-base font-semibold truncate">{t('captureKeys.androidRow')}</span>
              <span className="text-sm text-muted-foreground text-pretty">
                {t('captureKeys.androidRowHint')}
              </span>
            </span>
            <Icon name="chevronRight" size={18} className="text-muted-foreground shrink-0" />
          </Link>
          <Link
            to="/settings/capture/iphone"
            data-testid="capture-iphone-row"
            className={setupRowClass}
          >
            <span
              aria-hidden="true"
              className="size-9 rounded-full bg-secondary text-secondary-foreground grid place-items-center shrink-0"
            >
              <Icon name="smartphone" size={18} />
            </span>
            <span className="flex flex-col min-w-0 flex-1">
              <span className="text-base font-semibold truncate">{t('captureIphone.rowTitle')}</span>
              <span className="text-sm text-muted-foreground text-pretty">
                {t('captureIphone.rowHint')}
              </span>
            </span>
            <Icon name="chevronRight" size={18} className="text-muted-foreground shrink-0" />
          </Link>
          <button
            type="button"
            data-testid="capture-consent-row"
            className={setupRowClass}
            onClick={() => setConsentOpen(true)}
          >
            <span
              aria-hidden="true"
              className="size-9 rounded-full bg-secondary text-secondary-foreground grid place-items-center shrink-0"
            >
              <Icon name="shield" size={18} />
            </span>
            <span className="flex flex-col min-w-0 flex-1">
              <span className="text-base font-semibold text-pretty">
                {t('captureKeys.consentRow')}
              </span>
              <span
                data-testid="capture-consent-state"
                className="text-sm text-muted-foreground text-pretty"
              >
                {consentLabel}
              </span>
            </span>
            <Icon name="chevronRight" size={18} className="text-muted-foreground shrink-0" />
          </button>
        </nav>

        {/* Explainer & endpoint URL */}
        <section
          data-testid="capture-keys-explainer"
          className="bg-card rounded-xl border border-border p-4 flex flex-col gap-3"
        >
          <p className="m-0 text-sm text-foreground leading-relaxed">
            {t('captureKeys.explainer')}
          </p>
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold text-muted-foreground">
              {t('captureKeys.endpointLabel')}
            </span>
            <div className="flex items-center gap-2">
              <code
                data-testid="capture-keys-endpoint-url"
                className="flex-1 min-w-0 rounded-xl bg-muted px-3 py-2.5 font-mono text-xs text-foreground break-all select-all"
              >
                {endpointUrl}
              </code>
              <Button
                variant="secondary"
                data-testid="capture-keys-endpoint-copy"
                className="shrink-0 min-h-11 px-3 text-xs"
                onClick={() => void handleCopyEndpoint()}
              >
                <Icon name={copiedEndpoint ? 'check' : 'copy'} size={16} />
                <span>
                  {copiedEndpoint ? t('captureKeys.copied') : t('captureKeys.copy')}
                </span>
              </Button>
            </div>
          </div>
        </section>

        {/* Capture keys section */}
        <section className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2 px-1">
            <h2 className="m-0 text-sm font-semibold text-muted-foreground">
              {t('captureKeys.keysHeading')}
            </h2>
            <Button
              variant="primary"
              data-testid="capture-key-create-btn"
              onClick={openCreateSheet}
            >
              {t('captureKeys.createBtn')}
            </Button>
          </div>

          {keysQuery.isPending ? (
            <SkeletonList rows={2} />
          ) : keysQuery.error ? (
            <InlineError error={keysQuery.error} onRetry={() => keysQuery.refetch()} />
          ) : keys.length === 0 ? (
            <EmptyState icon="key-round" title={t('captureKeys.empty')} body="" />
          ) : (
            <GroupedList bordered
              data-testid="capture-keys-list"
              className="fsl-capture-keys__list"
            >
              {keys.map((k) => (
                <div
                  key={k.id}
                  data-testid={`capture-key-row-${k.id}`}
                  className="fsl-capture-keys__row flex items-center justify-between gap-3 px-4 py-3 min-h-14"
                >
                  <div className="flex flex-col min-w-0">
                    <span className="text-base font-semibold text-foreground truncate">
                      {k.name}
                    </span>
                    <span className="text-sm text-muted-foreground tabular-nums break-words">
                      {t('captureKeys.last4', { last4: k.last4 })} ·{' '}
                      {t('captureKeys.createdAt', { date: formatShortDate(k.createdAt) })} ·{' '}
                      {k.lastUsedAt
                        ? t('captureKeys.lastUsed', { date: formatShortDate(k.lastUsedAt) })
                        : t('captureKeys.neverUsed')}
                    </span>
                  </div>
                  <Button
                    variant="ghost"
                    className="text-danger shrink-0"
                    data-testid={`capture-key-revoke-${k.id}`}
                    onClick={() => {
                      revokeKey.reset();
                      setRevoking(k);
                    }}
                  >
                    {t('captureKeys.revoke')}
                  </Button>
                </div>
              ))}
            </GroupedList>
          )}
        </section>

        {/* Learned data section */}
        <section className="flex flex-col gap-3" data-testid="capture-learned-section">
          <h2 className="m-0 px-1 text-sm font-semibold text-muted-foreground">
            {t('captureKeys.learnedHeading')}
          </h2>

          {learnedQuery.isPending ? (
            <SkeletonList rows={2} />
          ) : learnedQuery.error ? (
            <InlineError error={learnedQuery.error} onRetry={() => learnedQuery.refetch()} />
          ) : !hasAnyLearned ? (
            <p className="m-0 px-1 text-sm text-muted-foreground">
              {t('captureKeys.learnedEmpty')}
            </p>
          ) : (
            <div className="flex flex-col gap-4">
              {templates.length > 0 && (
                <div className="flex flex-col gap-1.5">
                  <h3 className="m-0 px-1 text-xs font-semibold uppercase text-muted-foreground">
                    {t('captureKeys.templatesHeading')}
                  </h3>
                  <GroupedList bordered
                    data-testid="learned-templates"
                  >
                    {templates.map((tpl) => (
                      <div
                        key={tpl.id}
                        data-testid={`learned-template-${tpl.id}`}
                        className="flex items-center justify-between gap-3 px-4 py-3 min-h-12"
                      >
                        <div className="flex flex-col gap-1 min-w-0">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="text-base font-medium text-foreground truncate">
                              {formatInboxSource(tpl.source, tpl.source)}
                            </span>
                            {tpl.trusted && (
                              <Pill tone="accent">{t('captureKeys.trusted')}</Pill>
                            )}
                          </div>
                          <span className="text-sm text-muted-foreground tabular-nums">
                            {t('captureKeys.templateMeta', {
                              kind: templateKindLabel(tpl.kind),
                              uses: tpl.uses,
                            })}
                          </span>
                        </div>
                        <button
                          type="button"
                          aria-label={t('captureKeys.deleteLearned')}
                          data-testid={`learned-template-delete-${tpl.id}`}
                          disabled={deleteLearned.isPending}
                          onClick={() =>
                            deleteLearned.mutate({ kind: 'template', id: tpl.id })
                          }
                          className="size-11 min-h-11 min-w-11 shrink-0 grid place-items-center rounded-full text-muted-foreground hover:text-danger hover:bg-muted transition-colors cursor-pointer bg-transparent border-0"
                        >
                          <Icon name="trash" size={18} />
                        </button>
                      </div>
                    ))}
                  </GroupedList>
                </div>
              )}

              {accounts.length > 0 && (
                <div className="flex flex-col gap-1.5">
                  <h3 className="m-0 px-1 text-xs font-semibold uppercase text-muted-foreground">
                    {t('captureKeys.accountsHeading')}
                  </h3>
                  <GroupedList bordered
                    data-testid="learned-accounts"
                  >
                    {accounts.map((acc) => (
                      <div
                        key={`${acc.source}:${acc.last4}`}
                        data-testid={`learned-account-${acc.source}-${acc.last4}`}
                        className="flex items-center justify-between gap-3 px-4 py-3 min-h-12"
                      >
                        <div className="flex flex-col min-w-0">
                          <span className="text-base font-medium text-foreground truncate">
                            {walletMap.get(acc.walletId) ?? acc.walletId}
                          </span>
                          <span className="text-sm text-muted-foreground tabular-nums break-words">
                            {t('captureKeys.accountMeta', {
                              source: formatInboxSource(acc.source, acc.source),
                              last4: acc.last4,
                            })}
                          </span>
                        </div>
                        <button
                          type="button"
                          aria-label={t('captureKeys.deleteLearned')}
                          data-testid={`learned-account-delete-${acc.source}-${acc.last4}`}
                          disabled={deleteLearned.isPending}
                          onClick={() =>
                            deleteLearned.mutate({
                              kind: 'account',
                              source: acc.source,
                              last4: acc.last4,
                            })
                          }
                          className="size-11 min-h-11 min-w-11 shrink-0 grid place-items-center rounded-full text-muted-foreground hover:text-danger hover:bg-muted transition-colors cursor-pointer bg-transparent border-0"
                        >
                          <Icon name="trash" size={18} />
                        </button>
                      </div>
                    ))}
                  </GroupedList>
                </div>
              )}

              {merchants.length > 0 && (
                <div className="flex flex-col gap-1.5">
                  <h3 className="m-0 px-1 text-xs font-semibold uppercase text-muted-foreground">
                    {t('captureKeys.merchantsHeading')}
                  </h3>
                  <GroupedList bordered
                    data-testid="learned-merchants"
                  >
                    {merchants.map((m) => {
                      const catName = m.categoryId ? categoryMap.get(m.categoryId) : null;
                      const walName = m.walletId ? walletMap.get(m.walletId) : null;
                      const parts = [
                        catName,
                        walName,
                        t('captureKeys.merchantMeta', { count: m.count }),
                      ].filter(Boolean);
                      return (
                        <div
                          key={m.merchantKey}
                          data-testid={`learned-merchant-${m.merchantKey}`}
                          className="flex items-center justify-between gap-3 px-4 py-3 min-h-12"
                        >
                          <div className="flex flex-col min-w-0">
                            <span className="text-base font-medium text-foreground truncate">
                              {m.merchantKey}
                            </span>
                            <span className="text-sm text-muted-foreground tabular-nums break-words">
                              {parts.join(' · ')}
                            </span>
                          </div>
                          <button
                            type="button"
                            aria-label={t('captureKeys.deleteLearned')}
                            data-testid={`learned-merchant-delete-${m.merchantKey}`}
                            disabled={deleteLearned.isPending}
                            onClick={() =>
                              deleteLearned.mutate({
                                kind: 'merchant',
                                merchantKey: m.merchantKey,
                              })
                            }
                            className="size-11 min-h-11 min-w-11 shrink-0 grid place-items-center rounded-full text-muted-foreground hover:text-danger hover:bg-muted transition-colors cursor-pointer bg-transparent border-0"
                          >
                            <Icon name="trash" size={18} />
                          </button>
                        </div>
                      );
                    })}
                  </GroupedList>
                </div>
              )}
            </div>
          )}

          {deleteLearned.error && <InlineError error={deleteLearned.error} />}
        </section>
      </div>

      {/* Create key / show secret once Sheet */}
      <Sheet
        open={createOpen}
        onClose={closeCreateSheet}
        title={createdSecret ? t('captureKeys.secretTitle') : t('captureKeys.createBtn')}
      >
        {createdSecret ? (
          <div className="flex flex-col gap-4" data-testid="capture-key-secret-view">
            <p className="m-0 text-sm text-muted-foreground">{t('captureKeys.secretHint')}</p>
            <div
              data-testid="capture-key-secret"
              className="rounded-xl bg-muted px-3 py-3 font-mono text-sm text-foreground break-all select-all"
            >
              {createdSecret}
            </div>
            <div className="flex flex-col gap-2">
              <Button
                variant="primary"
                block
                data-testid="capture-key-copy"
                onClick={() => void handleCopySecret()}
              >
                <Icon name={copied ? 'check' : 'copy'} size={18} />
                <span>{copied ? t('captureKeys.copied') : t('captureKeys.copy')}</span>
              </Button>
              <Button
                variant="secondary"
                block
                data-testid="capture-key-done"
                onClick={closeCreateSheet}
              >
                {t('captureKeys.done')}
              </Button>
            </div>
          </div>
        ) : (
          <form
            className="flex flex-col gap-4"
            data-testid="capture-key-create-form"
            noValidate
            onSubmit={handleCreate}
          >
            <div className="fsl-field flex flex-col gap-1.5">
              <Label htmlFor={keyNameId}>{t('captureKeys.nameLabel')}</Label>
              <Input
                id={keyNameId}
                data-testid="capture-key-name-input"
                maxLength={40}
                autoComplete="off"
                placeholder={t('captureKeys.namePlaceholder')}
                className="fsl-input text-base min-h-11"
                value={keyName}
                onChange={(e) => setKeyName(e.target.value)}
              />
            </div>
            {createKey.error && <InlineError error={createKey.error} />}
            <Button
              type="submit"
              variant="primary"
              block
              loading={createKey.isPending}
              disabled={!keyName.trim() || createKey.isPending}
              data-testid="capture-key-submit"
            >
              {t('captureKeys.createSubmit')}
            </Button>
          </form>
        )}
      </Sheet>

      <DataSharingSheet open={consentOpen} onClose={() => setConsentOpen(false)} />

      {/* Revoke confirmation Modal */}
      <Modal
        open={Boolean(revoking)}
        onClose={() => setRevoking(null)}
        title={t('captureKeys.revokeTitle')}
      >
        {revoking && (
          <div className="flex flex-col gap-4">
            <p className="m-0 text-sm text-muted-foreground">
              {t('captureKeys.revokeBody', { name: revoking.name })}
            </p>
            {revokeKey.error && <InlineError error={revokeKey.error} />}
            <div className="flex gap-2 justify-end">
              <Button variant="ghost" onClick={() => setRevoking(null)}>
                {t('common.cancel')}
              </Button>
              <Button
                variant="danger"
                data-testid="capture-key-revoke-confirm"
                loading={revokeKey.isPending}
                onClick={handleRevoke}
              >
                {t('captureKeys.revokeConfirm')}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </Screen>
  );
}
