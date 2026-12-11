import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import type { UserNotificationSettings } from '@cc/core';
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
