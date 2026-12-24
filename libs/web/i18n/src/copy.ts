import { useSyncExternalStore } from 'react';
import { en as commonEn, type MessageKey } from './en';
import { getLang, subscribeLang } from './lang';
import { vi as commonVi } from './vi';

export type { MessageKey };

export type CopyVars = Record<string, string | number>;

/** Fills `{name}` placeholders; an unknown name stays as written. */
export function fillVars(message: string, vars?: CopyVars): string {
  if (!vars) return message;
  return message.replace(/\{(\w+)\}/g, (match, name: string) => (vars[name] === undefined ? match : String(vars[name])));
}

/**
 * One library's copy on top of the common copy. `t` takes the library's own keys and the common ones, so using
 * another feature's text is a type error: move that key to `@cc/web-i18n` when two features need it.
 */
export function defineCopy<K extends string>(ownEn: Readonly<Record<K, string>>, ownVi: Readonly<Record<K, string>>) {
  type Key = K | MessageKey;
  const en: Readonly<Record<Key, string>> = { ...commonEn, ...ownEn };
  const vi: Readonly<Record<Key, string>> = { ...commonVi, ...ownVi };

  function t(key: Key, vars?: CopyVars): string {
    return fillVars((getLang() === 'vi' ? vi : en)[key] ?? en[key] ?? key, vars);
  }

  function useT(): typeof t {
    useSyncExternalStore(subscribeLang, getLang, getLang);
    return t;
  }

  return { en, vi, t, useT };
}
