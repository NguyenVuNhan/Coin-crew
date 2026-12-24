import type { JSX } from 'react';
import { useT, useLang } from '@cc/web-i18n';
import { deleteDaysLeft, formatDeleteDate } from '@cc/web-util/time';
import { useCancelAccountDelete } from '@cc/web-data-access/accountDelete';
import { Button } from '@cc/web-ui/components/Button';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { Icon } from '@cc/web-ui/components/icons';

export interface DeleteAccountPendingBannerProps {
  deleteAfter: string;
}

export function DeleteAccountPendingBanner({ deleteAfter }: DeleteAccountPendingBannerProps): JSX.Element {
  const t = useT();
  const [lang] = useLang();
  const mutation = useCancelAccountDelete();

  const days = deleteDaysLeft(deleteAfter);
  const date = formatDeleteDate(deleteAfter, lang);
  const headline =
    days <= 0
      ? t('accountDelete.bannerToday')
      : days === 1
        ? t('accountDelete.bannerOneDay', { date })
        : t('accountDelete.banner', { days, date });

  return (
    <div
      data-testid="account-delete-pending"
      className="fsl-account-delete-banner flex flex-col gap-2.5 rounded-xl border border-warning-border bg-warning-soft px-4 py-3"
    >
      <div className="flex items-start gap-2.5">
        <Icon name="clock" size={18} className="mt-0.5 shrink-0 text-warning-foreground" />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <p className="m-0 text-sm font-semibold text-warning-foreground">{headline}</p>
          <p className="m-0 text-sm text-foreground">{t('accountDelete.bannerNote')}</p>
        </div>
      </div>
      {mutation.error && <InlineError error={mutation.error} />}
      <Button
        variant="secondary"
        loading={mutation.isPending}
        className="fsl-account-delete-banner__keep min-h-11 self-start"
        onClick={() => mutation.mutate()}
      >
        {t('accountDelete.keep')}
      </Button>
    </div>
  );
}
