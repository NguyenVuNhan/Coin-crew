import { useState, useRef, useEffect, useId } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { DEFAULT_THEME, isThemeId, type MeUserView, type Gender, type ThemeId } from '@cc/core';
import { cn } from '@cc/web-ui/lib/utils';
import { readCachedTheme } from '@cc/web-ui/lib/theme';
import { useT } from '@cc/web-i18n';
import { useIsWide } from '@cc/web-util/media';
import { useMe, usePersonalArea } from '@cc/web-data-access/hooks';
import { useSharing } from '@cc/web-data-access/sharing';
import { DataSharingSheet } from './DataSharingSheet';
import { useSetPersonalArea } from '@cc/web-data-access/personal';
import { resetTxCopy } from '@cc/web-data-access/txCopy/hooks';
import { useSetMyTheme } from '@cc/web-data-access/theme';
import { signOut as signOutHere } from '@cc/web-data-access/signOut';
import { usePlatform } from '@cc/web-platform';
import { Sheet } from '@cc/web-ui/components/Sheet';
import { Avatar } from '@cc/web-ui/components/Avatar';
import { LanguageButton } from '@cc/web-ui/components/LanguageButton';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { HoldButton, useHoldKeyGuard } from '@cc/web-ui/components/HoldButton';
import { Icon } from '@cc/web-ui/components/icons';
import { Pill } from '@cc/web-ui/components/Pill';
import { LinkedAccounts } from './LinkedAccounts';
import { MergeRequestBanner } from './MergeRequestBanner';
import { ThemePicker } from './ThemePicker';
import { NotificationSettingsModal } from './NotificationSettingsModal';
import { DeleteAccountSheet } from './DeleteAccountSheet';
import { DeleteAccountPendingBanner } from './DeleteAccountPendingBanner';
import { InstallAppSheet } from './InstallAppSheet';
import { useInstallVisibility } from './InstallPill';
import { Snackbar } from '@cc/web-ui/components/Snackbar';
import { Label } from '@cc/web-ui/components/ui/label';
import { Switch } from '@cc/web-ui/components/ui/switch';
import { GroupedList } from '@cc/web-ui/components/GroupedList';
import { Item } from '@cc/web-ui/components/ui/item';
import { EditProfileSheet } from './EditProfileSheet';
import { providerName } from './ProviderLogo';

export type AccountMenuUser = {
  name: string;
  providers?: MeUserView['providers'];
  email?: string | null;
  avatarUrl?: string | null;
  gender?: Gender | null;
  theme?: ThemeId | null;
  id?: string;
  consentAt?: string | null;
};

export interface AccountMenuProps {
  user?: AccountMenuUser | MeUserView | null;
  /** 'sheet' opens the drawer on every screen size (the side panel sits at the bottom, with no room for a popover). */
  variant?: 'auto' | 'sheet';
}

