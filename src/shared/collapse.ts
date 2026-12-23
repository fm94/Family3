import type { FamilyProject, Union } from './types';
import { displayName, familyKey } from './model';
import { CARD_W, PARTNER_GAP, type FamilyLayout } from './layout';

export { familyKey };

/** One parent set: every union record that lists the same partners, with all of their children. */
export interface ParentFamily {
  /** `familyKey(partnerIds)` — what gets stored in `project.collapsedFamilies`. */
  key: string;
  /** Partner ids in the order of the first union that mentions this family. */
  partnerIds: string[];
  /** Direct children across all union records of this family, in their sibling order. */
  children: string[];
  unionIds: string[];
}

/** Group unions by their parent set. Children recorded in separate unions share one family. */
export function parentFamilies(unions: readonly Union[]): Map<string, ParentFamily> {
  const families = new Map<string, ParentFamily>();
  for (const union of unions) {
    if (union.partners.length === 0) continue;
    const key = familyKey(union.partners);
    let family = families.get(key);
    if (!family) {
      family = { key, partnerIds: [...union.partners], children: [], unionIds: [] };
      families.set(key, family);
    }
    family.unionIds.push(union.id);
    for (const child of union.children) {
      if (!family.children.includes(child)) family.children.push(child);
    }
  }
  return families;
}

/** Keys of all families that currently have at least one child. */
export function foldableFamilyKeys(unions: readonly Union[]): string[] {
  const keys: string[] = [];
  for (const family of parentFamilies(unions).values()) {
    if (family.children.length > 0) keys.push(family.key);
  }
  return keys;
}

/**
 * People folded away by the given parent families: the children of those families, their
 * partners, and every descendant below them — closing a family closes the whole branch.
 */
export function hiddenPeopleFor(
  project: Pick<FamilyProject, 'people' | 'unions'>,
  keys: Iterable<string>,
): Set<string> {
  const hidden = new Set<string>();
  const families = parentFamilies(project.unions);
  const queue: string[] = [];
  const hide = (id: string): void => {
    if (hidden.has(id)) return;
    hidden.add(id);
    queue.push(id);
  };
  for (const key of keys) {
    for (const child of families.get(key)?.children ?? []) hide(child);
  }
  while (queue.length > 0) {
    const id = queue.shift() as string;
    for (const union of project.unions) {
      if (!union.partners.includes(id)) continue;
      // A spouse is part of the same branch, and so are all of their children.
      for (const partner of union.partners) hide(partner);
      for (const child of union.children) hide(child);
    }
  }
  return hidden;
}

/** The collapsed families that currently hide `personId` (empty when the person is visible). */
export function collapsedKeysHiding(
  project: Pick<FamilyProject, 'people' | 'unions' | 'collapsedFamilies'>,
  personId: string,
): string[] {
  const keys = project.collapsedFamilies ?? [];
  if (keys.length === 0) return [];
  const hiding: string[] = [];
  for (const key of keys) {
    if (hiddenPeopleFor(project, [key]).has(personId)) hiding.push(key);
  }
  return hiding;
}

/**
 * The project reduced to what the diagram should show: people in folded branches are removed;
 * unions keep their visible partners (so a folded couple stays a couple with a marriage line)
 * and only lose hidden children. Returns the same object when nothing is folded.
 */
export function visibleProject(project: FamilyProject): FamilyProject {
  const hidden = hiddenPeopleFor(project, project.collapsedFamilies ?? []);
  if (hidden.size === 0) return project;
  const people = project.people.filter((person) => !hidden.has(person.id));
  const unions: Union[] = [];
  for (const union of project.unions) {
    const partners = union.partners.filter((id) => !hidden.has(id));
    if (partners.length === 0) continue;
    const children = union.children.filter((id) => !hidden.has(id));
    const unchanged = partners.length === union.partners.length && children.length === union.children.length;
    unions.push(unchanged ? union : { ...union, partners, children });
  }
  return { ...project, people, unions };
}

/** Fold or unfold the family of this parent set. Returns the same object if nothing changes. */
export function toggleCollapsedFamily(project: FamilyProject, key: string): FamilyProject {
  const current = project.collapsedFamilies ?? [];
  const collapsedFamilies = current.includes(key)
    ? current.filter((entry) => entry !== key)
    : [...current, key];
  return { ...project, collapsedFamilies };
}

/** Unfold the given families (used by "Show all" and when revealing a hidden person). */
export function expandFamilies(project: FamilyProject, keys: Iterable<string>): FamilyProject {
  const drop = new Set(keys);
  const current = project.collapsedFamilies ?? [];
  const next = current.filter((entry) => !drop.has(entry));
  if (next.length === current.length) return project;
  return { ...project, collapsedFamilies: next };
}

/** On-canvas fold button for one parent family, positioned below the parents' cards. */
export interface FamilyToggle {
  key: string;
  partnerIds: string[];
  x: number;
  y: number;
  collapsed: boolean;
  /** People hidden below this family; only meaningful when collapsed. */
  hiddenCount: number;
  /** Tooltip / accessible label. */
  title: string;
}

/**
 * Fold controls for the current diagram: one per parent family whose parents (or remaining
 * parent) are on screen. Expanded families with visible children get a "−" button; folded
 * families whose parents are still visible get a "+N hidden" pill. Families folded inside an
 * already hidden branch get no button until their ancestor opens again.
 */
export function familyToggles(project: FamilyProject, layout: FamilyLayout): FamilyToggle[] {
  const collapsed = new Set(project.collapsedFamilies ?? []);
  const families = parentFamilies(project.unions);
  const byId = new Map(project.people.map((person) => [person.id, person]));
  const nameOf = (id: string): string => {
    const person = byId.get(id);
    return person ? displayName(person) : 'Unknown';
  };
  const toggles: FamilyToggle[] = [];
  for (const family of families.values()) {
    if (family.children.length === 0) continue;
    const isCollapsed = collapsed.has(family.key);
    const cards = family.partnerIds
      .map((id) => layout.people.get(id))
      .filter((card): card is NonNullable<typeof card> => card !== undefined);
    if (cards.length === 0) continue;
    const visibleChildren = family.children.filter((id) => layout.people.has(id)).length;
    if (!isCollapsed && visibleChildren === 0) continue;

    const sorted = [...cards].sort((a, b) => a.x - b.x);
    const bottom = Math.max(...cards.map((card) => card.y + card.height));
    let x: number;
    const left = sorted[0];
    const right = sorted.length === 2 ? sorted[1] : undefined;
    if (
      left &&
      right &&
      Math.abs(left.y - right.y) < 0.5 &&
      Math.abs(right.x - (left.x + CARD_W) - PARTNER_GAP) < 0.5
    ) {
      // Side-by-side couple: sit in the marriage gap, centred like the connector stem.
      x = (left.x + CARD_W + right.x) / 2;
    } else {
      x = cards.reduce((sum, card) => sum + card.centerX, 0) / cards.length;
    }
    const couple = family.partnerIds.map(nameOf).join(' & ');
    const hiddenCount = isCollapsed ? hiddenPeopleFor(project, [family.key]).size : 0;
    toggles.push({
      key: family.key,
      partnerIds: family.partnerIds,
      x,
      y: bottom + 15,
      collapsed: isCollapsed,
      hiddenCount,
      title: isCollapsed
        ? `Show ${hiddenCount} hidden ${hiddenCount === 1 ? 'person' : 'people'} below ${couple}`
        : `Hide the children of ${couple}`,
    });
  }
  return toggles;
}
