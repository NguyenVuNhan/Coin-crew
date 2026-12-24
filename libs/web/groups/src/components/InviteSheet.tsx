import { useEffect, useId, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { TripView } from '@cc/core';
import { cn } from '@cc/web-ui/lib/utils';
import { useLang } from '@cc/web-i18n';
import { useT } from '../copy';
import { apiSend } from '@cc/web-data-access/client';
import { usePlatform } from '@cc/web-platform';
import { appOrigin } from '@cc/web-platform/session';
import { useTrip } from '@cc/web-shared/lib/tripBase';
import { bankDetailsHref, needsBankFirst } from '../lib/bankFirst';
import { inviteCard } from '../lib/shareCards';
import { Button } from '@cc/web-ui/components/Button';
import { Modal } from '@cc/web-ui/components/Modal';
import { Sheet } from '@cc/web-ui/components/Sheet';
import { Icon } from '@cc/web-ui/components/icons';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { Input } from '@cc/web-ui/components/ui/input';

function useLinkActions(view: TripView, url: string, which: 'group' | 'view' = 'group') {
  const t = useT();
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const platform = usePlatform();

  function scheduleCopiedReset() {
    if (timerRef.current) clearTimeout(timerRef.current);
    setCopied(true);
    timerRef.current = setTimeout(() => {
      setCopied(false);
      timerRef.current = null;
    }, 2000);
  }

  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    },
    [],
  );

  async function copy() {
    setCopyFailed(false);
    try {
      await navigator.clipboard.writeText(url);
      scheduleCopiedReset();
    } catch {
      // Clipboard blocked: the URL stays selectable in the input.
      setCopyFailed(true);
    }
  }

  async function share() {
    setCopyFailed(false);
    if (platform.kind === 'zmp') {
      const r = await platform.share(inviteCard(view, platform.apiBase, which));
      if (r === 'copied') {
        scheduleCopiedReset();
      }
      return;
    }
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: which === 'view' ? t('share.viewTitle', { trip: view.trip.name }) : view.trip.name,
          text: t(which === 'view' ? 'invite.viewShareText' : 'invite.shareText', { trip: view.trip.name }),
          url,
        });
        return;
      } catch (err: unknown) {
        if (typeof err === 'object' && err !== null && (err as { name?: string }).name === 'AbortError') {
          return;
        }
      }
    }
    await copy();
  }

  return { copied, copyFailed, copy, share };
}

function BankFirstInline({ view }: { view: TripView }) {
  const t = useT();
  const { href } = useTrip(view.trip.id);

  return (
    <div className="fsl-invite__bank-first flex flex-col gap-2">
      <p className="m-0 text-sm font-semibold text-foreground">{t('bankFirst.title')}</p>
      <p className="m-0 text-sm text-muted-foreground">{t('bankFirst.body')}</p>
      <Button variant="primary" block href={bankDetailsHref(view, href)}>
        {t('bankFirst.add')}
      </Button>
    </div>
  );
}

