import { useEffect, useState, type JSX, type ReactNode } from 'react';
import { Link } from 'react-router';
import { useT } from '@cc/web-i18n';
import { usePlatform } from '@cc/web-platform';
import { Button } from '@cc/web-ui/components/Button';
import { Icon } from '@cc/web-ui/components/icons';
import { Snackbar } from '@cc/web-ui/components/Snackbar';
import { copyText } from '@cc/web-util/clipboard';
import { Screen } from '@cc/web-shared/components/Screen';

// TODO: Set to the published iCloud Shortcuts share URL when a prebuilt Shortcut is ready.
export const IPHONE_SHORTCUT_URL: string | null = null;

const AUTH_HEADER_EXAMPLE = 'Bearer cck_…';
// Copy only the prefix: the user pastes their own key after the space.
const AUTH_HEADER_COPY = 'Bearer ';
const COPY_RESET_MS = 2000;
const SNACK_DISMISS_MS = 3500;

function StepItem({
  index,
  title,
  testId,
  children,
}: {
  index: number;
  title: string;
  testId: string;
  children: ReactNode;
}): JSX.Element {
  return (
    <li data-testid={testId} className="fsl-iphone-setup__step flex gap-3 px-4 py-4">
      <span
        aria-hidden="true"
        className="size-8 rounded-full bg-secondary text-secondary-foreground grid place-items-center shrink-0 text-sm font-semibold tabular-nums"
      >
        {index}
      </span>
      <div className="flex flex-col gap-3 min-w-0 flex-1">
        <h2 className="m-0 min-h-8 flex items-center text-base font-semibold text-foreground text-balance">
          {title}
        </h2>
        {children}
      </div>
    </li>
  );
}

