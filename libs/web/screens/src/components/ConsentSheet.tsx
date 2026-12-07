import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, useLocation } from 'react-router';
import { cn } from '@cc/web-ui/lib/utils';
import { useT } from '@cc/web-i18n';
import { usePlatform } from '@cc/web-platform';
import { useMe } from '@cc/web-data-access/hooks';
import {
  hasDeviceConsent,
  readWebDeviceConsent,
  recordClientDeviceConsent,
} from '@cc/web-data-access/deviceConsent';
import { apiSend } from '@cc/web-data-access/client';
import { Sheet } from '@cc/web-ui/components/Sheet';
import { Button } from '@cc/web-ui/components/Button';
import { Checkbox } from '@cc/web-ui/components/ui/checkbox';
import { Label } from '@cc/web-ui/components/ui/label';

export function ConsentSheet() {
  const t = useT();
  const { pathname } = useLocation();
  const platform = usePlatform();
  const queryClient = useQueryClient();
  const [agreed, setAgreed] = useState(false);
  const [acceptedUserId, setAcceptedUserId] = useState<string | null>(null);
  const [zmpConsent, setZmpConsent] = useState<{ userId: string; consented: boolean } | null>(null);

  const meQuery = useMe();
  const user = meQuery.data?.user;
  const userId = user?.id ?? null;

  useEffect(() => {
    setAgreed(false);
  }, [userId]);

  useEffect(() => {
    if (platform.kind !== 'zmp' || !userId || !user?.consentAt) return;
    let cancelled = false;
    void hasDeviceConsent(platform, userId).then((consented) => {
      if (!cancelled) {
        setZmpConsent({ userId, consented });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [platform, userId, user?.consentAt]);

  const consentMutation = useMutation({
    mutationFn: async (currentUser: { id: string; consentAt: string | null }) => {
      if (currentUser.consentAt === null) {
        await apiSend<void>('/api/me/consent', 'POST');
      }
      await recordClientDeviceConsent(platform, currentUser.id);
      return currentUser;
    },
    onSuccess: (currentUser) => {
      setAgreed(false);
      setAcceptedUserId(currentUser.id);
      if (platform.kind === 'zmp') {
        setZmpConsent({ userId: currentUser.id, consented: true });
      }
      if (currentUser.consentAt === null) {
        queryClient.invalidateQueries({ queryKey: ['me'] });
      }
    },
  });

  if (!user || pathname === '/privacy' || acceptedUserId === user.id) {
    return null;
  }

  if (user.consentAt !== null) {
    if (platform.kind === 'zmp') {
      if (zmpConsent?.userId !== user.id || zmpConsent.consented) {
        return null;
      }
    } else if (readWebDeviceConsent(user.id)) {
      return null;
    }
  }

  return (
    <Sheet open title={t('consent.title')} dismissible={false}>
      <div className={cn('fsl-consent-sheet__content flex flex-col gap-4 py-2')}>
        <p className={cn('fsl-consent-sheet__body m-0 text-base text-foreground text-left leading-normal')}>{t('consent.body')}</p>
        <div className={cn('fsl-consent-sheet__link-wrap m-0')}>
          <Link
            to="/privacy"
            className={cn('fsl-consent-sheet__link inline-block text-base font-medium text-primary underline underline-offset-3 hover:text-primary/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm')}
          >
            {t('consent.readNotice')}
          </Link>
        </div>
        <Label
          htmlFor="consent-agree-checkbox"
          className={cn(
            'fsl-consent-sheet__checkbox-label flex items-center gap-3 font-normal leading-snug min-h-11 text-base text-foreground cursor-pointer select-none',
          )}
        >
          <Checkbox
            id="consent-agree-checkbox"
            checked={agreed}
            onCheckedChange={(v) => setAgreed(v === true)}
            className={cn('fsl-consent-sheet__checkbox cursor-pointer')}
          />
          <span>{t('consent.agree')}</span>
        </Label>
        <Button
          variant="primary"
          block
          disabled={!agreed || consentMutation.isPending}
          loading={consentMutation.isPending}
          onClick={() => consentMutation.mutate({ id: user.id, consentAt: user.consentAt })}
        >
          {t('common.continue')}
        </Button>
      </div>
    </Sheet>
  );
}

