import { useEffect, useMemo, useRef, useState, type JSX, type ReactNode } from 'react';
import { Link } from 'react-router';
import { ANDROID_CAPTURE_APPS, buildCaptureMdr, type CaptureKeyView } from '@cc/core';
import { useT } from '@cc/web-i18n';
import { usePlatform } from '@cc/web-platform';
import {
  useCaptureKeys,
  useCreateCaptureKey,
  useRevokeCaptureKey,
} from '@cc/web-data-access/captureKeys';
import { useCaptureSetup, useSetCaptureApps } from '@cc/web-data-access/captureSetup';
import { Button } from '@cc/web-ui/components/Button';
import { Icon } from '@cc/web-ui/components/icons';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { Pill } from '@cc/web-ui/components/Pill';
import { Checkbox } from '@cc/web-ui/components/ui/checkbox';
import { Screen } from '../components/Screen';
import { ConsentSheet } from '../components/capture/ConsentSheet';

const MACRODROID_PLAY_URL = 'https://play.google.com/store/apps/details?id=com.arlosoft.macrodroid';
const MACRO_KEY_PREFIX = 'MacroDroid ·';
const VN_TZ = 'Asia/Ho_Chi_Minh';
const SAVE_DEBOUNCE_MS = 500;
const POLL_MS = 5000;
const HELP_AFTER_MS = 60_000;
const POLL_FOR_MS = 120_000;
/** A test sent just before tapping "I've sent a test" still counts (and absorbs clock skew). */
const TEST_GRACE_MS = 120_000;

/** One checkbox per app name; a name can cover several packages. */
const APP_GROUPS: { name: string; slug: string; pkgs: string[] }[] = (() => {
  const groups = new Map<string, string[]>();
  for (const app of ANDROID_CAPTURE_APPS) {
    const list = groups.get(app.name) ?? [];
    list.push(app.pkg);
    groups.set(app.name, list);
  }
  return [...groups].map(([name, pkgs]) => ({
    name,
    slug: name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
    pkgs,
  }));
})();

function vnParts(date: Date): Record<string, string> {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: VN_TZ,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  return Object.fromEntries(parts.map((p) => [p.type, p.value]));
}

function vnDayMonth(date: Date): string {
  const p = vnParts(date);
  return `${p.day}/${p.month}`;
}

function vnTime(date: Date): string {
  const p = vnParts(date);
  return `${p.hour}:${p.minute}`;
}

function StepCard({
  index,
  title,
  done,
  testId,
  children,
}: {
  index: number;
  title: string;
  done: boolean;
  testId: string;
  children: ReactNode;
}): JSX.Element {
  const t = useT();
  return (
    <li
      data-testid={testId}
      data-done={done ? 'true' : 'false'}
      className="fsl-android-setup__step flex gap-3 px-4 py-4"
    >
      <span
        aria-hidden="true"
        className={
          done
            ? 'size-8 rounded-full bg-success-soft text-success grid place-items-center shrink-0'
            : 'size-8 rounded-full bg-secondary text-secondary-foreground grid place-items-center shrink-0 text-sm font-semibold tabular-nums'
        }
      >
        {done ? <Icon name="check" size={16} /> : index}
      </span>
      <div className="flex flex-col gap-3 min-w-0 flex-1">
        <div className="flex items-center gap-2 min-h-8">
          <h2 className="m-0 text-base font-semibold text-foreground flex-1 min-w-0">{title}</h2>
          {done && (
            <Pill tone="success" data-testid={`${testId}-done`}>
              {t('androidSetup.done')}
            </Pill>
          )}
        </div>
        {children}
      </div>
    </li>
  );
}

function Placeholder(): JSX.Element {
  const t = useT();
  return (
    <div
      data-testid="android-screenshot-placeholder"
      className="rounded-xl bg-muted border border-dashed border-border min-h-32 grid place-items-center px-4 py-6 text-center text-sm text-muted-foreground"
    >
      {t('androidSetup.screenshotSoon')}
    </div>
  );
}

