import type { FamilyProject, Person, Union } from './types';

function keyOf(name: string): string {
  return name.trim().toLocaleLowerCase();
}

/** Distinct, non-empty family names currently present in the tree, sorted for a picker. */
export function familyNames(project: Pick<FamilyProject, 'people'>): string[] {
  const seen = new Map<string, string>();
  for (const person of project.people) {
    const raw = person.familyName.trim();
    if (!raw) continue;
    const key = keyOf(raw);
    if (!seen.has(key)) seen.set(key, raw);
  }
  return [...seen.values()].sort((a, b) => a.localeCompare(b));
}

/** True when a person's family name matches the filter (trimmed, case-insensitive). */
export function matchesFamilyName(person: Pick<Person, 'familyName'>, familyName: string): boolean {
  const target = keyOf(familyName);
  return target.length > 0 && keyOf(person.familyName) === target;
}

/**
 * View-only filter: keep only people whose family name matches (spouses with a different
 * surname disappear too), then trim unions to the surviving people. A union with a surviving
 * partner and surviving children becomes a single-parent link; unions with no surviving partner
 * are dropped so a surviving child simply appears as its own root. Never mutates the saved
 * project.
 */
export function filterByFamilyName(project: FamilyProject, familyName: string | null): FamilyProject {
  const target = familyName ? familyName.trim() : '';
  if (!target) return project;
  const people = project.people.filter((person) => matchesFamilyName(person, target));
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
