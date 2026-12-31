import userEvent from '@testing-library/user-event';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { ImportCheckInput, ImportCheckResult } from '@cc/core-capture';
import { type CategoryView, type WalletDetailView } from '@cc/core';
import { setLang } from '@cc/web-i18n';
import { renderAt, mockApi } from '../../test/render';
import { App } from '../../App';
import { ImportScreen } from '@cc/web-capture/screens/ImportScreen';

const fixturesDir = join(
  import.meta.dirname,
  '../../../../../shared/capture/src/import/__fixtures__',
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
  it('links back to the import hub from the spreadsheet entry step', () => {
    mockApi(baseApiRoutes());
    renderImportVi();
    expect(screen.getByRole('link', { name: 'Quay lại' })).toHaveAttribute('href', '/import');
  });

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

  it('pasting messy.csv shows mapping screen with Ghi nợ/Ghi có pre-picked and preview rows', async () => {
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

    const outSelect = screen.getByTestId('import-map-field-out');
    const inSelect = screen.getByTestId('import-map-field-in');

    // In messy.csv: 0=Ngày giao dịch, 1=Nội dung, 2=Ghi nợ, 3=Ghi có, 4=Số tham chiếu
    expect(outSelect).toHaveTextContent('Ghi nợ');
    expect(inSelect).toHaveTextContent('Ghi có');

    // 3 readable rows + 3 unreadable rows in messy.csv
    const previewRows = screen.getAllByTestId('import-map-preview-row');
    expect(previewRows).toHaveLength(6);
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

  it.each([
    { status: 'new', shown: true },
    { status: 'seen', shown: false },
  ] as const)('says when Excel changed a reference, unless the row is already imported ($status)', async ({ status, shown }) => {
    const checkHandler = (init?: RequestInit): Response => {
      const body = JSON.parse(String(init?.body ?? '{}')) as ImportCheckInput;
      const result: ImportCheckResult = {
        rows: body.rows.map((r) => ({
          line: r.line,
          status: r.reference === '1.70762E+10' ? status : 'new',
          refKey: `sheet:ref:${r.line}`,
        })),
        unknown: { wallets: [], noWalletCount: 0, transferNoDestination: [], categories: [], assets: [] },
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

    fireEvent.change(await screen.findByTestId('import-paste'), { target: { value: messyFixtureCsv } });
    fireEvent.click(screen.getByTestId('import-read-paste'));
    fireEvent.click(await screen.findByTestId('import-map-continue'));

    await screen.findByTestId('import-count-new');
    const note = screen.queryByTestId('import-reference-changed');
    if (shown) {
      expect(note).toHaveTextContent('Mã tham chiếu bị Excel đổi · 1');
      expect(screen.getByTestId('import-send')).toBeEnabled();
    } else {
      expect(note).toBeNull();
    }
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

    const walletQuestion = await screen.findByTestId(
      'import-question-wallet-VCB 1111',
    );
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

  it('copies the exact Gmail preview with inclusive calendar dates after each change', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', {
      ...window.navigator,
      clipboard: { writeText },
    });

    mockApi(baseApiRoutes());
    renderImportVi();

    const copyBtn = await screen.findByTestId('import-copy-instruction');
    const start = screen.getByLabelText('Ngày bắt đầu');
    const end = screen.getByLabelText('Ngày kết thúc');
    const preview = screen.getByTestId('import-gemini-instruction');
    fireEvent.change(start, { target: { value: '2024-02-29' } });
    fireEvent.change(end, { target: { value: '2024-03-10' } });
    expect(preview).toHaveTextContent('between 2024-02-29 and 2024-03-10 (inclusive)');
    expect(preview).toHaveTextContent('CoinCrew import 2024-02-29 to 2024-03-10');
    expect(preview.textContent).not.toMatch(/\[(START|END) DATE\]/);
    fireEvent.click(copyBtn);
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(preview.textContent));

    fireEvent.change(start, { target: { value: '2024-03-10' } });
    expect(preview).toHaveTextContent('between 2024-03-10 and 2024-03-10 (inclusive)');
    fireEvent.click(copyBtn);
    await waitFor(() => expect(writeText).toHaveBeenLastCalledWith(preview.textContent));
  });

  it('withholds the prompt and prevents copying missing or reversed dates', async () => {
    const writeText = vi.fn();
    vi.stubGlobal('navigator', { ...window.navigator, clipboard: { writeText } });
    mockApi(baseApiRoutes());
    renderImportVi();
    const copyBtn = await screen.findByTestId('import-copy-instruction');
    const start = screen.getByLabelText('Ngày bắt đầu');
    const end = screen.getByLabelText('Ngày kết thúc');
    for (const [field, value] of [[start, ''], [end, ''], [start, '2025-01-01'], [end, '2024-12-31']] as const) {
      fireEvent.change(field, { target: { value } });
      expect(copyBtn).toBeDisabled();
      expect(screen.queryByTestId('import-gemini-instruction')).toBeNull();
      fireEvent.click(copyBtn);
    }
    expect(screen.getByRole('alert')).toHaveTextContent('Ngày kết thúc');
    expect(writeText).not.toHaveBeenCalled();
    fireEvent.change(end, { target: { value: '2025-01-02' } });
    expect(copyBtn).toBeEnabled();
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

  it('groups check questions with counts, folds over 4, and sends { create } when create option is chosen', async () => {
    const checkHandler = (init?: RequestInit): Response => {
      const body = JSON.parse(String(init?.body ?? '{}')) as ImportCheckInput;
      const result: ImportCheckResult = {
        rows: body.rows.slice(0, 2).map((r) => ({
          line: r.line,
          status: 'new',
          refKey: `sheet:ref:${r.line}`,
        })),
        unknown: {
          wallets: [
            { name: 'VCB 1111', nameKey: 'VCB 1111', count: 20, suggestedWalletId: null },
            { name: 'ACB 2222', nameKey: 'ACB 2222', count: 15, suggestedWalletId: null },
            { name: 'MoMo', nameKey: 'MOMO', count: 10, suggestedWalletId: null },
            { name: 'Infina', nameKey: 'INFINA', count: 6, suggestedWalletId: null },
            { name: 'Tikop', nameKey: 'TIKOP', count: 2, suggestedWalletId: null },
          ],
          noWalletCount: 0,
          transferNoDestination: [
            { fromNameKey: 'INFINA', count: 6, suggestedWalletId: null },
          ],
          categories: [
            { name: 'Other', nameKey: 'OTHER', type: 'expense', count: 5, suggestedCategoryId: null },
            { name: 'Other', nameKey: 'OTHER', type: 'income', count: 2, suggestedCategoryId: null },
          ],
          assets: [],
        },
        allowance: { userLeft: 2500, appLeft: 6000 },
      };
      return Response.json(result);
    };

    const api = mockApi(
      baseApiRoutes({
        'POST /api/me/personal/imports/check': checkHandler,
        'POST /api/me/personal/imports': {
          id: 'imp-created',
          provider: 'gemini',
          firstDate: '2026-11-16',
          lastDate: '2026-11-29',
          rowCount: 68,
          sentCount: 0,
          unreadableCount: 0,
          status: 'sending',
          createdAt: '2026-11-29T00:00:00.000Z',
          waiting: 0,
          confirmed: 0,
        },
        'POST /api/me/personal/imports/imp-created/rows': {
          sent: 50,
          skippedSeen: 0,
          import: {
            id: 'imp-created',
            provider: 'gemini',
            firstDate: '2026-11-16',
            lastDate: '2026-11-29',
            rowCount: 68,
            sentCount: 68,
            unreadableCount: 0,
            status: 'done',
            createdAt: '2026-11-29T00:00:00.000Z',
            waiting: 68,
            confirmed: 0,
          },
        },
      }),
    );

    renderImportVi();

    fireEvent.change(await screen.findByTestId('import-paste'), {
      target: { value: geminiFixtureCsv },
    });
    fireEvent.click(screen.getByTestId('import-read-paste'));

    const walletGroup = await screen.findByTestId('import-group-wallets');
    expect(walletGroup).toHaveTextContent('Ví · 5');
    // Folded after first 4 -> Tikop hidden until "Xem thêm 1" clicked
    expect(screen.queryByTestId('import-question-wallet-TIKOP')).toBeNull();
    fireEvent.click(screen.getByTestId('import-show-more-wallets'));
    expect(screen.getByTestId('import-question-wallet-TIKOP')).toBeInTheDocument();

    // Transfer destination uses display name "Infina", not "INFINA"
    const transferGroup = screen.getByTestId('import-group-transfers');
    expect(transferGroup).toHaveTextContent('Infina');

    // Category labels include Chi / Thu
    const categoryGroup = screen.getByTestId('import-group-categories');
    expect(categoryGroup).toHaveTextContent('Danh mục · 2');
    expect(categoryGroup).toHaveTextContent('Chi · “Other”');
    expect(categoryGroup).toHaveTextContent('Thu · “Other”');

    // Choose create option for wallet and expense category (via category sheet)
    await userEvent.click(screen.getByTestId('import-question-wallet-VCB 1111'));
    await userEvent.click(screen.getByRole('option', { name: 'Tạo ví “VCB 1111”' }));
    fireEvent.click(screen.getByTestId('import-question-category-expense-OTHER'));
    const catSheet = await screen.findByTestId('import-category-sheet');
    fireEvent.click(within(catSheet).getByTestId('import-category-create'));

    fireEvent.click(screen.getByTestId('import-send'));

    await waitFor(() => {
      const rowsCalls = api.calls.filter(
        (c) => c.method === 'POST' && c.path === '/api/me/personal/imports/imp-created/rows',
      );
      expect(rowsCalls.length).toBeGreaterThan(0);
      const firstBody = rowsCalls[0]!.body as {
        answers?: {
          wallets?: Record<string, unknown>;
          categories?: Record<string, unknown>;
        };
      };
      expect(firstBody.answers?.wallets?.['VCB 1111']).toEqual({
        create: { name: 'VCB 1111' },
      });
      expect(firstBody.answers?.categories?.['expense:OTHER']).toEqual({
        create: { name: 'Other', type: 'expense' },
      });
    });
  });

  it('disables Continue on mapping screen until date and amount are chosen', async () => {
    mockApi(
      baseApiRoutes({
        'GET /api/me/personal/imports/mapping/col%20a%7Ccol%20b': { mapping: null },
      }),
    );

    renderImportVi();

    fireEvent.change(await screen.findByTestId('import-paste'), {
      target: { value: 'Col A\tCol B\nfoo\tbar' },
    });
    fireEvent.click(screen.getByTestId('import-read-paste'));

    const continueBtn = (await screen.findByTestId('import-map-continue')) as HTMLButtonElement;
    expect(continueBtn.disabled).toBe(true);
    expect(screen.getByTestId('import-map-hint')).toHaveTextContent('Chọn cột Ngày và Số tiền');

    // Picking only date still keeps Continue disabled
    await userEvent.click(screen.getByTestId('import-map-field-date'));
    await userEvent.click(screen.getByRole('option', { name: 'Col A' }));
    expect(continueBtn.disabled).toBe(true);

    // Picking amount enables Continue
    await userEvent.click(screen.getByTestId('import-map-field-amount'));
    await userEvent.click(screen.getByRole('option', { name: 'Col B' }));
    expect(continueBtn.disabled).toBe(false);
    expect(screen.queryByTestId('import-map-hint')).toBeNull();
  });

  it('shows error toast when clipboard and execCommand fallback both fail', async () => {
    vi.stubGlobal('navigator', {
      ...window.navigator,
      clipboard: {
        writeText: vi.fn().mockRejectedValue(new Error('denied')),
      },
    });
    const origExecCommand = document.execCommand;
    document.execCommand = vi.fn().mockReturnValue(false);

    try {
      mockApi(baseApiRoutes());
      renderImportVi();

      const copyBtn = await screen.findByTestId('import-copy-instruction');
      fireEvent.click(copyBtn);

      await waitFor(() => {
        expect(screen.getByRole('status')).toHaveTextContent('Không sao chép được');
      });
    } finally {
      document.execCommand = origExecCommand;
    }
  });

  it('mapping preview renders TransactionRow-style rows and tapping one opens import-preview-sheet', async () => {
    mockApi(
      baseApiRoutes({
        'GET /api/me/personal/imports/mapping/ngay%20giao%20dich%7Cnoi%20dung%7Cghi%20no%7Cghi%20co%7Cso%20tham%20chieu':
          { mapping: null },
      }),
    );

    renderImportVi();

    fireEvent.change(await screen.findByTestId('import-paste'), {
      target: { value: messyFixtureCsv },
    });
    fireEvent.click(screen.getByTestId('import-read-paste'));

    await screen.findByTestId('import-map-continue');

    const previewRows = screen.getAllByTestId('import-map-preview-row');
    const txButtons = previewRows.filter((el) => el.classList.contains('fsl-tx-row'));
    expect(txButtons).toHaveLength(3);

    fireEvent.click(txButtons[0]!);

    const sheet = await screen.findByTestId('import-preview-sheet');
    expect(sheet).toHaveTextContent('Chưa lưu — sẽ vào hộp chờ khi gửi');
    expect(sheet).toHaveTextContent(/Dòng \d+ trong bảng tính/);
    expect(within(sheet).queryByTestId('tx-detail-edit')).toBeNull();
    expect(within(sheet).queryByTestId('tx-detail-delete')).toBeNull();
  });

  it('check preview updates live after choosing a wallet', async () => {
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
            { name: 'VCB 1111', nameKey: 'VCB 1111', count: 2, suggestedWalletId: null },
          ],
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
        'POST /api/me/personal/imports/check': checkHandler,
      }),
    );

    renderImportVi();

    const csv = [
      'date,time,type,amount,currency,wallet,to_wallet,category,description,asset,quantity,reference',
      '2026-11-18,09:00,expense,50000,VND,VCB 1111,,Food,Pho bo,,,REF1',
    ].join('\n');

    fireEvent.change(await screen.findByTestId('import-paste'), {
      target: { value: csv },
    });
    fireEvent.click(screen.getByTestId('import-read-paste'));

    const previewRow = await screen.findByTestId('import-check-preview-row');
    expect(previewRow).toHaveTextContent('VCB 1111');
    expect(previewRow).not.toHaveTextContent('Thẻ VCB');

    await userEvent.click(screen.getByTestId('import-question-wallet-VCB 1111'));
    await userEvent.click(screen.getByRole('option', { name: 'Thẻ VCB' }));

    await waitFor(() => {
      expect(screen.getByTestId('import-check-preview-row')).toHaveTextContent('Thẻ VCB');
    });
  });

  it('category sheet sends both { create } and a picked category id', async () => {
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
          categories: [
            { name: 'Food', nameKey: 'FOOD', type: 'expense', count: 1, suggestedCategoryId: null },
            { name: 'Coffee', nameKey: 'COFFEE', type: 'expense', count: 1, suggestedCategoryId: null },
          ],
          assets: [],
        },
        allowance: { userLeft: 2500, appLeft: 6000 },
      };
      return Response.json(result);
    };

    const api = mockApi(
      baseApiRoutes({
        'POST /api/me/personal/imports/check': checkHandler,
        'POST /api/me/personal/imports': {
          id: 'imp-cat-test',
          provider: 'gemini',
          firstDate: '2026-11-18',
          lastDate: '2026-11-18',
          rowCount: 2,
          sentCount: 0,
          unreadableCount: 0,
          status: 'sending',
          createdAt: '2026-11-18T00:00:00.000Z',
          waiting: 0,
          confirmed: 0,
        },
        'POST /api/me/personal/imports/imp-cat-test/rows': {
          sent: 2,
          skippedSeen: 0,
          import: {
            id: 'imp-cat-test',
            provider: 'gemini',
            firstDate: '2026-11-18',
            lastDate: '2026-11-18',
            rowCount: 2,
            sentCount: 2,
            unreadableCount: 0,
            status: 'done',
            createdAt: '2026-11-18T00:00:00.000Z',
            waiting: 2,
            confirmed: 0,
          },
        },
      }),
    );

    renderImportVi();

    const csv = [
      'date,time,type,amount,currency,wallet,to_wallet,category,description,asset,quantity,reference',
      '2026-11-18,09:00,expense,50000,VND,Thẻ VCB,,Food,Pho bo,,,REF1',
      '2026-11-18,10:00,expense,35000,VND,Thẻ VCB,,Coffee,Ca phe,,,REF2',
    ].join('\n');

    fireEvent.change(await screen.findByTestId('import-paste'), {
      target: { value: csv },
    });
    fireEvent.click(screen.getByTestId('import-read-paste'));

    // Pick existing category "Ăn uống" for Food
    fireEvent.click(await screen.findByTestId('import-question-category-expense-FOOD'));
    const foodSheet = await screen.findByTestId('import-category-sheet');
    fireEvent.click(within(foodSheet).getByTestId('category-tile-cat-food'));
    expect(screen.getByTestId('import-question-category-expense-FOOD')).toHaveTextContent('Ăn uống');

    // Create new category for Coffee
    fireEvent.click(screen.getByTestId('import-question-category-expense-COFFEE'));
    const coffeeSheet = await screen.findByTestId('import-category-sheet');
    fireEvent.click(within(coffeeSheet).getByTestId('import-category-create'));
    expect(screen.getByTestId('import-question-category-expense-COFFEE')).toHaveTextContent(
      'Tạo danh mục “Coffee”',
    );

    fireEvent.click(screen.getByTestId('import-send'));

    await waitFor(() => {
      const rowsCalls = api.calls.filter(
        (c) => c.method === 'POST' && c.path === '/api/me/personal/imports/imp-cat-test/rows',
      );
      expect(rowsCalls.length).toBeGreaterThan(0);
      const firstBody = rowsCalls[0]!.body as {
        answers?: { categories?: Record<string, unknown> };
      };
      expect(firstBody.answers?.categories?.['expense:FOOD']).toBe('cat-food');
      expect(firstBody.answers?.categories?.['expense:COFFEE']).toEqual({
        create: { name: 'Coffee', type: 'expense' },
      });
    });
  });
});