export function IphoneSetupScreen({
  shortcutUrl = IPHONE_SHORTCUT_URL,
}: {
  shortcutUrl?: string | null;
} = {}): JSX.Element {
  const t = useT();
  const platform = usePlatform();

  const [copiedField, setCopiedField] = useState<'endpoint' | 'header' | null>(null);
  const [snack, setSnack] = useState<string | null>(null);

  const origin =
    platform.apiBase || (typeof window !== 'undefined' ? window.location?.origin ?? '' : '');
  const endpointUrl = origin ? `${origin}/api/capture/items` : '/api/capture/items';

  useEffect(() => {
    if (!copiedField) return undefined;
    const timer = setTimeout(() => setCopiedField(null), COPY_RESET_MS);
    return () => clearTimeout(timer);
  }, [copiedField]);

  useEffect(() => {
    if (snack === null) return undefined;
    const timer = setTimeout(() => setSnack(null), SNACK_DISMISS_MS);
    return () => clearTimeout(timer);
  }, [snack]);

  const handleCopy = async (field: 'endpoint' | 'header', value: string) => {
    const ok = await copyText(value);
    if (ok) {
      setCopiedField(field);
      setSnack(
        field === 'endpoint'
          ? t('captureIphone.copiedEndpoint')
          : t('captureIphone.copiedHeader'),
      );
    } else {
      setSnack(t('captureIphone.copyFailed'));
    }
  };

  const handleAddShortcut = async () => {
    if (!shortcutUrl) return;
    const res = await platform.openExternal(shortcutUrl);
    if (res === 'blocked') {
      const copied = await copyText(shortcutUrl);
      setSnack(
        copied ? t('captureIphone.shortcutBlockedCopied') : t('captureIphone.shortcutBlocked'),
      );
    }
  };

  const bodyClass = 'm-0 text-sm text-muted-foreground leading-relaxed text-pretty';
  const linkClass =
    'inline-flex items-center gap-1.5 min-h-11 text-sm font-semibold text-primary no-underline bg-transparent border-0 p-0 cursor-pointer self-start';

  const jsonFields = [
    { key: 'source', hint: t('captureIphone.fieldSourceHint') },
    { key: 'amount', hint: t('captureIphone.fieldAmountHint') },
    { key: 'merchant', hint: t('captureIphone.fieldMerchantHint') },
    { key: 'raw_text', hint: t('captureIphone.fieldRawTextHint') },
  ] as const;

  return (
    <Screen title={t('captureIphone.title')} back="/settings/capture">
      <div className="fsl-iphone-setup flex flex-col gap-4 py-4" data-testid="iphone-setup-screen">
        <p className="m-0 px-1 text-sm text-muted-foreground text-pretty">
          {t('captureIphone.intro')}
        </p>

        {shortcutUrl && (
          <Button
            variant="primary"
            block
            data-testid="iphone-add-shortcut"
            onClick={() => void handleAddShortcut()}
          >
            <Icon name="link" size={18} />
            {t('captureIphone.addShortcutBtn')}
          </Button>
        )}

        <ol className="m-0 p-0 list-none bg-card rounded-xl border border-border divide-y divide-border">
          {/* 1. Create key */}
          <StepItem index={1} title={t('captureIphone.step1Title')} testId="iphone-step-key">
            <p className={bodyClass}>{t('captureIphone.step1Body')}</p>
            <Link to="/settings/capture" data-testid="iphone-step-key-link" className={linkClass}>
              {t('captureIphone.step1Link')}
              <Icon name="chevronRight" size={16} />
            </Link>
          </StepItem>

          {/* 2. Build shortcut */}
          <StepItem
            index={2}
            title={t('captureIphone.step2Title')}
            testId="iphone-step-shortcut"
          >
            <p className={bodyClass}>{t('captureIphone.step2Body')}</p>

            {/* URL */}
            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-semibold text-muted-foreground">
                {t('captureIphone.urlLabel')}
              </span>
              <div className="flex items-center gap-2">
                <code
                  data-testid="iphone-endpoint-url"
                  className="flex-1 min-w-0 rounded-xl bg-muted px-3 py-2.5 font-mono text-xs text-foreground break-all select-all"
                >
                  {endpointUrl}
                </code>
                <Button
                  variant="secondary"
                  data-testid="iphone-copy-endpoint"
                  className="shrink-0 min-h-11 px-3 text-xs"
                  onClick={() => void handleCopy('endpoint', endpointUrl)}
                >
                  <Icon name={copiedField === 'endpoint' ? 'check' : 'copy'} size={16} />
                  <span>
                    {copiedField === 'endpoint'
                      ? t('captureIphone.copied')
                      : t('captureIphone.copy')}
                  </span>
                </Button>
              </div>
            </div>

            {/* Method */}
            <div className="flex items-center justify-between gap-2 rounded-xl bg-muted px-3 py-2.5">
              <span className="text-xs font-semibold text-muted-foreground">
                {t('captureIphone.methodLabel')}
              </span>
              <code
                data-testid="iphone-method"
                className="font-mono text-xs font-semibold text-foreground"
              >
                POST
              </code>
            </div>

            {/* Authorization header */}
            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-semibold text-muted-foreground">
                {t('captureIphone.headersLabel')}
              </span>
              <div className="flex items-center gap-2">
                <code
                  data-testid="iphone-auth-header"
                  className="flex-1 min-w-0 rounded-xl bg-muted px-3 py-2.5 font-mono text-xs text-foreground break-all select-all"
                >
                  {AUTH_HEADER_EXAMPLE}
                </code>
                <Button
                  variant="secondary"
                  data-testid="iphone-copy-header"
                  className="shrink-0 min-h-11 px-3 text-xs"
                  onClick={() => void handleCopy('header', AUTH_HEADER_COPY)}
                >
                  <Icon name={copiedField === 'header' ? 'check' : 'copy'} size={16} />
                  <span>
                    {copiedField === 'header'
                      ? t('captureIphone.copied')
                      : t('captureIphone.copy')}
                  </span>
                </Button>
              </div>
              <p className="m-0 text-xs text-muted-foreground text-pretty">
                {t('captureIphone.headerHint')}
              </p>
            </div>

            {/* Request Body JSON */}
            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-semibold text-muted-foreground">
                {t('captureIphone.bodyLabel')}
              </span>
              <dl
                data-testid="iphone-json-fields"
                className="m-0 rounded-xl bg-muted px-3 py-2 flex flex-col divide-y divide-border"
              >
                {jsonFields.map(({ key, hint }) => (
                  <div
                    key={key}
                    className="py-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5"
                  >
                    <dt className="font-mono text-xs font-semibold text-foreground">{key}</dt>
                    <dd className="m-0 text-xs text-muted-foreground text-pretty">{hint}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </StepItem>

          {/* 3. Personal Automation */}
          <StepItem
            index={3}
            title={t('captureIphone.step3Title')}
            testId="iphone-step-automation"
          >
            <ol className="m-0 pl-5 flex flex-col gap-2 text-sm text-foreground leading-relaxed list-decimal">
              <li className="text-pretty">{t('captureIphone.step3Item1')}</li>
              <li className="text-pretty">{t('captureIphone.step3Item2')}</li>
              <li className="text-pretty">{t('captureIphone.step3Item3')}</li>
            </ol>
          </StepItem>

          {/* 4. Test */}
          <StepItem index={4} title={t('captureIphone.step4Title')} testId="iphone-step-test">
            <p className={bodyClass}>{t('captureIphone.step4Body')}</p>
            <Link to="/inbox" data-testid="iphone-open-inbox" className={linkClass}>
              {t('captureIphone.openInbox')}
              <Icon name="chevronRight" size={16} />
            </Link>
          </StepItem>
        </ol>

        <section data-testid="iphone-limits" className="flex flex-col gap-2 px-1">
          <h2 className="m-0 text-sm font-semibold text-muted-foreground">
            {t('captureIphone.limitsTitle')}
          </h2>
          <p className={bodyClass}>{t('captureIphone.limitsBody')}</p>
          <Link to="/inbox/import" data-testid="iphone-limits-import" className={linkClass}>
            <Icon name="file-spreadsheet" size={16} />
            {t('captureIphone.limitsImport')}
          </Link>
        </section>
      </div>

      {snack !== null && <Snackbar message={snack} onDismiss={() => setSnack(null)} />}
    </Screen>
  );
}
