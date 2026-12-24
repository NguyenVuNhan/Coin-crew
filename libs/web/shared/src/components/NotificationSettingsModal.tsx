import { useEffect, useId, useRef, useState } from 'react';
import { useLocation } from 'react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { DEFAULT_DEPOSIT_REMINDER_DAYS, type UserNotificationSettings } from '@cc/core';
import { apiSend } from '@cc/web-data-access/client';
import { usePersonalArea } from '@cc/web-data-access/hooks';
import { useNotificationSettings } from '@cc/web-data-access/notifications';
import { useWalletDetails } from '@cc/web-data-access/personalMoney';
import { useT } from '@cc/web-i18n';
import { usePlatform } from '@cc/web-platform';
import { isZaloWebView } from '@cc/web-util/zaloEnv';
import { Button } from '@cc/web-ui/components/Button';
import { Sheet } from '@cc/web-ui/components/Sheet';
import { Icon } from '@cc/web-ui/components/icons';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { Label } from '@cc/web-ui/components/ui/label';
import { Switch } from '@cc/web-ui/components/ui/switch';
import { PushSettingsGroup } from './PushSettingsGroup';
import { signInHref } from './SignInButtons';

export interface NotificationUser {
  email?: string | null;
  name?: string | null;
}

export interface NotificationSettingsModalProps {
  open: boolean;
  onClose: () => void;
  user?: NotificationUser | null;
}

const DEFAULT_SETTINGS: UserNotificationSettings = {
  transactionCrud: true,
  loanReminders: true,
  monthlyNotice: true,
  depositReminders: true,
  depositReminderDays: DEFAULT_DEPOSIT_REMINDER_DAYS,
};

const MIN_REMINDER_DAYS = 1;
const MAX_REMINDER_DAYS = 30;
const STEP_CLASS =
  'size-11 shrink-0 rounded-full p-0 text-lg aria-disabled:opacity-50 aria-disabled:cursor-not-allowed';

