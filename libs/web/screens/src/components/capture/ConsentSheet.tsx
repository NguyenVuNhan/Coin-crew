import type { JSX, ReactNode } from 'react';
import { useT } from '@cc/web-i18n';
import { useSetCaptureConsent } from '@cc/web-data-access/captureSetup';
import { Button } from '@cc/web-ui/components/Button';
import { Icon, type IconName } from '@cc/web-ui/components/icons';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { Sheet } from '@cc/web-ui/components/Sheet';

function ConsentPoint({
  icon,
  title,
  testId,
  children,
}: {
  icon: IconName;
  title: string;
  testId: string;
  children: ReactNode;
}): JSX.Element {
  return (
    <li data-testid={testId} className="fsl-consent-sheet__point flex gap-3 py-3">
      <span
        aria-hidden="true"
        className="size-8 rounded-full bg-secondary text-secondary-foreground grid place-items-center shrink-0"
      >
        <Icon name={icon} size={16} />
      </span>
      <div className="flex flex-col gap-1 min-w-0">
        <h3 className="m-0 text-sm font-semibold text-foreground text-balance">{title}</h3>
        {children}
      </div>
    </li>
  );
}

/** The one account-level consent (issue 121, spec §7 C1–C3): AI reading and shared samples. */
export function ConsentSheet({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}): JSX.Element {
  const t = useT();
  const setConsent = useSetCaptureConsent();

  const choose = (choice: 'yes' | 'no') => {
    if (setConsent.isPending) return;
    setConsent.mutate(choice, { onSuccess: () => onClose() });
  };

  const close = () => {
    setConsent.reset();
    onClose();
  };

  const body = 'm-0 text-sm text-muted-foreground leading-relaxed text-pretty';

  return (
    <Sheet
      open={open}
      onClose={close}
      title={t('captureConsent.title')}
      footer={
        <div data-testid="consent-actions" className="grid grid-cols-2 gap-2">
          <Button
            variant="secondary"
            block
            data-testid="consent-yes"
            disabled={setConsent.isPending}
            loading={setConsent.isPending && setConsent.variables === 'yes'}
            onClick={() => choose('yes')}
          >
            {t('captureConsent.yes')}
          </Button>
          <Button
            variant="secondary"
            block
            data-testid="consent-no"
            disabled={setConsent.isPending}
            loading={setConsent.isPending && setConsent.variables === 'no'}
            onClick={() => choose('no')}
          >
            {t('captureConsent.no')}
          </Button>
        </div>
      }
    >
      <div data-testid="consent-sheet" className="fsl-consent-sheet flex flex-col gap-3">
        <p className={body}>{t('captureConsent.intro')}</p>

        <ul className="m-0 p-0 list-none flex flex-col divide-y divide-border">
          <ConsentPoint icon="lightbulb" title={t('captureConsent.aiTitle')} testId="consent-ai">
            <p className={body}>{t('captureConsent.aiBody')}</p>
            <p data-testid="consent-ai-training" className="m-0 text-sm font-semibold text-foreground">
              {t('captureConsent.aiTraining')}
            </p>
          </ConsentPoint>
          <ConsentPoint
            icon="file-spreadsheet"
            title={t('captureConsent.samplesTitle')}
            testId="consent-samples"
          >
            <p className={body}>{t('captureConsent.samplesBody')}</p>
          </ConsentPoint>
          <ConsentPoint icon="eye-off" title={t('captureConsent.maskTitle')} testId="consent-mask">
            <p className={body}>{t('captureConsent.maskBody')}</p>
            <code
              data-testid="consent-mask-example"
              className="mt-1 block rounded-xl bg-muted px-3 py-2 font-mono text-xs text-foreground break-words"
            >
              {t('captureConsent.maskExample')}
            </code>
          </ConsentPoint>
          <ConsentPoint icon="ban" title={t('captureConsent.noTitle')} testId="consent-no-meaning">
            <p className={body}>{t('captureConsent.noBody')}</p>
          </ConsentPoint>
          <ConsentPoint icon="smartphone" title={t('captureConsent.serverTitle')} testId="consent-server">
            <p className={body}>{t('captureConsent.serverBody')}</p>
          </ConsentPoint>
        </ul>

        <p data-testid="consent-change-note" className="m-0 text-xs text-muted-foreground leading-relaxed text-pretty">
          {t('captureConsent.changeNote')}
        </p>

        {setConsent.error && <InlineError error={setConsent.error} />}
      </div>
    </Sheet>
  );
}
