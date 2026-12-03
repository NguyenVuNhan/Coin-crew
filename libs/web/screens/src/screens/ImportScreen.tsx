import { useCallback, useEffect, useRef, useState, type JSX } from 'react';
import { useLocation, useNavigate } from 'react-router';
import {
  GEMINI_INSTRUCTION,
  guessMapping,
  headerFingerprint,
  isTemplateHeader,
  parseDelimited,
  readRows,
  templateMapping,
  vnDate,
  type ImportAnswers,
  type ImportMapping as ImportMappingType,
  type ImportRow,
  type ImportUnreadable,
} from '@cc/core';
import { useT } from '@cc/web-i18n';
import { usePlatform } from '@cc/web-platform';
import {
  readSheetFile,
  rowsHash,
  SheetReadError,
  type SheetCell,
} from '@cc/web-util/readSheetFile';
import {
  useCreateImport,
  useImportCheck,
  useImportMapping,
  useImports,
  useSendImportRows,
} from '@cc/web-data-access/imports';
import {
  useAssets,
  useCategories,
  useWalletDetails,
} from '@cc/web-data-access/personalMoney';
import { Snackbar } from '@cc/web-ui/components/Snackbar';
import { Screen } from '../components/Screen';
import { ImportEntry } from '../components/import/ImportEntry';
import { ImportMapping } from '../components/import/ImportMapping';
import { ImportCheck } from '../components/import/ImportCheck';
import { ImportSending } from '../components/import/ImportSending';

type Step = 'entry' | 'mapping' | 'check' | 'sending';

function parseStepParam(search: string): Step {
  const param = new URLSearchParams(search).get('step');
  if (param === 'mapping' || param === 'check' || param === 'sending') {
    return param;
  }
  return 'entry';
}

function cellToHeaderString(cell: SheetCell | undefined): string {
  if (cell === undefined || cell === null) return '';
  if (typeof cell === 'string') return cell.trim();
  if (typeof cell === 'number') return Number.isFinite(cell) ? String(cell) : '';
  if (cell instanceof Date) return Number.isNaN(cell.getTime()) ? '' : vnDate(cell);
  return '';
}

function dateBounds(rows: ImportRow[]): { firstDate: string | null; lastDate: string | null } {
  if (rows.length === 0) return { firstDate: null, lastDate: null };
  let first = rows[0]!.date;
  let last = rows[0]!.date;
  for (let i = 1; i < rows.length; i++) {
    const d = rows[i]!.date;
    if (d < first) first = d;
    if (d > last) last = d;
  }
  return { firstDate: first, lastDate: last };
}

async function copyTextWithFallback(text: string): Promise<boolean> {
  if (
    typeof navigator !== 'undefined' &&
    navigator.clipboard &&
    typeof navigator.clipboard.writeText === 'function'
  ) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to execCommand fallback
    }
  }

  if (typeof document === 'undefined' || !document.body) return false;
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  textarea.style.pointerEvents = 'none';
  document.body.appendChild(textarea);
  try {
    textarea.select();
    return typeof document.execCommand === 'function' && document.execCommand('copy');
  } catch {
    return false;
  } finally {
    document.body.removeChild(textarea);
  }
}

