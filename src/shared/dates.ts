const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = [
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
];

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
  const { year, month, day } = parsed;
  if (month && day) return `${day} ${MONTHS[month - 1]} ${year}`;
  if (month) return `${MONTHS[month - 1]} ${year}`;
  return String(year);
}

/** Compact lifespan for diagram cards (fits the narrow meta line). */
export function cardLifespan(person: { deceased: boolean; birthDate: string; deathDate: string }): string {
  const birth = yearOf(person.birthDate);
  const death = yearOf(person.deathDate);
  if (person.deceased) {
    if (birth !== null && death !== null) return `${birth} – ${death}`;
    if (birth !== null) return `b. ${birth} †`;
    if (death !== null) return `† ${death}`;
    return 'Deceased';
  }
  return birth !== null ? `Born ${birth}` : 'Living';
}

/** Full lifespan line for headers and detail views. */
export function lifespanText(person: { deceased: boolean; birthDate: string; deathDate: string }): string {
  const birth = formatDate(person.birthDate);
  const death = formatDate(person.deathDate);
  if (person.deceased) {
    if (birth && death) return `${birth} – ${death}`;
    if (birth) return `Born ${birth}`;
    if (death) return `Died ${death}`;
    return 'Deceased';
  }
  return birth ? `Born ${birth}` : 'Living';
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

/** e.g. "22 December 2026" — stable across export runs. */
export function formatLongDate(date: Date): string {
  return `${date.getDate()} ${MONTHS_LONG[date.getMonth()]} ${date.getFullYear()}`;
}

/** Relative "last edited" label for the project library. */
export function formatRelative(value: string, now = new Date()): string {
  const then = new Date(value);
  if (Number.isNaN(then.getTime())) return '';
  const diffMs = now.getTime() - then.getTime();
  const minutes = Math.floor(diffMs / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.floor(hours / 24);
  if (days === 1) return 'yesterday';
  if (days < 7) return `${days} days ago`;
  return then.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

/** Local clock time for the "Saved 14:02" indicator. */
export function formatClock(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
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
