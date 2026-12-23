import en from './messages/en';
import fr from './messages/fr';

/**
 * Tiny, typed two-language message layer shared by the browser app, the SVG renderers and the
 * server. English messages are the source of truth for the key union; the French catalogue is
 * typed against it so a missing or extra key fails the type check.
 *
 * The default locale here is English so pure functions and tests stay deterministic; the app
 * switches to French on boot (`initLocale` in `src/lib/locale.ts`), the server to French on
 * boot (`setLocale` in `server/index.ts`).
 */
export type Locale = 'en' | 'fr';
export const LOCALES: readonly Locale[] = ['en', 'fr'];
export const DEFAULT_LOCALE: Locale = 'en';

export type MessageKey = keyof typeof en;
export type MessageParams = Record<string, string | number>;
/** Base names of pluralised messages: every `foo` with `foo_one` and `foo_other` keys. */
export type PluralKey = MessageKey extends infer K ? (K extends `${infer Base}_one` ? Base : never) : never;

const catalogs: Record<Locale, Record<MessageKey, string>> = { en, fr };
const pluralRules = new Map<Locale, Intl.PluralRules>();
const listeners = new Set<() => void>();

let currentLocale: Locale = DEFAULT_LOCALE;

export function isLocale(value: unknown): value is Locale {
  return value === 'en' || value === 'fr';
}

/** Normalise any value (localStorage, header, env var) to a supported locale. */
export function resolveLocale(value: unknown, fallback: Locale = DEFAULT_LOCALE): Locale {
  if (typeof value !== 'string') return fallback;
  const lower = value.trim().toLowerCase().slice(0, 2);
  return isLocale(lower) ? lower : fallback;
}

export function getLocale(): Locale {
  return currentLocale;
}

/** Change the active locale and notify React subscribers (no-op when unchanged). */
export function setLocale(locale: Locale): void {
  if (locale === currentLocale) return;
  currentLocale = locale;
  for (const listener of [...listeners]) listener();
}

export function subscribeLocale(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const PLACEHOLDER = /\{(\w+)\}/g;

export function interpolate(template: string, params?: MessageParams): string {
  if (!params) return template;
  return template.replace(PLACEHOLDER, (match, name: string) =>
    Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : match,
  );
}

/** Translate one message key in the active locale, filling `{name}` placeholders from `params`. */
export function t(key: MessageKey, params?: MessageParams): string {
  const template = catalogs[currentLocale][key] ?? catalogs.en[key] ?? key;
  return interpolate(template, params);
}

/**
 * Translate a pluralised message: `tp('render.people', 3)` picks `render.people_other` or
 * `render.people_one` using the active locale's plural rules and injects `{count}`.
 */
export function tp(key: PluralKey, count: number, params?: MessageParams): string {
  let rules = pluralRules.get(currentLocale);
  if (!rules) {
    rules = new Intl.PluralRules(currentLocale);
    pluralRules.set(currentLocale, rules);
  }
  const form = rules.select(count) === 'one' ? 'one' : 'other';
  const table = catalogs[currentLocale];
  const template =
    table[`${key}_${form}` as MessageKey] ?? table[`${key}_other` as MessageKey] ?? (key as string);
  return interpolate(template, { count, ...params });
}

/** Raw catalogue access (used by tests to check key parity between languages). */
export function messageCatalog(locale: Locale): Record<MessageKey, string> {
  return catalogs[locale];
}
