export interface Rect { x: number; y: number; w: number; h: number } // pixels of the original picture

export interface TextBox extends Rect {
  text: string;
  certainty: number[]; // 0..1 for each UTF-16 unit of `text`
}

export interface PictureText { width: number; height: number; boxes: TextBox[] }

export type ReaderMode = 'light' | 'full';

export type ReaderSupport =
  | { ok: true; mode: ReaderMode; downloadBytes: number; downloaded: boolean; maxPictures: number }
  | { ok: false; reason: 'browser' | 'device' };

export interface PictureReader {
  readonly mode: ReaderMode;
  read(picture: Blob, signal?: AbortSignal): Promise<PictureText>; // one at a time
  close(): void;
}

export type ReaderErrorReason = 'download' | 'memory' | 'start' | 'picture';

export class ReaderError extends Error {
  readonly reason: ReaderErrorReason;

  constructor(reason: ReaderErrorReason) {
    super(reason);
    this.name = 'ReaderError';
    this.reason = reason;
  }
}

export interface PictureReading {
  support(): Promise<ReaderSupport>;
  open(onProgress: (loaded: number, total: number) => void, signal?: AbortSignal): Promise<PictureReader>;
}
