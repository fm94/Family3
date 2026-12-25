import type { FamilyProject, Person, Union } from './types';

/** Normalised key used to compare family names (trimmed, case-insensitive). */
export function familyNameKey(name: string): string {
  return name.trim().toLocaleLowerCase();
}

/** Distinct, non-empty family names currently present in the tree, sorted for a picker. */
export function familyNames(project: Pick<FamilyProject, 'people'>): string[] {
  const seen = new Map<string, string>();
  for (const person of project.people) {
    const raw = person.familyName.trim();
    if (!raw) continue;
    const key = familyNameKey(raw);
    if (!seen.has(key)) seen.set(key, raw);
  }
  return [...seen.values()].sort((a, b) => a.localeCompare(b));
}

export interface FamilyFilterOption {
  key: string;
  /** Original spelling; empty string means people with no family name. */
  label: string;
  count: number;
}

/** Checkbox options for the family-name filter, including an optional "(no family name)" row. */
export function familyFilterOptions(project: Pick<FamilyProject, 'people'>): FamilyFilterOption[] {
  const options = new Map<string, FamilyFilterOption>();
  for (const person of project.people) {
    const label = person.familyName.trim();
    const key = familyNameKey(label);
    const existing = options.get(key);
    if (existing) existing.count += 1;
    else options.set(key, { key, label, count: 1 });
  }
  return [...options.values()].sort((a, b) => {
    if (a.key === '') return 1;
    if (b.key === '') return -1;
    return a.label.localeCompare(b.label);
  });
}

/** True when a person's family name matches one family name (trimmed, case-insensitive). */
export function matchesFamilyName(person: Pick<Person, 'familyName'>, familyName: string): boolean {
  const target = familyNameKey(familyName);
  return target.length > 0 && familyNameKey(person.familyName) === target;
}

/**
 * View-only filter for any number of enabled family names. People whose normalised family name
 * is not in `enabledKeys` disappear (spouses with another surname disappear too), then unions are
 * trimmed to the surviving people. A union with a surviving partner and surviving children
 * becomes a single-parent link; unions with no surviving partner are dropped so a surviving child
 * simply appears as its own root. `null` means no filter. Never mutates the saved project.
 */
export function filterByFamilyNames(
  project: FamilyProject,
  enabledKeys: Set<string> | null,
): FamilyProject {
  if (enabledKeys === null) return project;
  const people = project.people.filter((person) => enabledKeys.has(familyNameKey(person.familyName)));
  const kept = new Set(people.map((person) => person.id));
  const unions: Union[] = [];
  for (const union of project.unions) {
    const partners = union.partners.filter((id) => kept.has(id));
    const children = union.children.filter((id) => kept.has(id));
    if (partners.length === 0) continue;
    if (partners.length === 1 && children.length === 0) continue;
    const unchanged =
      partners.length === union.partners.length && children.length === union.children.length;
    unions.push(unchanged ? union : { ...union, partners, children });
  }
  return { ...project, people, unions, collapsedFamilies: [] };
}

/** Single-surname convenience wrapper, kept for callers that only need one family name. */
export function filterByFamilyName(project: FamilyProject, familyName: string | null): FamilyProject {
  const target = familyName ? familyNameKey(familyName) : '';
  if (!target) return project;
  return filterByFamilyNames(project, new Set([target]));
}
