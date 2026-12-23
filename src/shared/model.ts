import type { Gender, Person, PersonInput } from './types';
import { t } from './i18n';
import { MAX_PHOTO_CHARS } from './types';

export const NAME_MAX = 120;
export const DATE_MAX = 60;
export const PLACE_MAX = 140;
export const OCCUPATION_MAX = 140;
export const NOTES_MAX = 5000;

/** Small, readable id generator that also works on plain HTTP (unlike crypto.randomUUID). */
export function newId(prefix: string): string {
  const bytes = new Uint8Array(8);
  if (globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  }
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${prefix}_${hex}`;
}

export function displayName(person: Pick<Person, 'givenName' | 'familyName'>): string {
  return `${person.givenName} ${person.familyName}`.replace(/\s+/g, ' ').trim() || t('model.unnamed');
}

/**
 * Stable key for a parent set: the partner ids sorted and joined with "+". Unions that share
 * the same partners (e.g. children recorded in separate union entries) map to one family key.
 */
export function familyKey(partners: readonly string[]): string {
  return [...partners].sort().join('+');
}

/** Display name with only the given name (for inline hints), fallback to full name. */
export function shortName(person: Pick<Person, 'givenName' | 'familyName'>): string {
  return person.givenName.trim() || person.familyName.trim() || t('model.unnamed');
}

export function initialsOf(person: Pick<Person, 'givenName' | 'familyName'>): string {
  const first = (word: string | undefined) => (word ? Array.from(word.trim())[0] ?? '' : '');
  const given = first(person.givenName.split(/\s+/).filter(Boolean)[0]);
  const family = first(person.familyName.split(/\s+/).filter(Boolean)[0]);
  return `${given}${family}`.toUpperCase() || '?';
}

export function normalizeGender(value: unknown): Gender {
  return value === 'male' ? 'male' : 'female';
}

function text(value: unknown, max: number): string {
  if (typeof value !== 'string') return '';
  return value.slice(0, max);
}

/** Build a fresh Person from loose input, applying defaults and length limits. */
export function makePerson(input: PersonInput = {}, now = new Date().toISOString()): Person {
  const deceased = Boolean(input.deceased);
  return {
    id: newId('p'),
    givenName: text(input.givenName, NAME_MAX).trim(),
    familyName: text(input.familyName, NAME_MAX).trim(),
    gender: normalizeGender(input.gender),
    deceased,
    birthDate: text(input.birthDate, DATE_MAX).trim(),
    deathDate: deceased ? text(input.deathDate, DATE_MAX).trim() : '',
    birthPlace: text(input.birthPlace, PLACE_MAX).trim(),
    deathPlace: deceased ? text(input.deathPlace, PLACE_MAX).trim() : '',
    occupation: text(input.occupation, OCCUPATION_MAX).trim(),
    notes: text(input.notes, NOTES_MAX),
    photo: cleanPhoto(input.photo),
    createdAt: now,
  };
}

export function cleanPhoto(value: unknown): string {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (!trimmed) return '';
  if (!/^data:image\/(png|jpe?g|webp|gif);base64,/i.test(trimmed)) return '';
  if (trimmed.length > MAX_PHOTO_CHARS) return '';
  return trimmed;
}

/** Sanitize a partial edit to an existing person. */
export function applyPersonPatch(person: Person, patch: PersonInput): Person {
  const next: Person = { ...person };
  if (patch.givenName !== undefined) next.givenName = text(patch.givenName, NAME_MAX);
  if (patch.familyName !== undefined) next.familyName = text(patch.familyName, NAME_MAX);
  if (patch.gender !== undefined) next.gender = normalizeGender(patch.gender);
  if (patch.deceased !== undefined) next.deceased = Boolean(patch.deceased);
  if (patch.birthDate !== undefined) next.birthDate = text(patch.birthDate, DATE_MAX);
  if (patch.deathDate !== undefined) next.deathDate = text(patch.deathDate, DATE_MAX);
  if (patch.birthPlace !== undefined) next.birthPlace = text(patch.birthPlace, PLACE_MAX);
  if (patch.deathPlace !== undefined) next.deathPlace = text(patch.deathPlace, PLACE_MAX);
  if (patch.occupation !== undefined) next.occupation = text(patch.occupation, OCCUPATION_MAX);
  if (patch.notes !== undefined) next.notes = text(patch.notes, NOTES_MAX);
  if (patch.photo !== undefined) next.photo = cleanPhoto(patch.photo);

  // A living person cannot keep death details.
  if (patch.deceased === false) {
    next.deathDate = '';
    next.deathPlace = '';
  }
  // Birth details are not kept for someone who was not born alive? All people have optional birth data; keep.
  return next;
}

export function cloneProjectAs(project: import('./types').FamilyProject, name: string): import('./types').FamilyProject {
  const now = new Date().toISOString();
  const clone = JSON.parse(JSON.stringify(project)) as import('./types').FamilyProject;
  clone.id = newId('fam');
  clone.name = name.slice(0, 100).trim() || t('model.untitledFamily');
  clone.createdAt = now;
  clone.updatedAt = now;
  clone.revision = 1;
  clone.schemaVersion = 1;
  clone.collapsedFamilies = [];
  return clone;
}