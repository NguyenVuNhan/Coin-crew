import { useSyncExternalStore } from 'react';
import { fillVars, type CopyVars } from './copy';
import { en, type MessageKey } from './en';
import { getLang, setLang, subscribeLang, type Lang } from './lang';
import { vi } from './vi';

export { applyInheritedLang, detectLang, getLang, setLang, type Lang } from './lang';

/** The common copy only. A library with a `src/copy/` folder uses the `t` and `useT` from there. */
export function t(key: MessageKey, vars?: CopyVars): string {
  return fillVars((getLang() === 'vi' ? vi : en)[key] ?? en[key] ?? key, vars);
}

export function useT(): typeof t {
  useSyncExternalStore(subscribeLang, getLang, getLang);
  return t;
}

export function useLang(): [Lang, (l: Lang) => void] {
  const lang = useSyncExternalStore(subscribeLang, getLang, getLang);
  return [lang, setLang];
}
