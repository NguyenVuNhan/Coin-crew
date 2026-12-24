import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import type { ImportDetailView, ImportUndoResult } from '@cc/core-capture';
import { mockApi, renderAt } from '@cc/web-shared/test/render';
import { UndoImportSheet } from '../UndoImportSheet';

afterEach(() => {
  vi.unstubAllGlobals();
});

function makeDetail(id: string, confirmed: number, waiting: number): ImportDetailView {
  return {
    id,
    provider: 'sheet',
    firstDate: '2026-11-01',
    lastDate: '2026-11-30',
    rowCount: confirmed + waiting,
    sentCount: confirmed + waiting,
    unreadableCount: 0,
    status: 'done',
    createdAt: '2026-11-30T00:00:00.000Z',
    waiting,
    confirmed,
    undoPreview: {
      confirmed,
      waiting,
      replaced: 0,
      oversellWarnings: [],
    },
  };
}

describe('UndoImportSheet', () => {
  it('keeps the sheet open with an error message and Continue undo button when undo returns done:false, then closes when resumed to done:true', async () => {
    const detail = makeDetail('imp-large', 1200, 10);
    let step = 0;

    mockApi({
      'GET /api/me/personal/imports/imp-large': detail,
      'POST /api/me/personal/imports/imp-large/undo': () => {
        step++;
        const done = step >= 201;
        const res: ImportUndoResult = {
          done,
          removed: done ? 210 : 5,
          import: {
            ...detail,
            status: done ? 'undone' : 'undoing',
          },
        };
        return Response.json(res);
      },
    });

    const onClose = vi.fn();
    const onUndone = vi.fn();

    renderAt(
      <UndoImportSheet importId="imp-large" onClose={onClose} onUndone={onUndone} />,
    );

    const confirmBtn = await screen.findByTestId('undo-import-confirm');
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(screen.getByTestId('undo-import-confirm')).toHaveTextContent('Continue undo');
    });

    expect(onClose).not.toHaveBeenCalled();
    expect(onUndone).not.toHaveBeenCalled();
    const status = screen.getByTestId('undo-import-stopped-early');
    expect(status).toHaveAttribute('role', 'status');
    expect(status).toHaveTextContent('Removed 1.000 items; some are left. Press Continue undo to finish.');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByTestId('undo-import-sheet')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('undo-import-confirm'));

    await waitFor(() => {
      expect(onUndone).toHaveBeenCalledWith(1210);
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  it('closes and reports removed count when undo returns done:true', async () => {
    const detail = makeDetail('imp-small', 5, 3);

    mockApi({
      'GET /api/me/personal/imports/imp-small': detail,
      'POST /api/me/personal/imports/imp-small/undo': (): Response =>
        Response.json({
          done: true,
          removed: 8,
          import: {
            ...detail,
            status: 'undone',
          },
        } satisfies ImportUndoResult),
    });

    const onClose = vi.fn();
    const onUndone = vi.fn();

    renderAt(
      <UndoImportSheet importId="imp-small" onClose={onClose} onUndone={onUndone} />,
    );

    const confirmBtn = await screen.findByTestId('undo-import-confirm');
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(onUndone).toHaveBeenCalledWith(8);
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  it('preserves partial removed count and switches to Continue undo when a later batch throws', async () => {
    const detail = makeDetail('imp-partial', 20, 0);
    let step = 0;

    mockApi({
      'GET /api/me/personal/imports/imp-partial': detail,
      'POST /api/me/personal/imports/imp-partial/undo': (): Response => {
        step++;
        if (step === 1) {
          return Response.json({
            done: false,
            removed: 7,
            import: { ...detail, status: 'undoing' },
          } satisfies ImportUndoResult);
        }
        if (step === 2) {
          return Response.json(
            { error: { code: 'INTERNAL', message: 'Temporary failure' } },
            { status: 500 },
          );
        }
        return Response.json({
          done: true,
          removed: 13,
          import: { ...detail, status: 'undone' },
        } satisfies ImportUndoResult);
      },
    });

    const onClose = vi.fn();
    const onUndone = vi.fn();

    renderAt(
      <UndoImportSheet importId="imp-partial" onClose={onClose} onUndone={onUndone} />,
    );

    const confirmBtn = await screen.findByTestId('undo-import-confirm');
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument();
      expect(screen.getByTestId('undo-import-confirm')).toHaveTextContent('Continue undo');
    });

    expect(screen.getByTestId('undo-import-stopped-early')).toHaveTextContent('Removed 7 items');

    fireEvent.click(screen.getByTestId('undo-import-confirm'));

    await waitFor(() => {
      expect(onUndone).toHaveBeenCalledWith(20);
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });
});
