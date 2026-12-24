import { useEffect, useId, useState, type JSX, type ReactNode } from 'react';
import { useT } from '@cc/web-i18n';
import { useCaptureSetup, useSetCaptureConsent } from '@cc/web-data-access/captureSetup';
import { Button } from '@cc/web-ui/components/Button';
import { Icon, type IconName } from '@cc/web-ui/components/icons';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { Sheet } from '@cc/web-ui/components/Sheet';
import { Switch } from '@cc/web-ui/components/ui/switch';

function ConsentPoint({
  icon,
  title,
  testId,
  control,
  children,
}: {
  icon: IconName;
  title: string;
  testId: string;
  /** A switch beside the title, for the two points the owner decides. */
  control?: ReactNode;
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
      <div className="flex flex-col gap-1 min-w-0 flex-1">
        <div className="flex items-start gap-3">
          <h3 className="m-0 flex-1 min-w-0 text-sm font-semibold text-foreground text-balance">{title}</h3>
          {control}
        </div>
        {children}
      </div>
    </li>
  );
}

/**
 * Two account-level answers (issue 121, spec §7 C1–C3, split by critique F1 / migration 0048):
 * AI may read hard notifications, and masked samples may be shared. Both start off.
 */
export function ConsentSheet({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}): JSX.Element {
  const t = useT();
  const setupQuery = useCaptureSetup({ enabled: open });
  const setConsent = useSetCaptureConsent();
  const aiId = useId();
  const samplesId = useId();

  const [ai, setAi] = useState(false);
  const [samples, setSamples] = useState(false);

  // Start from the saved answers each time the sheet opens.
  const saved = setupQuery.data;
  useEffect(() => {
    if (!open) return;
    setAi(saved?.consent === 'yes');
    setSamples((saved?.samples ?? saved?.consent) === 'yes');
  }, [open, saved?.consent, saved?.samples]);

  const save = () => {
    if (setConsent.isPending) return;
    setConsent.mutate(
      { ai: ai ? 'yes' : 'no', samples: samples ? 'yes' : 'no' },
      { onSuccess: () => onClose() },
    );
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
        <div data-testid="consent-actions">
          <Button
            variant="primary"
            block
            data-testid="consent-save"
            disabled={setConsent.isPending}
            loading={setConsent.isPending}
            onClick={save}
          >
            {t('captureConsent.save')}
          </Button>
        </div>
      }
    >
      <div data-testid="consent-sheet" className="fsl-consent-sheet flex flex-col gap-3">
        <p className={body}>{t('captureConsent.intro')}</p>

        <ul className="m-0 p-0 list-none flex flex-col divide-y divide-border">
          <ConsentPoint
            icon="lightbulb"
            title={t('captureConsent.aiTitle')}
            testId="consent-ai"
            control={
              <Switch
                id={aiId}
                data-testid="consent-ai-switch"
                aria-label={t('captureConsent.aiTitle')}
                checked={ai}
                onCheckedChange={setAi}
                className="mt-0.5"
              />
            }
          >
            <p className={body}>{t('captureConsent.aiBody')}</p>
            <p data-testid="consent-ai-training" className="m-0 text-sm font-semibold text-foreground">
              {t('captureConsent.aiTraining')}
            </p>
          </ConsentPoint>
          <ConsentPoint
            icon="file-spreadsheet"
            title={t('captureConsent.samplesTitle')}
            testId="consent-samples"
            control={
              <Switch
                id={samplesId}
                data-testid="consent-samples-switch"
                aria-label={t('captureConsent.samplesTitle')}
                checked={samples}
                onCheckedChange={setSamples}
                className="mt-0.5"
              />
            }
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
          <ConsentPoint icon="server" title={t('captureConsent.serverTitle')} testId="consent-server">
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
