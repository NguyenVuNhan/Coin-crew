import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import {
  bankRequest,
  correctAmount,
  joinPictures,
  linesForServer,
  parseVcbList,
  ReaderError,
  unreadInPictures,
  type BankCheckView,
  type BankDecision,
  type BankLine,
  type BankLinesInput,
  type JoinedLines,
  type PictureLines,
  type UnreadEntry,
  type PictureReader,
  type ReaderErrorReason,
  type ReaderSupport,
} from '@cc/core-capture';
import { ApiClientError } from '@cc/web-data-access/client';
import { useMe } from '@cc/web-data-access/hooks';
import { usePlatform } from '@cc/web-platform';
import { CHECK_KEY, clearPictureCaches, useBankCheck, useCreateBankImport, useDecide, useSendBankLines } from '../data/bankImports';
import { expireCheckView, isDeadlinePassed, useDeadlineNow } from './bankDeadline';

export { lineForServer } from '@cc/core-capture';

export type PictureStep = 'choose' | 'reading' | 'result' | 'audit';

export interface PictureImport {
  step: PictureStep;
  support: ReaderSupport | null;
  progress: { done: number; total: number; found: number };
  view: BankCheckView | null;
  joined: JoinedLines | null; // only while this device holds the pictures
  error: ReaderErrorReason | 'server' | null;
  choose(): Promise<void>;
  addPictures(): Promise<void>;
  cancel(): void;
  retrySend(): void;
  setAmount(lineId: string, amount: number): Promise<void>;
  decide(decision: BankDecision): Promise<void>;
  /** Object URL of the amount, revoked on close; null elsewhere. */
  crop(refKey: string): Promise<string | null>;
  /** This device has the picture the line was read from. */
  hasCrop(refKey: string): boolean;

  /** Reads the same pictures again, after the reader could not be downloaded. */
  retryRead(): void;
  /** The reader's download, in bytes, while it runs. */
  download: { loaded: number; total: number } | null;
  /** Numbers (from 1) of the chosen pictures that gave no line. */
  unknown: number[];
  /** Cards that were seen but not read, when no chosen picture gave a line. */
  unread: number;
  unreadDetails?: UnreadMessage[];
  skippedDetails?: UnreadMessage[];
  /** How many pictures are read, when more were chosen. */
  tooMany: number | null;
  /** The page closed while reading last time. */
  crashed: boolean;
  /** Sending to the server: too late to stop. */
  sending: boolean;
  loadError: unknown;
  reload(): void;
}

/** Set while pictures are being read: if it is still there on opening, the phone closed the page. */
const MARKER = 'cc.reading';
const PART = 200;

const marker = {
  isSet(): boolean {
    try {
      return sessionStorage.getItem(MARKER) !== null;
    } catch {
      return false;
    }
  },
  set(on: boolean): void {
    try {
      if (on) sessionStorage.setItem(MARKER, '1');
      else sessionStorage.removeItem(MARKER);
    } catch {
      // Without storage there is only no crash notice.
    }
  },
};

export type UnreadMessage = UnreadEntry;

interface Batch {
  pictures: PictureLines[];
  blobs: Map<number, Blob>;
  unknown: number;
}

const emptyBatch = (): Batch => ({ pictures: [], blobs: new Map(), unknown: 0 });

const together = (a: Batch, b: Batch): Batch => ({
  pictures: [...a.pictures, ...b.pictures],
  blobs: new Map([...a.blobs, ...b.blobs]),
  unknown: a.unknown + b.unknown,
});

interface Pending {
  requestId: string;
  importId: string | null;
  input: BankLinesInput;
  batch: Batch;
  joined: JoinedLines;
  lines: Map<string, BankLine>;
  /** This device read every picture of the check. */
  whole: boolean;
}

async function identityOf(picture: Blob): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await picture.arrayBuffer());
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function cutOut(picture: Blob, rect: { x: number; y: number; w: number; h: number }): Promise<Blob | null> {
  const pad = 6;
  const bitmap = await createImageBitmap(
    picture,
    Math.max(0, Math.floor(rect.x - pad)),
    Math.max(0, Math.floor(rect.y - pad)),
    Math.ceil(rect.w + pad * 2),
    Math.ceil(rect.h + pad * 2),
  );
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0);
  bitmap.close();
  return new Promise((resolve) => canvas.toBlob(resolve));
}

