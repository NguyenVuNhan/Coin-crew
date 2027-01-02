// Saving a line, and leaving a check with lines still open.
import { useCallback, useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { EntryInput } from '@cc/core';
import type { CheckedLine } from '@cc/core-capture';
import { ApiClientError } from '@cc/web-data-access/client';
import { useConfirmBatch } from '@cc/web-data-access/inbox';
import { useConfirmPlanned } from '@cc/web-data-access/recurring';
import { showUndo } from '@cc/web-shared/components/UndoSnackbarHost';
import { t } from '../copy';
import { CHECK_KEY, useLeaveCheck, useSaveRows } from '../data/bankImports';

const SAVE_PART = 50;

export const isConflict = (error: unknown) => error instanceof ApiClientError && error.status === 409;

export function useSaveLines(importId: string): {
  saveOne(line: CheckedLine, entry: EntryInput, toUpdate: boolean): Promise<void>;
  saveFine(lines: CheckedLine[]): Promise<void>;
  /** One line, for other currencies and "Edit more". Gives the waiting item's id. */
  sendToInbox(line: CheckedLine, choice?: { walletId: string | null; categoryId: string | null }): Promise<string>;
} {
  const client = useQueryClient();
  const save = useSaveRows(importId);
  const confirm = useConfirmPlanned();
  const confirmBatch = useConfirmBatch();

  /** Loads the check again: the server compares with today's records. */
  const reload = useCallback(
    () => client.invalidateQueries({ queryKey: CHECK_KEY(importId) }),
    [client, importId],
  );

  /** Runs `work`, then loads the check again whether it worked or not: never save on an old answer. */
  async function thenReload<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } finally {
      await reload();
    }
  }

  return {
    saveOne: (line, entry, toUpdate) =>
      thenReload(async () => {
        const walletId = 'walletId' in entry ? entry.walletId : null;
        const categoryId = 'categoryId' in entry ? entry.categoryId : null;
        const result = await save.mutateAsync({ rows: [{ lineId: line.id, walletId, categoryId, toUpdate }] });
        const row = result.rows[0]!;
        // Trying again after a lost connection gets the same waiting item back.
        if (row.state !== 'done') await confirm.mutateAsync({ id: row.itemId, input: { entry } });
      }),
    saveFine: (lines) =>
      thenReload(async () => {
        const ids: string[] = [];
        for (let from = 0; from < lines.length; from += SAVE_PART) {
          const rows = lines.slice(from, from + SAVE_PART).map((line) => ({
            lineId: line.id,
            walletId: line.walletId,
            categoryId: line.usual?.categoryId ?? null,
            toUpdate: false,
          }));
          const result = await save.mutateAsync({ rows });
          ids.push(...result.rows.filter((r) => r.state !== 'done').map((r) => r.itemId));
        }
        const { results } = await confirmBatch.mutateAsync({ ids });
        if (results.some((r) => !r.ok)) throw new Error('not all saved');
      }),
    sendToInbox: (line, choice = { walletId: line.walletId, categoryId: null }) =>
      thenReload(async () => {
        const result = await save.mutateAsync({ rows: [{ lineId: line.id, ...choice, toUpdate: false }] });
        return result.rows[0]!.itemId;
      }),
  };
}

/**
 * Leaving the check moves what is still missing to the inbox, once: on leaving the page inside the
 * app and on `pagehide`. `stay` skips the leaving that follows (the entry form, deleting the check).
 */
export function useLeaveOnExit(importId: string | undefined, movable: boolean): () => void {
  const leave = useLeaveCheck(importId ?? '');
  const now = useRef({ importId, movable, leave: leave.mutateAsync });
  now.current = { importId, movable, leave: leave.mutateAsync };
  const done = useRef(false);
  const alive = useRef(false);

  useEffect(() => {
    alive.current = true;
    done.current = false;
    const send = () => {
      const { importId: id, movable: moves, leave: run } = now.current;
      if (done.current || !id || !moves) return;
      done.current = true;
      run().then(
        ({ moved }) => {
          if (moved > 0) showUndo({ message: t('pictures.movedToInbox', { count: moved }) });
        },
        () => {
          // The hourly job moves them later.
        },
      );
    };
    const back = (e: PageTransitionEvent) => {
      if (e.persisted) done.current = false;
    };
    window.addEventListener('pagehide', send);
    window.addEventListener('pageshow', back);
    return () => {
      window.removeEventListener('pagehide', send);
      window.removeEventListener('pageshow', back);
      alive.current = false;
      // React's development double run mounts again at once; that is not leaving.
      queueMicrotask(() => {
        if (!alive.current) send();
      });
    };
  }, []);

  return useCallback(() => {
    done.current = true;
  }, []);
}
