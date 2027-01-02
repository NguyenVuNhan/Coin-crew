import type { PictureReading, PictureText, ReaderSupport } from '@cc/core-capture';
import type { PlatformBridge, PlatformStorage, ShareCard, ZaloFriend } from '@cc/web-platform';

/** Every recorded method, so `calls.share` etc. are always defined. */
export type FakeCallName =
  | 'share' | 'saveImage' | 'saveFile' | 'openExternal' | 'zaloAccessToken' | 'zaloUserInfo' | 'chatContext' | 'pickZaloFriends' | 'pickFile' | 'pickFiles'
  | 'storage.get' | 'storage.set' | 'storage.remove';
export type FakePlatform = PlatformBridge & { calls: Record<FakeCallName, unknown[][]>; store: Map<string, string> };

/** A reader that answers with `texts`, one for each picture in turn; an `Error` in the list is thrown instead. */
export function fakeReading(
  texts: (PictureText | Error)[],
  support: ReaderSupport = { ok: true, mode: 'light', downloadBytes: 12_900_000, downloaded: true, maxPictures: 10 },
): PictureReading & { calls: { open: number; read: number; close: number } } {
  const calls = { open: 0, read: 0, close: 0 };
  return {
    calls,
    support: async () => support,
    async open() {
      calls.open++;
      return {
        mode: support.ok ? support.mode : 'light',
        async read() {
          const next = texts[calls.read++ % texts.length]!;
          if (next instanceof Error) throw next;
          return next;
        },
        close: () => void calls.close++,
      };
    },
  };
}

export function fakePlatform(overrides: Partial<PlatformBridge> = {}): FakePlatform {
  const store = new Map<string, string>();
  const calls: Record<FakeCallName, unknown[][]> = {
    share: [],
    saveImage: [],
    saveFile: [],
    openExternal: [],
    zaloAccessToken: [],
    zaloUserInfo: [],
    chatContext: [],
    pickZaloFriends: [],
    pickFile: [],
    pickFiles: [],
    'storage.get': [],
    'storage.set': [],
    'storage.remove': [],
  };

  function record(method: FakeCallName, args: unknown[]): void {
    calls[method].push(args);
  }

  const storage: PlatformStorage = {
    async get(key: string): Promise<string | null> {
      record('storage.get', [key]);
      if (overrides.storage?.get) {
        return overrides.storage.get(key);
      }
      return store.get(key) ?? null;
    },
    async set(key: string, value: string): Promise<void> {
      record('storage.set', [key, value]);
      if (overrides.storage?.set) {
        return overrides.storage.set(key, value);
      }
      store.set(key, value);
    },
    async remove(key: string): Promise<void> {
      record('storage.remove', [key]);
      if (overrides.storage?.remove) {
        return overrides.storage.remove(key);
      }
      store.delete(key);
    },
  };

  const platform: FakePlatform = {
    kind: overrides.kind ?? 'zmp',
    apiBase: overrides.apiBase ?? 'https://api.test',
    storage,
    async share(card: ShareCard): Promise<'shared' | 'copied' | 'cancelled' | 'failed'> {
      record('share', [card]);
      if (overrides.share) {
        return overrides.share(card);
      }
      return 'shared';
    },
    async saveImage(png: Blob, fileName: string): Promise<'saved' | 'cancelled' | 'failed'> {
      record('saveImage', [png, fileName]);
      if (overrides.saveImage) {
        return overrides.saveImage(png, fileName);
      }
      return 'saved';
    },
    async saveFile(blob: Blob, fileName: string): Promise<'saved' | 'cancelled' | 'failed'> {
      record('saveFile', [blob, fileName]);
      if (overrides.saveFile) {
        return overrides.saveFile(blob, fileName);
      }
      return 'saved';
    },
    async openExternal(url: string): Promise<'opened' | 'blocked'> {
      record('openExternal', [url]);
      if (overrides.openExternal) {
        return overrides.openExternal(url);
      }
      return 'opened';
    },
    async zaloAccessToken(): Promise<string | null> {
      record('zaloAccessToken', []);
      if (overrides.zaloAccessToken) {
        return overrides.zaloAccessToken();
      }
      return 'zalo-token';
    },
    async zaloUserInfo(): Promise<{ name: string; avatar: string } | 'declined' | null> {
      record('zaloUserInfo', []);
      if (overrides.zaloUserInfo) {
        return overrides.zaloUserInfo();
      }
      return { name: 'An', avatar: 'https://avatar.test/an.png' };
    },
    async chatContext(): Promise<{ type: 'user' | 'group'; id: string } | null> {
      record('chatContext', []);
      if (overrides.chatContext) {
        return overrides.chatContext();
      }
      return null;
    },
    async pickZaloFriends(max: number): Promise<ZaloFriend[] | null> {
      record('pickZaloFriends', [max]);
      if (overrides.pickZaloFriends) {
        return overrides.pickZaloFriends(max);
      }
      return [];
    },
    async pickFile(accept: string): Promise<File | null> {
      record('pickFile', [accept]);
      if (overrides.pickFile) {
        return overrides.pickFile(accept);
      }
      return null;
    },
    async pickFiles(accept: string): Promise<File[]> {
      record('pickFiles', [accept]);
      if (overrides.pickFiles) {
        return overrides.pickFiles(accept);
      }
      return [];
    },
    pictureReading: overrides.pictureReading,
    calls,
    store,
  };

  return platform;
}
