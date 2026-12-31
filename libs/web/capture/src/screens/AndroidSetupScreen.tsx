import { useEffect, useMemo, useRef, useState, type JSX, type ReactNode } from 'react';
import { Link } from 'react-router';
import { ANDROID_CAPTURE_APPS, buildCaptureMdr, type AndroidCaptureApp, type CaptureKeyView } from '@cc/core-capture';
import { useT, type t as translate } from '../copy';
import { usePlatform } from '@cc/web-platform';
import {
  useCaptureKeys,
  useCreateCaptureKey,
  useRevokeCaptureKey,
} from '../data/captureKeys';
import { useCaptureSetup, useSetCaptureApps } from '../data/captureSetup';
import { Button } from '@cc/web-ui/components/Button';
import { Icon } from '@cc/web-ui/components/icons';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { Modal } from '@cc/web-ui/components/Modal';
import { Snackbar } from '@cc/web-ui/components/Snackbar';
import { copyText } from '@cc/web-util/clipboard';
import { qrSrc, useQrSvg } from '@cc/web-util/qr';
import { Checkbox } from '@cc/web-ui/components/ui/checkbox';
import { Label } from '@cc/web-ui/components/ui/label';
import { Screen } from '@cc/web-shared/components/Screen';
import { DataSharingSheet } from '@cc/web-shared/components/DataSharingSheet';
import { bankAppLogo } from '@cc/web-shared/lib/bankApps';

const MACRODROID_PLAY_URL = 'https://play.google.com/store/apps/details?id=com.arlosoft.macrodroid';
const MACRO_KEY_PREFIX = 'MacroDroid ·';
const VN_TZ = 'Asia/Ho_Chi_Minh';
const SAVE_DEBOUNCE_MS = 500;
const POLL_MS = 5000;
const HELP_AFTER_MS = 60_000;
const POLL_FOR_MS = 120_000;
/** A test sent just before tapping "I've sent a test" still counts (and absorbs clock skew). */
const TEST_GRACE_MS = 120_000;
/** The status row turns to "no messages since…" once nothing has arrived for this long. */
const QUIET_AFTER_MS = 3 * 24 * 3600 * 1000;

type AppKind = AndroidCaptureApp['kind'];
type MessageKey = Parameters<typeof translate>[0];

const COMMON_APP_NAMES = new Set([
  'VCB Digibank',
  'Techcombank',
  'MB Bank',
  'BIDV',
  'VPBank NEO',
  'MoMo',
  'ZaloPay',
]);

const APP_LOGO_IDS: Record<string, string> = {
  'VCB Digibank': 'vcb',
  'ACB ONE': 'acb',
  Techcombank: 'tcb',
  'MB Bank': 'mb',
  'VPBank NEO': 'vpb',
  TPBank: 'tpb',
  BIDV: 'bidv',
  VietinBank: 'icb',
  Agribank: 'vba',
  VIB: 'vib',
  HDBank: 'hdb',
  SeABank: 'seab',
};

const AVATAR_BG = [
  'bg-avatar-1',
  'bg-avatar-2',
  'bg-avatar-3',
  'bg-avatar-4',
  'bg-avatar-5',
  'bg-avatar-6',
] as const;

type AppGroup = {
  name: string;
  slug: string;
  kind: AppKind;
  pkgs: string[];
  logoUrl: string | undefined;
  avatarBg: (typeof AVATAR_BG)[number];
};

/** One checkbox per app name; a name can cover several packages. */
const APP_GROUPS: AppGroup[] = (() => {
  const groups = new Map<string, { kind: AppKind; pkgs: string[] }>();
  for (const app of ANDROID_CAPTURE_APPS) {
    const group = groups.get(app.name) ?? { kind: app.kind, pkgs: [] };
    group.pkgs.push(app.pkg);
    groups.set(app.name, group);
  }
  return [...groups].map(([name, { kind, pkgs }], index) => {
    const logoId = APP_LOGO_IDS[name];
    return {
      name,
      slug: name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
      kind,
      pkgs,
      logoUrl: logoId ? bankAppLogo(logoId) : undefined,
      avatarBg: AVATAR_BG[index % AVATAR_BG.length] ?? 'bg-avatar-1',
    };
  });
})();

const KIND_SECTIONS: { kind: AppKind; label: MessageKey }[] = [
  { kind: 'bank', label: 'androidSetup.appsGroupBank' },
  { kind: 'wallet', label: 'androidSetup.appsGroupWallet' },
  { kind: 'shop', label: 'androidSetup.appsGroupShop' },
];

type Brand = 'samsung' | 'xiaomi' | 'oppo' | 'vivo' | 'realme' | 'pixel' | 'other';

const BRANDS: { brand: Brand; text: MessageKey }[] = [
  { brand: 'samsung', text: 'androidSetup.batterySamsung' },
  { brand: 'xiaomi', text: 'androidSetup.batteryXiaomi' },
  { brand: 'oppo', text: 'androidSetup.batteryOppo' },
  { brand: 'vivo', text: 'androidSetup.batteryVivo' },
  { brand: 'realme', text: 'androidSetup.batteryRealme' },
  { brand: 'pixel', text: 'androidSetup.batteryPixel' },
  { brand: 'other', text: 'androidSetup.batteryOther' },
];

const IN_APP_BROWSER = /; wv\)|Zalo|FBAN|FBAV|Instagram|Line\//i;

