import { useCallback, useEffect, useState, type JSX } from 'react';
import { useNavigate } from 'react-router';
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

export function ImportScreen(): JSX.Element {
  const t = useT();
  const navigate = useNavigate();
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
      setStep('check');
      importCheck.reset();
      importCheck.mutate({
        provider: nextProvider,
        headerFingerprint: nextFingerprint,
        rows,
      });
    },
    [importCheck],
  );

  const handleGridLoaded = useCallback(
    (nextGrid: SheetCell[][]) => {
      if (nextGrid.length === 0) {
        setReadError(t('import.error.empty'));
        return;
      }
      setReadError(null);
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
      setStep('mapping');
    },
    [runCheck, t],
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
    try {
      await navigator.clipboard?.writeText(GEMINI_INSTRUCTION);
      setToast(t('import.copiedInstruction'));
    } catch {
      // ignore clipboard denial
    }
  }, [t]);

  const handleCopyUnreadable = useCallback(
    async (text: string) => {
      try {
        await navigator.clipboard?.writeText(text);
        setToast(t('import.copyUnreadable'));
      } catch {
        // ignore clipboard denial
      }
    },
    [t],
  );

  const handleMappingContinue = useCallback(() => {
    if (!mapping) return;
    const { rows, unreadable } = readRows(grid, mapping, { headerRow: 0 });
    runCheck('sheet', fingerprint, rows, unreadable);
  }, [fingerprint, grid, mapping, runCheck]);

  const executeSend = useCallback(
    async (rowsToSend: ImportRow[], answers: ImportAnswers) => {
      setPendingSend({ rows: rowsToSend, answers });
      setSendError(null);
      setStep('sending');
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
    step === 'mapping'
      ? () => setStep('entry')
      : step === 'check'
        ? () => setStep(provider === 'sheet' ? 'mapping' : 'entry')
        : step === 'sending' && sendError !== null
          ? () => setStep('check')
          : undefined;

  return (
    <Screen
      title={title}
      back={step === 'entry' ? '/inbox' : undefined}
      onBack={handleBack}
      wide
    >
      <div
        className="fsl-import-screen w-full max-w-[560px] mx-auto flex flex-col gap-5"
        data-testid="import-screen"
      >
        {step === 'entry' && (
          <ImportEntry
            imports={importsQuery.data?.imports ?? []}
            readingFile={readingFile}
            readError={readError}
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
            onChange={(next) => {
              setMappingDirty(true);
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
            error={importCheck.error}
            wallets={walletsQuery.data?.wallets ?? []}
            categories={categoriesQuery.data?.categories ?? []}
            assets={assetsQuery.data?.assets ?? []}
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
            onBack={() => setStep('check')}
          />
        )}
      </div>

      {toast !== null && <Snackbar message={toast} />}
    </Screen>
  );
}