export function NotificationSettingsModal({
  open,
  onClose,
  user,
}: NotificationSettingsModalProps) {
  const t = useT();
  const platform = usePlatform();
  const isZmp = platform.kind === 'zmp';
  const inZalo = isZaloWebView();
  const webHost = (() => {
    try {
      return new URL(platform.apiBase).host;
    } catch {
      return platform.apiBase;
    }
  })();
  const location = useLocation();
  const returnTo = location.pathname;
  const queryClient = useQueryClient();

  const hasEmail = Boolean(user?.email);

  const txSwitchId = useId();
  const txDescId = useId();
  const loanSwitchId = useId();
  const loanDescId = useId();
  const monthlySwitchId = useId();
  const monthlyDescId = useId();
  const depositSwitchId = useId();
  const depositDescId = useId();

  // The deposit reminder is a push, so users without an email read their settings too.
  const { data, error: fetchError } = useNotificationSettings({ enabled: open && Boolean(user) });
  const personalOn = usePersonalArea();
  const walletsQuery = useWalletDetails({ enabled: open && Boolean(user) && personalOn });
  const hasSavingWallet = (walletsQuery.data?.wallets ?? []).some(
    (w) => w.kind === 'saving' && !w.archived,
  );

  const settings = data?.settings ?? DEFAULT_SETTINGS;

  const updateMutation = useMutation({
    mutationFn: (patch: Partial<UserNotificationSettings>) =>
      apiSend<{ settings: UserNotificationSettings }>('/api/me/notifications', 'PATCH', patch),
    onMutate: async (patch) => {
      await queryClient.cancelQueries({ queryKey: ['me', 'notifications'] });
      const previous = queryClient.getQueryData<{ settings: UserNotificationSettings }>([
        'me',
        'notifications',
      ]);
      const prevSettings = previous?.settings ?? DEFAULT_SETTINGS;
      queryClient.setQueryData<{ settings: UserNotificationSettings }>(['me', 'notifications'], {
        settings: { ...prevSettings, ...patch },
      });
      return { previous };
    },
    onError: (_err, _vars, context) => {
      if (context?.previous) {
        queryClient.setQueryData(['me', 'notifications'], context.previous);
      }
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ['me', 'notifications'] });
    },
  });

  const handleToggle = (key: keyof UserNotificationSettings, checked: boolean) => {
    if (!hasEmail) return;
    updateMutation.mutate({ [key]: checked });
  };

  const depositOn = settings.depositReminders ?? true;
  const savedLeadDays = settings.depositReminderDays ?? DEFAULT_DEPOSIT_REMINDER_DAYS;
  // Taps change the number at once; one save goes 500 ms after the last tap.
  const [localLeadDays, setLocalLeadDays] = useState<number | null>(null);
  const leadTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const leadDays = localLeadDays ?? savedLeadDays;
  const mutateRef = useRef(updateMutation.mutate);
  mutateRef.current = updateMutation.mutate;
  /** The number waiting to be saved, if a save is still on its timer. */
  const pendingLeadDays = useRef<number | null>(null);
  const saveLeadDays = (next: number) => {
    mutateRef.current(
      { depositReminderDays: next },
      { onSettled: () => setLocalLeadDays((cur) => (cur === next ? null : cur)) },
    );
  };
  const flushLeadDaysRef = useRef(() => {});
  // Closing the sheet (or leaving the screen) sends a waiting change now instead of dropping it.
  flushLeadDaysRef.current = () => {
    if (leadTimer.current) clearTimeout(leadTimer.current);
    leadTimer.current = null;
    const next = pendingLeadDays.current;
    pendingLeadDays.current = null;
    if (next !== null) saveLeadDays(next);
  };
  const setLeadDays = (days: number) => {
    const next = Math.min(MAX_REMINDER_DAYS, Math.max(MIN_REMINDER_DAYS, days));
    setLocalLeadDays(next);
    pendingLeadDays.current = next;
    if (leadTimer.current) clearTimeout(leadTimer.current);
    leadTimer.current = setTimeout(() => flushLeadDaysRef.current(), 500);
  };
  useEffect(() => {
    if (!open) flushLeadDaysRef.current();
  }, [open]);
  useEffect(() => () => flushLeadDaysRef.current(), []);

  const linkHref = signInHref('google', returnTo, 'link');

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t('notifications.title')}
      className="fsl-notification-settings"
    >
      <div className="fsl-notification-settings__body flex flex-col gap-3">
        <PushSettingsGroup />

        {data && personalOn && hasSavingWallet && (
          <div className="flex flex-col gap-2">
            <p className="fsl-notification-settings__section-label m-0 px-1 text-sm font-semibold text-muted-foreground">
              {t('notifications.depositSection')}
            </p>
            <div className="fsl-notification-settings__deposits flex flex-col divide-y divide-border rounded-xl border border-border bg-card p-1">
              <div className="flex items-center justify-between gap-3 p-3 min-h-11">
                <div className="flex flex-col gap-0.5 flex-1 pr-2">
                  <Label
                    htmlFor={depositSwitchId}
                    className="font-semibold text-foreground text-base leading-snug cursor-pointer"
                  >
                    {t('notifications.depositReminders')}
                  </Label>
                  <p id={depositDescId} className="m-0 text-sm text-muted-foreground leading-normal">
                    {t('notifications.depositRemindersDesc')}
                  </p>
                </div>
                <Switch
                  id={depositSwitchId}
                  checked={depositOn}
                  onCheckedChange={(checked) => updateMutation.mutate({ depositReminders: checked })}
                  disabled={updateMutation.isPending}
                  aria-describedby={depositDescId}
                />
              </div>

              {depositOn && (
                <div className="flex flex-col gap-1 p-3">
                  <div className="flex items-center justify-between gap-3">
                    <span className="font-semibold text-foreground text-base">
                      {t('notifications.depositLead')}
                    </span>
                    <div className="flex items-center gap-2">
                      <Button
                        variant="secondary"
                        className={STEP_CLASS}
                        aria-label={t('notifications.depositLeadLess')}
                        aria-disabled={leadDays <= MIN_REMINDER_DAYS ? true : undefined}
                        onClick={() => {
                          if (leadDays > MIN_REMINDER_DAYS) setLeadDays(leadDays - 1);
                        }}
                      >
                        −
                      </Button>
                      <span
                        data-testid="deposit-lead-days"
                        aria-live="polite"
                        className="min-w-16 text-center font-semibold text-foreground tabular-nums"
                      >
                        {t('notifications.depositLeadDays', { n: leadDays })}
                      </span>
                      <Button
                        variant="secondary"
                        className={STEP_CLASS}
                        aria-label={t('notifications.depositLeadMore')}
                        aria-disabled={leadDays >= MAX_REMINDER_DAYS ? true : undefined}
                        onClick={() => {
                          if (leadDays < MAX_REMINDER_DAYS) setLeadDays(leadDays + 1);
                        }}
                      >
                        +
                      </Button>
                    </div>
                  </div>
                  <p className="m-0 text-sm text-muted-foreground leading-normal">
                    {t('notifications.depositLeadHint')}
                  </p>
                </div>
              )}
            </div>
          </div>
        )}

        <div className="flex flex-col gap-2">
          <p className="fsl-notification-settings__section-label m-0 px-1 text-sm font-semibold text-muted-foreground">
            {t('notifications.emailSection')}
          </p>

          <div className="fsl-notification-settings__list flex flex-col divide-y divide-border rounded-xl border border-border bg-card p-1">
            <div className="flex items-center justify-between gap-3 p-3 min-h-11">
              <div className="flex flex-col gap-0.5 flex-1 pr-2">
                <Label
                  htmlFor={txSwitchId}
                  className="font-semibold text-foreground text-base leading-snug cursor-pointer"
                >
                  {t('notifications.transactionCrud')}
                </Label>
                <p id={txDescId} className="m-0 text-sm text-muted-foreground leading-normal">
                  {t('notifications.transactionCrudDesc')}
                </p>
              </div>
              <Switch
                id={txSwitchId}
                checked={settings.transactionCrud}
                onCheckedChange={(checked) => handleToggle('transactionCrud', checked)}
                disabled={!hasEmail || updateMutation.isPending}
                aria-describedby={txDescId}
              />
            </div>

            <div className="flex items-center justify-between gap-3 p-3 min-h-11">
              <div className="flex flex-col gap-0.5 flex-1 pr-2">
                <Label
                  htmlFor={loanSwitchId}
                  className="font-semibold text-foreground text-base leading-snug cursor-pointer"
                >
                  {t('notifications.loanReminders')}
                </Label>
                <p id={loanDescId} className="m-0 text-sm text-muted-foreground leading-normal">
                  {t('notifications.loanRemindersDesc')}
                </p>
              </div>
              <Switch
                id={loanSwitchId}
                checked={settings.loanReminders}
                onCheckedChange={(checked) => handleToggle('loanReminders', checked)}
                disabled={!hasEmail || updateMutation.isPending}
                aria-describedby={loanDescId}
              />
            </div>

            <div className="flex items-center justify-between gap-3 p-3 min-h-11">
              <div className="flex flex-col gap-0.5 flex-1 pr-2">
                <Label
                  htmlFor={monthlySwitchId}
                  className="font-semibold text-foreground text-base leading-snug cursor-pointer"
                >
                  {t('notifications.monthlyNotice')}
                </Label>
                <p id={monthlyDescId} className="m-0 text-sm text-muted-foreground leading-normal">
                  {t('notifications.monthlyNoticeDesc')}
                </p>
              </div>
              <Switch
                id={monthlySwitchId}
                checked={settings.monthlyNotice}
                onCheckedChange={(checked) => handleToggle('monthlyNotice', checked)}
                disabled={!hasEmail || updateMutation.isPending}
                aria-describedby={monthlyDescId}
              />
            </div>

            {!hasEmail && (
              <div className="fsl-notification-settings__warning flex flex-col gap-2 p-3">
                <div className="flex items-start gap-2">
                  <Icon name="info" size={18} className="shrink-0 mt-0.5 text-muted-foreground" />
                  <p className="m-0 text-sm leading-relaxed text-foreground">
                    {t('notifications.noEmailWarning')}
                  </p>
                </div>
                {!isZmp && !inZalo ? (
                  <Button
                    variant="secondary"
                    href={linkHref}
                    className="fsl-notification-settings__link-btn self-start min-h-11"
                  >
                    <Icon name="link" size={16} />
                    <span>{t('account.link')}</span>
                  </Button>
                ) : isZmp ? (
                  <div className="fsl-notification-settings__zmp-web flex flex-col items-start gap-1">
                    <p className="m-0 text-sm text-muted-foreground">
                      {t('account.manageOnWeb')}
                    </p>
                    <Button
                      variant="ghost"
                      className="fsl-notification-settings__open-web -ml-2"
                      onClick={() => {
                        void platform.openExternal(platform.apiBase + '/groups');
                      }}
                    >
                      <span>{webHost}</span>
                      <Icon name="arrow-up-right" size={16} />
                    </Button>
                  </div>
                ) : (
                  <p className="fsl-notification-settings__zalo-web m-0 text-sm text-muted-foreground">
                    {t('notifications.linkGoogleInZalo')}
                  </p>
                )}
              </div>
            )}
          </div>
        </div>

        {(fetchError || updateMutation.error) && (
          <InlineError error={fetchError || updateMutation.error} />
        )}
      </div>
    </Sheet>
  );
}
