import type { FamilyProject, Gender, Person, Union } from './types';
import { MAX_PEOPLE, MAX_PHOTO_CHARS, MAX_UNIONS, SCHEMA_VERSION } from './types';
import { DATE_MAX, NAME_MAX, NOTES_MAX, OCCUPATION_MAX, PLACE_MAX, displayName, familyKey } from './model';

export type ValidationResult = { ok: true; project: FamilyProject } | { ok: false; error: string };

class Invalid extends Error {}

function fail(message: string): never {
  throw new Invalid(message);
}

function record(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(`${label} must be an object.`);
  return value as Record<string, unknown>;
}

function str(
  value: unknown,
  label: string,
  max: number,
  options: { required?: boolean; trim?: boolean } = {},
): string {
  if (value === undefined || value === null) {
    if (options.required) fail(`${label} is required.`);
    return '';
  }
  if (typeof value !== 'string') fail(`${label} must be text.`);
  const clean = options.trim === false ? value : value.trim();
  if (options.required && clean.length === 0) fail(`${label} is required.`);
  if (clean.length > max) fail(`${label} is too long (maximum ${max} characters).`);
  return clean;
}

const ID_RE = /^[A-Za-z0-9_-]{1,80}$/;

function idOf(value: unknown, label: string): string {
  if (typeof value !== 'string' || !ID_RE.test(value)) fail(`${label} is missing or has an invalid id.`);
  return value;
}

function timeOf(value: unknown, fallback: string): string {
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    if (!Number.isNaN(parsed)) return new Date(parsed).toISOString();
  }
  return fallback;
}

function photoOf(value: unknown, label: string): string {
  if (value === undefined || value === null || value === '') return '';
  if (typeof value !== 'string') fail(`${label} has an invalid photo.`);
  const clean = value.trim();
  if (!/^data:image\/(png|jpe?g|webp|gif);base64,/i.test(clean)) fail(`${label} has an invalid photo.`);
  if (clean.length > MAX_PHOTO_CHARS) fail(`${label}'s photo is too large.`);
  return clean;
}

function validatePeople(raw: unknown, now: string): Person[] {
  if (!Array.isArray(raw)) fail('People must be a list.');
  if (raw.length > MAX_PEOPLE) fail(`This tree has more than ${MAX_PEOPLE} people, which is the limit.`);
  const ids = new Set<string>();
  return raw.map((entry, index) => {
    const r = record(entry, `Person ${index + 1}`);
    const id = idOf(r.id, `Person ${index + 1}`);
    if (ids.has(id)) fail(`Duplicate person id "${id}".`);
    ids.add(id);
    const names = `${typeof r.givenName === 'string' ? r.givenName : ''} ${typeof r.familyName === 'string' ? r.familyName : ''}`.trim();
    const label = names ? `Person "${names}"` : `Person ${index + 1}`;
    const deceased = Boolean(r.deceased);
    let gender: Gender;
    if (r.gender === undefined || r.gender === null || r.gender === '') gender = 'female';
    else if (r.gender === 'female' || r.gender === 'male') gender = r.gender;
    else fail(`${label}: gender must be male or female.`);
    return {
      id,
      givenName: str(r.givenName, `${label}: given name`, NAME_MAX),
      familyName: str(r.familyName, `${label}: family name`, NAME_MAX),
      gender,
      deceased,
      birthDate: str(r.birthDate, `${label}: birth date`, DATE_MAX),
      deathDate: deceased ? str(r.deathDate, `${label}: death date`, DATE_MAX) : '',
      birthPlace: str(r.birthPlace, `${label}: birth place`, PLACE_MAX),
      deathPlace: deceased ? str(r.deathPlace, `${label}: death place`, PLACE_MAX) : '',
      occupation: str(r.occupation, `${label}: occupation`, OCCUPATION_MAX),
      notes: str(r.notes, `${label}: notes`, NOTES_MAX),
      photo: photoOf(r.photo, label),
      createdAt: timeOf(r.createdAt, now),
    };
  });
}

function validateUnions(raw: unknown, people: Person[]): Union[] {
  if (!Array.isArray(raw)) fail('Unions must be a list.');
  if (raw.length > MAX_UNIONS) fail(`This tree has more than ${MAX_UNIONS} unions, which is the limit.`);
  const personIds = new Set(people.map((p) => p.id));
  const unionIds = new Set<string>();
  const childToUnion = new Map<string, string>();
  const now = new Date().toISOString();
  return raw.map((entry, index) => {
    const r = record(entry, `Union ${index + 1}`);
    const id = idOf(r.id, `Union ${index + 1}`);
    if (unionIds.has(id)) fail(`Duplicate union id "${id}".`);
    unionIds.add(id);
    if (!Array.isArray(r.partners) || r.partners.length < 1 || r.partners.length > 2) {
      fail(`Union ${index + 1} must have one or two partners.`);
    }
    const partners = r.partners.map((p) => {
      if (typeof p !== 'string' || !personIds.has(p)) fail(`Union ${index + 1} refers to a partner who does not exist.`);
      return p;
    });
    if (new Set(partners).size !== partners.length) fail(`Union ${index + 1} lists the same partner twice.`);
    if (!Array.isArray(r.children)) fail(`Union ${index + 1} must have a children list.`);
    const children = r.children.map((c) => {
      if (typeof c !== 'string' || !personIds.has(c)) fail(`Union ${index + 1} refers to a child who does not exist.`);
      return c;
    });
    if (new Set(children).size !== children.length) fail(`Union ${index + 1} lists the same child twice.`);
    for (const child of children) {
      if (partners.includes(child)) fail(`Union ${index + 1} makes someone their own parent.`);
      if (childToUnion.has(child)) fail(`Someone is listed as a child in more than one family. Each person can have one set of parents; unlink them first.`);
      childToUnion.set(child, id);
    }
    return { id, partners, children, createdAt: timeOf(r.createdAt, now) };
  });
}

