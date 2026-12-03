import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import {
  GEMINI_INSTRUCTION,
  type CategoryView,
  type ImportCheckInput,
  type ImportCheckResult,
  type WalletDetailView,
} from '@cc/core';
import { setLang } from '@cc/web-i18n';
import { renderAt, mockApi } from '../../test/render';
import { App } from '../../App';
import { ImportScreen } from '../ImportScreen';

const fixturesDir = join(
  import.meta.dirname,
  '../../../../../shared/core/src/import/__fixtures__',
);
const geminiFixtureCsv = readFileSync(join(fixturesDir, 'gemini-sheet.csv'), 'utf8');
const messyFixtureCsv = readFileSync(join(fixturesDir, 'messy.csv'), 'utf8');

const vcbWallet: WalletDetailView = {
  id: 'w-vcb',
  name: 'Thẻ VCB',
  currency: 'VND',
  balance: 10_000_000,
  isDefault: true,
  kind: 'everyday',
  startAmount: 10_000_000,
  startDate: '2026-01-01',
  startCostVnd: null,
  vndValue: 10_000_000,
  icon: 'bank',
  sortOrder: 0,
  archived: false,
  entryCount: 5,
  excludeFromReports: false,
};

const foodCategory: CategoryView = {
  id: 'cat-food',
  parentId: null,
  type: 'expense',
  name: 'Ăn uống',
  icon: 'utensils',
  hidden: false,
  sortOrder: 0,
};

function baseApiRoutes(extra: Record<string, unknown> = {}) {
  return {
    'GET /api/me/personal/imports': { imports: [] },
    'GET /api/me/personal/wallets': { wallets: [vcbWallet] },
    'GET /api/me/personal/categories': { categories: [foodCategory], recentIds: [] },
    'GET /api/me/personal/assets': { assets: [] },
    ...extra,
  };
}

function renderImportVi() {
  const utils = renderAt(<ImportScreen />, { route: '/inbox/import', path: '/inbox/import' });
  act(() => {
    setLang('vi', false);
  });
  return utils;
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
});

