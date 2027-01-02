import type { ReaderErrorReason, ReaderMode, TextBox } from '@cc/core-capture';
import type { Picture } from './pixels';

/** `width` and `height` are those of the original picture; `image` may be smaller. */
export type ToWorker =
  | { type: 'init'; mode: ReaderMode }
  | { type: 'read'; image: Picture; width: number; height: number };

/** The worker sends only progress, results and error reasons: never a message with text in it. */
export type FromWorker =
  | { type: 'progress'; loaded: number; total: number }
  | { type: 'ready' }
  | { type: 'result'; boxes: TextBox[] }
  | { type: 'error'; reason: ReaderErrorReason };