/** Largest number of folded families kept on a project. */
const MAX_COLLAPSED_FAMILIES = 600;

/**
 * Folded-branch view state. Unknown, malformed or stale keys (no union with children has that
 * parent set any more) are dropped silently so older projects and imports stay valid.
 */
function validateCollapsedFamilies(raw: unknown, unions: Union[]): string[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) fail('Folded families must be a list.');
  const parentsWithChildren = new Set<string>();
  for (const union of unions) {
    if (union.children.length > 0) parentsWithChildren.add(familyKey(union.partners));
  }
  const out: string[] = [];
  const seen = new Set<string>();
  for (const entry of raw) {
    if (typeof entry !== 'string' || seen.has(entry) || !parentsWithChildren.has(entry)) continue;
    seen.add(entry);
    out.push(entry);
    if (out.length >= MAX_COLLAPSED_FAMILIES) break;
  }
  return out;
}

/** Detect ancestry loops, returning a readable error or null. */
function findAncestryLoop(people: Person[], unions: Union[]): string | null {
  const parentUnion = new Map<string, Union>();
  for (const u of unions) for (const c of u.children) parentUnion.set(c, u);
  const state = new Map<string, 0 | 1 | 2>();

  const visit = (personId: string): string | null => {
    const s = state.get(personId) ?? 0;
    if (s === 1) return personId;
    if (s === 2) return null;
    state.set(personId, 1);
    const union = parentUnion.get(personId);
    if (union) {
      for (const partner of union.partners) {
        const loop = visit(partner);
        if (loop) return loop;
      }
    }
    state.set(personId, 2);
    return null;
  };

  for (const p of people) {
    if (visit(p.id)) return 'Family relationships contain a loop — someone is their own ancestor.';
  }
  return null;
}

/**
 * Validate and normalise untrusted project JSON (API writes, imports, backups).
 * Returns a fresh object containing only known fields, with trimmed text and limits enforced.
 */
export function validateProject(input: unknown): ValidationResult {
  try {
    const r = record(input, 'Project');
    const now = new Date().toISOString();
    if (r.schemaVersion !== undefined && r.schemaVersion !== SCHEMA_VERSION) {
      fail(`Unsupported project format (expected schema ${SCHEMA_VERSION}).`);
    }
    const id = idOf(r.id, 'Project');
    const name = str(r.name, 'Project name', 100, { required: true });
    const description = str(r.description, 'Project description', 600);
    const people = validatePeople(r.people, now);
    const unions = validateUnions(r.unions, people);
    const collapsedFamilies = validateCollapsedFamilies(r.collapsedFamilies, unions);

    const loop = findAncestryLoop(people, unions);
    if (loop) fail(loop);

    // Build the project first so shared ancestry helpers can be reused for relationship rules.
    const project: FamilyProject = {
      schemaVersion: SCHEMA_VERSION,
      id,
      name,
      description,
      people,
      unions,
      collapsedFamilies,
      createdAt: timeOf(r.createdAt, now),
      updatedAt: timeOf(r.updatedAt, now),
      revision: Number.isInteger(r.revision) && (r.revision as number) > 0 ? (r.revision as number) : 1,
    };

    // Partners may not be each other's ancestors / descendants (keeps every layout clean and sane).
    const byId = new Map(people.map((p) => [p.id, p]));
    for (const union of unions) {
      if (union.partners.length !== 2) continue;
      const [a, b] = union.partners;
      if (isAncestorIn(project, a, b) || isAncestorIn(project, b, a)) {
        fail(`${displayName(byId.get(a) as Person)} and ${displayName(byId.get(b) as Person)} cannot be both partners and ancestor/descendant.`);
      }
    }
    // A person cannot be a parent in one union and a partner of their own child (covered by the loop above),
    // and children must not have been turned into parents via two different unions of the same pair.
    return { ok: true, project };
  } catch (error) {
    if (error instanceof Invalid) return { ok: false, error: error.message };
    return { ok: false, error: 'The project data could not be read.' };
  }
}

/** Local copy of isAncestor to avoid a circular import at module-init time. */
function isAncestorIn(project: Pick<FamilyProject, 'unions'>, ancestorId: string, descendantId: string): boolean {
  if (ancestorId === descendantId) return false;
  const seen = new Set<string>([descendantId]);
  const queue: string[] = [descendantId];
  while (queue.length > 0) {
    const current = queue.shift() as string;
    for (const union of project.unions) {
      if (!union.children.includes(current)) continue;
      for (const partner of union.partners) {
        if (partner === ancestorId) return true;
        if (!seen.has(partner)) {
          seen.add(partner);
          queue.push(partner);
        }
      }
    }
  }
  return false;
}

/** Compact validation for names used by rename endpoints. */
export function validateProjectName(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const clean = value.trim();
  if (clean.length < 1 || clean.length > 100) return null;
  return clean;
}