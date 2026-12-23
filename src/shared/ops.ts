import type { FamilyProject, Person, PersonInput, PersonPatch, Union } from './types';
import { SCHEMA_VERSION } from './types';
import { applyPersonPatch, displayName, makePerson, newId } from './model';

export class ModelError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ModelError';
  }
}

function requirePerson(project: FamilyProject, personId: string, role = 'Person'): Person {
  const person = project.people.find((p) => p.id === personId);
  if (!person) throw new ModelError(`${role} not found.`);
  return person;
}

function nowIso(): string {
  return new Date().toISOString();
}

function makeUnion(partners: string[], children: string[], now: string): Union {
  return { id: newId('u'), partners, children, createdAt: now };
}

function withUpdated(project: FamilyProject, now: string): FamilyProject {
  return { ...project, updatedAt: now };
}

export function parentUnionOf(project: Pick<FamilyProject, 'unions'>, personId: string): Union | undefined {
  return project.unions.find((u) => u.children.includes(personId));
}

export function arePartners(project: Pick<FamilyProject, 'unions'>, a: string, b: string): boolean {
  return project.unions.some((u) => u.partners.includes(a) && u.partners.includes(b));
}

/** True when ancestorId sits somewhere above descendantId through parent links. */
export function isAncestor(project: Pick<FamilyProject, 'unions'>, ancestorId: string, descendantId: string): boolean {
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

export function getParents(project: Pick<FamilyProject, 'people' | 'unions'>, personId: string): Person[] {
  const union = parentUnionOf(project, personId);
  if (!union) return [];
  return union.partners
    .map((id) => project.people.find((p) => p.id === id))
    .filter((p): p is Person => Boolean(p));
}

export interface PartnerLink {
  union: Union;
  partner: Person | null;
  children: Person[];
}

/** Every partnership / single-parent union the person takes part in, with resolved relatives. */
export function getPartnerLinks(project: Pick<FamilyProject, 'people' | 'unions'>, personId: string): PartnerLink[] {
  const byId = new Map(project.people.map((p) => [p.id, p]));
  return project.unions
    .filter((u) => u.partners.includes(personId))
    .map((union) => {
      const otherId = union.partners.find((id) => id !== personId);
      return {
        union,
        partner: otherId ? byId.get(otherId) ?? null : null,
        children: union.children.map((id) => byId.get(id)).filter((p): p is Person => Boolean(p)),
      };
    });
}

export function getChildLinks(
  project: Pick<FamilyProject, 'people' | 'unions'>,
  personId: string,
): Array<{ person: Person; union: Union }> {
  const byId = new Map(project.people.map((p) => [p.id, p]));
  const out: Array<{ person: Person; union: Union }> = [];
  const seen = new Set<string>();
  for (const union of project.unions) {
    if (!union.partners.includes(personId)) continue;
    for (const childId of union.children) {
      if (seen.has(childId)) continue;
      const person = byId.get(childId);
      if (person) {
        seen.add(childId);
        out.push({ person, union });
      }
    }
  }
  return out;
}

export function getSiblings(project: Pick<FamilyProject, 'people' | 'unions'>, personId: string): Person[] {
  const union = parentUnionOf(project, personId);
  if (!union) return [];
  const byId = new Map(project.people.map((p) => [p.id, p]));
  return union.children
    .filter((id) => id !== personId)
    .map((id) => byId.get(id))
    .filter((p): p is Person => Boolean(p));
}

export function createEmptyProject(name: string, description = ''): FamilyProject {
  const now = nowIso();
  return {
    schemaVersion: SCHEMA_VERSION,
    id: newId('fam'),
    name: name.trim().slice(0, 100) || 'Untitled family',
    description: description.slice(0, 600),
    people: [],
    unions: [],
    collapsedFamilies: [],
    createdAt: now,
    updatedAt: now,
    revision: 1,
  };
}

export function addStandalonePerson(
  project: FamilyProject,
  input: PersonInput,
): { project: FamilyProject; personId: string } {
  const now = nowIso();
  const person = makePerson(input, now);
  return {
    project: withUpdated({ ...project, people: [...project.people, person] }, now),
    personId: person.id,
  };
}

/** Create a new person and a new union joining them to `personId` as partners. */
export function addPartner(
  project: FamilyProject,
  personId: string,
  input: PersonInput,
): { project: FamilyProject; personId: string; unionId: string } {
  const anchor = requirePerson(project, personId);
  const now = nowIso();
  const person = makePerson(input, now);
  const union = makeUnion([anchor.id, person.id], [], now);
  return {
    project: withUpdated({ ...project, people: [...project.people, person], unions: [...project.unions, union] }, now),
    personId: person.id,
    unionId: union.id,
  };
}

/** Link two existing people as partners in a fresh union. */
export function linkPartner(
  project: FamilyProject,
  personId: string,
  existingPersonId: string,
): { project: FamilyProject; unionId: string } {
  const anchor = requirePerson(project, personId);
  const other = requirePerson(project, existingPersonId, 'Person to link');
  if (anchor.id === other.id) throw new ModelError('A person cannot be their own partner.');
  if (arePartners(project, anchor.id, other.id)) {
    throw new ModelError(`${displayName(anchor)} and ${displayName(other)} are already partners.`);
  }
  if (isAncestor(project, anchor.id, other.id) || isAncestor(project, other.id, anchor.id)) {
    throw new ModelError('An ancestor and a descendant cannot be linked as partners.');
  }
  const now = nowIso();
  const union = makeUnion([anchor.id, other.id], [], now);
  return {
    project: withUpdated({ ...project, unions: [...project.unions, union] }, now),
    unionId: union.id,
  };
}

interface ResolvedChildUnion {
  unions: Union[];
  unionId: string;
  unionIndex: number;
}

/** Find (or create) the union that should receive a new child for `parentId` + optional co-parent. */
function resolveChildUnion(
  project: FamilyProject,
  parentId: string,
  otherParentId: string | null,
  now: string,
): ResolvedChildUnion {
  const parent = requirePerson(project, parentId, 'Parent');
  if (otherParentId) {
    const other = requirePerson(project, otherParentId, 'Other parent');
    if (other.id === parent.id) throw new ModelError('A child needs two different parents.');
    if (isAncestor(project, parent.id, other.id) || isAncestor(project, other.id, parent.id)) {
      throw new ModelError('An ancestor and a descendant cannot be co-parents.');
    }
    const existing = project.unions.findIndex(
      (u) =>
        u.partners.length === 2 && u.partners.includes(parent.id) && u.partners.includes(other.id),
    );
    if (existing >= 0) return { unions: project.unions, unionId: project.unions[existing].id, unionIndex: existing };
    const union = makeUnion([parent.id, other.id], [], now);
    return { unions: [...project.unions, union], unionId: union.id, unionIndex: project.unions.length };
  }
  const existing = project.unions.findIndex((u) => u.partners.length === 1 && u.partners[0] === parent.id);
  if (existing >= 0) return { unions: project.unions, unionId: project.unions[existing].id, unionIndex: existing };
  const union = makeUnion([parent.id], [], now);
  return { unions: [...project.unions, union], unionId: union.id, unionIndex: project.unions.length };
}

function appendChild(project: FamilyProject, parentId: string, otherParentId: string | null, childId: string, now: string): { project: FamilyProject; unionId: string } {
  const resolved = resolveChildUnion(project, parentId, otherParentId, now);
  const unions = resolved.unions.map((u, index) =>
    index === resolved.unionIndex ? { ...u, children: [...u.children, childId] } : u,
  );
  return { project: withUpdated({ ...project, unions }, now), unionId: resolved.unionId };
}

/** Create one or more children under `parentId` in a single undoable change. */
export function addChildren(
  project: FamilyProject,
  parentId: string,
  otherParentId: string | null,
  inputs: PersonInput[],
): { project: FamilyProject; personIds: string[]; unionId: string } {
  if (inputs.length === 0) throw new ModelError('Add at least one child.');
  requirePerson(project, parentId, 'Parent');
  const now = nowIso();
  // Validate the parent couple / single-parent family before creating anyone.
  const resolved = resolveChildUnion(project, parentId, otherParentId, now);
  const children = inputs.map((input) => makePerson(input, now));
  const childIds = children.map((child) => child.id);
  const unions = resolved.unions.map((u, index) =>
    index === resolved.unionIndex ? { ...u, children: [...u.children, ...childIds] } : u,
  );
  return {
    project: withUpdated({ ...project, people: [...project.people, ...children], unions }, now),
    personIds: childIds,
    unionId: resolved.unionId,
  };
}

/** Create a new child under `parentId` (with an optional second parent, existing or single parent). */
export function addChild(
  project: FamilyProject,
  parentId: string,
  otherParentId: string | null,
  input: PersonInput,
): { project: FamilyProject; personId: string; unionId: string } {
  const result = addChildren(project, parentId, otherParentId, [input]);
  return { project: result.project, personId: result.personIds[0] as string, unionId: result.unionId };
}

/** Link an existing (currently parentless) person as a child under `parentId` + optional co-parent. */
export function linkChild(
  project: FamilyProject,
  parentId: string,
  otherParentId: string | null,
  existingChildId: string,
): { project: FamilyProject; unionId: string } {
  const parent = requirePerson(project, parentId, 'Parent');
  const child = requirePerson(project, existingChildId, 'Person to link');
  const other = otherParentId ? requirePerson(project, otherParentId, 'Other parent') : null;
  if (other && other.id === parent.id) throw new ModelError('A child needs two different parents.');
  if (child.id === parent.id || child.id === other?.id) throw new ModelError('A person cannot be their own parent.');
  if (parentUnionOf(project, child.id)) {
    throw new ModelError(`${displayName(child)} already has parents in this tree. Unlink them first to move them.`);
  }
  if (arePartners(project, child.id, parent.id) || (other && arePartners(project, child.id, other.id))) {
    throw new ModelError('Someone cannot be both a partner and a child in the same family.');
  }
  if (isAncestor(project, child.id, parent.id) || (other && isAncestor(project, child.id, other.id))) {
    throw new ModelError('That link would create a loop in the family tree.');
  }
  const now = nowIso();
  const result = appendChild(project, parent.id, other?.id ?? null, child.id, now);
  return result;
}

/** Create a new person as an additional parent of `childId`. */
export function addParent(
  project: FamilyProject,
  childId: string,
  input: PersonInput,
): { project: FamilyProject; personId: string; unionId: string } {
  const child = requirePerson(project, childId);
  const existing = parentUnionOf(project, child.id);
  if (existing && existing.partners.length >= 2) {
    throw new ModelError(`${displayName(child)} already has two parents.`);
  }
  const now = nowIso();
  const parent = makePerson(input, now);
  if (existing) {
    const unions = project.unions.map((u) =>
      u.id === existing.id ? { ...u, partners: [...u.partners, parent.id] } : u,
    );
    return {
      project: withUpdated({ ...project, people: [...project.people, parent], unions }, now),
      personId: parent.id,
      unionId: existing.id,
    };
  }
  const union = makeUnion([parent.id], [child.id], now);
  return {
    project: withUpdated({ ...project, people: [...project.people, parent], unions: [...project.unions, union] }, now),
    personId: parent.id,
    unionId: union.id,
  };
}

/** Add an existing person as an additional parent of `childId`. */
export function linkParent(
  project: FamilyProject,
  childId: string,
  existingParentId: string,
): { project: FamilyProject; unionId: string } {
  const child = requirePerson(project, childId);
  const parent = requirePerson(project, existingParentId, 'Person to link');
  if (parent.id === child.id) throw new ModelError('A person cannot be their own parent.');
  const existing = parentUnionOf(project, child.id);
  if (existing && existing.partners.length >= 2) throw new ModelError(`${displayName(child)} already has two parents.`);
  if (existing?.partners.includes(parent.id)) throw new ModelError(`${displayName(parent)} is already a parent of ${displayName(child)}.`);
  if (arePartners(project, child.id, parent.id)) {
    throw new ModelError('Someone cannot be both a partner and a parent of the same person.');
  }
  if (isAncestor(project, child.id, parent.id)) {
    throw new ModelError('That link would create a loop in the family tree.');
  }
  for (const coParentId of existing?.partners ?? []) {
    if (isAncestor(project, coParentId, parent.id) || isAncestor(project, parent.id, coParentId)) {
      throw new ModelError('An ancestor and a descendant cannot be co-parents.');
    }
  }
  const now = nowIso();
  if (existing) {
    const unions = project.unions.map((u) => (u.id === existing.id ? { ...u, partners: [...u.partners, parent.id] } : u));
    return { project: withUpdated({ ...project, unions }, now), unionId: existing.id };
  }
  const union = makeUnion([parent.id], [child.id], now);
  return { project: withUpdated({ ...project, unions: [...project.unions, union] }, now), unionId: union.id };
}

export function updatePerson(project: FamilyProject, personId: string, patch: PersonPatch): FamilyProject {
  const person = requirePerson(project, personId);
  const next = applyPersonPatch(person, patch);
  const now = nowIso();
  return withUpdated(
    { ...project, people: project.people.map((p) => (p.id === personId ? next : p)) },
    now,
  );
}

export function renameProject(project: FamilyProject, name: string): FamilyProject {
  const clean = name.trim().slice(0, 100) || 'Untitled family';
  return { ...project, name: clean, updatedAt: nowIso() };
}

/** Remove a person from the tree. Relatives stay; children remain with their other parent when possible. */
export function deletePerson(project: FamilyProject, personId: string): FamilyProject {
  requirePerson(project, personId);
  const now = nowIso();
  const cells: Union[] = [];
  for (const union of project.unions) {
    const partners = union.partners.filter((id) => id !== personId);
    const children = union.children.filter((id) => id !== personId);
    // Childless single-parent unions carry no information; drop them.
    if (partners.length === 0 || (partners.length === 1 && children.length === 0)) continue;
    if (partners.length !== union.partners.length || children.length !== union.children.length) {
      cells.push({ ...union, partners, children });
    } else {
      cells.push(union);
    }
  }
  return withUpdated({ ...project, people: project.people.filter((p) => p.id !== personId), unions: cells }, now);
}

export interface UnlinkPartnerResult {
  project: FamilyProject;
  /** True when children stayed attached to the remaining parent. */
  childrenKeptWithOtherParent: boolean;
  childCount: number;
  removedUnion: boolean;
}

/** Remove a partner from a union while keeping the person in the tree. */
export function unlinkPartner(project: FamilyProject, unionId: string, partnerId: string): UnlinkPartnerResult {
  const union = project.unions.find((u) => u.id === unionId);
  if (!union) throw new ModelError('Relationship not found.');
  if (!union.partners.includes(partnerId)) throw new ModelError('That person is not part of this partnership.');
  const now = nowIso();
  const partners = union.partners.filter((id) => id !== partnerId);
  const children = union.children;
  const keep = partners.length === 1 && children.length > 0;
  const unions = keep
    ? project.unions.map((u) => (u.id === unionId ? { ...u, partners } : u))
    : project.unions.filter((u) => u.id !== unionId);
  return {
    project: withUpdated({ ...project, unions }, now),
    childrenKeptWithOtherParent: keep,
    childCount: children.length,
    removedUnion: !keep,
  };
}

export interface UnlinkChildResult {
  project: FamilyProject;
  parentNames: string[];
}

/** Detach a child from their parent union (and therefore from both parents). */
export function unlinkChild(project: FamilyProject, childId: string): UnlinkChildResult {
  const union = parentUnionOf(project, childId);
  if (!union) throw new ModelError('This person has no parents linked.');
  requirePerson(project, childId);
  const parentNames = union.partners
    .map((id) => project.people.find((p) => p.id === id))
    .filter((p): p is Person => Boolean(p))
    .map((p) => displayName(p));
  const now = nowIso();
  const children = union.children.filter((id) => id !== childId);
  // A single-parent union with no children left carries no information; drop it.
  const keep = !(union.partners.length === 1 && children.length === 0);
  const unions = keep
    ? project.unions.map((u) => (u.id === union.id ? { ...u, children } : u))
    : project.unions.filter((u) => u.id !== union.id);
  return { project: withUpdated({ ...project, unions }, now), parentNames };
}

export type LinkKind = 'partner' | 'child' | 'parent';

/**
 * Existing people who may legally be linked to `anchorId` in the given role.
 * Used by the "Link existing person" tab so users only see valid choices.
 */
export function linkCandidates(
  project: FamilyProject,
  anchorId: string,
  kind: LinkKind,
  otherParentId: string | null = null,
): Person[] {
  const anchor = requirePerson(project, anchorId);
  const existingParentUnion = parentUnionOf(project, anchor.id);
  const other = otherParentId ? project.people.find((p) => p.id === otherParentId) : undefined;

  return project.people
    .filter((candidate) => {
      const id = candidate.id;
      if (id === anchor.id || id === other?.id) return false;
      if (kind === 'partner') {
        if (arePartners(project, anchor.id, id)) return false;
        if (isAncestor(project, anchor.id, id) || isAncestor(project, id, anchor.id)) return false;
        return true;
      }
      if (kind === 'child') {
        if (parentUnionOf(project, id)) return false;
        if (arePartners(project, anchor.id, id)) return false;
        if (other && arePartners(project, other.id, id)) return false;
        if (isAncestor(project, id, anchor.id) || (other && isAncestor(project, id, other.id))) return false;
        // Do not offer someone whose partner would become their parent as well.
        if (project.unions.some((u) => u.partners.includes(id) && (u.partners.includes(anchor.id) || (other && u.partners.includes(other.id))))) {
          return false;
        }
        return true;
      }
      // kind === 'parent'
      if (!existingParentUnion) {
        if (arePartners(project, anchor.id, id)) return false;
        if (isAncestor(project, anchor.id, id)) return false;
        return true;
      }
      if (existingParentUnion.partners.length >= 2) return false;
      if (existingParentUnion.partners.includes(id)) return false;
      if (arePartners(project, anchor.id, id)) return false;
      if (isAncestor(project, anchor.id, id)) return false;
      for (const coParentId of existingParentUnion.partners) {
        if (isAncestor(project, coParentId, id) || isAncestor(project, id, coParentId)) return false;
      }
      return true;
    })
    .sort((a, b) => displayName(a).localeCompare(displayName(b), undefined, { sensitivity: 'base' }));
}