function LinkBlock({
  view,
  which,
  token,
  title,
  hint,
  primary,
}: {
  view: TripView;
  which: 'group' | 'view';
  token: string;
  title: string;
  hint: string;
  primary?: boolean;
}) {
  const t = useT();
  const [lang] = useLang();
  const queryClient = useQueryClient();
  const legendId = useId();
  const [busy, setBusy] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const url = `${appOrigin()}/j/${token}?lang=${lang}`;
  const { copied, copyFailed, copy, share } = useLinkActions(view, url, which);
  const showBankFirst = which === 'group' && needsBankFirst(view);

  async function regenerateRequest() {
    setBusy(true);
    setError(null);
    try {
      await apiSend(`/api/trips/${view.trip.id}/links/regenerate`, 'POST', { which }, view.trip.id);
      await queryClient.invalidateQueries({ queryKey: ['trip', view.trip.id] });
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  function confirmRegenerate() {
    setConfirmOpen(false);
    void regenerateRequest();
  }

  return (
    <fieldset className={cn('fsl-invite__block m-0 p-0 border-0 min-w-0')}>
      <legend id={legendId} className={cn('fsl-invite__label w-full p-0 mb-2 text-base font-semibold text-foreground')}>
        {title}
      </legend>
      <div className={cn('fsl-invite__body flex flex-col gap-3 bg-muted rounded-xl p-4')}>
        <p className={cn('fsl-invite__hint m-0 text-sm text-muted-foreground')}>{hint}</p>
        <Input
          className={cn('fsl-invite__input truncate')}
          aria-labelledby={legendId}
          readOnly
          value={url}
          onFocus={(e) => e.target.select()}
        />
        {showBankFirst && <BankFirstInline view={view} />}
        <div className={cn('fsl-invite__buttons flex flex-col sm:flex-row gap-2')}>
          <Button variant={primary && !showBankFirst ? 'primary' : 'secondary'} block className="sm:flex-1" onClick={share}>
            <Icon name="share" size={18} />
            {t('invite.share')}
          </Button>
          <Button variant="secondary" block className="sm:flex-1" onClick={copy}>
            <Icon name="copy" size={18} />
            {copied ? t('share.copied') : t('share.copy')}
          </Button>
        </div>
        <span aria-live="polite" className={cn('fsl-invite__sr sr-only')}>{copied ? t('share.copied') : ''}</span>
        {copyFailed ? <p role="alert" className="m-0 text-sm text-danger">{t('share.copyFailed')}</p> : null}
        <Button variant="ghost" className={cn('fsl-invite__regenerate self-start -ml-2 px-2 text-muted-foreground text-sm hover:text-foreground')} loading={busy} onClick={() => setConfirmOpen(true)}>
          {t('share.regenerate')}
        </Button>
        {error ? <InlineError error={error} /> : null}
      </div>
      <Modal open={confirmOpen} onClose={() => setConfirmOpen(false)} title={t('share.regenerateTitle')}>
        <div className="flex flex-col gap-4">
          <p className="m-0 text-sm text-muted-foreground">{t('share.regenerateConfirm')}</p>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setConfirmOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button variant="danger" onClick={confirmRegenerate}>
              {t('share.regenerate')}
            </Button>
          </div>
        </div>
      </Modal>
    </fieldset>
  );
}

/** Invite bottom sheet holding group and view-only links, share, copy, and regenerate. */
export function InviteSheet({
  view,
  open,
  onClose,
}: {
  view: TripView;
  open: boolean;
  onClose(): void;
}) {
  const t = useT();

  if (!view.links) return null;

  return (
    <Sheet open={open} onClose={onClose} title={t('invite.title')}>
      <div className={cn('fsl-invite flex flex-col gap-4')}>
        <LinkBlock
          view={view}
          which="group"
          token={view.links.group}
          title={t('share.groupLink')}
          hint={t('share.groupHint')}
          primary
        />
        <LinkBlock
          view={view}
          which="view"
          token={view.links.view}
          title={t('share.viewLink')}
          hint={t('share.viewHint')}
        />
      </div>
    </Sheet>
  );
}

/** Invite card shown at the top of a brand-new trip with the group link, share, and copy. */
export function InviteCard({ view }: { view: TripView }) {
  const t = useT();
  const [lang] = useLang();
  const titleId = useId();
  const url = view.links ? `${appOrigin()}/j/${view.links.group}?lang=${lang}` : '';
  const { copied, copyFailed, copy, share } = useLinkActions(view, url, 'group');
  const showBankFirst = needsBankFirst(view);

  if (!view.links) return null;

  return (
    <section className={cn('fsl-invite-card bg-card rounded-xl p-5 border border-border flex flex-col gap-3')} aria-labelledby={titleId}>
      <h2 id={titleId} className={cn('fsl-invite-card__title m-0 text-base font-semibold text-foreground')}>{t('invite.cardTitle')}</h2>
      <p className={cn('fsl-invite-card__body m-0 -mt-1 text-sm text-muted-foreground')}>{t('invite.cardBody')}</p>
      <Input
        className={cn('fsl-invite__input bg-muted truncate')}
        aria-label={t('share.groupLink')}
        readOnly
        value={url}
        onFocus={(e) => e.target.select()}
      />
      {showBankFirst && <BankFirstInline view={view} />}
      <div className={cn('fsl-invite__buttons flex flex-col sm:flex-row gap-2')}>
        <Button variant={showBankFirst ? 'secondary' : 'primary'} block className="sm:flex-1" onClick={share}>
          <Icon name="share" size={18} />
          {t('invite.share')}
        </Button>
        <Button variant="secondary" block className="sm:flex-1" onClick={copy}>
          <Icon name="copy" size={18} />
          {copied ? t('share.copied') : t('share.copy')}
        </Button>
      </div>
      <span aria-live="polite" className={cn('fsl-invite__sr sr-only')}>{copied ? t('share.copied') : ''}</span>
      {copyFailed ? <p role="alert" className="m-0 text-sm text-danger">{t('share.copyFailed')}</p> : null}
    </section>
  );
}

