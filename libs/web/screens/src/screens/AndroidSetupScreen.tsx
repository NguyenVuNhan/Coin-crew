import { useEffect, useMemo, useRef, useState, type JSX, type ReactNode } from 'react';
import { Link } from 'react-router';
import {
  ANDROID_CAPTURE_APPS,
  buildCaptureMdr,
  type AndroidCaptureApp,
  type CaptureKeyView,
} from '@cc/core';
import { useT, type t as translate } from '@cc/web-i18n';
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
import { Modal } from '@cc/web-ui/components/Modal';
import { Pill } from '@cc/web-ui/components/Pill';
import { Checkbox } from '@cc/web-ui/components/ui/checkbox';
import { Label } from '@cc/web-ui/components/ui/label';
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

type AppKind = AndroidCaptureApp['kind'];
type MessageKey = Parameters<typeof translate>[0];

/** One checkbox per app name; a name can cover several packages. */
const APP_GROUPS: { name: string; slug: string; kind: AppKind; pkgs: string[] }[] = (() => {
  const groups = new Map<string, { kind: AppKind; pkgs: string[] }>();
  for (const app of ANDROID_CAPTURE_APPS) {
    const group = groups.get(app.name) ?? { kind: app.kind, pkgs: [] };
    group.pkgs.push(app.pkg);
    groups.set(app.name, group);
  }
  return [...groups].map(([name, { kind, pkgs }]) => ({
    name,
    slug: name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
    kind,
    pkgs,
  }));
})();

const KIND_SECTIONS: { kind: AppKind; label: MessageKey }[] = [
  { kind: 'bank', label: 'androidSetup.appsGroupBank' },
  { kind: 'wallet', label: 'androidSetup.appsGroupWallet' },
  { kind: 'shop', label: 'androidSetup.appsGroupShop' },
];

type Brand = 'samsung' | 'xiaomi' | 'oppo' | 'pixel';

const BRANDS: { brand: Brand; text: MessageKey }[] = [
  { brand: 'samsung', text: 'androidSetup.batterySamsung' },
  { brand: 'xiaomi', text: 'androidSetup.batteryXiaomi' },
  { brand: 'oppo', text: 'androidSetup.batteryOppo' },
  { brand: 'pixel', text: 'androidSetup.batteryPixel' },
];

function userAgent(): string {
  return typeof navigator !== 'undefined' ? navigator.userAgent : '';
}

function brandFromUserAgent(ua: string): Brand {
  if (/Xiaomi|Redmi|POCO/i.test(ua)) return 'xiaomi';
  if (/CPH\d|OPPO/i.test(ua)) return 'oppo';
  if (/Pixel/i.test(ua)) return 'pixel';
  return 'samsung';
}

/** "Samsung: Cài đặt › …" → ["Samsung", "Cài đặt › …"]. */
function splitBrand(text: string): [string, string] {
  const at = text.indexOf(': ');
  return at > 0 ? [text.slice(0, at), text.slice(at + 2)] : [text, ''];
}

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

function formatElapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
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
            ? 'size-8 rounded-full bg-secondary text-primary grid place-items-center shrink-0'
            : 'size-8 rounded-full bg-secondary text-secondary-foreground grid place-items-center shrink-0 text-sm font-semibold tabular-nums'
        }
      >
        {done ? <Icon name="check" size={16} /> : index}
      </span>
      <div className="flex flex-col gap-3 min-w-0 flex-1">
        <div className="flex items-center gap-2 min-h-8">
          <h2 className="m-0 text-base font-semibold text-foreground flex-1 min-w-0 text-balance">
            {title}
          </h2>
          {done && (
            <Pill tone="accent" data-testid={`${testId}-done`}>
              {t('androidSetup.done')}
            </Pill>
          )}
        </div>
        {children}
      </div>
    </li>
  );
}

