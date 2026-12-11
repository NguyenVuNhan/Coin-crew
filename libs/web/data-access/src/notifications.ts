import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { DEFAULT_DEPOSIT_REMINDER_DAYS, type UserNotificationSettings } from '@cc/core';
import { apiFetch } from './client';

export const NOTIFICATION_SETTINGS_KEY = ['me', 'notifications'] as const;

export interface NotificationSettingsResponse {
  settings: UserNotificationSettings;
}

/** The user's notification settings; shared by the settings sheet and the deposit reminder lead. */
export function useNotificationSettings(
  opts?: { enabled?: boolean },
): UseQueryResult<NotificationSettingsResponse> {
  return useQuery<NotificationSettingsResponse>({
    queryKey: NOTIFICATION_SETTINGS_KEY,
    queryFn: () => apiFetch<NotificationSettingsResponse>('/api/me/notifications'),
    enabled: opts?.enabled ?? true,
  });
}

/** Days before a deposit's end date that its reminder goes out; the default until the settings are known. */
export function useDepositReminderDays(enabled = true): number {
  const query = useNotificationSettings({ enabled });
  return query.data?.settings.depositReminderDays ?? DEFAULT_DEPOSIT_REMINDER_DAYS;
}
