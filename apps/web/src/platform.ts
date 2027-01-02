import { browserPlatform, type PlatformBridge } from '@cc/web-platform';

// The reader is large: it is loaded only when someone asks to read pictures.
const reader = () => import('@cc/web-reader').then((library) => library.pictureReading);

export const platform: PlatformBridge = {
  ...browserPlatform,
  pictureReading: {
    support: async () => (await reader()).support(),
    open: async (onProgress, signal) => (await reader()).open(onProgress, signal),
  },
};