export function AndroidSetupScreen(): JSX.Element {
  const t = useT();
  const platform = usePlatform();
  const ua = userAgent();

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
  /** The list waiting in the debounce window, so leaving the screen still saves it. */
  const pendingApps = useRef<string[] | null>(null);
  const saveApps = useRef(setApps.mutate);
  saveApps.current = setApps.mutate;
  const selectedApps = draftApps ?? savedApps;
  const appsExpanded = appsOpen ?? savedApps.length === 0;

  useEffect(
    () => () => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
      saveTimer.current = null;
      const pending = pendingApps.current;
      pendingApps.current = null;
      if (pending) saveApps.current(pending);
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
    pendingApps.current = list;
    saveTimer.current = setTimeout(() => {
      saveTimer.current = null;
      pendingApps.current = null;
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
  const [linkCopied, setLinkCopied] = useState(false);
  const macroKeys: CaptureKeyView[] = (keysQuery.data?.keys ?? [])
    .filter((k) => k.name.startsWith(MACRO_KEY_PREFIX))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const newestKey = macroKeys[0] ?? null;
  const olderKeys = macroKeys.slice(1);
  const downloadDone = appsDone && newestKey !== null;
  // No file can be saved here (Zalo Mini App, or no download support): never create a key.
  const canSaveFile = platform.kind !== 'zmp' && typeof platform.saveFile === 'function';
  const isAndroid = /Android/i.test(ua);

  useEffect(() => {
    if (!linkCopied) return undefined;
    const timer = setTimeout(() => setLinkCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [linkCopied]);

  const handleCopyLink = async () => {
    const href = typeof window !== 'undefined' ? window.location.href : '';
    try {
      const bridge = platform as { copyText?: (value: string) => Promise<void> };
      if (typeof bridge.copyText === 'function') {
        await bridge.copyText(href);
        setLinkCopied(true);
        return;
      }
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(href);
        setLinkCopied(true);
      }
    } catch {
      // Clipboard may be unavailable in restricted contexts.
    }
  };

  const handleDownload = async () => {
    if (!appsDone || downloadState === 'busy' || !canSaveFile || !platform.saveFile) return;
    setDownloadState('busy');
    try {
      const now = new Date();
      const created = await createKey.mutateAsync({
        name: `${MACRO_KEY_PREFIX} ${vnDayMonth(now)} ${vnTime(now)}`,
      });
      const base =
        platform.apiBase || (typeof window !== 'undefined' ? window.location.origin : '');
      const text = buildCaptureMdr({
        endpoint: `${base}/api/capture/items`,
        secret: created.secret,
        apps: ANDROID_CAPTURE_APPS.filter((app) => savedApps.includes(app.pkg)),
        name: 'CoinCrew',
      });
      const result = await platform.saveFile(
        new Blob([text], { type: 'application/mdr' }),
        'CoinCrew.mdr',
      );
      setDownloadState(result === 'saved' ? 'saved' : result === 'failed' ? 'failed' : 'idle');
    } catch {
      setDownloadState('idle');
    }
  };

  // --- Step 6: test ---------------------------------------------------------
  const lastTestAt = setup?.lastTestAt ?? null;
  const lastTestMs = lastTestAt ? Date.parse(lastTestAt) : NaN;
  const newestKeyMs = newestKey ? Date.parse(newestKey.createdAt) : NaN;
  /** A test arrived after the newest MacroDroid key was made, so that key works. */
  const testAfterNewestKey =
    Number.isFinite(lastTestMs) && Number.isFinite(newestKeyMs) && lastTestMs > newestKeyMs;
  const testOk =
    testStartedAt !== null && Number.isFinite(lastTestMs) && lastTestMs > testStartedAt - TEST_GRACE_MS;
  const waiting = polling && !testOk;
  const testTimedOut = testStartedAt !== null && !polling && !testOk;
  const testDone = testAfterNewestKey && !waiting;
  const showTestHelp = testStartedAt !== null && !testOk && testElapsed >= HELP_AFTER_MS;
  /** Steps 4 and 5 only count once the apps are saved too. */
  const phoneStepsDone = testDone && appsDone;
  /** The one live announcement for the test: start of the wait, then its result. */
  const testAnnouncement = waiting
    ? t('androidSetup.testWaiting')
    : testOk && lastTestAt
      ? t('androidSetup.testOk', { time: vnTime(new Date(lastTestAt)) })
      : testTimedOut
        ? t('androidSetup.testNotReceived')
        : '';

  // The m:ss counter ticks only while waiting: it stops on success or when the window ends.
  useEffect(() => {
    if (testStartedAt === null || testOk) return undefined;
    const timer = setInterval(() => {
      const elapsed = Date.now() - testStartedAt;
      setTestElapsed(elapsed);
      if (elapsed >= POLL_FOR_MS) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [testStartedAt, testOk]);

  const startTest = () => {
    setTestStartedAt(Date.now());
    setTestElapsed(0);
    void setupQuery.refetch();
  };

  // --- Revoke older keys (only once the newest key has proven itself) ------
  const [revokeOpen, setRevokeOpen] = useState(false);
  const canRevoke = olderKeys.length > 0 && testAfterNewestKey;

  const handleRevokeOld = async () => {
    if (revokeKey.isPending) return;
    let failed = false;
    for (const key of olderKeys) {
      await revokeKey.mutateAsync(key.id).catch(() => {
        failed = true;
      });
    }
    if (!failed) setRevokeOpen(false);
  };

  const body = 'm-0 text-sm text-muted-foreground leading-relaxed text-pretty';
  const linkClass =
    'inline-flex items-center gap-1.5 min-h-11 text-sm font-semibold text-primary no-underline bg-transparent border-0 p-0 cursor-pointer self-start';
  const defaultBrand = brandFromUserAgent(ua);

  return (
    <Screen title={t('androidSetup.title')} back="/settings/capture">
      <div className="fsl-android-setup flex flex-col gap-4 py-4" data-testid="android-setup-screen">
        <p className="m-0 px-1 text-sm text-muted-foreground text-pretty">{t('androidSetup.intro')}</p>

        {setupQuery.error && (
          <InlineError error={setupQuery.error} onRetry={() => setupQuery.refetch()} />
        )}

        <ol className="m-0 p-0 list-none bg-card rounded-xl border border-border divide-y divide-border">
          {/* 1. Apps */}
          <StepCard index={1} title={t('androidSetup.appsTitle')} done={appsDone} testId="android-step-apps">
            {appsExpanded ? (
              <>
                <p className={body}>{t('androidSetup.appsHint')}</p>
                {KIND_SECTIONS.map(({ kind, label }) => {
                  const groups = APP_GROUPS.filter((g) => g.kind === kind);
                  if (groups.length === 0) return null;
                  return (
                    <section key={kind} data-testid={`android-apps-${kind}`} className="flex flex-col gap-1">
                      <h3 className="m-0 text-xs font-semibold text-muted-foreground">{t(label)}</h3>
                      <ul className="m-0 p-0 list-none grid grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] gap-x-4">
                        {groups.map((group) => {
                          const checked = group.pkgs.every((p) => selectedApps.includes(p));
                          return (
                            <li key={group.slug}>
                              <Label className="flex items-center gap-3 min-h-11 cursor-pointer text-base leading-snug font-normal text-foreground">
                                <Checkbox
                                  data-testid={`android-app-${group.slug}`}
                                  checked={checked}
                                  onCheckedChange={(value) => toggleGroup(group.pkgs, value === true)}
                                />
                                <span className="min-w-0 break-words text-pretty">{group.name}</span>
                              </Label>
                            </li>
                          );
                        })}
                      </ul>
                    </section>
                  );
                })}
                <div className="flex flex-wrap items-center gap-3">
                  <span className="text-sm text-muted-foreground flex-1 min-w-0" aria-live="polite">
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
              <div className="flex flex-wrap items-center gap-x-2">
                <span data-testid="android-apps-summary" className="text-sm text-muted-foreground flex-1 min-w-0 text-pretty">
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
            {!consentDone && (
              <p data-testid="android-consent-skip" className="m-0 text-xs text-muted-foreground text-pretty">
                {t('androidSetup.consentSkipNote')}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-3">
              <span data-testid="android-consent-state" className="text-sm font-semibold text-foreground flex-1 min-w-0 text-pretty">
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
            {canSaveFile ? (
              <>
                {!isAndroid && (
                  <p data-testid="android-not-android-hint" className={body}>
                    {t('androidSetup.notAndroidHint')}
                  </p>
                )}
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
                <p className="m-0 text-xs text-muted-foreground leading-relaxed text-pretty">
                  {appsDone ? t('androidSetup.downloadNote') : t('androidSetup.downloadNeedsApps')}
                </p>
              </>
            ) : null}
            {(!canSaveFile || downloadState === 'failed') && (
              <div className="flex flex-col gap-1">
                <p
                  data-testid="android-download-failed"
                  role="status"
                  className="m-0 rounded-xl bg-warning-soft text-warning-foreground px-3 py-2 text-sm leading-relaxed text-pretty"
                >
                  {t('androidSetup.downloadFailed')}
                </p>
                <button
                  type="button"
                  data-testid="android-download-copy-link"
                  className={linkClass}
                  onClick={() => void handleCopyLink()}
                >
                  <Icon name={linkCopied ? 'check' : 'copy'} size={16} />
                  {linkCopied ? t('androidSetup.linkCopied') : t('androidSetup.copyLink')}
                </button>
              </div>
            )}
            {downloadState === 'saved' && (
              <div data-testid="android-download-saved" role="status" className="flex flex-col gap-1">
                <p className="m-0 flex items-start gap-2 text-sm text-foreground text-pretty">
                  <Icon name="check" size={16} className="text-primary shrink-0 mt-0.5" />
                  <span>{t('androidSetup.downloadSaved')}</span>
                </p>
                <p className="m-0 flex items-start gap-2 text-sm text-danger text-pretty">
                  <Icon name="ban" size={16} className="shrink-0 mt-0.5" />
                  <span>{t('androidSetup.importWarningShort')}</span>
                </p>
              </div>
            )}
            {createKey.error && <InlineError error={createKey.error} />}
            {newestKey && downloadState !== 'saved' && (
              <p className="m-0 text-sm text-muted-foreground">
                {t('androidSetup.keyReady', { name: newestKey.name })}
              </p>
            )}
            {canRevoke && (
              <div className="flex flex-col gap-2">
                <p className={body}>{t('androidSetup.revokeOldHint', { count: macroKeys.length })}</p>
                <Button
                  variant="ghost"
                  className="text-danger border border-danger/40 hover:bg-danger-soft hover:text-danger self-start"
                  data-testid="android-revoke-old"
                  onClick={() => setRevokeOpen(true)}
                >
                  {t('androidSetup.revokeOld')}
                </Button>
              </div>
            )}
          </StepCard>

          {/* 4. Import */}
          <StepCard index={4} title={t('androidSetup.importTitle')} done={phoneStepsDone} testId="android-step-import">
            <div
              data-testid="android-import-warning"
              role="note"
              className="flex gap-2 rounded-xl bg-danger-soft text-foreground px-3 py-3"
            >
              <Icon name="ban" size={18} className="shrink-0 mt-0.5 text-danger" />
              <div className="flex flex-col gap-1 min-w-0">
                <strong className="text-sm font-semibold text-danger text-balance">
                  {t('androidSetup.importWarningTitle')}
                </strong>
                <span className="text-sm leading-relaxed text-pretty">{t('androidSetup.importWarningBody')}</span>
              </div>
            </div>
            <ol className="m-0 pl-5 flex flex-col gap-2 text-sm text-foreground leading-relaxed list-decimal">
              <li className="text-pretty">{t('androidSetup.import1')}</li>
              <li className="text-pretty">{t('androidSetup.import2')}</li>
              <li className="text-pretty">{t('androidSetup.import3')}</li>
            </ol>
          </StepCard>

          {/* 5. Permissions & battery */}
          <StepCard index={5} title={t('androidSetup.permissionsTitle')} done={phoneStepsDone} testId="android-step-permissions">
            <p className="m-0 text-sm text-foreground leading-relaxed text-pretty">{t('androidSetup.permissionsBody')}</p>
            <p className={body}>{t('androidSetup.batteryIntro')}</p>
            <div className="flex flex-col divide-y divide-border">
              {BRANDS.map(({ brand, text }) => {
                const [name, steps] = splitBrand(t(text));
                return (
                  <details
                    key={brand}
                    data-testid={`android-battery-${brand}`}
                    open={brand === defaultBrand}
                    className="group"
                  >
                    <summary className="flex items-center gap-2 min-h-11 cursor-pointer list-none text-sm font-semibold text-foreground [&::-webkit-details-marker]:hidden">
                      <span className="flex-1">{name}</span>
                      <Icon
                        name="chevronDown"
                        size={16}
                        className="text-muted-foreground shrink-0 transition-transform group-open:rotate-180 motion-reduce:transition-none"
                      />
                    </summary>
                    <p className="m-0 pb-3 text-sm text-foreground leading-relaxed text-pretty">{steps}</p>
                  </details>
                );
              })}
            </div>
            <p className="m-0 text-xs text-muted-foreground leading-relaxed text-pretty">{t('androidSetup.otpNote')}</p>
          </StepCard>

          {/* 6. Test */}
          <StepCard index={6} title={t('androidSetup.testTitle')} done={testDone} testId="android-step-test">
            <p className="m-0 text-sm text-foreground leading-relaxed text-pretty">{t('androidSetup.testBody')}</p>
            <p data-testid="android-test-status" role="status" className="sr-only">
              {testAnnouncement}
            </p>
            {testOk && lastTestAt ? (
              <div
                data-testid="android-test-ok"
                className="flex flex-col gap-2 rounded-xl bg-secondary px-3 py-3"
              >
                <strong className="flex items-center gap-2 text-sm font-semibold text-foreground">
                  <Icon name="check" size={16} className="text-primary shrink-0" />
                  {t('androidSetup.testOk', { time: vnTime(new Date(lastTestAt)) })}
                </strong>
                <span className="text-sm text-foreground leading-relaxed text-pretty">{t('androidSetup.testOkNote')}</span>
                <Link
                  to="/inbox"
                  data-testid="android-test-inbox"
                  className={linkClass}
                >
                  {t('androidSetup.testOpenInbox')}
                  <Icon name="chevronRight" size={16} />
                </Link>
              </div>
            ) : waiting ? (
              // Inert, not "disabled-looking": full-contrast text beside the spinner; the live
              // announcement is the status region above, so the ticking counter stays silent.
              <Button
                variant="ghost"
                block
                disabled
                loading
                aria-label={t('androidSetup.testWaiting')}
                className="disabled:opacity-100 justify-start px-0 text-foreground hover:bg-transparent"
                data-testid="android-test-wait"
              >
                <span aria-hidden="true" className="tabular-nums">
                  {t('androidSetup.testWaitingBtn', { time: formatElapsed(testElapsed) })}
                </span>
              </Button>
            ) : testTimedOut ? (
              <div className="flex flex-col gap-2">
                <p data-testid="android-test-not-received" className="m-0 text-sm font-semibold text-foreground">
                  {t('androidSetup.testNotReceived')}
                </p>
                <Button variant="primary" block data-testid="android-test-retry" onClick={startTest}>
                  {t('androidSetup.testRetry')}
                </Button>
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
                {lastTestAt && testStartedAt === null && (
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
                  <li className="text-pretty">{t('androidSetup.testHelpMacro')}</li>
                  <li className="text-pretty">{t('androidSetup.testHelpAccess')}</li>
                  <li className="text-pretty">{t('androidSetup.testHelpNetwork')}</li>
                  <li className="text-pretty">{t('androidSetup.testHelpBattery')}</li>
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

      <Modal
        open={revokeOpen}
        onClose={() => setRevokeOpen(false)}
        title={t('androidSetup.revokeTitle')}
        footer={
          <div className="grid grid-cols-2 gap-2">
            <Button
              variant="secondary"
              block
              data-testid="android-revoke-cancel"
              onClick={() => setRevokeOpen(false)}
            >
              {t('androidSetup.revokeCancel')}
            </Button>
            <Button
              variant="danger"
              block
              data-testid="android-revoke-confirm"
              loading={revokeKey.isPending}
              disabled={revokeKey.isPending}
              onClick={() => void handleRevokeOld()}
            >
              {t('androidSetup.revokeConfirm')}
            </Button>
          </div>
        }
      >
        <div className="flex flex-col gap-3">
          <p className={body}>{t('androidSetup.revokeBody')}</p>
          <ul data-testid="android-revoke-list" className="m-0 p-0 list-none flex flex-col divide-y divide-border">
            {olderKeys.map((key) => (
              <li key={key.id} className="flex flex-col py-2">
                <span className="text-sm font-semibold text-foreground">{key.name}</span>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {key.lastUsedAt
                    ? t('androidSetup.keyLastUsed', {
                        date: `${vnDayMonth(new Date(key.lastUsedAt))} ${vnTime(new Date(key.lastUsedAt))}`,
                      })
                    : t('androidSetup.keyNeverUsed')}
                </span>
              </li>
            ))}
          </ul>
          {revokeKey.error && <InlineError error={revokeKey.error} />}
        </div>
      </Modal>
    </Screen>
  );
}
