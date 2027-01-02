// Check mode: how many amounts were compared with the pictures. Counts only, on this device.
import type { PlatformStorage } from '@cc/web-platform';

export interface AmountCheck { compared: number; wrongUnmarked: number }
export type CheckedKind = 'pictures' | 'video';

export const CHECK_GOAL = 300;
const KEY = 'cc.pictureCheck.v1';
/** Which imports were counted, so that each counts once. */
const COUNTED = 'cc.pictureCheck.counted.v1';

export const addCompared = (c: AmountCheck, n: number): AmountCheck => ({ ...c, compared: c.compared + n });

/** A wrong amount without a doubt mark starts the count again. */
export const addWrong = (c: AmountCheck, marked: boolean): AmountCheck =>
  marked ? c : { compared: 0, wrongUnmarked: c.wrongUnmarked + 1 };

const none: AmountCheck = { compared: 0, wrongUnmarked: 0 };

async function read<T>(storage: PlatformStorage, key: string, fallback: T): Promise<T> {
  try {
    return (JSON.parse((await storage.get(key)) ?? 'null') as T | null) ?? fallback;
  } catch {
    return fallback;
  }
}

export async function loadCheck(storage: PlatformStorage, kind: CheckedKind, importId: string) {
  const all = await read<Partial<Record<CheckedKind, AmountCheck>>>(storage, KEY, {});
  const ids = await read<string[]>(storage, COUNTED, []);
  return { check: all[kind] ?? none, counted: ids.includes(importId) };
}

async function change(storage: PlatformStorage, kind: CheckedKind, next: (c: AmountCheck) => AmountCheck) {
  const all = await read<Partial<Record<CheckedKind, AmountCheck>>>(storage, KEY, {});
  await storage.set(KEY, JSON.stringify({ ...all, [kind]: next(all[kind] ?? none) }));
}

export async function countCompared(storage: PlatformStorage, kind: CheckedKind, importId: string, n: number) {
  const ids = await read<string[]>(storage, COUNTED, []);
  if (ids.includes(importId)) return;
  await storage.set(COUNTED, JSON.stringify([...ids, importId]));
  await change(storage, kind, (c) => addCompared(c, n));
}

export const countWrong = (storage: PlatformStorage, kind: CheckedKind, marked: boolean) =>
  change(storage, kind, (c) => addWrong(c, marked));

/** A deleted check may be read and counted again; the counts stay. */
export async function forgetCounted(storage: PlatformStorage, importId: string) {
  const ids = await read<string[]>(storage, COUNTED, []);
  await storage.set(COUNTED, JSON.stringify(ids.filter((id) => id !== importId)));
}

export const forgetAllCounted = (storage: PlatformStorage) => storage.set(COUNTED, '[]');