export function ImportScreen(): JSX.Element {
  const t = useT();
  const navigate = useNavigate();
  const location = useLocation();
  const platform = usePlatform();

  const importsQuery = useImports();
  const walletsQuery = useWalletDetails();
  const categoriesQuery = useCategories();
  const assetsQuery = useAssets();

  const importCheck = useImportCheck();
  const createImport = useCreateImport();
  const sendImportRows = useSendImportRows();

  const [step, setStep] = useState<Step>('entry');
  const [readingFile, setReadingFile] = useState(false);
  const [readError, setReadError] = useState<string | null>(null);
  const [mappingError, setMappingError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const [grid, setGrid] = useState<SheetCell[][]>([]);
  const [headers, setHeaders] = useState<string[]>([]);
  const [fingerprint, setFingerprint] = useState<string>('');
  const [provider, setProvider] = useState<'gemini' | 'sheet'>('sheet');
  const [mapping, setMapping] = useState<ImportMappingType | null>(null);
  const [mappingDirty, setMappingDirty] = useState(false);

  const [parsedRows, setParsedRows] = useState<ImportRow[]>([]);
  const [unreadableRows, setUnreadableRows] = useState<ImportUnreadable[]>([]);

  const [pendingSend, setPendingSend] = useState<{
    rows: ImportRow[];
    answers: ImportAnswers;
  } | null>(null);
  const [sendError, setSendError] = useState<unknown>(null);

  const stepHeadingRef = useRef<HTMLHeadingElement>(null);
  const prevStepRef = useRef<Step>('entry');
  const instructionRef = useRef<HTMLPreElement>(null);

  const goToStep = useCallback(
    (nextStep: Step) => {
      setStep(nextStep);
      const target =
        nextStep === 'entry'
          ? location.pathname
          : `${location.pathname}?step=${nextStep}`;
      navigate(target);
    },
    [location.pathname, navigate],
  );

  // Sync step with URL search param on browser/Android/Zalo Back navigation
  useEffect(() => {
    const urlStep = parseStepParam(location.search);
    if (urlStep === step) return;
    if (urlStep === 'entry') {
      setStep('entry');
      return;
    }
    if (urlStep === 'mapping' && grid.length > 0 && mapping !== null) {
      setStep('mapping');
      return;
    }
    if (urlStep === 'check' && (parsedRows.length > 0 || unreadableRows.length > 0)) {
      setStep('check');
      return;
    }
    if (urlStep === 'sending' && pendingSend !== null) {
      setStep('sending');
      return;
    }
    setStep('entry');
  }, [location.search, step, grid.length, mapping, parsedRows.length, unreadableRows.length, pendingSend]);

  // Move focus to the step heading whenever the active step changes
  useEffect(() => {
    if (prevStepRef.current !== step) {
      prevStepRef.current = step;
      stepHeadingRef.current?.focus();
    }
  }, [step]);

  const savedMappingQuery = useImportMapping(fingerprint, {
    enabled: step === 'mapping' && fingerprint.length > 0,
  });

  useEffect(() => {
    if (
      step === 'mapping' &&
      !mappingDirty &&
      savedMappingQuery.data?.mapping
    ) {
      setMapping(savedMappingQuery.data.mapping);
    }
  }, [step, mappingDirty, savedMappingQuery.data]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 3500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const runCheck = useCallback(
    (
      nextProvider: 'gemini' | 'sheet',
      nextFingerprint: string,
      rows: ImportRow[],
      unreadable: ImportUnreadable[],
    ) => {
      setParsedRows(rows);
      setUnreadableRows(unreadable);
      goToStep('check');
      importCheck.reset();
      importCheck.mutate({
        provider: nextProvider,
        headerFingerprint: nextFingerprint,
        rows,
      });
    },
    [goToStep, importCheck],
  );

  const handleGridLoaded = useCallback(
    (nextGrid: SheetCell[][]) => {
      if (nextGrid.length === 0) {
        setReadError(t('import.error.empty'));
        return;
      }
      setReadError(null);
      setMappingError(null);
      const headerRow = nextGrid[0]!.map(cellToHeaderString);
      const fp = headerFingerprint(headerRow);
      setGrid(nextGrid);
      setHeaders(headerRow);
      setFingerprint(fp);
      setMappingDirty(false);

      if (isTemplateHeader(headerRow)) {
        const tplMap = templateMapping();
        setProvider('gemini');
        setMapping(tplMap);
        const { rows, unreadable } = readRows(nextGrid, tplMap, { headerRow: 0 });
        runCheck('gemini', fp, rows, unreadable);
        return;
      }

      const sampleStrings = nextGrid
        .slice(1, 21)
        .map((row) => row.map(cellToHeaderString));
      const guessed = guessMapping(headerRow, sampleStrings);
      setProvider('sheet');
      setMapping(guessed);
      goToStep('mapping');
    },
    [goToStep, runCheck, t],
  );

  const handlePickFile = useCallback(async () => {
    setReadError(null);
    const file = await platform.pickFile('.csv,.tsv,.txt,.xlsx');
    if (!file) return;
    setReadingFile(true);
    try {
      const { grid: loaded } = await readSheetFile(file);
      handleGridLoaded(loaded);
    } catch (err) {
      if (err instanceof SheetReadError && err.reason === 'empty') {
        setReadError(t('import.error.empty'));
      } else if (err instanceof SheetReadError && err.reason === 'too_large') {
        setReadError(t('import.error.tooLarge'));
      } else {
        setReadError(t('import.error.unreadable'));
      }
    } finally {
      setReadingFile(false);
    }
  }, [handleGridLoaded, platform, t]);

  const handleReadPaste = useCallback(
    (text: string) => {
      setReadError(null);
      const parsed = parseDelimited(text);
      if (parsed.length === 0) {
        setReadError(t('import.error.empty'));
        return;
      }
      handleGridLoaded(parsed);
    },
    [handleGridLoaded, t],
  );

  const handleCopyInstruction = useCallback(async () => {
    const ok = await copyTextWithFallback(GEMINI_INSTRUCTION);
    if (ok) {
      setToast(t('import.copiedInstruction'));
      return;
    }
    setToast(t('import.copyFailed'));
    const el = instructionRef.current;
    if (el && typeof window !== 'undefined' && typeof window.getSelection === 'function') {
      try {
        const range = document.createRange();
        range.selectNodeContents(el);
        const sel = window.getSelection();
        sel?.removeAllRanges();
        sel?.addRange(range);
      } catch {
        // ignore selection errors
      }
    }
  }, [t]);

  const handleCopyUnreadable = useCallback(
    async (text: string) => {
      const ok = await copyTextWithFallback(text);
      setToast(ok ? t('import.copiedUnreadable') : t('import.copyFailed'));
    },
    [t],
  );

  const handleMappingContinue = useCallback(() => {
    if (!mapping) return;
    const { rows, unreadable } = readRows(grid, mapping, { headerRow: 0 });
    if (rows.length === 0 && unreadable.length === 0) {
      setMappingError(t('import.error.empty'));
      return;
    }
    setMappingError(null);
    runCheck('sheet', fingerprint, rows, unreadable);
  }, [fingerprint, grid, mapping, runCheck, t]);

  const executeSend = useCallback(
    async (rowsToSend: ImportRow[], answers: ImportAnswers) => {
      setPendingSend({ rows: rowsToSend, answers });
      setSendError(null);
      goToStep('sending');
      try {
        const hash = await rowsHash(rowsToSend);
        const { firstDate, lastDate } = dateBounds(rowsToSend);
        const created = await createImport.mutateAsync({
          provider,
          headerFingerprint: fingerprint,
          rowsHash: hash,
          rowCount: rowsToSend.length,
          unreadableCount: unreadableRows.length,
          firstDate,
          lastDate,
          mapping: provider === 'sheet' ? mapping : null,
        });
        await sendImportRows.mutateAsync({
          importId: created.id,
          rows: rowsToSend,
          answers,
        });
        navigate(`/inbox?import=${encodeURIComponent(created.id)}`, { replace: true });
      } catch (err) {
        setSendError(err);
      }
    },
    [
      createImport,
      fingerprint,
      goToStep,
      mapping,
      navigate,
      provider,
      sendImportRows,
      unreadableRows.length,
    ],
  );

  const title =
    step === 'mapping'
      ? t('import.mappingTitle')
      : step === 'check'
        ? t('import.checkTitle')
        : t('import.title');

  const handleBack =
    step === 'mapping' || step === 'check' || (step === 'sending' && sendError !== null)
      ? () => navigate(-1)
      : undefined;

  return (
    <Screen
      title={title}
      back={step === 'entry' ? '/inbox' : undefined}
      onBack={handleBack}
    >
      <div
        className="fsl-import-screen w-full max-w-[560px] mx-auto flex flex-col gap-5"
        data-testid="import-screen"
      >
        <h2
          ref={stepHeadingRef}
          tabIndex={-1}
          data-testid="import-step-heading"
          className="sr-only focus:outline-none"
        >
          {title}
        </h2>

        {step === 'entry' && (
          <ImportEntry
            imports={importsQuery.data?.imports ?? []}
            readingFile={readingFile}
            readError={readError}
            instructionRef={instructionRef}
            onPickFile={() => void handlePickFile()}
            onReadPaste={handleReadPaste}
            onCopyInstruction={() => void handleCopyInstruction()}
          />
        )}

        {step === 'mapping' && mapping !== null && (
          <ImportMapping
            grid={grid}
            headers={headers}
            mapping={mapping}
            wallets={walletsQuery.data?.wallets ?? []}
            categories={categoriesQuery.data?.categories ?? []}
            assets={assetsQuery.data?.assets ?? []}
            error={mappingError}
            onChange={(next) => {
              setMappingDirty(true);
              setMappingError(null);
              setMapping(next);
            }}
            onContinue={handleMappingContinue}
          />
        )}

        {step === 'check' && (
          <ImportCheck
            rows={parsedRows}
            unreadable={unreadableRows}
            checkResult={importCheck.data ?? null}
            loading={importCheck.isPending}
            checkProgress={importCheck.progress}
            error={importCheck.error}
            wallets={walletsQuery.data?.wallets ?? []}
            categories={categoriesQuery.data?.categories ?? []}
            assets={assetsQuery.data?.assets ?? []}
            provider={provider}
            onRetry={() => runCheck(provider, fingerprint, parsedRows, unreadableRows)}
            onCopyUnreadable={(text) => void handleCopyUnreadable(text)}
            onSend={(rowsToSend, answers) => void executeSend(rowsToSend, answers)}
          />
        )}

        {step === 'sending' && (
          <ImportSending
            sent={sendImportRows.progress.sent}
            total={sendImportRows.progress.total || pendingSend?.rows.length || 0}
            error={sendError}
            onRetry={() => {
              if (pendingSend) {
                void executeSend(pendingSend.rows, pendingSend.answers);
              }
            }}
            onBack={() => navigate(-1)}
          />
        )}
      </div>

      {toast !== null && <Snackbar message={toast} />}
    </Screen>
  );
}

export default ImportScreen;