describe('ImportScreen', () => {
  it('pasting the fixture text skips mapping and shows counts 68/0/0 from check', async () => {
    const checkHandler = vi.fn((init?: RequestInit): Response => {
      const body = JSON.parse(String(init?.body ?? '{}')) as ImportCheckInput;
      const result: ImportCheckResult = {
        rows: body.rows.map((r) => ({
          line: r.line,
          status: 'new',
          refKey: `sheet:ref:${r.line}`,
        })),
        unknown: {
          wallets: [],
          noWalletCount: 0,
          transferNoDestination: [],
          categories: [],
          assets: [],
        },
        allowance: { userLeft: 2500, appLeft: 6000 },
      };
      return Response.json(result);
    });

    mockApi(
      baseApiRoutes({
        'POST /api/me/personal/imports/check': checkHandler,
      }),
    );

    renderImportVi();

    const paste = await screen.findByTestId('import-paste');
    fireEvent.change(paste, { target: { value: geminiFixtureCsv } });
    fireEvent.click(screen.getByTestId('import-read-paste'));

    // Should skip mapping screen and go straight to check screen
    expect(screen.queryByTestId('import-map-continue')).toBeNull();

    const newTile = await screen.findByTestId('import-count-new');
    const dupTile = screen.getByTestId('import-count-duplicate');
    const badTile = screen.getByTestId('import-count-unreadable');

    expect(newTile.textContent).toContain('68');
    expect(dupTile.textContent).toContain('0');
    expect(badTile.textContent).toContain('0');
    expect(checkHandler).toHaveBeenCalledTimes(1);
  });

  it('pasting messy.csv shows mapping screen with Ghi nợ/Ghi có pre-picked and a 5-row preview', async () => {
    mockApi(
      baseApiRoutes({
        'GET /api/me/personal/imports/mapping/ngay%20giao%20dich%7Cnoi%20dung%7Cghi%20no%7Cghi%20co%7Cso%20tham%20chieu':
          { mapping: null },
      }),
    );

    renderImportVi();

    const paste = await screen.findByTestId('import-paste');
    fireEvent.change(paste, { target: { value: messyFixtureCsv } });
    fireEvent.click(screen.getByTestId('import-read-paste'));

    await screen.findByTestId('import-map-continue');

    const outSelect = screen.getByTestId('import-map-field-out') as HTMLSelectElement;
    const inSelect = screen.getByTestId('import-map-field-in') as HTMLSelectElement;

    // In messy.csv: 0=Ngày giao dịch, 1=Nội dung, 2=Ghi nợ, 3=Ghi có, 4=Số tham chiếu
    expect(outSelect.value).toBe('2');
    expect(inSelect.value).toBe('3');
    expect(outSelect.selectedOptions[0]?.textContent).toBe('Ghi nợ');
    expect(inSelect.selectedOptions[0]?.textContent).toBe('Ghi có');

    const previewRows = screen.getAllByTestId('import-map-preview-row');
    expect(previewRows).toHaveLength(5);
  });

  it('lists each unreadable row on the check page with its reason text', async () => {
    const checkHandler = (init?: RequestInit): Response => {
      const body = JSON.parse(String(init?.body ?? '{}')) as ImportCheckInput;
      const result: ImportCheckResult = {
        rows: body.rows.map((r) => ({
          line: r.line,
          status: 'new',
          refKey: `sheet:ref:${r.line}`,
        })),
        unknown: {
          wallets: [],
          noWalletCount: 0,
          transferNoDestination: [],
          categories: [],
          assets: [],
        },
        allowance: { userLeft: 2500, appLeft: 6000 },
      };
      return Response.json(result);
    };

    mockApi(
      baseApiRoutes({
        'GET /api/me/personal/imports/mapping/ngay%20giao%20dich%7Cnoi%20dung%7Cghi%20no%7Cghi%20co%7Cso%20tham%20chieu':
          { mapping: null },
        'POST /api/me/personal/imports/check': checkHandler,
      }),
    );

    renderImportVi();

    fireEvent.change(await screen.findByTestId('import-paste'), {
      target: { value: messyFixtureCsv },
    });
    fireEvent.click(screen.getByTestId('import-read-paste'));
    fireEvent.click(await screen.findByTestId('import-map-continue'));

    const unreadableRows = await screen.findAllByTestId('import-unreadable-row');
    expect(unreadableRows).toHaveLength(3);

    const allText = unreadableRows.map((el) => el.textContent ?? '').join('\n');
    expect(allText).toContain('Ngày không đọc được: 31/11/2026');
    expect(allText).toContain('Thiếu số tiền');
    expect(allText).toContain('Số tiền không đọc được: abc');
  });

  it('keeps send button enabled while questions are left at Để sau', async () => {
    const checkHandler = (init?: RequestInit): Response => {
      const body = JSON.parse(String(init?.body ?? '{}')) as ImportCheckInput;
      const result: ImportCheckResult = {
        rows: body.rows.map((r) => ({
          line: r.line,
          status: 'new',
          refKey: `sheet:ref:${r.line}`,
        })),
        unknown: {
          wallets: [
            { name: 'VCB 1111', nameKey: 'VCB 1111', count: 44, suggestedWalletId: null },
          ],
          noWalletCount: 5,
          transferNoDestination: [
            { fromNameKey: 'INFINA', count: 6, suggestedWalletId: null },
          ],
          categories: [
            { name: 'Food', nameKey: 'FOOD', type: 'expense', count: 10, suggestedCategoryId: null },
          ],
          assets: [{ name: 'SSISCA', count: 1, suggestedAssetId: null }],
        },
        allowance: { userLeft: 2500, appLeft: 6000 },
      };
      return Response.json(result);
    };

    mockApi(
      baseApiRoutes({
        'POST /api/me/personal/imports/check': checkHandler,
      }),
    );

    renderImportVi();

    fireEvent.change(await screen.findByTestId('import-paste'), {
      target: { value: geminiFixtureCsv },
    });
    fireEvent.click(screen.getByTestId('import-read-paste'));

    const walletQuestion = (await screen.findByTestId(
      'import-question-wallet-VCB 1111',
    )) as HTMLSelectElement;
    expect(walletQuestion.value).toBe('');
    expect(within(walletQuestion).getByText('Để sau')).toBeTruthy();

    const sendBtn = screen.getByTestId('import-send') as HTMLButtonElement;
    expect(sendBtn.disabled).toBe(false);
  });

  it('shows limit message and Gửi 10 dòng đầu button when allowance.userLeft is 10 for 66 rows', async () => {
    const checkHandler = (init?: RequestInit): Response => {
      const body = JSON.parse(String(init?.body ?? '{}')) as ImportCheckInput;
      // Mark 2 rows as seen so 66 rows remain sendable
      const result: ImportCheckResult = {
        rows: body.rows.map((r, idx) => ({
          line: r.line,
          status: idx < 2 ? 'seen' : 'new',
          refKey: `sheet:ref:${r.line}`,
        })),
        unknown: {
          wallets: [],
          noWalletCount: 0,
          transferNoDestination: [],
          categories: [],
          assets: [],
        },
        allowance: { userLeft: 10, appLeft: 6000 },
      };
      return Response.json(result);
    };

    mockApi(
      baseApiRoutes({
        'POST /api/me/personal/imports/check': checkHandler,
      }),
    );

    renderImportVi();

    fireEvent.change(await screen.findByTestId('import-paste'), {
      target: { value: geminiFixtureCsv },
    });
    fireEvent.click(screen.getByTestId('import-read-paste'));

    const sendBtn = await screen.findByTestId('import-send');
    expect(sendBtn.textContent).toContain('Gửi 10 dòng đầu');
    expect(screen.getByText(/Vượt giới hạn hôm nay/i)).toBeTruthy();
  });

  it('copy button calls navigator.clipboard.writeText(GEMINI_INSTRUCTION)', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', {
      ...window.navigator,
      clipboard: { writeText },
    });

    mockApi(baseApiRoutes());
    renderImportVi();

    const copyBtn = await screen.findByTestId('import-copy-instruction');
    fireEvent.click(copyBtn);

    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith(GEMINI_INSTRUCTION);
    });
  });

  it('redirects away from /inbox/import when personal switch is off', async () => {
    mockApi({
      'GET /api/me': {
        user: {
          id: 'u1',
          name: 'Test User',
          personalArea: false,
        },
      },
      'GET /api/me/trips': { trips: [] },
    });

    renderAt(<App />, { route: '/inbox/import', path: '*' });

    await waitFor(() => {
      expect(screen.getByTestId('location').textContent).toBe('/trips');
    });
  });
});