function userAgent(): string {
  return typeof navigator !== 'undefined' ? navigator.userAgent : '';
}

function brandFromUserAgent(ua: string): Brand {
  if (/Xiaomi|Redmi|POCO/i.test(ua)) return 'xiaomi';
  if (/realme|RMX\d/i.test(ua)) return 'realme';
  if (/CPH\d|OPPO/i.test(ua)) return 'oppo';
  if (/vivo|\bV2\d{3}/i.test(ua)) return 'vivo';
  if (/Pixel/i.test(ua)) return 'pixel';
  if (/SM-|Samsung/i.test(ua)) return 'samsung';
  return 'other';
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

/** The visible m:ss counter; it ticks on its own so the rest of the screen doesn't redraw every second. */
function ElapsedCounter({ startedAt }: { startedAt: number }): JSX.Element {
  const t = useT();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [startedAt]);
  return (
    <span aria-hidden="true" className="tabular-nums">
      {t('androidSetup.testWaitingBtn', { time: formatElapsed(now - startedAt) })}
    </span>
  );
}

function AppTile({
  group,
  checked,
  onToggle,
}: {
  group: AppGroup;
  checked: boolean;
  onToggle: (pkgs: string[], checked: boolean) => void;
}): JSX.Element {
  return (
    <li>
      <Label
        className={`min-h-11 rounded-xl border px-3 py-2 flex items-center gap-2 cursor-pointer text-sm leading-snug font-normal text-foreground ${
          checked ? 'border-primary bg-secondary' : 'border-border bg-card'
        }`}
      >
        <Checkbox
          data-testid={`android-app-${group.slug}`}
          checked={checked}
          onCheckedChange={(value) => onToggle(group.pkgs, value === true)}
        />
        {group.logoUrl ? (
          <img
            src={group.logoUrl}
            alt=""
            width={24}
            height={24}
            loading="lazy"
            className="size-6 shrink-0 rounded-md object-cover"
          />
        ) : (
          <span
            aria-hidden="true"
            className={`size-6 shrink-0 rounded-md ${group.avatarBg} text-foreground text-xs font-semibold grid place-items-center`}
          >
            {group.name.charAt(0).toUpperCase()}
          </span>
        )}
        <span className="text-sm min-w-0 break-words text-pretty">{group.name}</span>
      </Label>
    </li>
  );
}

