import { describe, expect, it } from 'vitest';
import {
  ageAtDeath,
  cardLifespan,
  formatDate,
  formatLongDate,
  formatRelative,
  lifespanText,
  parseDateParts,
  romanNumeral,
  sanitizeFilename,
  yearOf,
} from '../../src/shared/dates';

describe('date formatting', () => {
  it('formats ISO-like dates and keeps free-form text', () => {
    expect(formatDate('1952-04-12')).toBe('12 Apr 1952');
    expect(formatDate('1952-04')).toBe('Apr 1952');
    expect(formatDate('1952')).toBe('1952');
    expect(formatDate('abt. 1890')).toBe('abt. 1890');
    expect(formatDate('   ')).toBe('');
    expect(formatDate('1952-13-40')).toBe('1952-13-40');
    expect(parseDateParts('2020-02-30')).toBeNull();
    expect(parseDateParts('2020-02-29')).toEqual({ year: 2020, month: 2, day: 29 });
    expect(parseDateParts('not a date')).toBeNull();
  });

  it('finds years even in approximate dates', () => {
    expect(yearOf('1952-04-12')).toBe(1952);
    expect(yearOf('abt. 1890')).toBe(1890);
    expect(yearOf('before 1812, Florence')).toBe(1812);
    expect(yearOf('unknown')).toBeNull();
  });

  it('builds compact and long lifespan labels', () => {
    expect(cardLifespan({ deceased: false, birthDate: '1984-02-01', deathDate: '' })).toBe('Born 1984');
    expect(cardLifespan({ deceased: false, birthDate: '', deathDate: '' })).toBe('Living');
    expect(cardLifespan({ deceased: true, birthDate: '1918-03-14', deathDate: '1998-11-02' })).toBe('1918 – 1998');
    expect(cardLifespan({ deceased: true, birthDate: '1918', deathDate: '' })).toBe('b. 1918 †');
    expect(cardLifespan({ deceased: true, birthDate: '', deathDate: '2020' })).toBe('† 2020');
    expect(cardLifespan({ deceased: true, birthDate: '', deathDate: '' })).toBe('Deceased');

    expect(lifespanText({ deceased: true, birthDate: '1918-03-14', deathDate: '1998-11-02' })).toBe(
      '14 Mar 1918 – 2 Nov 1998',
    );
    expect(lifespanText({ deceased: false, birthDate: '1984-02-01', deathDate: '' })).toBe('Born 1 Feb 1984');
    expect(lifespanText({ deceased: false, birthDate: '', deathDate: '' })).toBe('Living');
    expect(lifespanText({ deceased: true, birthDate: '', deathDate: '2020-07' })).toBe('Died Jul 2020');
    expect(lifespanText({ deceased: true, birthDate: '', deathDate: '' })).toBe('Deceased');
  });

  it('calculates age at death only when it makes sense', () => {
    expect(ageAtDeath({ deceased: true, birthDate: '1918-03-14', deathDate: '1998-11-02' })).toBe(80);
    expect(ageAtDeath({ deceased: true, birthDate: '1918-12-14', deathDate: '1998-11-02' })).toBe(79);
    expect(ageAtDeath({ deceased: true, birthDate: '1918', deathDate: '1998' })).toBe(80);
    expect(ageAtDeath({ deceased: true, birthDate: '1998', deathDate: '1918' })).toBeNull();
    expect(ageAtDeath({ deceased: false, birthDate: '1918-03-14', deathDate: '1998-11-02' })).toBeNull();
    expect(ageAtDeath({ deceased: true, birthDate: '', deathDate: '1998' })).toBeNull();
  });

  it('formats long dates deterministically', () => {
    expect(formatLongDate(new Date(2026, 11, 22))).toBe('22 December 2026');
    expect(formatLongDate(new Date(2025, 0, 1))).toBe('1 January 2025');
  });

  it('formats relative edit times', () => {
    const now = new Date('2026-12-22T12:00:00Z');
    expect(formatRelative('2026-12-22T11:59:40Z', now)).toBe('just now');
    expect(formatRelative('2026-12-22T11:45:00Z', now)).toBe('15 min ago');
    expect(formatRelative('2026-12-22T09:00:00Z', now)).toBe('3 h ago');
    expect(formatRelative('2026-12-21T11:00:00Z', now)).toBe('yesterday');
    expect(formatRelative('2026-12-18T12:00:00Z', now)).toBe('4 days ago');
    expect(formatRelative('2026-11-01T12:00:00Z', now)).toMatch(/Nov 2026/);
    expect(formatRelative('nonsense', now)).toBe('');
  });

  it('converts roman numerals and sanitises filenames', () => {
    expect(romanNumeral(1)).toBe('I');
    expect(romanNumeral(4)).toBe('IV');
    expect(romanNumeral(9)).toBe('IX');
    expect(romanNumeral(14)).toBe('XIV');
    expect(romanNumeral(40)).toBe('XL');
    expect(romanNumeral(2026)).toBe('MMXXVI');
    expect(sanitizeFilename('The Marchetti–Novák Family (demo)')).toBe('The-Marchetti-Novak-Family-demo');
    expect(sanitizeFilename('A — B')).toBe('A-B');
    expect(sanitizeFilename('  ///  ')).toBe('family-tree');
    expect(sanitizeFilename('A < B & C')).toBe('A-B-C');
  });
});
