import { useSyncExternalStore } from 'react';
import { getLocale, setLocale, subscribeLocale, t, tp, type Locale } from '../shared/i18n';

/** localStorage key holding the visitor's language choice ("en" or "fr"). */
export const LOCALE_STORAGE_KEY = 'rootline-locale';
/** Rootline ships in French; English stays one click away in the language switch. */
export const APP_DEFAULT_LOCALE: Locale = 'fr';

function readStoredLocale(): Locale | null {
  try {
    const value = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    return value === 'en' || value === 'fr' ? value : null;
  } catch {
    return null;
  }
}

function applyDocumentLocale(locale: Locale): void {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = locale;
  document.title = t('app.title');
}

/** Call once before the first render: stored choice, otherwise French. */
export function initLocale(): Locale {
  const locale = readStoredLocale() ?? APP_DEFAULT_LOCALE;
  setLocale(locale);
  applyDocumentLocale(locale);
  return locale;
}

/** Switch the interface language, remember it and update <html lang> / the document title. */
export function setAppLocale(locale: Locale): void {
  setLocale(locale);
  try {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, locale);
  } catch {
    /* private mode or storage disabled: the switch still works for this visit */
  }
  applyDocumentLocale(locale);
}

/** Current locale as React state; components re-render when the language changes. */
export function useLocale(): Locale {
  return useSyncExternalStore(subscribeLocale, getLocale, () => APP_DEFAULT_LOCALE);
}

export interface I18n {
  locale: Locale;
  t: typeof t;
  tp: typeof tp;
}

/** Hook for components: `const { t, tp } = useI18n();` also subscribes to language changes. */
export function useI18n(): I18n {
  const locale = useLocale();
  return { locale, t, tp };
}