export function usePictureImport(kind: 'pictures' | 'video', importId?: string): PictureImport {
  const platform = usePlatform();
  const navigate = useNavigate();
  const reading = platform.pictureReading;
  const [params] = useSearchParams();

  const [support, setSupport] = useState<ReaderSupport | null>(null);
  const [busy, setBusy] = useState<'reading' | 'sending' | null>(null);
  const [progress, setProgress] = useState({ done: 0, total: 0, found: 0 });
  const [download, setDownload] = useState<{ loaded: number; total: number } | null>(null);
  const [error, setError] = useState<ReaderErrorReason | 'server' | null>(null);
  const [unknown, setUnknown] = useState<number[]>([]);
  const [skippedDetails, setSkippedDetails] = useState<UnreadMessage[]>([]);
  const [tooMany, setTooMany] = useState<number | null>(null);
  const [crashed, setCrashed] = useState(marker.isSet);
  const [joined, setJoined] = useState<JoinedLines | null>(null);

  const client = useQueryClient();
  const me = useMe({ enabled: false });
  const accessOff = Boolean(me.data?.user && !me.data.pictureImport);
  const query = useBankCheck(importId, !accessOff);
  const create = useCreateBankImport();
  const send = useSendBankLines();
  const decideCheck = useDecide(importId ?? '');

  const mounted = useRef(true);
  const running = useRef<AbortController | null>(null);
  const reader = useRef<PictureReader | null>(null);
  const files = useRef<File[]>([]);
  const held = useRef<
    Batch & { importId: string | null; whole: boolean; revision: string | null; lines: Map<string, BankLine> }
  >({ ...emptyBatch(), importId: null, whole: false, revision: null, lines: new Map() });
  const pending = useRef<Pending | null>(null);
  const crops = useRef(new Map<string, Promise<string | null>>());

  useEffect(() => {
    let current = true;
    if (platform.kind === 'zmp') return;
    if (!reading) {
      setSupport({ ok: false, reason: 'browser' });
      return;
    }
    reading.support().then(
      (next) => current && setSupport(next),
      () => current && setSupport({ ok: false, reason: 'browser' }),
    );
    return () => {
      current = false;
    };
  }, [platform.kind, reading]);

  useEffect(() => {
    mounted.current = true;
    // Said once: the notice stays on this page, but not for the next visit.
    if (!running.current) marker.set(false);
    const made = crops.current;
    return () => {
      mounted.current = false;
      if (running.current) {
        running.current.abort();
        running.current = null;
        marker.set(false);
      }
      reader.current?.close();
      reader.current = null;
      for (const url of made.values()) void url.then((u) => u && URL.revokeObjectURL(u));
      made.clear();
    };
  }, []);

  const upload = useCallback(async () => {
    const batch = pending.current;
    if (!batch) return;
    setBusy('sending');
    setError(null);
    try {
      batch.importId ??= (await create.mutateAsync({ kind, requestId: batch.requestId })).id;
      const parts: BankLinesInput[] = [];
      for (let from = 0; from < batch.input.lines.length; from += PART) {
        const lines = batch.input.lines.slice(from, from + PART);
        const last = from + PART >= batch.input.lines.length;
        // Only the last part can replace the gaps: before it the server lacks the lines that fill them.
        parts.push(bankRequest({ ...batch.input, lines, last, complete: batch.input.complete && last }));
      }
      const view = await send.mutateAsync({ importId: batch.importId, parts });
      if (!mounted.current || pending.current !== batch) return;
      const before = held.current.importId === batch.importId ? held.current : null;
      const nextLines = new Map([...(before?.lines ?? []), ...batch.lines]);
      const stillWhole =
        batch.whole &&
        (!view?.lines || view.lines.every((l) => nextLines.has(l.refKey))) &&
        view?.unreadCards === batch.input.unreadCards &&
        view.unknownPictures === batch.input.unknownPictures &&
        view.gaps.length === batch.input.gaps.length &&
        view.gaps.every((g) => batch.input.gaps.some((local) => local.id === g.id && local.amount === g.amount));
      held.current = {
        ...(before ? together(before, batch.batch) : batch.batch),
        lines: nextLines,
        importId: batch.importId,
        whole: stillWhole,
        revision: view?.revision ?? null,
      };
      pending.current = null;
      setJoined(batch.joined);
      setBusy(null);
      if (batch.importId !== importId) navigate(`/import/pictures/${batch.importId}`, { replace: true });
    } catch {
      if (!mounted.current || pending.current !== batch) return;
      setBusy(null);
      setError('server');
    }
  }, [create, importId, kind, navigate, send]);

  /** Reads `chosen`, then sends: nothing leaves the device before the last picture is read. */
  const read = useCallback(
    async (chosen: File[]) => {
      if (!reading) return;
      const controller = new AbortController();
      const { signal } = controller;
      running.current = controller;
      marker.set(true);
      setCrashed(false);
      setBusy('reading');
      setError(null);
      setUnknown([]);
      setSkippedDetails([]);
      setDownload(null);
      setProgress({ done: 0, total: chosen.length, found: 0 });

      // Pictures of another check are not added to this one.
      const before = importId && held.current.importId === importId ? held.current : null;
      const serverChanged = Boolean(
        before?.revision && query.data?.revision && query.data.revision !== before.revision,
      );
      const whole = !importId || (Boolean(before?.whole) && !serverChanged);
      const startPicture = before ? Math.max(-1, ...before.pictures.map((p) => p.picture)) + 1 : 0;
      const batch = emptyBatch();
      const skipped: number[] = [];
      try {
        const open = await reading.open((loaded, total) => {
          if (!signal.aborted) setDownload({ loaded, total });
        }, signal);
        if (signal.aborted) return open.close();
        reader.current = open;
        setSupport((s) => (s?.ok ? { ...s, downloaded: true } : s));
        setDownload(null);
        for (const [i, file] of chosen.entries()) {
          const picture = startPicture + i;
          try {
            const text = await open.read(file, signal);
            const parsed = parseVcbList(text, picture, await identityOf(file));
            batch.pictures.push(parsed);
            batch.blobs.set(picture, file);
            if (!parsed.lines.length) skipped.push(i + 1);
          } catch (e) {
            if (!(e instanceof ReaderError && e.reason === 'picture')) throw e;
            skipped.push(i + 1);
          }
          if (signal.aborted) return;
          setProgress({ done: i + 1, total: chosen.length, found: joinPictures(batch.pictures).lines.length });
        }
        batch.unknown = skipped.length;
        setUnknown(skipped);

        if (!batch.pictures.some((p) => p.lines.length)) {
          const existingLines = before ? [...before.lines.values()] : [];
          const priorUnread = before ? unreadInPictures(before.pictures, existingLines) : [];
          const combined = before
            ? unreadInPictures(together(before, batch).pictures, existingLines)
            : unreadInPictures(batch.pictures, []);
          const priorKeys = new Set(priorUnread.map((u) => `${u.picture}:${u.position}`));
          setSkippedDetails(before ? combined.filter((u) => !priorKeys.has(`${u.picture}:${u.position}`)) : combined);
          setBusy(null);
          return;
        }
        const all = whole && before ? together(before, batch) : batch;
        const result = joinPictures(all.pictures);
        const lines = await linesForServer(result.lines);
        if (signal.aborted) return;
        const earlier = whole ? null : query.data;
        const baseRevision = whole && before?.revision ? before.revision : undefined;
        pending.current = {
          requestId: crypto.randomUUID(),
          importId: importId ?? null,
          input: {
            lines,
            gaps: result.gaps,
            // A partial reading can't show that an earlier unread card or picture is covered now.
            unreadCards: Math.max(earlier?.unreadCards ?? 0, result.unreadCards),
            unknownPictures: Math.max(earlier?.unknownPictures ?? 0, all.unknown),
            complete: whole,
            last: true,
            ...(baseRevision ? { baseRevision } : {}),
          },
          batch,
          joined: result,
          lines: new Map(lines.map((line, i) => [line.refKey, result.lines[i]!])),
          whole,
        };
        // The reading is over: closing the page from here on is not a crash while reading.
        marker.set(false);
        open.close();
        await upload();
      } catch (e) {
        if (signal.aborted) return;
        const reason = e instanceof ReaderError ? e.reason : 'start';
        setError(reason === 'memory' && chosen.length === 1 ? 'start' : reason);
        setBusy(null);
      } finally {
        if (running.current === controller) {
          running.current = null;
          reader.current?.close();
          reader.current = null;
          marker.set(false);
        }
      }
    },
    [importId, query.data, reading, upload],
  );

  const choose = useCallback(async () => {
    if (running.current || !support?.ok) return;
    const picked = (await platform.pickFiles?.('image/*')) ?? [];
    if (!picked.length || !mounted.current || running.current) return;
    setTooMany(picked.length > support.maxPictures ? support.maxPictures : null);
    files.current = picked.slice(0, support.maxPictures);
    await read(files.current);
  }, [platform, read, support]);

  const cancel = useCallback(() => {
    // A failed upload may already have saved some parts without changing the picture revision.
    if (pending.current?.importId === held.current.importId) held.current.whole = false;
    running.current?.abort();
    running.current = null;
    reader.current?.close();
    reader.current = null;
    pending.current = null;
    marker.set(false);
    setBusy(null);
    setError(null);
    setDownload(null);
    setTooMany(null);
  }, []);

  const decide = useCallback(
    async (decision: BankDecision) => {
      await decideCheck.mutateAsync(decision);
    },
    [decideCheck],
  );

  const setAmount = useCallback(
    async (lineId: string, amount: number) => {
      await decide({ action: 'amount', lineId, amount });
      const refKey = query.data?.lines.find((line) => line.id === lineId)?.refKey;
      const local = refKey ? held.current.lines.get(refKey) : undefined;
      if (local) setJoined((j) => j && correctAmount(j, held.current.pictures, local.id, amount));
    },
    [decide, query.data],
  );

  const crop = useCallback((refKey: string) => {
    const sighting = held.current.lines.get(refKey)?.seen[0];
    const picture = sighting && held.current.blobs.get(sighting.picture);
    if (!sighting || !picture) return Promise.resolve(null);
    let url = crops.current.get(refKey);
    if (!url) {
      url = cutOut(picture, sighting.amount).then(
        (cut) => (cut ? URL.createObjectURL(cut) : null),
        () => null,
      );
      crops.current.set(refKey, url);
    }
    return url;
  }, []);

  const now = useDeadlineNow([query.data?.keptUntil]);
  const errorStatus = query.error instanceof ApiClientError ? query.error.status : undefined;
  const accessLost = accessOff || errorStatus === 403 || errorStatus === 404;
  const expired = Boolean(query.data && !query.data.removed && isDeadlinePassed(query.data.keptUntil, now));

  const clearLocal = useCallback(() => {
    held.current = { ...emptyBatch(), importId: null, whole: false, revision: null, lines: new Map() };
    for (const url of crops.current.values()) void url.then((u) => u && URL.revokeObjectURL(u));
    crops.current.clear();
    setJoined(null);
    setSkippedDetails([]);
  }, []);

  useEffect(() => {
    if (!accessLost) return;
    clearLocal();
    clearPictureCaches(client);
  }, [accessLost, clearLocal, client]);

  useEffect(() => {
    if (!expired || !importId || !query.data) return;
    clearLocal();
    client.setQueryData(CHECK_KEY(importId), expireCheckView(query.data, now));
  }, [clearLocal, client, expired, importId, now, query.data]);

  const ours = Boolean(importId) && held.current.importId === importId;
  const view = accessLost
    ? null
    : query.data
      ? expired
        ? expireCheckView(query.data, now)
        : query.data
      : null;

  const hasCrop = useCallback((refKey: string) => {
    if (accessLost || expired) return false;
    const sighting = held.current.lines.get(refKey)?.seen[0];
    return held.current.importId === importId && Boolean(sighting && held.current.blobs.has(sighting.picture));
  }, [accessLost, expired, importId]);

  return {
    step: busy || error === 'server' ? 'reading' : !importId ? 'choose' : params.get('view') === 'audit' ? 'audit' : 'result',
    support,
    progress,
    view,
    joined: ours && !accessLost && !expired ? joined : null,
    error,
    choose,
    addPictures: choose,
    cancel,
    retrySend: () => void upload(),
    retryRead: () => void read(files.current),
    setAmount,
    decide,
    crop,
    hasCrop,
    download,
    unknown,
    unread: skippedDetails.length,
    skippedDetails,
    unreadDetails: ours && !accessLost && !expired ? unreadInPictures(held.current.pictures, joined?.lines ?? []) : [],
    tooMany,
    crashed,
    sending: busy === 'sending',
    loadError: view ? null : query.error,
    reload: () => void query.refetch(),
  };
}
