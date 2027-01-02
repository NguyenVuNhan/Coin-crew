// Removing a line (a copy, or one only partly read): hidden at once, sent when Undo has passed.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { PictureImport } from './pictureImport';

/** How long a removal can be undone before it is sent. */
const UNDO_MS = 6000;

export type DropDoubt = 'overlap' | 'partial';

export function useDropLine(decide: PictureImport['decide'], onError: (error: unknown) => void) {
  const [drop, setDrop] = useState<{ lineId: string; doubt: DropDoubt } | null>(null);
  const [held, setHeld] = useState(false);
  const pending = useRef<{ lineId: string; doubt: DropDoubt } | null>(null);
  const failed = useRef(onError);
  failed.current = onError;

  const send = useCallback(() => {
    const next = pending.current;
    if (!next) return;
    pending.current = null;
    decide({ action: next.doubt, lineId: next.lineId, keep: false }).then(
      () => setDrop((now) => (now?.lineId === next.lineId ? null : now)),
      (e) => {
        setDrop(null);
        failed.current(e);
      },
    );
  }, [decide]);
  const latest = useRef(send);
  latest.current = send;

  useEffect(() => {
    if (!drop || held) return;
    const timer = setTimeout(() => latest.current(), UNDO_MS);
    return () => clearTimeout(timer);
  }, [drop, held]);
  // Sent at once when the page, or this view of it, is left.
  useEffect(() => {
    const flush = () => latest.current();
    window.addEventListener('pagehide', flush);
    return () => {
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, []);

  return {
    /** The line hidden for now. */
    droppedId: drop?.lineId ?? null,
    /** What the Undo message speaks of; null when there is nothing left to undo. */
    undoable: drop && pending.current?.lineId === drop.lineId ? drop.doubt : null,
    drop(lineId: string, doubt: DropDoubt) {
      send();
      pending.current = { lineId, doubt };
      setDrop({ lineId, doubt });
    },
    undo() {
      pending.current = null;
      setDrop(null);
    },
    send,
    setHeld,
  };
}
