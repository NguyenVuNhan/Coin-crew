export type Lang = 'vi' | 'en';

export function detectLang(): Lang {
  try {
    const stored = localStorage.getItem('fsl_lang') || localStorage.getItem('lang');
    if (stored === 'vi' || stored === 'en') {
      return stored;
    }
  } catch {
    // localStorage may be unavailable
  }

  // Vietnamese first, whatever the phone's language: English only when the person picked it.
  return 'vi';
}

let currentLang: Lang = detectLang();

const listeners = new Set<() => void>();

/** For `useSyncExternalStore`: called whenever the language changes. */
export function subscribeLang(callback: () => void): () => void {
  listeners.add(callback);
  return () => {
    listeners.delete(callback);
  };
}

export function getLang(): Lang {
  return currentLang;
}

export function setLang(lang: Lang, persist = true): void {
  currentLang = lang;
  if (persist) {
    try {
      localStorage.setItem('lang', lang);
    } catch {
      // ignore
    }
  }
  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.lang = lang;
  }
  for (const listener of listeners) {
    listener();
  }
}

export function applyInheritedLang(urlParam?: string | null, tripDefault?: string | null): void {
  try {
    if (localStorage.getItem('fsl_lang')) {
      return;
    }
  } catch {
    // ignore
  }
  const candidate =
    urlParam === 'en' || urlParam === 'vi'
      ? urlParam
      : tripDefault === 'en' || tripDefault === 'vi'
        ? tripDefault
        : null;
  if (candidate && candidate !== currentLang) {
    setLang(candidate, false);
  }
}