export function AndroidSetupScreen(): JSX.Element {
  const t = useT();
  const platform = usePlatform();

  const [testStartedAt, setTestStartedAt] = useState<number | null>(null);
  const [testElapsed, setTestElapsed] = useState(0);
  const polling = testStartedAt !== null && testElapsed < POLL_FOR_MS;

  const setupQuery = useCaptureSetup({ refetchInterval: polling ? POLL_MS : false });
  const keysQuery = useCaptureKeys();
  const setApps = useSetCaptureApps();
  const createKey = useCreateCaptureKey();
  const revokeKey = useRevokeCaptureKey();

  const setup = setupQuery.data;
  const savedApps = useMemo(() => setup?.apps ?? [], [setup?.apps]);

  // --- Step 1: apps ---------------------------------------------------------
  const [draftApps, setDraftApps] = useState<string[] | null>(null);
  const [appsOpen, setAppsOpen] = useState<boolean | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const selectedApps = draftApps ?? savedApps;
  const appsExpanded = appsOpen ?? savedApps.length === 0;

  useEffect(
    () => () => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
    },
    [],
  );

  const toggleGroup = (pkgs: string[], checked: boolean) => {
    const next = new Set(selectedApps);
    for (const pkg of pkgs) {
      if (checked) next.add(pkg);
      else next.delete(pkg);
    }
    const list = [...next];
    setDraftApps(list);
    setAppsOpen(true);
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      saveTimer.current = null;
      setApps.mutate(list, { onSuccess: () => setDraftApps((cur) => (cur === list ? null : cur)) });
    }, SAVE_DEBOUNCE_MS);
  };

  const savedNames = APP_GROUPS.filter((g) => g.pkgs.some((p) => savedApps.includes(p))).map(
    (g) => g.name,
  );
  const namesPreview =
    savedNames.slice(0, 2).join(', ') + (savedNames.length > 2 ? '…' : '');
  const appsDone = savedApps.length > 0;

  // --- Step 2: consent ------------------------------------------------------
  const [consentOpen, setConsentOpen] = useState(false);
  const consent = setup?.consent ?? null;
  const consentDone = consent === 'yes' || consent === 'no';
  const consentLabel =
    consent === 'yes'
      ? t('androidSetup.consentYes')
      : consent === 'no'
        ? t('androidSetup.consentNo')
        : t('androidSetup.consentUnset');

  // --- Step 3: download -----------------------------------------------------
  const [downloadState, setDownloadState] = useState<'idle' | 'busy' | 'saved' | 'failed'>('idle');
  const macroKeys: CaptureKeyView[] = (keysQuery.data?.keys ?? [])
    .filter((k) => k.name.startsWith(MACRO_KEY_PREFIX))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const downloadDone = macroKeys.length > 0;

  const handleDownload = async () => {
    if (!appsDone || downloadState === 'busy') return;
    setDownloadState('busy');
    try {
      const created = await createKey.mutateAsync({
        name: `${MACRO_KEY_PREFIX} ${vnDayMonth(new Date())}`,
      });
      const base =
        platform.apiBase || (typeof window !== 'undefined' ? window.location.origin : '');
      const text = buildCaptureMdr({
        endpoint: `${base}/api/capture/items`,
        secret: created.secret,
        apps: ANDROID_CAPTURE_APPS.filter((app) => savedApps.includes(app.pkg)),
        name: 'CoinCrew',
      });
      const result = platform.saveFile
        ? await platform.saveFile(new Blob([text], { type: 'application/mdr' }), 'CoinCrew.mdr')
        : 'failed';
      setDownloadState(result === 'saved' ? 'saved' : result === 'failed' ? 'failed' : 'idle');
    } catch {
      setDownloadState('idle');
    }
  };

  const handleRevokeOld = async () => {
    if (revokeKey.isPending) return;
    for (const key of macroKeys.slice(1)) {
      await revokeKey.mutateAsync(key.id).catch(() => undefined);
    }
  };

  // --- Step 6: test ---------------------------------------------------------
  useEffect(() => {
    if (testStartedAt === null) return undefined;
    const timer = setInterval(() => setTestElapsed(Date.now() - testStartedAt), 1000);
    return () => clearInterval(timer);
  }, [testStartedAt]);

  const lastTestAt = setup?.lastTestAt ?? null;
  const lastTestMs = lastTestAt ? Date.parse(lastTestAt) : NaN;
  const testOk =
    testStartedAt !== null && Number.isFinite(lastTestMs) && lastTestMs > testStartedAt - TEST_GRACE_MS;
  const testDone = lastTestAt !== null;
  const showTestHelp = testStartedAt !== null && !testOk && testElapsed >= HELP_AFTER_MS;

  const startTest = () => {
    setTestStartedAt(Date.now());
    setTestElapsed(0);
    void setupQuery.refetch();
  };

  const body = 'm-0 text-sm text-muted-foreground leading-relaxed';
  const linkClass =
    'inline-flex items-center gap-1.5 min-h-11 text-sm font-semibold text-primary no-underline bg-transparent border-0 p-0 cursor-pointer self-start';

  return (
    <Screen title={t('androidSetup.title')} back="/settings/capture">
      <div className="fsl-android-setup flex flex-col gap-4 py-4" data-testid="android-setup-screen">
        <p className="m-0 px-1 text-sm text-muted-foreground">{t('androidSetup.intro')}</p>

        {setupQuery.error && (
          <InlineError error={setupQuery.error} onRetry={() => setupQuery.refetch()} />
        )}

        <ol className="m-0 p-0 list-none bg-card rounded-xl border border-border divide-y divide-border overflow-hidden">
          {/* 1. Apps */}
          <StepCard index={1} title={t('androidSetup.appsTitle')} done={appsDone} testId="android-step-apps">
            {appsExpanded ? (
              <>
                <p className={body}>{t('androidSetup.appsHint')}</p>
                <ul className="m-0 p-0 list-none grid grid-cols-1 sm:grid-cols-2 gap-x-4">
                  {APP_GROUPS.map((group) => {
                    const checked = group.pkgs.every((p) => selectedApps.includes(p));
                    return (
                      <li key={group.slug}>
                        <label className="flex items-center gap-3 min-h-11 cursor-pointer text-base text-foreground">
                          <Checkbox
                            data-testid={`android-app-${group.slug}`}
                            checked={checked}
                            onCheckedChange={(value) => toggleGroup(group.pkgs, value === true)}
                          />
                          <span className="min-w-0 truncate">{group.name}</span>
                        </label>
                      </li>
                    );
                  })}
                </ul>
                <div className="flex items-center gap-3">
                  <span className="text-sm text-muted-foreground flex-1" aria-live="polite">
                    {setApps.isPending || draftApps !== null
                      ? t('androidSetup.appsSaving')
                      : appsDone
                        ? t('androidSetup.appsSaved')
                        : ''}
                  </span>
                  {appsDone && (
                    <Button
                      variant="secondary"
                      data-testid="android-apps-done"
                      onClick={() => setAppsOpen(false)}
                    >
                      {t('androidSetup.appsDone')}
                    </Button>
                  )}
                </div>
                {setApps.error && <InlineError error={setApps.error} />}
              </>
            ) : (
              <div className="flex items-center gap-2">
                <span data-testid="android-apps-summary" className="text-sm text-muted-foreground flex-1 min-w-0">
                  {t('androidSetup.appsSummary', { count: savedNames.length, names: namesPreview })}
                </span>
                <button
                  type="button"
                  data-testid="android-apps-edit"
                  className={linkClass}
                  onClick={() => setAppsOpen(true)}
                >
                  <Icon name="edit" size={16} />
                  {t('androidSetup.appsEdit')}
                </button>
              </div>
            )}
          </StepCard>

          {/* 2. Consent */}
          <StepCard index={2} title={t('androidSetup.consentTitle')} done={consentDone} testId="android-step-consent">
            <p className={body}>{t('androidSetup.consentHint')}</p>
            <div className="flex items-center gap-3">
              <span data-testid="android-consent-state" className="text-sm font-semibold text-foreground flex-1">
                {setup ? consentLabel : ''}
              </span>
              <Button
                variant="secondary"
                data-testid="android-consent-open"
                onClick={() => setConsentOpen(true)}
              >
                {consentDone ? t('androidSetup.consentChange') : t('androidSetup.consentChoose')}
              </Button>
            </div>
          </StepCard>

          {/* 3. Download */}
          <StepCard index={3} title={t('androidSetup.downloadTitle')} done={downloadDone} testId="android-step-download">
            <button
              type="button"
              data-testid="android-install-macrodroid"
              className={linkClass}
              onClick={() => void platform.openExternal(MACRODROID_PLAY_URL)}
            >
              <Icon name="link" size={16} />
              {t('androidSetup.installMacroDroid')}
            </button>
            <Button
              variant="primary"
              block
              data-testid="android-download"
              disabled={!appsDone || downloadState === 'busy'}
              loading={downloadState === 'busy'}
              onClick={() => void handleDownload()}
            >
              <Icon name="download" size={18} />
              {t('androidSetup.downloadBtn')}
            </Button>
            <p className="m-0 text-xs text-muted-foreground leading-relaxed">
              {appsDone ? t('androidSetup.downloadNote') : t('androidSetup.downloadNeedsApps')}
            </p>
            {downloadState === 'failed' && (
              <p
                data-testid="android-download-failed"
                role="status"
                className="m-0 rounded-xl bg-warning-soft text-warning-foreground px-3 py-2 text-sm leading-relaxed"
              >
                {t('androidSetup.downloadFailed')}
              </p>
            )}
            {downloadState === 'saved' && (
              <p data-testid="android-download-saved" role="status" className="m-0 text-sm text-success">
                {t('androidSetup.downloadSaved')}
              </p>
            )}
            {createKey.error && <InlineError error={createKey.error} />}
            {macroKeys[0] && downloadState !== 'saved' && (
              <p className="m-0 text-sm text-muted-foreground">
                {t('androidSetup.keyReady', { name: macroKeys[0].name })}
              </p>
            )}
            {macroKeys.length > 1 && (
              <div className="flex flex-col gap-2">
                <p className={body}>{t('androidSetup.revokeOldHint', { count: macroKeys.length })}</p>
                <Button
                  variant="ghost"
                  className="text-danger self-start"
                  data-testid="android-revoke-old"
                  loading={revokeKey.isPending}
                  disabled={revokeKey.isPending}
                  onClick={() => void handleRevokeOld()}
                >
                  {t('androidSetup.revokeOld')}
                </Button>
                {revokeKey.error && <InlineError error={revokeKey.error} />}
              </div>
            )}
          </StepCard>

          {/* 4. Import */}
          <StepCard index={4} title={t('androidSetup.importTitle')} done={false} testId="android-step-import">
            <ol className="m-0 pl-5 flex flex-col gap-2 text-sm text-foreground leading-relaxed list-decimal">
              <li>{t('androidSetup.import1')}</li>
              <li>{t('androidSetup.import2')}</li>
              <li>{t('androidSetup.import3')}</li>
            </ol>
            <div
              data-testid="android-import-warning"
              role="note"
              className="flex gap-2 rounded-xl bg-warning-soft text-warning-foreground px-3 py-3"
            >
              <Icon name="ban" size={18} className="shrink-0 mt-0.5" />
              <div className="flex flex-col gap-1 min-w-0">
                <strong className="text-sm font-semibold">{t('androidSetup.importWarningTitle')}</strong>
                <span className="text-sm leading-relaxed">{t('androidSetup.importWarningBody')}</span>
              </div>
            </div>
            <Placeholder />
          </StepCard>

          {/* 5. Permissions & battery */}
          <StepCard index={5} title={t('androidSetup.permissionsTitle')} done={false} testId="android-step-permissions">
            <p className="m-0 text-sm text-foreground leading-relaxed">{t('androidSetup.permissionsBody')}</p>
            <p className={body}>{t('androidSetup.batteryIntro')}</p>
            <ul className="m-0 pl-5 flex flex-col gap-2 text-sm text-foreground leading-relaxed list-disc">
              <li>{t('androidSetup.batterySamsung')}</li>
              <li>{t('androidSetup.batteryXiaomi')}</li>
              <li>{t('androidSetup.batteryOppo')}</li>
              <li>{t('androidSetup.batteryPixel')}</li>
            </ul>
            <p className="m-0 text-xs text-muted-foreground leading-relaxed">{t('androidSetup.otpNote')}</p>
            <Placeholder />
          </StepCard>

          {/* 6. Test */}
          <StepCard index={6} title={t('androidSetup.testTitle')} done={testDone} testId="android-step-test">
            <p className="m-0 text-sm text-foreground leading-relaxed">{t('androidSetup.testBody')}</p>
            {testOk && lastTestAt ? (
              <div
                data-testid="android-test-ok"
                role="status"
                className="flex flex-col gap-2 rounded-xl bg-success-soft px-3 py-3"
              >
                <strong className="text-sm font-semibold text-success">
                  {t('androidSetup.testOk', { time: vnTime(new Date(lastTestAt)) })}
                </strong>
                <span className="text-sm text-foreground leading-relaxed">{t('androidSetup.testOkNote')}</span>
                <Link
                  to="/inbox"
                  data-testid="android-test-inbox"
                  className={linkClass}
                >
                  {t('androidSetup.testOpenInbox')}
                  <Icon name="chevronRight" size={16} />
                </Link>
              </div>
            ) : (
              <>
                <Button
                  variant={testDone ? 'secondary' : 'primary'}
                  block
                  data-testid="android-test-start"
                  onClick={startTest}
                >
                  {t('androidSetup.testStart')}
                </Button>
                {polling && !showTestHelp && (
                  <p role="status" className="m-0 text-sm text-muted-foreground">
                    {t('androidSetup.testWaiting')}
                  </p>
                )}
                {testDone && lastTestAt && testStartedAt === null && (
                  <p className="m-0 text-sm text-muted-foreground tabular-nums">
                    {t('androidSetup.testLastAt', {
                      date: vnDayMonth(new Date(lastTestAt)),
                      time: vnTime(new Date(lastTestAt)),
                    })}
                  </p>
                )}
              </>
            )}
            {showTestHelp && (
              <div
                data-testid="android-test-help"
                className="flex flex-col gap-2 rounded-xl bg-warning-soft text-warning-foreground px-3 py-3"
              >
                <strong className="text-sm font-semibold">{t('androidSetup.testHelpTitle')}</strong>
                <ul className="m-0 pl-5 flex flex-col gap-1 text-sm leading-relaxed list-disc">
                  <li>{t('androidSetup.testHelpMacro')}</li>
                  <li>{t('androidSetup.testHelpAccess')}</li>
                  <li>{t('androidSetup.testHelpNetwork')}</li>
                  <li>{t('androidSetup.testHelpBattery')}</li>
                </ul>
              </div>
            )}
          </StepCard>
        </ol>

        <section
          data-testid="android-limits"
          className="flex flex-col gap-2 px-1"
        >
          <h2 className="m-0 text-sm font-semibold text-muted-foreground">{t('androidSetup.limitsTitle')}</h2>
          <p className={body}>{t('androidSetup.limitsBody')}</p>
          <Link to="/import" data-testid="android-limits-import" className={linkClass}>
            <Icon name="file-spreadsheet" size={16} />
            {t('androidSetup.limitsImport')}
          </Link>
          <p className={body}>{t('androidSetup.limitsServer')}</p>
        </section>
      </div>

      <ConsentSheet open={consentOpen} onClose={() => setConsentOpen(false)} />
    </Screen>
  );
}
