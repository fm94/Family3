import { getLocale, t, type Locale, type MessageKey } from './i18n';
import type { Gender } from './types';

const MONTHS_SHORT: Record<Locale, string[]> = {
  en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
  fr: ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'],
};
const MONTHS_LONG: Record<Locale, string[]> = {
  en: [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
  ],
  fr: [
    'janvier',
    'février',
    'mars',
    'avril',
    'mai',
    'juin',
    'juillet',
    'août',
    'septembre',
    'octobre',
    'novembre',
    'décembre',
  ],
};

/** Type-guard helper: pick the grammatically gendered variant of a date phrase. */
function byGender(gender: Gender | undefined, male: MessageKey, female: MessageKey): MessageKey {
  return gender === 'female' ? female : male;
}

export interface ParsedDate {
  year: number;
  month?: number;
  day?: number;
}

/** Parse ISO-like dates: YYYY, YYYY-MM, YYYY-MM-DD. Anything else returns null. */
export function parseDateParts(value: string): ParsedDate | null {
  const raw = value.trim();
  const full = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(raw);
  if (full) {
    const year = Number(full[1]);
    const month = Number(full[2]);
    const day = Number(full[3]);
    const d = new Date(Date.UTC(year, month - 1, day));
    if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return null;
    return { year, month, day };
  }
  const ym = /^(\d{4})-(\d{1,2})$/.exec(raw);
  if (ym) {
    const year = Number(ym[1]);
    const month = Number(ym[2]);
    if (month < 1 || month > 12) return null;
    return { year, month };
  }
  const y = /^(\d{4})$/.exec(raw);
  if (y) return { year: Number(y[1]) };
  return null;
}

/** First four-digit year found in a date string, so "abt. 1890" still works on cards. */
export function yearOf(value: string): number | null {
  const parsed = parseDateParts(value);
  if (parsed) return parsed.year;
  const loose = /(\d{4})/.exec(value);
  return loose ? Number(loose[1]) : null;
}

/** Human friendly date: 12 Apr 1952 · Apr 1952 · 1952 · or the raw text if it is free-form. */
export function formatDate(value: string): string {
  const raw = value.trim();
  if (!raw) return '';
  const parsed = parseDateParts(raw);
  if (!parsed) return raw;
  const months = MONTHS_SHORT[getLocale()];
  const { year, month, day } = parsed;
  if (month && day) return `${day} ${months[month - 1]} ${year}`;
  if (month) return `${months[month - 1]} ${year}`;
  return String(year);
}

/** Compact lifespan for diagram cards (fits the narrow meta line). */
export function cardLifespan(person: {
  deceased: boolean;
  birthDate: string;
  deathDate: string;
  gender?: Gender;
}): string {
  const birth = yearOf(person.birthDate);
  const death = yearOf(person.deathDate);
  if (person.deceased) {
    if (birth !== null && death !== null) return t('dates.yearsRange', { birth, death });
    if (birth !== null) return t('dates.bornShortDeceased', { year: birth });
    if (death !== null) return t('dates.diedShort', { year: death });
    return t(byGender(person.gender, 'dates.deceasedMale', 'dates.deceasedFemale'));
  }
  if (birth !== null) {
    return t(byGender(person.gender, 'dates.bornInMale', 'dates.bornInFemale'), { date: birth });
  }
  return t(byGender(person.gender, 'dates.livingMale', 'dates.livingFemale'));
}

/** Full lifespan line for headers and detail views. */
export function lifespanText(person: {
  deceased: boolean;
  birthDate: string;
  deathDate: string;
  gender?: Gender;
}): string {
  const birth = formatDate(person.birthDate);
  const death = formatDate(person.deathDate);
  if (person.deceased) {
    if (birth && death) return t('dates.yearsRange', { birth, death });
    if (birth) return t(byGender(person.gender, 'dates.bornOnMale', 'dates.bornOnFemale'), { date: birth });
    if (death) return t(byGender(person.gender, 'dates.diedOnMale', 'dates.diedOnFemale'), { date: death });
    return t(byGender(person.gender, 'dates.deceasedMale', 'dates.deceasedFemale'));
  }
  return birth
    ? t(byGender(person.gender, 'dates.bornOnMale', 'dates.bornOnFemale'), { date: birth })
    : t(byGender(person.gender, 'dates.livingMale', 'dates.livingFemale'));
}

/** Whole years lived, if enough information is present. */
export function ageAtDeath(person: { deceased: boolean; birthDate: string; deathDate: string }): number | null {
  if (!person.deceased) return null;
  const b = yearOf(person.birthDate);
  const d = yearOf(person.deathDate);
  if (b === null || d === null || d < b) return null;
  const bp = parseDateParts(person.birthDate);
  const dp = parseDateParts(person.deathDate);
  let age = d - b;
  if (bp?.month && bp?.day && dp?.month && dp?.day) {
    if (dp.month < bp.month || (dp.month === bp.month && dp.day < bp.day)) age -= 1;
  }
  return Math.max(0, age);
}

/** e.g. "22 December 2026" / "22 décembre 2026" — stable across export runs. */
export function formatLongDate(date: Date): string {
  return `${date.getDate()} ${MONTHS_LONG[getLocale()][date.getMonth()]} ${date.getFullYear()}`;
}

/** Relative "last edited" label for the project library. */
export function formatRelative(value: string, now = new Date()): string {
  const then = new Date(value);
  if (Number.isNaN(then.getTime())) return '';
  const diffMs = now.getTime() - then.getTime();
  const minutes = Math.floor(diffMs / 60_000);
  if (minutes < 1) return t('dates.justNow');
  if (minutes < 60) return t('dates.minutesAgo', { count: minutes });
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return t('dates.hoursAgo', { count: hours });
  const days = Math.floor(hours / 24);
  if (days === 1) return t('dates.yesterday');
  if (days < 7) return t('dates.daysAgo', { count: days });
  return then.toLocaleDateString(getLocale() === 'fr' ? 'fr-FR' : 'en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

/** Local clock time for the "Saved 14:02" indicator, in the interface language (24 h in French). */
export function formatClock(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString(getLocale() === 'fr' ? 'fr-FR' : 'en-GB', { hour: '2-digit', minute: '2-digit' });
}

export function romanNumeral(n: number): string {
  if (!Number.isFinite(n) || n < 1) return String(n);
  const table: Array<[number, string]> = [
    [1000, 'M'],
    [900, 'CM'],
    [500, 'D'],
    [400, 'CD'],
    [100, 'C'],
    [90, 'XC'],
    [50, 'L'],
    [40, 'XL'],
    [10, 'X'],
    [9, 'IX'],
    [5, 'V'],
    [4, 'IV'],
    [1, 'I'],
  ];
  let left = Math.floor(n);
  let out = '';
  for (const [value, glyph] of table) {
    while (left >= value) {
      out += glyph;
      left -= value;
    }
  }
  return out;
}

export function sanitizeFilename(name: string): string {
  const tripleDash = name.replace(/[\u2013\u2014]/g, '-');
  const cleaned = tripleDash
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\w\s.-]+/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .slice(0, 80);
  return cleaned || 'family-tree';
}