export function AccountMenu({ user: propUser, variant = 'auto' }: AccountMenuProps = {}) {
  const t = useT();
  const isWide = useIsWide();
  const wide = isWide && variant !== 'sheet';
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const queryClient = useQueryClient();
  const platform = usePlatform();

  const [page, setPage] = useState<'profile' | 'methods' | null>(null);
  const meQuery = useMe({ enabled: propUser === undefined || page === 'methods' });

  const u = propUser !== undefined ? propUser : meQuery.data?.user;
  const incomingMerge = meQuery.data?.mergeRequests.incoming[0];
  const joiningRequests = meQuery.data?.mergeRequests.joining ?? [];
  const hasMerge = Boolean(incomingMerge || joiningRequests.length > 0);

  const personalArea = usePersonalArea();
  const setPersonalArea = useSetPersonalArea();
  const bookSwitchId = useId();
  const bookDescId = useId();
  const bookBetaId = useId();
  // While a save is on its way the switch already shows what was asked for; a failed save puts it back.
  const bookChecked = setPersonalArea.isPending ? setPersonalArea.variables === true : personalArea;

  const [open, setOpen] = useState(false);
  const [acceptedJoin, setAcceptedJoin] = useState(false);
  const [reloadStarted, setReloadStarted] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const profileRef = useRef<HTMLButtonElement>(null);
  const methodsRef = useRef<HTMLButtonElement>(null);
  const previousPage = useRef(page);
  useEffect(() => {
    const previous = previousPage.current;
    previousPage.current = page;
    if (!previous || page) return;
    const ref = previous === 'profile' ? profileRef : methodsRef;
    ref.current?.focus();
    const frame = requestAnimationFrame(() => ref.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [page]);
  const [themeOpen, setThemeOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [installOpen, setInstallOpen] = useState(false);
  const [sharingOpen, setSharingOpen] = useState(false);
  const sharing = useSharing({ enabled: open && !!u });
  const sharingCount = sharing.data && !sharing.error
    ? Object.values(sharing.data.answers).filter((a) => a === 'yes').length
    : null;
  const sharingRowRef = useRef<HTMLButtonElement>(null);
  const wasSharingOpen = useRef(false);
  useEffect(() => {
    const restore = wasSharingOpen.current && !sharingOpen;
    wasSharingOpen.current = sharingOpen;
    if (!restore) return;
    sharingRowRef.current?.focus();
    const frame = requestAnimationFrame(() => sharingRowRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [sharingOpen]);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const deleteHoldKey = useHoldKeyGuard(deleteOpen);
  const { menuRow } = useInstallVisibility();
  const setMyTheme = useSetMyTheme();

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const themeRowRef = useRef<HTMLButtonElement | null>(null);
  const wasThemeOpenRef = useRef(false);
  const notificationsRowRef = useRef<HTMLButtonElement | null>(null);
  const wasNotificationsOpenRef = useRef(false);
  const installRowRef = useRef<HTMLButtonElement | null>(null);
  const wasInstallOpenRef = useRef(false);

  useEffect(() => {
    if (wasThemeOpenRef.current && !themeOpen) {
      themeRowRef.current?.focus();
      const raf = requestAnimationFrame(() => {
        themeRowRef.current?.focus();
      });
      wasThemeOpenRef.current = false;
      return () => cancelAnimationFrame(raf);
    }
    wasThemeOpenRef.current = themeOpen;
  }, [themeOpen]);

  useEffect(() => {
    if (wasNotificationsOpenRef.current && !notificationsOpen) {
      notificationsRowRef.current?.focus();
      const raf = requestAnimationFrame(() => {
        notificationsRowRef.current?.focus();
      });
      wasNotificationsOpenRef.current = false;
      return () => cancelAnimationFrame(raf);
    }
    wasNotificationsOpenRef.current = notificationsOpen;
  }, [notificationsOpen]);

  useEffect(() => {
    if (wasInstallOpenRef.current && !installOpen) {
      const target = () => installRowRef.current ?? triggerRef.current;
      target()?.focus();
      const raf = requestAnimationFrame(() => {
        target()?.focus();
      });
      wasInstallOpenRef.current = false;
      return () => cancelAnimationFrame(raf);
    }
    wasInstallOpenRef.current = installOpen;
  }, [installOpen]);

  useEffect(() => {
    if (!acceptedJoin) return;
    const timer = setTimeout(() => setAcceptedJoin(false), 4000);
    return () => clearTimeout(timer);
  }, [acceptedJoin]);

  useEffect(() => {
    if (!reloadStarted) return;
    const timer = setTimeout(() => setReloadStarted(false), 4000);
    return () => clearTimeout(timer);
  }, [reloadStarted]);

  const close = () => {
    setOpen(false);
  };

  useEffect(() => {
    if (!wide || !open || page || themeOpen || notificationsOpen || installOpen || sharingOpen || deleteOpen) return;

    const onMouseDown = (event: MouseEvent) => {
      const target = event.target;
      if (wrapperRef.current && target instanceof Node && !wrapperRef.current.contains(target)) {
        setOpen(false);
      }
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keydown', onKeyDown);

    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [wide, open, page, themeOpen, notificationsOpen, installOpen, sharingOpen, deleteOpen]);

  if (!u) {
    return null;
  }

  const rawTheme =
    meQuery.data?.user !== undefined ? meQuery.data.user?.theme : (readCachedTheme() ?? u.theme);
  const currentTheme: ThemeId = isThemeId(rawTheme) ? rawTheme : DEFAULT_THEME;

  const signOut = async () => {
    setSigningOut(true);
    setError(null);
    try {
      await signOutHere(platform, queryClient);
      navigate('/', { replace: true });
    } catch (err) {
      setError(err);
      setSigningOut(false);
    }
  };

  const trigger = (
    <button
      ref={triggerRef}
      type="button"
      className={cn(
        'fsl-account-menu__trigger relative inline-flex items-center justify-center size-11 rounded-full bg-transparent hover:bg-muted transition-colors motion-reduce:transition-none cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
      )}
      aria-label={t('trips.accountAria', { name: u.name })}
      title={t('account.label')}
      aria-haspopup="dialog"
      aria-expanded={open}
      onClick={() => setOpen((prev) => !prev)}
    >
      <Avatar name={u.name} avatarUrl={u.avatarUrl} size="sm" />
      {hasMerge && (
        <span
          className="fsl-account-menu__dot absolute top-1.5 right-1.5 size-2.5 rounded-full bg-danger ring-2 ring-card"
          role="img"
          aria-label={t('merge.dot')}
        />
      )}
    </button>
  );

  const menuVisible = open && !page && !themeOpen && !notificationsOpen && !installOpen && !sharingOpen && !deleteOpen;
  const outgoing = meQuery.data?.mergeRequests.outgoing?.[0];
  const providers = meQuery.data?.user?.providers ?? u.providers ?? [];
  const methods = outgoing
    ? t(
        outgoing.status === 'accepted'
          ? 'merge.chipAccepted'
          : outgoing.status === 'declined'
            ? 'merge.chipDeclined'
            : 'merge.chipPending',
      )
    : providers.slice().sort().map(providerName).join(', ');
  const row =
    'fsl-account-menu__row fsl-account-menu__link min-h-12 flex-nowrap gap-2 rounded-none border-0 border-border not-last:border-b px-3 py-2 text-left text-base cursor-pointer hover:bg-accent [&>svg]:shrink-0 max-[360px]:px-2 max-[360px]:gap-1 max-[360px]:tracking-tight';
  const sectionLabel = 'mb-1.5 px-1 text-sm font-semibold text-muted-foreground';
  const chevron = <Icon name="chevronRight" className="fsl-account-menu__chevron text-muted-foreground" />;
  const body = (
    <div className="fsl-account-menu__body flex flex-col gap-3 -mx-4 min-[360px]:-mx-3 sm:mx-0">
      {meQuery.data?.user?.deleteAfter && (
        <DeleteAccountPendingBanner deleteAfter={meQuery.data.user.deleteAfter} />
      )}
      {incomingMerge && <MergeRequestBanner request={incomingMerge} />}
      {joiningRequests.map((req) => (
        <MergeRequestBanner key={req.id} request={req} onAccepted={() => setAcceptedJoin(true)} />
      ))}

      <GroupedList bordered className="fsl-account-menu__list">
        <Item asChild className={row}>
          <button
            type="button"
            ref={profileRef}
            aria-label={t('account.editProfile')}
            onClick={() => setPage('profile')}
          >
            <Avatar name={u.name} avatarUrl={u.avatarUrl} className="size-12" />
            <span className="fsl-account-menu__info min-w-0 flex-1">
              <span className="fsl-account-menu__name block truncate font-semibold">{u.name}</span>
              <span className="fsl-account-menu__email block truncate text-sm text-muted-foreground">
                {u.email ?? t('account.zaloAccount')}
              </span>
            </span>
            <span className="text-muted-foreground">{t('transactions.edit')}</span>
            {chevron}
          </button>
        </Item>
        <Item asChild className={row}>
          <button type="button" ref={methodsRef} onClick={() => setPage('methods')}>
            <Icon name="key-round" />
            <span className="flex-1">{t('account.methods')}</span>
            <span className="text-muted-foreground text-right">{methods}</span>
            {chevron}
          </button>
        </Item>
        <Item asChild className={row}>
          <Link to="/me/bank" onClick={close}>
            <Icon name="bank" />
            <span className="flex-1">{t('bankForm.title')}</span>
            {chevron}
          </Link>
        </Item>
      </GroupedList>
      <section>
        <h3 className={sectionLabel}>{t('account.app')}</h3>
        <GroupedList bordered>
          <Item asChild className={row}>
            <button
              type="button"
              className="fsl-account-menu__theme"
              ref={themeRowRef}
              onClick={() => {
                setMyTheme.reset();
                setThemeOpen(true);
              }}
            >
              <Icon name="palette" />
              <span className="flex-1">{t('theme.title')}</span>
              <span className="text-muted-foreground">{t(`theme.name.${currentTheme}`)}</span>
              {chevron}
            </button>
          </Item>
          <Item asChild className={row}>
            <button
              type="button"
              className="fsl-account-menu__notifications"
              ref={notificationsRowRef}
              onClick={() => setNotificationsOpen(true)}
            >
              <Icon name="bell" />
              <span className="flex-1">{t('notifications.title')}</span>
              {chevron}
            </button>
          </Item>
          <Item className={cn(row, 'cursor-default hover:bg-card py-0')}>
            <Icon name="language" />
            <span className="flex-1">{t('account.language')}</span>
            <LanguageButton className="[&>svg]:hidden" />
          </Item>
          {menuRow && (
            <Item asChild className={row}>
              <button
                type="button"
                className="fsl-account-menu__install"
                ref={installRowRef}
                data-testid="account-install"
                onClick={() => setInstallOpen(true)}
              >
                <Icon name="smartphone" />
                <span className="flex-1">{t('install.menuRow')}</span>
                {chevron}
              </button>
            </Item>
          )}
        </GroupedList>
      </section>
      <section>
        <h3 className={sectionLabel}>{t('account.book')}</h3>
        <GroupedList bordered>
          <Item className="fsl-account-menu__row fsl-account-menu__book grid grid-cols-[auto_1fr_auto] items-center gap-x-2 gap-y-0 rounded-none border-0 border-border not-last:border-b min-h-12 px-3 py-2 text-base max-[360px]:px-2 max-[360px]:gap-x-1">
            <Icon name="wallet" className="row-span-2" />
            <div className="fsl-account-menu__row-left flex flex-wrap items-center gap-1">
              <Label
                htmlFor={bookSwitchId}
                className="font-normal text-foreground text-base leading-snug cursor-pointer max-[360px]:tracking-tight"
              >
                {t('account.useBook')}
              </Label>
              <Pill id={bookBetaId} tone="neutral" className="px-1.5">
                {t('account.bookBeta')}
              </Pill>
            </div>
            <p
              id={bookDescId}
              className="col-start-2 row-start-2 m-0 text-xs text-muted-foreground leading-normal max-sm:col-end-4 max-[360px]:tracking-tight"
            >
              {t('account.bookHint')}
            </p>
            <Switch
              className="col-start-3 row-start-1 sm:row-span-2"
              id={bookSwitchId}
              data-testid="account-book"
              squash
              checked={bookChecked}
              onCheckedChange={(checked) =>
                setPersonalArea.mutate(checked, {
                  onSuccess: () => {
                    if (checked) {
                      // On to the spending book, where the first-wallet popup opens.
                      close();
                      if (pathname !== '/trips') navigate('/trips');
                    }
                  },
                })
              }
              disabled={setPersonalArea.isPending}
              aria-describedby={`${bookBetaId} ${bookDescId}`}
            />
          </Item>
          {setPersonalArea.error ? (
            <InlineError error={setPersonalArea.error} className="fsl-account-menu__book-error m-1" />
          ) : null}

          {personalArea && (
            <Item asChild className={row}>
              <button
                type="button"
                className="fsl-account-menu__reload-data"
                data-testid="account-reload-data"
                onClick={() => {
                  void resetTxCopy();
                  setReloadStarted(true);
                }}
              >
                <Icon name="rotateCcw" />
                {t('account.reloadData')}
              </button>
            </Item>
          )}
        </GroupedList>
      </section>
      <GroupedList bordered>
        <Item asChild className={row}>
          <button type="button" ref={sharingRowRef} data-testid="account-data-sharing" onClick={() => setSharingOpen(true)}>
            <Icon name="eye-off" />
            <span className="flex-1">{t('dataSharing.title')}</span>
            {sharingCount !== null && (
              <span className="text-sm text-muted-foreground">
                {sharingCount ? t('dataSharing.someOn', { n: sharingCount }) : t('dataSharing.allOff')}
              </span>
            )}
            {chevron}
          </button>
        </Item>
        <Item asChild className={row}>
          <Link to="/privacy" onClick={close}>
            <Icon name="shield" />
            <span className="flex-1">{t('privacy.title')}</span>
            {chevron}
          </Link>
        </Item>
        <Item asChild className={row}>
          <button
            type="button"
            className="fsl-account-menu__sign-out disabled:opacity-50"
            disabled={signingOut}
            aria-busy={signingOut}
            onClick={signOut}
          >
            <Icon name="logout" />
            {t('trips.signOut')}
          </button>
        </Item>
        <HoldButton
          variant="row"
          icon="trash"
          label={t('accountDelete.row')}
          hint={t('accountDelete.hold')}
          active={menuVisible}
          data-testid="account-delete-row"
          className="fsl-account-menu__row fsl-account-menu__link fsl-account-menu__delete min-h-12 rounded-none w-full [&_svg]:size-5! max-[360px]:px-2 max-[360px]:gap-1 max-[360px]:[&>span[aria-hidden]]:px-2 max-[360px]:[&>span[aria-hidden]]:gap-1"
          onComplete={(key) => {
            deleteHoldKey.current = key;
            setDeleteOpen(true);
          }}
        />
      </GroupedList>

      {error !== null && <InlineError error={error} className="fsl-account-menu__error m-0" />}

      {acceptedJoin && <Snackbar message={t('join.accepted')} />}
      {reloadStarted && <Snackbar message={t('account.reloadDataStarted')} />}
    </div>
  );

  const accountPages = (
    <>
      {page === 'profile' && <EditProfileSheet user={u} onClose={() => setPage(null)} />}
      <Sheet open={page === 'methods'} onClose={() => setPage(null)} title={t('account.methods')}>
        {meQuery.data && <LinkedAccounts showHeading={false} me={meQuery.data} />}
      </Sheet>
    </>
  );

  const themePicker = (
    <ThemePicker
      open={themeOpen}
      onClose={() => setThemeOpen(false)}
      title={t('theme.title')}
      explain={t('theme.personalExplain')}
      value={currentTheme}
      onChange={(theme) => setMyTheme.mutate(theme)}
      busy={setMyTheme.isPending}
      error={setMyTheme.error}
    />
  );

  const notificationsModal = (
    <NotificationSettingsModal
      open={notificationsOpen}
      onClose={() => setNotificationsOpen(false)}
      user={u}
    />
  );

  const deleteSheet = <DeleteAccountSheet open={deleteOpen} onClose={() => setDeleteOpen(false)} />;

  const sharingSheet = <DataSharingSheet open={sharingOpen} onClose={() => setSharingOpen(false)} />;
  const installSheet = <InstallAppSheet open={installOpen} onClose={() => setInstallOpen(false)} />;

  if (wide) {
    return (
      <div className="fsl-account-menu relative inline-flex" ref={wrapperRef}>
        {trigger}
        {menuVisible && (
          <div
            role="dialog"
            aria-label={t('account.label')}
            className="fsl-account-menu__popover absolute top-full mt-2 right-0 w-[390px] max-h-[calc(100dvh-5rem)] overflow-y-auto max-w-[calc(100vw-2rem)] p-2 bg-card rounded-xl shadow-lg border border-border z-30 box-border"
          >
            {body}
          </div>
        )}
        {accountPages}
        {themePicker}
        {notificationsModal}
        {installSheet}
        {sharingSheet}
        {deleteSheet}
      </div>
    );
  }

  return (
    <span className="fsl-account-menu inline-flex">
      {trigger}
      <Sheet open={menuVisible} onClose={close} title={t('account.label')}>
        {body}
      </Sheet>
      {accountPages}
      {themePicker}
      {notificationsModal}
      {installSheet}
      {sharingSheet}
      {deleteSheet}
    </span>
  );
}
