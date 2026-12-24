import { defineCopy, type MessageKey as CommonKey } from '@cc/web-i18n/copy';
import { en as ownEn } from './en';
import { vi as ownVi } from './vi';

/** This library's text plus the common text. Use this `t` and `useT`, not the ones from `@cc/web-i18n`. */
export const { en, vi, t, useT } = defineCopy(ownEn, ownVi);
export type TranslateFn = typeof t;
export type MessageKey = keyof typeof ownEn | CommonKey;
