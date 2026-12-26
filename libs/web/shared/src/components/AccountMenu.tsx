import { useState, useRef, useEffect, useId, type ChangeEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { DEFAULT_THEME, isThemeId, type MeUserView, type Gender, type ThemeId } from '@cc/core';
import { cn } from '@cc/web-ui/lib/utils';
import { readCachedTheme } from '@cc/web-ui/lib/theme';
import { useT } from '@cc/web-i18n';
import { useIsWide } from '@cc/web-util/media';
import { apiSend } from '@cc/web-data-access/client';
import { useMe, usePersonalArea } from '@cc/web-data-access/hooks';
import { useSetPersonalArea } from '@cc/web-data-access/personal';
import { resetTxCopy } from '@cc/web-data-access/txCopy/hooks';
import { useSetMyTheme } from '@cc/web-data-access/theme';
import { signOut as signOutHere } from '@cc/web-data-access/signOut';
import { usePlatform } from '@cc/web-platform';
import { Sheet } from '@cc/web-ui/components/Sheet';
import { Avatar } from '@cc/web-ui/components/Avatar';
import { LanguageButton } from '@cc/web-ui/components/LanguageButton';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { Button } from '@cc/web-ui/components/Button';
import { Icon } from '@cc/web-ui/components/icons';
import { AvatarCropModal } from '@cc/web-ui/components/AvatarCropModal';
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
import { Input } from '@cc/web-ui/components/ui/input';
import { Label } from '@cc/web-ui/components/ui/label';
import { Switch } from '@cc/web-ui/components/ui/switch';

export type AccountMenuUser = {
  name: string;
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

  const meQuery = useMe({ enabled: propUser === undefined });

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
  const [savingProfile, setSavingProfile] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const [displayName, setDisplayName] = useState('');
  const [gender, setGender] = useState<Gender | null>(null);

  const [cropOpen, setCropOpen] = useState(false);
  const [cropSrc, setCropSrc] = useState<string | null>(null);
  const [themeOpen, setThemeOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [installOpen, setInstallOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const deleteHoldKey = useRef<HoldKey | null>(null);
  useEffect(() => {
    if (!deleteOpen) return;
    // Focus can move into the confirmation sheet before the held key is released.
    function preventCarriedActivation(event: KeyboardEvent) {
      if (event.key !== deleteHoldKey.current) return;
      if (event.type === 'keyup' || event.repeat) event.preventDefault();
      if (event.type === 'keyup' || !event.repeat) deleteHoldKey.current = null;
    }
    window.addEventListener('keydown', preventCarriedActivation, true);
    window.addEventListener('keyup', preventCarriedActivation, true);
    return () => {
      deleteHoldKey.current = null;
      window.removeEventListener('keydown', preventCarriedActivation, true);
      window.removeEventListener('keyup', preventCarriedActivation, true);
    };
  }, [deleteOpen]);
  const { menuRow } = useInstallVisibility();
  const setMyTheme = useSetMyTheme();

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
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
    if (u) {
      setDisplayName(u.name ?? '');
      setGender(u.gender ?? null);
    }
  }, [u?.name, u?.gender]);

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
    if (!wide || !open || cropOpen || themeOpen || notificationsOpen || installOpen || deleteOpen) return;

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
  }, [wide, open, cropOpen, themeOpen, notificationsOpen, installOpen, deleteOpen]);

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

  const handlePhotoFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setCropSrc(reader.result);
        setCropOpen(true);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleSaveCroppedPhoto = async (croppedDataUrl: string) => {
    setCropOpen(false);
    setError(null);
    try {
      await apiSend('/api/me', 'PATCH', { avatarUrl: croppedDataUrl });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['me'] }),
        queryClient.invalidateQueries({ queryKey: ['trips'] }),
        queryClient.invalidateQueries({ queryKey: ['trip'] }),
      ]);
    } catch (err) {
      setError(err);
    }
  };

  const handleRemovePhoto = async () => {
    setError(null);
    try {
      await apiSend('/api/me', 'PATCH', { avatarUrl: null });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['me'] }),
        queryClient.invalidateQueries({ queryKey: ['trips'] }),
        queryClient.invalidateQueries({ queryKey: ['trip'] }),
      ]);
    } catch (err) {
      setError(err);
    }
  };

  const handleSaveProfile = async () => {
    if (!displayName.trim()) return;
    setSavingProfile(true);
    setError(null);
    try {
      await apiSend('/api/me', 'PATCH', {
        name: displayName.trim(),
        gender,
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['me'] }),
        queryClient.invalidateQueries({ queryKey: ['trips'] }),
        queryClient.invalidateQueries({ queryKey: ['trip'] }),
      ]);
    } catch (err) {
      setError(err);
    } finally {
      setSavingProfile(false);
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

  const menuVisible = open && !cropOpen && !themeOpen && !notificationsOpen && !installOpen && !deleteOpen;
  const body = (
    <div className="fsl-account-menu__body flex flex-col gap-3">
      {meQuery.data?.user?.deleteAfter && (
        <DeleteAccountPendingBanner deleteAfter={meQuery.data.user.deleteAfter} />
      )}
      <div className="fsl-account-menu__identity m-0">
        <div className="fsl-account-menu__avatar-row flex items-center gap-3 mb-2">
          <Avatar name={u.name} avatarUrl={u.avatarUrl} size="md" />
          <div className="fsl-account-menu__photo-actions flex flex-col gap-1">
            <input
              type="file"
              ref={fileInputRef}
              accept="image/*"
              style={{ display: 'none' }}
              onChange={handlePhotoFileChange}
            />
            <button
              type="button"
              className="fsl-account-menu__photo-btn inline-flex items-center gap-1 bg-transparent p-0 text-xs font-medium text-primary hover:underline cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-xs"
              onClick={() => fileInputRef.current?.click()}
            >
              <Icon name="camera" size={16} />
              <span>{t('account.changePhoto')}</span>
            </button>
            {u.avatarUrl && (
              <button
                type="button"
                className="fsl-account-menu__photo-btn fsl-account-menu__photo-btn--remove inline-flex items-center gap-1 bg-transparent p-0 text-xs font-medium text-danger hover:underline cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-xs"
                onClick={handleRemovePhoto}
              >
                {t('account.removePhoto')}
              </button>
            )}
          </div>
        </div>

        <div className="fsl-account-menu__info flex flex-col">
          <p className="fsl-account-menu__name m-0 text-base font-semibold text-foreground leading-normal">{u.name}</p>
          <p className="fsl-account-menu__email m-0 mt-1 text-sm text-muted-foreground break-all leading-normal">
            {u.email ?? t('account.zaloAccount')}
          </p>
        </div>
      </div>

      <div className="fsl-account-menu__profile-form flex flex-col gap-3 m-0 p-3 bg-muted rounded-xl">
        <div className="fsl-form-group flex flex-col gap-1.5">
          <Label htmlFor="fsl-account-name-input" className="fsl-form-label text-foreground">
            {t('account.displayName')}
          </Label>
          <Input
            id="fsl-account-name-input"
            type="text"
            className="fsl-input"
            aria-label={t('account.displayName')}
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
          />
        </div>

        <div className="fsl-account-menu__gender-group flex flex-col gap-1.5">
          <span className="fsl-form-label text-sm font-medium text-foreground">{t('account.gender')}</span>
          <div className="fsl-account-menu__gender-toggle flex gap-2" role="radiogroup" aria-label={t('account.gender')}>
            <button
              type="button"
              role="radio"
              aria-checked={gender === 'M'}
              className={cn(
                'fsl-account-menu__gender-btn flex-1 inline-flex items-center justify-center gap-1 min-h-11 px-2 border rounded-xl text-sm font-medium transition-colors motion-reduce:transition-none cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                gender === 'M'
                  ? 'fsl-account-menu__gender-btn--selected bg-card text-foreground font-semibold shadow-sm border-border'
                  : 'bg-card/50 text-muted-foreground border-transparent hover:text-foreground hover:bg-card',
              )}
              onClick={() => setGender(gender === 'M' ? null : 'M')}
            >
              <Icon name="mars" size={16} />
              <span>{t('people.genderMale')}</span>
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={gender === 'F'}
              className={cn(
                'fsl-account-menu__gender-btn flex-1 inline-flex items-center justify-center gap-1 min-h-11 px-2 border rounded-xl text-sm font-medium transition-colors motion-reduce:transition-none cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                gender === 'F'
                  ? 'fsl-account-menu__gender-btn--selected bg-card text-foreground font-semibold shadow-sm border-border'
                  : 'bg-card/50 text-muted-foreground border-transparent hover:text-foreground hover:bg-card',
              )}
              onClick={() => setGender(gender === 'F' ? null : 'F')}
            >
              <Icon name="venus" size={16} />
              <span>{t('people.genderFemale')}</span>
            </button>
          </div>
        </div>

        <Button
          variant="primary"
          block
          loading={savingProfile}
          disabled={!displayName.trim() || savingProfile}
          onClick={handleSaveProfile}
          className="fsl-account-menu__save-profile mt-1"
        >
          {t('account.saveProfile')}
        </Button>
      </div>

      {incomingMerge && <MergeRequestBanner request={incomingMerge} />}
      {joiningRequests.map((req) => (
        <MergeRequestBanner
          key={req.id}
          request={req}
          onAccepted={() => setAcceptedJoin(true)}
        />
      ))}

      {meQuery.data && <LinkedAccounts me={meQuery.data} />}

      <div className="fsl-account-menu__list flex flex-col border border-border rounded-xl p-1 bg-card">
        <Link
          to="/me/bank"
          className={cn(
            'fsl-account-menu__row fsl-account-menu__link flex items-center justify-between min-h-11 rounded-lg px-3 text-base text-foreground hover:bg-accent transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          )}
          onClick={close}
        >
          <span className="fsl-account-menu__row-left inline-flex items-center gap-2">
            <Icon name="bank" size={20} />
            <span>{t('bankForm.title')}</span>
          </span>
          <Icon name="chevronRight" size={20} className="fsl-account-menu__chevron text-muted-foreground shrink-0" />
        </Link>

        <button
          ref={themeRowRef}
          type="button"
          className={cn(
            'fsl-account-menu__row fsl-account-menu__link fsl-account-menu__theme flex items-center justify-between min-h-11 rounded-lg px-3 text-base text-foreground bg-transparent hover:bg-accent transition-colors motion-reduce:transition-none cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          )}
          onClick={() => {
            setMyTheme.reset();
            setThemeOpen(true);
          }}
        >
          <span className="fsl-account-menu__row-left inline-flex items-center gap-2">
            <Icon name="palette" size={20} />
            <span>{t('theme.title')}</span>
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="text-muted-foreground">{t(`theme.name.${currentTheme}`)}</span>
            <Icon name="chevronRight" size={20} className="fsl-account-menu__chevron text-muted-foreground shrink-0" />
          </span>
        </button>

        <button
          ref={notificationsRowRef}
          type="button"
          className={cn(
            'fsl-account-menu__row fsl-account-menu__link fsl-account-menu__notifications flex items-center justify-between min-h-11 rounded-lg px-3 text-base text-foreground bg-transparent hover:bg-accent transition-colors motion-reduce:transition-none cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          )}
          onClick={() => setNotificationsOpen(true)}
        >
          <span className="fsl-account-menu__row-left inline-flex items-center gap-2">
            <Icon name="bell" size={20} />
            <span>{t('notifications.title')}</span>
          </span>
          <Icon name="chevronRight" size={20} className="fsl-account-menu__chevron text-muted-foreground shrink-0" />
        </button>

        <div
          className={cn(
            'fsl-account-menu__row fsl-account-menu__book flex items-center justify-between gap-3 min-h-11 rounded-lg px-3 py-2 text-base text-foreground',
          )}
        >
          <div className="fsl-account-menu__row-left flex items-start gap-2 min-w-0">
            <Icon name="wallet" size={20} className="shrink-0 mt-0.5" />
            <div className="flex flex-col min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <Label
                  htmlFor={bookSwitchId}
                  className="font-normal text-foreground text-base leading-snug cursor-pointer"
                >
                  {t('account.book')}
                </Label>
                <Pill id={bookBetaId} tone="neutral">{t('account.bookBeta')}</Pill>
              </div>
              <p id={bookDescId} className="m-0 text-sm text-muted-foreground leading-normal">
                {t('account.bookHint')}
              </p>
            </div>
          </div>
          <Switch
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
        </div>
        {setPersonalArea.error ? (
          <InlineError error={setPersonalArea.error} className="fsl-account-menu__book-error m-1" />
        ) : null}

        {personalArea && (
          <button
            type="button"
            data-testid="account-reload-data"
            className={cn(
              'fsl-account-menu__row fsl-account-menu__link fsl-account-menu__reload-data flex items-start gap-2 min-h-11 rounded-lg px-3 py-2 text-base text-foreground bg-transparent hover:bg-accent transition-colors motion-reduce:transition-none cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring text-left',
            )}
            onClick={() => {
              void resetTxCopy();
              setReloadStarted(true);
            }}
          >
            <Icon name="rotateCcw" size={20} className="shrink-0 mt-0.5" />
            <div className="flex flex-col min-w-0">
              <span className="font-normal text-foreground text-base leading-snug">
                {t('account.reloadData')}
              </span>
              <p className="m-0 text-sm text-muted-foreground leading-normal">
                {t('account.reloadDataHint')}
              </p>
            </div>
          </button>
        )}

        {menuRow && (
          <button
            ref={installRowRef}
            type="button"
            data-testid="account-install"
            className={cn(
              'fsl-account-menu__row fsl-account-menu__link fsl-account-menu__install flex items-center justify-between min-h-11 rounded-lg px-3 text-base text-foreground bg-transparent hover:bg-accent transition-colors motion-reduce:transition-none cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            )}
            onClick={() => setInstallOpen(true)}
          >
            <span className="fsl-account-menu__row-left inline-flex items-center gap-2">
              <Icon name="smartphone" size={20} />
              <span>{t('install.menuRow')}</span>
            </span>
            <Icon name="chevronRight" size={20} className="fsl-account-menu__chevron text-muted-foreground shrink-0" />
          </button>
        )}

        <div className="fsl-account-menu__row flex items-center justify-between min-h-11 rounded-lg px-3 text-base text-foreground">
          <span>{t('account.language')}</span>
          <LanguageButton />
        </div>

        <Link
          to="/privacy"
          className={cn(
            'fsl-account-menu__row fsl-account-menu__link flex items-center justify-between min-h-11 rounded-lg px-3 text-base text-foreground hover:bg-accent transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          )}
          onClick={close}
        >
          <span>{t('privacy.title')}</span>
          <Icon name="chevronRight" size={20} className="fsl-account-menu__chevron text-muted-foreground shrink-0" />
        </Link>

        <DeleteAccountRow
          active={menuVisible}
          onHeld={(key) => {
            deleteHoldKey.current = key;
            setDeleteOpen(true);
          }}
        />
      </div>

      {error !== null && (
        <InlineError error={error} className="fsl-account-menu__error m-0" />
      )}

      {acceptedJoin && <Snackbar message={t('join.accepted')} />}
      {reloadStarted && <Snackbar message={t('account.reloadDataStarted')} />}

      <Button
        variant="secondary"
        block
        loading={signingOut}
        onClick={signOut}
        className="fsl-account-menu__sign-out m-0"
      >
        {t('trips.signOut')}
      </Button>
    </div>
  );

  const cropModal = cropOpen && cropSrc ? (
    <AvatarCropModal
      open={cropOpen}
      imageSrc={cropSrc}
      onSave={handleSaveCroppedPhoto}
      onCancel={() => setCropOpen(false)}
    />
  ) : null;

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

  const installSheet = <InstallAppSheet open={installOpen} onClose={() => setInstallOpen(false)} />;

  if (wide) {
    return (
      <div className="fsl-account-menu relative inline-flex" ref={wrapperRef}>
        {trigger}
        {menuVisible && (
          <div
            role="dialog"
            aria-label={t('account.label')}
            className="fsl-account-menu__popover absolute top-full mt-2 right-0 w-[348px] max-w-[calc(100vw-2rem)] p-2 bg-card rounded-xl shadow-lg border border-border z-30 box-border"
          >
            {body}
          </div>
        )}
        {cropModal}
        {themePicker}
        {notificationsModal}
        {installSheet}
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
      {cropModal}
      {themePicker}
      {notificationsModal}
      {installSheet}
      {deleteSheet}
    </span>
  );
}

const HOLD_MS = 2000;
type HoldKey = ' ' | 'Enter';

function DeleteAccountRow({ active, onHeld }: { active: boolean; onHeld: (key: HoldKey | null) => void }) {
  const t = useT();
  const hint = useId();
  const hold = useRef<{ input: number | HoldKey; timer: number } | null>(null);
  const [holding, setHolding] = useState(false);

  function cancel() {
    if (!hold.current) return;
    window.clearTimeout(hold.current.timer);
    hold.current = null;
    setHolding(false);
  }

  useEffect(() => {
    if (!active) return;
    window.addEventListener('blur', cancel);
    window.addEventListener('pagehide', cancel);
    document.addEventListener('visibilitychange', cancel);
    document.addEventListener('pointerdown', cancel, true);
    return () => {
      cancel();
      window.removeEventListener('blur', cancel);
      window.removeEventListener('pagehide', cancel);
      document.removeEventListener('visibilitychange', cancel);
      document.removeEventListener('pointerdown', cancel, true);
    };
  }, [active]);

  function start(input: number | HoldKey) {
    if (!active || hold.current) return;
    setHolding(true);
    const timer = window.setTimeout(() => {
      cancel();
      onHeld(typeof input === 'string' ? input : null);
    }, HOLD_MS);
    hold.current = { input, timer };
  }

  const renderContent = (hintId?: string) => (
    <>
      <Icon name="trash" size={20} />
      <span>
        {t('accountDelete.row')}
        <span id={hintId} className={cn('block text-sm', hintId && 'text-muted-foreground')}>
          {t('accountDelete.hold')}
        </span>
      </span>
    </>
  );

  return (
    <Button
      variant="ghost"
      data-testid="account-delete-row"
      aria-describedby={hint}
      aria-label={t('accountDelete.row')}
      className={cn(
        'fsl-account-menu__row fsl-account-menu__link fsl-account-menu__delete relative h-auto min-h-11 justify-start gap-2 overflow-hidden whitespace-normal rounded-lg px-3 py-2 text-left text-base font-normal select-none touch-pan-y motion-reduce:transition-none',
        holding
          ? 'bg-danger-soft text-danger hover:bg-danger-soft hover:text-danger dark:hover:bg-danger-soft transition-none'
          : 'bg-transparent text-danger hover:bg-accent hover:text-danger motion-safe:transition-[color,background-color] motion-safe:duration-150 motion-safe:ease-out',
      )}
      onContextMenu={(event) => event.preventDefault()}
      onPointerDown={(event) => {
        if (!event.isPrimary || event.button !== 0) return;
        event.currentTarget.setPointerCapture?.(event.pointerId);
        start(event.pointerId);
      }}
      onPointerMove={(event) => {
        if (hold.current?.input !== event.pointerId) return;
        // Touch capture keeps delivering events even outside the row.
        const rect = event.currentTarget.getBoundingClientRect();
        if (event.clientX < rect.left || event.clientX >= rect.right ||
            event.clientY < rect.top || event.clientY >= rect.bottom) cancel();
      }}
      onPointerUp={cancel}
      onPointerCancel={cancel}
      onLostPointerCapture={cancel}
      onPointerLeave={() => {
        if (typeof hold.current?.input === 'number') cancel();
      }}
      onBlur={cancel}
      onKeyDown={(event) => {
        if (event.key === 'Escape') cancel();
        if (event.key !== ' ' && event.key !== 'Enter') return;
        event.preventDefault();
        if (!event.repeat) start(event.key);
      }}
      onKeyUp={(event) => {
        if (hold.current?.input === event.key) cancel();
      }}
    >
      {renderContent(hint)}
      <span
        aria-hidden="true"
        className={cn(
          'pointer-events-none absolute inset-0 flex items-center justify-start gap-2 rounded-[inherit] bg-destructive px-3 py-2 text-primary-foreground motion-reduce:hidden',
          holding
            ? 'opacity-100 [clip-path:inset(0_0_0_0)] motion-safe:transition-[clip-path] motion-safe:ease-linear'
            : 'opacity-0 [clip-path:inset(0_100%_0_0)] motion-safe:transition-[clip-path,opacity] motion-safe:duration-150 motion-safe:ease-out',
        )}
        style={{ transitionDuration: holding ? `${HOLD_MS}ms` : undefined }}
      >
        {renderContent()}
      </span>
    </Button>
  );
}