function StepCard({
  index,
  title,
  done,
  testId,
  collapsible = false,
  open: openProp,
  onOpenChange,
  summary,
  children,
}: {
  index: number;
  title: string;
  done: boolean;
  testId: string;
  /** Show just the header row with a review toggle (steps outside the current phase). */
  collapsible?: boolean;
  /** One line under the title while a done step is collapsed. */
  summary?: ReactNode;
  /** Controlled review state, so the parent can expand the step; defaults to local state. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  children: ReactNode;
}): JSX.Element {
  const t = useT();
  const [localOpen, setLocalOpen] = useState(false);
  const open = openProp ?? localOpen;
  const setOpen = (next: boolean) => {
    setLocalOpen(next);
    onOpenChange?.(next);
  };
  const bodyId = `android-step-${index}-body`;
  const expanded = !collapsible || open;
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
            ? 'size-8 rounded-full bg-primary text-primary-foreground grid place-items-center shrink-0'
            : 'size-8 rounded-full bg-secondary text-secondary-foreground grid place-items-center shrink-0 text-sm font-semibold tabular-nums'
        }
      >
        {done ? <Icon name="check" size={16} /> : index}
      </span>
      <div className="flex flex-col gap-3 min-w-0 flex-1">
        <div className="flex items-center gap-2 min-h-8">
          <h2
            id={`android-step-${index}-title`}
            tabIndex={-1}
            className="m-0 text-base font-semibold text-foreground flex-1 min-w-0 text-balance scroll-mt-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            {title}
          </h2>
          {done && (
            <span className="sr-only" data-testid={`${testId}-done`}>
              {t('androidSetup.done')}
            </span>
          )}
          {collapsible && (
            <button
              type="button"
              data-testid={`${testId}-review`}
              aria-label={t('androidSetup.review', { step: title })}
              aria-expanded={open}
              aria-controls={open ? bodyId : undefined}
              className="size-11 -my-1.5 -mr-2 shrink-0 grid place-items-center rounded-full bg-transparent border-0 p-0 cursor-pointer text-muted-foreground hover:bg-secondary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              onClick={() => setOpen(!open)}
            >
              <Icon
                name="chevronDown"
                size={18}
                className={`transition-transform motion-reduce:transition-none ${open ? 'rotate-180' : ''}`}
              />
            </button>
          )}
        </div>
        {!expanded && done && summary && (
          <p
            data-testid={`${testId}-summary`}
            className="m-0 -mt-2 text-sm text-muted-foreground min-w-0 break-words text-pretty"
          >
            {summary}
          </p>
        )}
        {expanded && (
          <div id={bodyId} className="contents">
            {children}
          </div>
        )}
      </div>
    </li>
  );
}

export function AndroidSetupScreen(): JSX.Element {
  const t = useT();
  const platform = usePlatform();
  const ua = userAgent();

  const [testStartedAt, setTestStartedAt] = useState<number | null>(null);
  /** Set by one-shot timers at 1 and 2 minutes, not by the 1 s counter. */
  const [helpDue, setHelpDue] = useState(false);
  const [windowOver, setWindowOver] = useState(false);
  /** A wait started by coming back to the tab, not by a tap: it never warns, it just ends. */
  const [autoStarted, setAutoStarted] = useState(false);
  /** Step 6 has been on screen, so a return to the tab likely follows a sent test. */
  const [step6Seen, setStep6Seen] = useState(false);
  const polling = testStartedAt !== null && !windowOver;

  const setupQuery = useCaptureSetup({ refetchInterval: polling ? POLL_MS : false });
  const keysQuery = useCaptureKeys();
  const setApps = useSetCaptureApps();
  const createKey = useCreateCaptureKey();
  const revokeKey = useRevokeCaptureKey();

  const setup = setupQuery.data;
  const savedApps = useMemo(() => setup?.apps ?? [], [setup?.apps]);

  // --- Step 1: apps ---------------------------------------------------------
  const [draftApps, setDraftApps] = useState<string[] | null>(null);
  /** Steps the user opened outside the current phase (chevron, help links, status link). */
  const [reviewOpen, setReviewOpen] = useState<Record<number, boolean>>({});
  const setStepOpen = (n: number, open: boolean) => setReviewOpen((cur) => ({ ...cur, [n]: open }));
  const [showAllApps, setShowAllApps] = useState(false);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** The list waiting in the debounce window, so leaving the screen still saves it. */
  const pendingApps = useRef<string[] | null>(null);
  const saveApps = useRef(setApps.mutate);
  saveApps.current = setApps.mutate;
  const selectedApps = draftApps ?? savedApps;
  // Apps saved when the page loaded stay in the short list, so unticking one never makes its tile vanish.
  const pinnedApps = useRef<string[] | null>(null);
  if (pinnedApps.current === null && setup) pinnedApps.current = setup.apps;
  const pinned = pinnedApps.current;
  const visibleAppGroups = useMemo(
    () =>
      APP_GROUPS.filter(
        (g) => COMMON_APP_NAMES.has(g.name) || g.pkgs.some((p) => pinned?.includes(p)),
      ),
    [pinned],
  );
  const hiddenAppsCount = APP_GROUPS.length - visibleAppGroups.length;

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
    // Keep step 1 open while picking, even once the first save moves the guide on.
    setStepOpen(1, true);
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
  const consentChosen = consent === 'yes' || consent === 'no';
  // Skipping is allowed: an unchosen consent is "No", so it reads as a default, not a gap.
  // Two answers (AI reading, samples); never answered reads as the default "No".
  const samplesAnswer = setup?.samples === undefined ? consent : setup.samples;
  const onOff = (v: 'yes' | 'no' | null) => t(v === 'yes' ? 'androidSetup.answerOn' : 'androidSetup.answerOff');
  const consentLabel =
    consent === null && samplesAnswer === null
      ? t('androidSetup.consentDefaultNo')
      : t('androidSetup.consentPair', { ai: onOff(consent), samples: onOff(samplesAnswer) });

  // --- Step 3: download -----------------------------------------------------
  const [downloadState, setDownloadState] = useState<'idle' | 'busy' | 'saved' | 'failed' | 'error'>(
    'idle',
  );
  const [linkCopied, setLinkCopied] = useState(false);
  const [linkCopyFailed, setLinkCopyFailed] = useState(false);
  const [macroDroidSnack, setMacroDroidSnack] = useState<string | null>(null);
  const [redownloadOpen, setRedownloadOpen] = useState(false);
  const macroKeys: CaptureKeyView[] = (keysQuery.data?.keys ?? [])
    .filter((k) => k.name.startsWith(MACRO_KEY_PREFIX))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const newestKey = macroKeys[0] ?? null;
  const olderKeys = macroKeys.slice(1);
  const downloadDone = appsDone && newestKey !== null;
  // No file can be saved here (Zalo Mini App, or no download support): never create a key.
  const canSaveFile = platform.kind !== 'zmp' && typeof platform.saveFile === 'function';
  const isAndroid = /Android/i.test(ua);
  const inAppBrowser = IN_APP_BROWSER.test(ua);
  // A plain link QR: no money logo, it is not a payment.
  const qrSvg = useQrSvg(
    canSaveFile && !isAndroid && typeof window !== 'undefined' ? window.location.href : '',
    { logo: false },
  );

  useEffect(() => {
    if (!linkCopied) return undefined;
    const timer = setTimeout(() => setLinkCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [linkCopied]);

  const handleInstallMacroDroid = async () => {
    const res = await platform.openExternal(MACRODROID_PLAY_URL);
    if (res === 'blocked') {
      const copied = await copyText(MACRODROID_PLAY_URL);
      setMacroDroidSnack(
        copied ? t('androidSetup.playBlockedCopied') : t('androidSetup.playBlocked'),
      );
    }
  };

  const handleCopyLink = async () => {
    const href = typeof window !== 'undefined' ? window.location.href : '';
    setLinkCopyFailed(false);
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
        return;
      }
    } catch {
      // Clipboard may be unavailable in restricted contexts; say so below.
    }
    setLinkCopyFailed(true);
  };

  const handleOpenOnPhone = async () => {
    const result = await platform.share({
      title: t('androidSetup.title'),
      description: '',
      path: '/settings/capture/android',
      thumbnailUrl: '',
      text: t('androidSetup.title'),
      url: typeof window !== 'undefined' ? window.location.href : '',
    });
    if (result === 'copied') {
      setLinkCopyFailed(false);
      setLinkCopied(true);
    } else if (result === 'failed') {
      await handleCopyLink();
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
        // Every supported app: the server drops the ones not picked, so changing apps needs no new file.
        apps: ANDROID_CAPTURE_APPS,
        name: 'CoinCrew',
      });
      const result = await platform.saveFile(
        new Blob([text], { type: 'application/mdr' }),
        'CoinCrew.mdr',
      );
      setDownloadState(result === 'saved' ? 'saved' : result === 'failed' ? 'failed' : 'idle');
    } catch {
      // A key error shows its own InlineError; anything else gets the generic retry line.
      setDownloadState('error');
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
  const testTimedOut = testStartedAt !== null && !polling && !testOk && !autoStarted;
  const testDone = testAfterNewestKey && !waiting;
  const showTestHelp = testStartedAt !== null && !testOk && helpDue && !autoStarted;
  /** Steps 4 and 5 only count once the apps are saved too. */
  const phoneStepsDone = testDone && appsDone;
  /** Step 2 is done once chosen, or once a test passed with the default "No". */
  const consentDone = consentChosen || phoneStepsDone;

  // --- Status at a glance ---------------------------------------------------
  const stepTitles: MessageKey[] = [
    'androidSetup.appsTitle',
    'androidSetup.consentTitle',
    'androidSetup.downloadTitle',
    'androidSetup.importTitle',
    'androidSetup.permissionsTitle',
    'androidSetup.testTitle',
  ];
  const stepsDone = [appsDone, consentDone, downloadDone, phoneStepsDone, phoneStepsDone, testDone];
  const stepsLeft = stepsDone.filter((d) => !d).length;
  const allDone = stepsLeft === 0;
  /** The newest arrival from the phone: a real message (key last used) or a test. */
  const lastUsedMs = newestKey?.lastUsedAt ? Date.parse(newestKey.lastUsedAt) : NaN;
  const lastSeenMs = Math.max(
    Number.isFinite(lastUsedMs) ? lastUsedMs : -Infinity,
    Number.isFinite(lastTestMs) ? lastTestMs : -Infinity,
  );
  const lastSeen = Number.isFinite(lastSeenMs) ? new Date(lastSeenMs) : null;
  const quiet = lastSeen !== null && Date.now() - lastSeenMs > QUIET_AFTER_MS;
  /**
   * One phase open at a time: 1 = apps (step 1), 2 = consent + download (steps 2-3),
   * 3 = on the phone (steps 4-6), 0 = everything works (all collapsed).
   */
  const phase = !appsDone ? 1 : !downloadDone ? 2 : !testDone ? 3 : 0;
  const STEP_PHASE = [1, 2, 2, 3, 3, 3];
  const stepProps = (n: number, keepOpen = false) => ({
    collapsible: STEP_PHASE[n - 1] !== phase && !keepOpen,
    open: reviewOpen[n] === true,
    onOpenChange: (v: boolean) => setStepOpen(n, v),
  });
  const nextStep = stepsDone.findIndex((d) => !d) + 1;
  const nextStepTitle = stepTitles[nextStep - 1];

  const goToStep = (n: number) => {
    const heading = typeof document !== 'undefined' ? document.getElementById(`android-step-${n}-title`) : null;
    if (!heading) return;
    const reduce =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (typeof heading.scrollIntoView === 'function') {
      heading.scrollIntoView({ block: 'start', behavior: reduce ? 'auto' : 'smooth' });
    }
    heading.focus({ preventScroll: true });
  };
  /** The one live announcement for the test: start of the wait, then its result. */
  const testAnnouncement = waiting
    ? t('androidSetup.testWaiting')
    : testOk && lastTestAt
      ? t('androidSetup.testOk', { time: vnTime(new Date(lastTestAt)) })
      : testTimedOut
        ? t('androidSetup.testNotReceived')
        : '';

  const startTest = (auto = false) => {
    setTestStartedAt(Date.now());
    setAutoStarted(auto);
    setHelpDue(false);
    setWindowOver(false);
    void setupQuery.refetch();
  };

  const cancelTest = () => {
    setTestStartedAt(null);
    setAutoStarted(false);
    setHelpDue(false);
    setWindowOver(false);
  };
  const cancelTestRef = useRef(cancelTest);
  cancelTestRef.current = cancelTest;

  // The help panel shows after 1 minute and polling ends after 2; both stop on success.
  useEffect(() => {
    if (testStartedAt === null || testOk) return undefined;
    const since = Date.now() - testStartedAt;
    const help = autoStarted
      ? undefined
      : setTimeout(() => setHelpDue(true), Math.max(0, HELP_AFTER_MS - since));
    // A quiet (auto-started) wait goes back to idle when its window ends, with no warning.
    const end = setTimeout(
      () => (autoStarted ? cancelTestRef.current() : setWindowOver(true)),
      Math.max(0, POLL_FOR_MS - since),
    );
    return () => {
      if (help) clearTimeout(help);
      clearTimeout(end);
    };
  }, [testStartedAt, testOk, autoStarted]);

  // Remember once step 6 has been on screen (half visible); without IntersectionObserver it never is.
  useEffect(() => {
    if (step6Seen || typeof document === 'undefined' || typeof IntersectionObserver === 'undefined') {
      return undefined;
    }
    const target = document.querySelector('[data-testid="android-step-test"]');
    if (!target) return undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setStep6Seen(true);
      },
      { threshold: 0.5 },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [step6Seen]);

  // Coming back from MacroDroid starts the listening on its own; the button stays as the manual way.
  const startTestRef = useRef(startTest);
  startTestRef.current = startTest;
  const autoListen = newestKey !== null && !testDone && testStartedAt === null && step6Seen;
  useEffect(() => {
    if (!autoListen || typeof document === 'undefined') return undefined;
    const onVisible = () => {
      if (document.visibilityState === 'visible') startTestRef.current(true);
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [autoListen]);

  // --- Help links: expand the step, then scroll to it ---------------------
  const [jump, setJump] = useState<{ step: number; battery: boolean; n: number } | null>(null);
  const jumpTo = (step: number, battery = false) => {
    setReviewOpen((cur) => ({ ...cur, [step]: true }));
    setJump((cur) => ({ step, battery, n: (cur?.n ?? 0) + 1 }));
  };
  useEffect(() => {
    if (!jump) return;
    if (jump.battery) {
      const details = document.querySelector<HTMLDetailsElement>(
        `[data-testid="android-battery-${brandFromUserAgent(userAgent())}"]`,
      );
      if (details) details.open = true;
    }
    goToStep(jump.step);
  }, [jump]);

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
  const editIconClass =
    'size-11 rounded-full grid place-items-center shrink-0 bg-transparent border-0 p-0 cursor-pointer text-primary hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring';
  const helpLink = 'block w-full text-left underline underline-offset-2 min-h-11 px-0 py-2.5 bg-transparent border-0 cursor-pointer text-inherit text-sm';

  return (
    <Screen title={t('androidSetup.title')} back="/settings/capture">
      <div className="fsl-android-setup flex flex-col gap-4 py-4" data-testid="android-setup-screen">
        <p className="m-0 px-1 text-sm text-muted-foreground text-pretty">{t('androidSetup.intro')}</p>

        {setupQuery.error && (
          <InlineError error={setupQuery.error} onRetry={() => setupQuery.refetch()} />
        )}

        {setup &&
          (allDone && lastSeen && quiet ? (
            <div
              data-testid="android-status"
              className="rounded-xl px-4 py-3 flex flex-wrap items-center gap-x-3 min-h-11 bg-warning-soft text-warning-foreground"
            >
              <Icon name="bell-off" size={18} className="shrink-0" />
              <span className="text-sm font-semibold min-w-0 flex-1 text-pretty tabular-nums">
                {t('androidSetup.statusQuiet', {
                  date: vnDayMonth(lastSeen),
                  time: vnTime(lastSeen),
                })}
              </span>
              <button
                type="button"
                data-testid="android-status-check"
                className="inline-flex items-center gap-1.5 min-h-11 text-sm font-semibold text-warning-foreground underline underline-offset-2 bg-transparent border-0 p-0 cursor-pointer self-center text-start"
                onClick={() => jumpTo(5)}
              >
                {t('androidSetup.statusCheck')}
                <Icon name="chevronRight" size={16} className="shrink-0" />
              </button>
            </div>
          ) : allDone && lastSeen ? (
            <div
              data-testid="android-status"
              className="rounded-xl px-4 py-3 flex items-center gap-3 min-h-11 bg-secondary"
            >
              <Icon name="check" size={18} className="text-primary shrink-0" />
              <span className="text-sm font-semibold text-foreground min-w-0 text-pretty tabular-nums">
                {t('androidSetup.statusOn', {
                  date: vnDayMonth(lastSeen),
                  time: vnTime(lastSeen),
                })}
              </span>
            </div>
          ) : (
            <div
              data-testid="android-status"
              className="rounded-xl px-4 py-3 flex flex-wrap items-center gap-x-3 min-h-11 bg-card border border-border"
            >
              <span className="text-sm text-foreground min-w-0 flex-1 tabular-nums">
                {t('androidSetup.statusLeft', { count: stepsLeft })}
              </span>
              {nextStepTitle && (
                <button
                  type="button"
                  data-testid="android-status-next"
                  className={`${linkClass} self-center text-start`}
                  onClick={() => jumpTo(nextStep)}
                >
                  {t(nextStepTitle)}
                  <Icon name="chevronRight" size={16} className="shrink-0" />
                </button>
              )}
            </div>
          ))}

        <ol className="m-0 p-0 list-none bg-card rounded-xl border border-border divide-y divide-border">
          {/* 1. Apps */}
          <StepCard
            index={1}
            title={t('androidSetup.appsTitle')}
            done={appsDone}
            testId="android-step-apps"
            {...stepProps(1)}
            summary={
              <span data-testid="android-apps-summary">
                {t('androidSetup.appsSummary', { count: savedNames.length, names: namesPreview })}
              </span>
            }
          >
              <>
                <p className={body}>{t('androidSetup.appsHint')}</p>
                {showAllApps ? (
                  KIND_SECTIONS.map(({ kind, label }) => {
                    const groups = APP_GROUPS.filter((g) => g.kind === kind);
                    if (groups.length === 0) return null;
                    return (
                      <section key={kind} data-testid={`android-apps-${kind}`} className="flex flex-col gap-1.5">
                        <h3 className="m-0 text-xs font-semibold text-muted-foreground">{t(label)}</h3>
                        <ul className="m-0 p-0 list-none grid grid-cols-[repeat(auto-fill,minmax(min(12.5rem,100%),1fr))] gap-2">
                          {groups.map((group) => (
                            <AppTile
                              key={group.slug}
                              group={group}
                              checked={group.pkgs.every((p) => selectedApps.includes(p))}
                              onToggle={toggleGroup}
                            />
                          ))}
                        </ul>
                      </section>
                    );
                  })
                ) : (
                  <>
                    <ul className="m-0 p-0 list-none grid grid-cols-[repeat(auto-fill,minmax(min(12.5rem,100%),1fr))] gap-2">
                      {visibleAppGroups.map((group) => (
                        <AppTile
                          key={group.slug}
                          group={group}
                          checked={group.pkgs.every((p) => selectedApps.includes(p))}
                          onToggle={toggleGroup}
                        />
                      ))}
                    </ul>
                    {hiddenAppsCount > 0 && (
                      <Button
                        variant="ghost"
                        data-testid="android-apps-more"
                        className="self-start"
                        onClick={() => setShowAllApps(true)}
                      >
                        {t('androidSetup.appsMore', { count: hiddenAppsCount })}
                      </Button>
                    )}
                  </>
                )}
                <div className="flex flex-wrap items-center gap-3">
                  <span className="text-sm text-muted-foreground flex-1 min-w-0" aria-live="polite">
                    {setApps.isPending || draftApps !== null
                      ? t('androidSetup.appsSaving')
                      : appsDone
                        ? t(
                            newestKey !== null
                              ? 'androidSetup.appsSavedNoReimport'
                              : 'androidSetup.appsSaved',
                          )
                        : ''}
                  </span>
                  {appsDone && (
                    <Button
                      variant="secondary"
                      data-testid="android-apps-done"
                      onClick={() => setStepOpen(1, false)}
                    >
                      {t('androidSetup.appsDone')}
                    </Button>
                  )}
                </div>
                {setApps.error && <InlineError error={setApps.error} />}
              </>
          </StepCard>

          {/* 2. Consent */}
          <StepCard index={2} title={t('androidSetup.consentTitle')} done={consentDone} testId="android-step-consent"
            {...stepProps(2)} summary={setup ? consentLabel : null}>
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
              {!consentChosen && !consentDone ? (
                <Button
                  variant="secondary"
                  data-testid="android-consent-open"
                  onClick={() => setConsentOpen(true)}
                >
                  {t('androidSetup.consentChoose')}
                </Button>
              ) : (
                <button
                  type="button"
                  data-testid="android-consent-open"
                  aria-label={t('androidSetup.consentChange')}
                  className={editIconClass}
                  onClick={() => setConsentOpen(true)}
                >
                  <Icon name="edit" size={18} />
                </button>
              )}
            </div>
          </StepCard>

          {/* 3. Download */}
          <StepCard index={3} title={t('androidSetup.downloadTitle')} done={downloadDone}
            testId="android-step-download"
            // Stays open while it still asks for something (old keys to revoke, a download in flight).
            {...stepProps(3, canRevoke || downloadState !== 'idle')}
            summary={newestKey ? t('androidSetup.keyReady', { name: newestKey.name }) : null}
          >
            <p className="m-0 text-sm text-muted-foreground leading-relaxed text-pretty">
              {t('androidSetup.macroExplain')}
            </p>
            <button
              type="button"
              data-testid="android-install-macrodroid"
              className={linkClass}
              onClick={() => void handleInstallMacroDroid()}
            >
              <Icon name="link" size={16} />
              {t('androidSetup.installMacroDroid')}
            </button>
            <p className="m-0 text-xs text-muted-foreground leading-relaxed text-pretty">
              {t('androidSetup.macroDroidFree')}
            </p>
            {canSaveFile ? (
              <>
                {!isAndroid && (
                  <>
                    <p data-testid="android-not-android-hint" className={body}>
                      {t('androidSetup.notAndroidHint')}
                    </p>
                    {qrSvg !== '' && (
                      <>
                        <img
                          data-testid="android-open-qr"
                          alt={t('androidSetup.openQrAlt')}
                          src={qrSrc(qrSvg)}
                          className="size-40 rounded-xl bg-card self-center"
                        />
                        <p className="m-0 text-sm text-muted-foreground text-center text-pretty">
                          {t('androidSetup.openQrHint')}
                        </p>
                      </>
                    )}
                    <Button
                      variant="secondary"
                      block
                      data-testid="android-open-on-phone"
                      onClick={() => void handleOpenOnPhone()}
                    >
                      <Icon name="smartphone" size={18} />
                      {t('androidSetup.openOnPhone')}
                    </Button>
                    {downloadState !== 'failed' && linkCopied && (
                      <p role="status" className="m-0 text-sm text-muted-foreground text-pretty">
                        {t('androidSetup.linkCopied')}
                      </p>
                    )}
                    {downloadState !== 'failed' && linkCopyFailed && (
                      <p data-testid="android-copy-link-failed" role="status" className="m-0 text-sm text-danger text-pretty">
                        {t('androidSetup.copyLinkFailed')}
                      </p>
                    )}
                  </>
                )}
                {newestKey !== null ? (
                  <button
                    type="button"
                    data-testid="android-download"
                    className={`${linkClass} disabled:opacity-50 disabled:cursor-not-allowed`}
                    disabled={!appsDone || downloadState === 'busy'}
                    aria-busy={downloadState === 'busy' || undefined}
                    onClick={() => setRedownloadOpen(true)}
                  >
                    <Icon name="download" size={16} />
                    {t('androidSetup.redownloadBtn')}
                  </button>
                ) : (
                  <Button
                    variant={isAndroid ? 'primary' : 'secondary'}
                    block
                    data-testid="android-download"
                    disabled={!appsDone || downloadState === 'busy'}
                    loading={downloadState === 'busy'}
                    onClick={() => void handleDownload()}
                  >
                    <Icon name="download" size={18} />
                    {!isAndroid ? t('androidSetup.downloadAnyway') : t('androidSetup.downloadBtn')}
                  </Button>
                )}
                {newestKey === null &&
                  (appsDone ? (
                    <p
                      data-testid="android-key-safety"
                      className="m-0 flex gap-2 text-sm text-foreground leading-relaxed text-pretty"
                    >
                      <Icon name="shield" size={16} className="shrink-0 mt-0.5" />
                      <span className="min-w-0">{t('androidSetup.keySafety')}</span>
                    </p>
                  ) : (
                    <p className="m-0 text-xs text-muted-foreground leading-relaxed text-pretty">
                      {t('androidSetup.downloadNeedsApps')}
                    </p>
                  ))}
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
                {linkCopyFailed && (
                  <p data-testid="android-copy-link-failed" role="status" className="m-0 text-sm text-danger text-pretty">
                    {t('androidSetup.copyLinkFailed')}
                  </p>
                )}
              </div>
            )}
            {downloadState === 'error' && !createKey.error && (
              <p data-testid="android-download-error" role="status" className="m-0 text-sm text-danger text-pretty">
                {t('androidSetup.downloadError')}
              </p>
            )}
            {downloadState === 'saved' && (
              <div data-testid="android-download-saved" role="status" className="flex flex-col gap-1">
                <p className="m-0 flex items-start gap-2 text-sm text-foreground text-pretty">
                  <Icon name="check" size={16} className="text-primary shrink-0 mt-0.5" />
                  <span className="min-w-0 break-words">
                    {t('androidSetup.downloadSavedPlain')}
                    {inAppBrowser ? ` ${t('androidSetup.downloadInAppHint')}` : ''}
                  </span>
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
          <StepCard index={4} title={t('androidSetup.importTitle')} done={phoneStepsDone} testId="android-step-import"
            {...stepProps(4)}>
            <div
              data-testid="android-import-warning"
              role="note"
              className="flex gap-2 rounded-xl bg-muted text-foreground px-3 py-3"
            >
              <Icon name="ban" size={18} className="shrink-0 mt-0.5 text-foreground" />
              <div className="flex flex-col gap-1 min-w-0">
                <strong className="text-sm font-semibold text-foreground text-balance">
                  {t('androidSetup.importWarningTitle')}
                </strong>
                <span className="text-sm leading-relaxed text-pretty">{t('androidSetup.importWarningBody')}</span>
              </div>
            </div>
            <figure data-testid="android-import-picture" className="m-0 flex flex-col gap-2">
              <div
                aria-hidden="true"
                className="rounded-xl bg-muted p-3 flex flex-col gap-2"
              >
                <span className="text-xs font-semibold text-muted-foreground">Import</span>
                <div className="min-h-11 rounded-lg px-3 flex items-center gap-2 text-sm border-2 border-primary bg-secondary">
                  <Icon name="check" size={16} className="text-primary shrink-0" />
                  <span className="min-w-0">
                    Select items to import
                    <span className="text-secondary-foreground"> · {t('androidSetup.importSafeGloss')}</span>
                  </span>
                </div>
                <div className="min-h-11 rounded-lg px-3 flex items-center gap-2 text-sm bg-card border border-border">
                  <Icon name="ban" size={16} className="text-foreground shrink-0" />
                  <span className="min-w-0">
                    <span className="line-through text-muted-foreground">Clear Existing and Import All</span>
                    <span className="text-foreground"> · {t('androidSetup.importDangerGloss')}</span>
                  </span>
                </div>
              </div>
              <figcaption className="sr-only">{t('androidSetup.importPictureCaption')}</figcaption>
            </figure>
            <ol className="m-0 pl-5 flex flex-col gap-2 text-sm text-foreground leading-relaxed list-decimal">
              <li className="text-pretty">{t('androidSetup.import1')}</li>
              <li className="text-pretty">{t('androidSetup.import2')}</li>
              <li className="text-pretty">{t('androidSetup.import3')}</li>
            </ol>
          </StepCard>

          {/* 5. Permissions & battery */}
          <StepCard index={5} title={t('androidSetup.permissionsTitle')} done={phoneStepsDone} testId="android-step-permissions"
            {...stepProps(5)}>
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
          <StepCard index={6} title={t('androidSetup.testTitle')} done={testDone} testId="android-step-test"
            {...stepProps(6, testStartedAt !== null)}>
            <p className="m-0 text-sm text-foreground leading-relaxed text-pretty">{t('androidSetup.testBody')}</p>
            <figure data-testid="android-test-picture" className="m-0 flex flex-col gap-2">
              <div aria-hidden="true" className="rounded-xl bg-muted p-3 flex flex-col gap-2">
                <div className="bg-card rounded-lg min-h-11 px-3 flex items-center gap-2 text-sm">
                  <span className="font-semibold">CoinCrew</span>
                  <span className="text-xs text-muted-foreground">· {t('androidSetup.testPictureHold')}</span>
                </div>
                <div className="min-h-11 rounded-lg px-3 flex items-center gap-2 text-sm bg-card border border-border">
                  <span className="min-w-0">Edit</span>
                </div>
                <div className="min-h-11 rounded-lg px-3 flex items-center gap-2 text-sm border-2 border-primary bg-secondary">
                  <Icon name="check" size={16} className="text-primary shrink-0" />
                  <span className="min-w-0">Test actions</span>
                </div>
              </div>
              <figcaption className="sr-only">{t('androidSetup.testPictureCaption')}</figcaption>
            </figure>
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
                <span className="text-sm text-foreground leading-relaxed text-pretty">{t('androidSetup.testOkNote', { names: savedNames.join(', ') })}</span>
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
              <div className="flex items-center gap-2">
                <Button
                  variant="ghost"
                  block
                  disabled
                  loading
                  aria-label={t('androidSetup.testWaiting')}
                  className="flex-1 disabled:opacity-100 justify-start px-0 text-foreground hover:bg-transparent"
                  data-testid="android-test-wait"
                >
                  {testStartedAt !== null && <ElapsedCounter startedAt={testStartedAt} />}
                </Button>
                <Button variant="ghost" data-testid="android-test-cancel" onClick={cancelTest}>
                  {t('androidSetup.testCancel')}
                </Button>
              </div>
            ) : testTimedOut ? (
              <div className="flex flex-col gap-2">
                <p data-testid="android-test-resend-hint" className="m-0 text-sm text-foreground text-pretty">
                  {t('androidSetup.testResendHint')}
                </p>
                <Button variant="primary" block data-testid="android-test-retry" onClick={() => startTest()}>
                  {t('androidSetup.testRetry')}
                </Button>
              </div>
            ) : (
              <>
                {!downloadDone && (
                  <p data-testid="android-test-needs-file" className="m-0 text-sm text-muted-foreground text-pretty">
                    {t('androidSetup.testNeedsFile')}
                  </p>
                )}
                {testDone ? (
                  <button
                    type="button"
                    data-testid="android-test-start"
                    className={linkClass}
                    onClick={() => startTest()}
                  >
                    <Icon name="rotateCcw" size={16} />
                    {t('androidSetup.testAgain')}
                  </button>
                ) : (
                  <Button
                    variant={downloadDone ? 'primary' : 'secondary'}
                    block
                    data-testid="android-test-start"
                    disabled={!downloadDone}
                    onClick={() => startTest()}
                  >
                    {t('androidSetup.testStart')}
                  </Button>
                )}
                {lastTestAt && testStartedAt === null && !allDone && (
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
                {testTimedOut ? (
                  <strong data-testid="android-test-not-received" className="text-sm font-semibold">
                    {t('androidSetup.testHelpTitleTimeout')}
                  </strong>
                ) : (
                  <strong className="text-sm font-semibold">{t('androidSetup.testHelpTitle')}</strong>
                )}
                <ul className="m-0 pl-5 flex flex-col gap-1 text-sm leading-relaxed list-disc">
                  <li className="text-pretty">
                    <button
                      type="button"
                      data-testid="android-test-help-macro"
                      className={helpLink}
                      onClick={() => jumpTo(4)}
                    >
                      {t('androidSetup.testHelpMacro')}
                    </button>
                  </li>
                  <li className="text-pretty">
                    <button
                      type="button"
                      data-testid="android-test-help-access"
                      className={helpLink}
                      onClick={() => jumpTo(5)}
                    >
                      {t('androidSetup.testHelpAccess')}
                    </button>
                  </li>
                  <li className="text-pretty">{t('androidSetup.testHelpNetwork')}</li>
                  <li className="text-pretty">
                    <button
                      type="button"
                      data-testid="android-test-help-battery"
                      className={helpLink}
                      onClick={() => jumpTo(5, true)}
                    >
                      {t('androidSetup.testHelpBattery')}
                    </button>
                  </li>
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
          <Link to="/inbox/import" data-testid="android-limits-import" className={linkClass}>
            <Icon name="file-spreadsheet" size={16} />
            {t('androidSetup.limitsImport')}
          </Link>
          <p className={body}>{t('androidSetup.limitsServer')}</p>
        </section>
      </div>

      <DataSharingSheet open={consentOpen} onClose={() => setConsentOpen(false)} />

      <Modal
        open={redownloadOpen}
        onClose={() => setRedownloadOpen(false)}
        title={t('androidSetup.redownloadTitle')}
        footer={
          <div className="grid grid-cols-2 gap-2">
            <Button
              variant="secondary"
              block
              data-testid="android-redownload-cancel"
              onClick={() => setRedownloadOpen(false)}
            >
              {t('androidSetup.revokeCancel')}
            </Button>
            <Button
              variant="primary"
              block
              data-testid="android-redownload-confirm"
              onClick={() => {
                setRedownloadOpen(false);
                void handleDownload();
              }}
            >
              {t('androidSetup.redownloadConfirm')}
            </Button>
          </div>
        }
      >
        <div data-testid="android-redownload-modal" className="flex flex-col gap-3">
          <p className={body}>{t('androidSetup.redownloadBody')}</p>
        </div>
      </Modal>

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
      {macroDroidSnack !== null && (
        <Snackbar
          message={macroDroidSnack}
          onDismiss={() => setMacroDroidSnack(null)}
        />
      )}
    </Screen>
  );
}
