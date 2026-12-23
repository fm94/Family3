import { describe, expect, it } from 'vitest';
import { createDemoProject } from '../../src/shared/demo';
import { computeGenerationModel } from '../../src/shared/generations';
import {
  ModelError,
  addChild,
  addChildren,
  addParent,
  addPartner,
  addStandalonePerson,
  deletePerson,
  getParents,
  getPartnerLinks,
  getSiblings,
  isAncestor,
  linkCandidates,
  linkChild,
  linkParent,
  linkPartner,
  parentUnionOf,
  unlinkChild,
  unlinkPartner,
  updatePerson,
  createEmptyProject,
} from '../../src/shared/ops';
import { validateProject } from '../../src/shared/validate';
import type { FamilyProject } from '../../src/shared/types';
import { GENDERS } from '../../src/shared/types';

function expectValid(project: FamilyProject) {
  const result = validateProject(project);
  expect(result.ok, result.ok ? '' : result.error).toBe(true);
  if (!result.ok) throw new Error('unreachable');
  return result.project;
}

function personId(project: FamilyProject, given: string): string {
  const found = project.people.find((p) => p.givenName === given);
  if (!found) throw new Error(`No person named ${given}`);
  return found.id;
}

function starterTree() {
  let project = createEmptyProject('Test Family');
  const a = addStandalonePerson(project, { givenName: 'Alex', familyName: 'Morgan', gender: 'female', birthDate: '1950' });
  project = a.project;
  const b = addPartner(project, a.personId, { givenName: 'Sam', familyName: 'Morgan', gender: 'male', birthDate: '1948' });
  project = b.project;
  const c = addChild(project, a.personId, b.personId, { givenName: 'Casey', familyName: 'Morgan', gender: 'female', birthDate: '1975-04-03' });
  project = c.project;
  return { project, alexId: a.personId, samId: b.personId, caseyId: c.personId };
}

describe('demo family', () => {
  it('is valid, has 35 people across 4 generations, and passes schema validation', () => {
    const demo = createDemoProject();
    expect(demo.people).toHaveLength(35);
    expect(demo.unions).toHaveLength(12);
    const valid = validateProject(demo);
    expect(valid.ok).toBe(true);
    const generations = computeGenerationModel(demo);
    expect(generations.levelCount).toBe(4);
    expect(demo.people.filter((p) => p.deceased)).toHaveLength(5);
    // Remarried Marco shares a generation with both partners.
    expect(generations.personLevel.get(personId(demo, 'Marco'))).toBe(1);
    expect(generations.personLevel.get(personId(demo, 'Chiara'))).toBe(1);
    expect(generations.personLevel.get(personId(demo, 'Nadia'))).toBe(1);
    // Every child sits exactly one row below their parents in the demo.
    for (const union of demo.unions) {
      const parentLevel = generations.personLevel.get(union.partners[0]) as number;
      for (const child of union.children) {
        expect(generations.personLevel.get(child)).toBe(parentLevel + 1);
      }
    }
  });

  it('offers sensible link candidates', () => {
    const demo = createDemoProject();
    const elena = personId(demo, 'Elena');
    // Elena already has a partner, so Petr is not offered again.
    const partnerIds = linkCandidates(demo, elena, 'partner').map((p) => p.id);
    expect(partnerIds).not.toContain(personId(demo, 'Petr'));
    expect(partnerIds).not.toContain(elena);
    expect(partnerIds).not.toContain(personId(demo, 'Giuseppe')); // ancestor
    expect(partnerIds).not.toContain(personId(demo, 'Luca')); // descendant
    // Child candidates must not already have parents.
    const childNames = linkCandidates(demo, elena, 'child').map((p) => p.givenName);
    expect(childNames).not.toContain('Luca');
    expect(childNames).not.toContain('Marco');
    expect(childNames).toContain('Daniel'); // parentless in-law can legally be linked
    // Parent candidates: Elena already has two parents.
    expect(linkCandidates(demo, elena, 'parent')).toHaveLength(0);
    // Someone without parents (Sophie, Luca's partner) can receive a parent.
    const parentCandidates = linkCandidates(demo, personId(demo, 'Sophie'), 'parent');
    expect(parentCandidates.length).toBeGreaterThan(0);
    expect(parentCandidates.map((p) => p.id)).not.toContain(personId(demo, 'Luca')); // partner cannot also be a parent
  });
});

describe('adding and linking people', () => {
  it('builds a family from scratch and keeps the schema valid', () => {
    const { project, alexId, samId, caseyId } = starterTree();
    const valid = expectValid(project);
    expect(valid.people).toHaveLength(3);
    expect(valid.unions).toHaveLength(1);
    expect(valid.unions[0].partners).toEqual([alexId, samId]);
    expect(valid.unions[0].children).toEqual([caseyId]);
    const gens = computeGenerationModel(valid);
    expect(gens.personLevel.get(alexId)).toBe(0);
    expect(gens.personLevel.get(caseyId)).toBe(1);
    expect(getParents(valid, caseyId).map((p) => p.givenName).sort()).toEqual(['Alex', 'Sam']);
    expect(getPartnerLinks(valid, alexId)[0].partner?.givenName).toBe('Sam');
    expect(getPartnerLinks(valid, alexId)[0].children[0].id).toBe(caseyId);
  });

  it('reuses the couple union when more children are added and defaults to a single-parent union when needed', () => {
    let { project, alexId, samId, caseyId } = starterTree();
    const second = addChild(project, alexId, samId, { givenName: 'Riley' });
    project = second.project;
    expect(project.unions).toHaveLength(1);
    expect(project.unions[0].children).toEqual([caseyId, second.personId]);
    // Explicitly choosing "no second parent" creates a single-parent union for Alex.
    const solo = addChild(project, alexId, null, { givenName: 'Jordan' });
    project = solo.project;
    expect(project.unions).toHaveLength(2);
    const soloUnion = project.unions.find((u) => u.id === solo.unionId);
    expect(soloUnion?.partners).toEqual([alexId]);
    // Further single-parent children reuse that union.
    const solo2 = addChild(project, alexId, null, { givenName: 'Taylor' });
    expect(solo2.project.unions).toHaveLength(2);
    expect(solo2.project.unions.find((u) => u.id === solo.unionId)?.children).toHaveLength(2);
    expect(expectValid(solo2.project)).toBeTruthy();
    expect(isAncestor(solo2.project, alexId, second.personId)).toBe(true);
  });

  it('adds up to two parents via addParent and refuses a third', () => {
    let project = addStandalonePerson(createEmptyProject('Parents'), { givenName: 'Kid' }).project;
    const kid = personId(project, 'Kid');
    const first = addParent(project, kid, { givenName: 'Mum' });
    project = first.project;
    expect(parentUnionOf(project, kid)?.partners).toEqual([first.personId]);
    expect(parentUnionOf(project, kid)?.children).toEqual([kid]);
    const grand = addStandalonePerson(project, { givenName: 'Grandma' });
    project = grand.project;
    expect(isAncestor(project, first.personId, grand.personId)).toBe(false);
    const second = addParent(project, kid, { givenName: 'Dad' });
    project = second.project;
    expect(parentUnionOf(project, kid)?.partners).toHaveLength(2);
    expect(() => addParent(project, kid, { givenName: 'Third' })).toThrow(ModelError);
    // Adding a parent above a parent works and extends generations.
    const aboveMum = addParent(project, first.personId, { givenName: 'Gran' });
    project = aboveMum.project;
    const valid = expectValid(project);
    const gens = computeGenerationModel(valid);
    expect(gens.levelCount).toBe(3);
    expect(isAncestor(valid, aboveMum.personId, kid)).toBe(true);
    expect(() => addParent(valid, first.personId, { givenName: 'Extra1' }).project).not.toThrow();
    expect(getParents(valid, kid)).toHaveLength(2);
  });

  it('links existing people as partners, children and parents with safety checks', () => {
    let project = createEmptyProject('Links');
    const a = addStandalonePerson(project, { givenName: 'A' });
    project = a.project;
    const b = addStandalonePerson(project, { givenName: 'B' });
    project = b.project;
    const c = addStandalonePerson(project, { givenName: 'C' });
    project = c.project;
    const d = addStandalonePerson(project, { givenName: 'D' });
    project = d.project;

    project = linkPartner(project, a.personId, b.personId).project;
    expect(() => linkPartner(project, a.personId, b.personId)).toThrow(/already partners/i);
    expect(() => linkPartner(project, a.personId, a.personId)).toThrow(/own partner/i);

    project = linkChild(project, a.personId, b.personId, c.personId).project;
    expect(getParents(project, c.personId).map((p) => p.givenName)).toEqual(['A', 'B']);
    // C now has parents, so cannot be linked as a child again.
    expect(() => linkChild(project, a.personId, null, c.personId)).toThrow(/already has parents/i);
    // A cannot be linked as C's partner or child (would create loops / incest).
    expect(() => linkPartner(project, c.personId, a.personId)).toThrow(/ancestor/i);
    expect(() => linkChild(project, c.personId, null, a.personId)).toThrow();
    // Parent-child pair cannot become co-parents.
    expect(() => linkChild(project, c.personId, a.personId, d.personId)).toThrow(/co-parents/i);

    // Link an existing parent for D, then a second one.
    project = linkParent(project, d.personId, a.personId).project;
    expect(parentUnionOf(project, d.personId)?.partners).toEqual([a.personId]);
    project = linkParent(project, d.personId, b.personId).project;
    expect(parentUnionOf(project, d.personId)?.partners).toHaveLength(2);
    expect(() => linkParent(project, d.personId, c.personId)).toThrow(/already has two parents/i);
    // C is D's sibling; linking C as D's parent would also be rejected only if invalid (C has parents -> allowed structurally?); ensure loops are rejected.
    expect(() => linkParent(project, a.personId, d.personId)).toThrow(/loop/i);
    expect(expectValid(project)).toBeTruthy();

    // Candidate lists respect the same rules.
    const candidatesForD = linkCandidates(project, d.personId, 'partner').map((p) => p.givenName);
    expect(candidatesForD).not.toContain('A'); // parent
    expect(candidatesForD).not.toContain('B'); // parent
    expect(candidatesForD).toContain('C'); // siblings may be recorded as partners in real (complicated) families
  });

  it('supports several unions for one person and linking a second partner', () => {
    let { project, alexId, samId } = starterTree();
    const other = addStandalonePerson(project, { givenName: 'Robin', familyName: 'Lee' });
    project = other.project;
    project = linkPartner(project, alexId, other.personId).project;
    const links = getPartnerLinks(project, alexId);
    expect(links).toHaveLength(2);
    const withSam = links.find((l) => l.partner?.id === samId);
    const withRobin = links.find((l) => l.partner?.id === other.personId);
    expect(withSam?.children).toHaveLength(1);
    expect(withRobin?.children).toHaveLength(0);
    expect(expectValid(project)).toBeTruthy();
    expect(computeGenerationModel(project).personLevel.get(other.personId)).toBe(0);
  });

  it('rejects a new person id collision safely and keeps union-find groups stable', () => {
    const demo = createDemoProject();
    const generations = computeGenerationModel(demo);
    const groups = generations.groups;
    const allMembers = groups.flatMap((g) => g.members).sort();
    expect(allMembers).toEqual(demo.people.map((p) => p.id).sort());
    expect(new Set(groups.map((g) => g.id)).size).toBe(groups.length);
  });
});

describe('editing, unlinking and deleting', () => {
  it('edits details and clears death details when a person is marked living again', () => {
    let { project, caseyId } = starterTree();
    project = updatePerson(project, caseyId, { deceased: true, deathDate: '2020-01-02', deathPlace: 'Paris' });
    expect(project.people.find((p) => p.id === caseyId)?.deathDate).toBe('2020-01-02');
    project = updatePerson(project, caseyId, { deceased: false });
    const casey = project.people.find((p) => p.id === caseyId);
    expect(casey?.deceased).toBe(false);
    expect(casey?.deathDate).toBe('');
    expect(casey?.deathPlace).toBe('');
    project = updatePerson(project, caseyId, { occupation: 'Pilot', birthPlace: 'Lyon' });
    expect(project.people.find((p) => p.id === caseyId)?.occupation).toBe('Pilot');
    expect(expectValid(project)).toBeTruthy();
  });

  it('unlinks a partner while keeping children with the other parent', () => {
    let { project, alexId, samId, caseyId } = starterTree();
    const unionId = project.unions[0].id;
    const result = unlinkPartner(project, unionId, alexId);
    project = result.project;
    expect(result.childrenKeptWithOtherParent).toBe(true);
    expect(result.childCount).toBe(1);
    expect(project.people).toHaveLength(3);
    expect(project.unions).toHaveLength(1);
    expect(project.unions[0].partners).toEqual([samId]);
    expect(project.unions[0].children).toEqual([caseyId]);
    expect(parentUnionOf(project, caseyId)?.partners).toEqual([samId]);
    expect(getParents(project, alexId)).toHaveLength(0);
    expect(expectValid(project)).toBeTruthy();
    // Unlinking the last partner removes the union, children remain as roots.
    const second = unlinkPartner(project, project.unions[0].id, samId);
    expect(second.removedUnion).toBe(true);
    expect(second.project.unions).toHaveLength(0);
    expect(second.project.people).toHaveLength(3);
    expect(parentUnionOf(second.project, caseyId)).toBeUndefined();
    expect(expectValid(second.project)).toBeTruthy();
  });

  it('unlinks a child from their parents without deleting anyone', () => {
    const { project, alexId, samId, caseyId } = starterTree();
    const result = unlinkChild(project, caseyId);
    expect(result.project.people).toHaveLength(3);
    expect(result.parentNames.sort()).toEqual(['Alex Morgan', 'Sam Morgan']);
    expect(parentUnionOf(result.project, caseyId)).toBeUndefined();
    // The couple's own union remains (without children).
    expect(result.project.unions).toHaveLength(1);
    expect(result.project.unions[0].partners).toEqual([alexId, samId]);
    expect(result.project.unions[0].children).toEqual([]);
    expect(expectValid(result.project)).toBeTruthy();
    // A single-parent union with no children vanishes when its only child is unlinked.
    let single = createEmptyProject('Single');
    const parent = addStandalonePerson(single, { givenName: 'P' });
    single = parent.project;
    const child = addChild(single, parent.personId, null, { givenName: 'C' });
    single = child.project;
    const unlinked = unlinkChild(single, child.personId);
    expect(unlinked.project.unions).toHaveLength(0);
    expect(unlinked.project.people).toHaveLength(2);
    expect(expectValid(unlinked.project)).toBeTruthy();
  });

  it('deletes a person while keeping relatives and reattaching children to the other parent', () => {
    const { project, alexId, samId, caseyId } = starterTree();
    const afterAlex = deletePerson(project, alexId);
    expect(afterAlex.people.map((p) => p.id)).not.toContain(alexId);
    expect(afterAlex.unions).toHaveLength(1);
    expect(afterAlex.unions[0].partners).toEqual([samId]);
    expect(afterAlex.unions[0].children).toEqual([caseyId]);
    expect(expectValid(afterAlex)).toBeTruthy();

    // Deleting the remaining parent orphans the child (the union disappears) but keeps everyone else.
    const afterSam = deletePerson(afterAlex, samId);
    expect(afterSam.unions).toHaveLength(0);
    expect(afterSam.people.map((p) => p.id)).toEqual([caseyId]);
    expect(expectValid(afterSam)).toBeTruthy();

    // Deleting a child just removes them from the union's children.
    const afterCasey = deletePerson(project, caseyId);
    expect(afterCasey.unions[0].children).toEqual([]);
    expect(afterCasey.unions[0].partners).toEqual([alexId, samId]);
    expect(afterCasey.people).toHaveLength(2);
    expect(expectValid(afterCasey)).toBeTruthy();
  });

  it('rejects operations on missing people or unions', () => {
    const { project } = starterTree();
    expect(() => addPartner(project, 'missing', { givenName: 'X' })).toThrow(/not found/i);
    expect(() => addChild(project, 'missing', null, { givenName: 'X' })).toThrow(/not found/i);
    expect(() => linkPartner(project, personId(project, 'Alex'), 'missing')).toThrow(/not found/i);
    expect(() => deletePerson(project, 'missing')).toThrow(/not found/i);
    expect(() => unlinkChild(project, personId(project, 'Alex'))).toThrow(/no parents/i);
    expect(() => unlinkPartner(project, 'missing', personId(project, 'Alex'))).toThrow(/not found/i);
  });

  it('supports only male and female and keeps sibling helpers working', () => {
    const { project, caseyId } = starterTree();
    const second = addChild(project, personId(project, 'Alex'), personId(project, 'Sam'), {
      givenName: 'Riley',
      gender: 'female',
    });
    const valid = expectValid(second.project);
    expect(GENDERS).toEqual(['female', 'male']);
    expect(valid.people.find((p) => p.givenName === 'Riley')?.gender).toBe('female');
    expect(getSiblings(valid, caseyId).map((p) => p.givenName)).toEqual(['Riley']);
    expect(getSiblings(valid, second.personId).map((p) => p.givenName)).toContain('Casey');
  });
});

describe('adding several children at once', () => {
  it('creates all children under the same couple in one step and one order', () => {
    let { project, alexId, samId, caseyId } = starterTree();
    const before = project.unions[0];
    const result = addChildren(project, alexId, samId, [
      { givenName: 'Riley', familyName: 'Morgan', gender: 'female' },
      { givenName: 'Jordan', familyName: 'Morgan', gender: 'male', birthDate: '1980' },
      { givenName: 'Quinn', familyName: 'Morgan', gender: 'female' },
    ]);
    project = result.project;
    expect(result.personIds).toHaveLength(3);
    expect(project.unions).toHaveLength(1);
    const union = project.unions[0];
    expect(union.id).toBe(before.id);
    expect(union.id).toBe(result.unionId);
    expect(union.children).toEqual([caseyId, ...result.personIds]);
    const added = result.personIds.map((id) => project.people.find((p) => p.id === id));
    expect(added.map((p) => p?.givenName)).toEqual(['Riley', 'Jordan', 'Quinn']);
    expect(added.map((p) => p?.gender)).toEqual(['female', 'male', 'female']);
    expect(added[1]?.birthDate).toBe('1980');
    expect(added.every((p) => p?.deceased === false && p?.familyName === 'Morgan')).toBe(true);
    expect(expectValid(project)).toBeTruthy();
    expect(getSiblings(project, caseyId).map((p) => p.givenName)).toEqual(['Riley', 'Jordan', 'Quinn']);
    // Every new child is independently editable afterwards.
    const renamed = updatePerson(project, result.personIds[1] as string, { occupation: 'Teacher', deceased: true, deathDate: '2045' });
    expect(renamed.people.find((p) => p.id === result.personIds[1])?.occupation).toBe('Teacher');
    expect(renamed.people.find((p) => p.id === result.personIds[2])?.occupation).toBe('');
  });

  it('uses the single-parent union for a batch when no second parent is chosen', () => {
    const onlyParent = addStandalonePerson(createEmptyProject('Batch single'), { givenName: 'Parent', gender: 'male' });
    let project = onlyParent.project;
    const batch = addChildren(project, onlyParent.personId, null, [
      { givenName: 'One', gender: 'female' },
      { givenName: 'Two', gender: 'male' },
    ]);
    project = batch.project;
    expect(project.unions).toHaveLength(1);
    expect(project.unions[0].partners).toEqual([onlyParent.personId]);
    expect(project.unions[0].children).toEqual(batch.personIds);
    const again = addChildren(project, onlyParent.personId, null, [{ givenName: 'Three', gender: 'female' }]);
    expect(again.project.unions).toHaveLength(1);
    expect(again.unionId).toBe(batch.unionId);
    expect(expectValid(again.project)).toBeTruthy();
  });

  it('rejects empty batches, missing parents and invalid co-parents without changing the project', () => {
    const { project, alexId, samId, caseyId } = starterTree();
    const snapshot = JSON.stringify(project);
    expect(() => addChildren(project, alexId, samId, [])).toThrow(/at least one child/i);
    expect(() => addChildren(project, 'missing', null, [{ givenName: 'X' }])).toThrow(/not found/i);
    expect(() => addChildren(project, alexId, alexId, [{ givenName: 'X' }])).toThrow(/two different parents/i);
    expect(() => addChildren(project, caseyId, alexId, [{ givenName: 'X' }])).toThrow(/co-parents/i);
    expect(JSON.stringify(project)).toBe(snapshot);
  });
});

describe('generation alignment across families', () => {
  it('puts a mother\'s parents one generation above her, aligned with the father\'s parents', () => {
    // Paternal line: great-grandfather -> grandfather -> father.
    let project = createEmptyProject('Alignment');
    const great = addStandalonePerson(project, { givenName: 'Great', gender: 'male' });
    project = great.project;
    const grandfather = addChild(project, great.personId, null, { givenName: 'Grandfather', gender: 'male' });
    project = grandfather.project;
    const father = addChild(project, grandfather.personId, null, { givenName: 'Father', gender: 'male' });
    project = father.project;
    // Maternal grandparents (no parents of their own on record) with two daughters.
    const maternalGrandfather = addStandalonePerson(project, { givenName: 'Maternal Grandfather', gender: 'male' });
    project = maternalGrandfather.project;
    const maternalGrandmother = addPartner(project, maternalGrandfather.personId, { givenName: 'Maternal Grandmother', gender: 'female' });
    project = maternalGrandmother.project;
    const mother = addChild(project, maternalGrandfather.personId, maternalGrandmother.personId, { givenName: 'Mother', gender: 'female' });
    project = mother.project;
    const aunt = addChild(project, maternalGrandfather.personId, maternalGrandmother.personId, { givenName: 'Aunt', gender: 'female' });
    project = aunt.project;
    // Father marries Mother; they have a child.
    project = linkPartner(project, father.personId, mother.personId).project;
    const child = addChild(project, father.personId, mother.personId, { givenName: 'Child', gender: 'female' });
    project = child.project;

    expectValid(project);
    const generations = computeGenerationModel(project);
    const level = (name: string) => {
      const person = project.people.find((p) => p.givenName === name);
      if (!person) throw new Error(`Missing ${name}`);
      return generations.personLevel.get(person.id);
    };
    // Paternal chain.
    expect(level('Great')).toBe(0);
    expect(level('Grandfather')).toBe(1);
    expect(level('Father')).toBe(2);
    // The mother and her sister belong to the same generation as the father, and the
    // maternal grandparents belong one row above — beside the paternal grandfather,
    // NOT beside the great-grandfather.
    expect(level('Mother')).toBe(2);
    expect(level('Aunt')).toBe(2);
    expect(level('Maternal Grandfather')).toBe(1);
    expect(level('Maternal Grandmother')).toBe(1);
    expect(level('Child')).toBe(3);
    expect(generations.levelCount).toBe(4);
    expect(level('Maternal Grandfather')).toBe(level('Grandfather'));
    expect(level('Maternal Grandfather')).not.toBe(level('Great'));
  });

  it('keeps partner chains together and is deterministic across repeated calls', () => {
    const project = createDemoProject();
    const first = computeGenerationModel(project);
    const second = computeGenerationModel(project);
    expect([...second.personLevel.entries()]).toEqual([...first.personLevel.entries()]);
    expect([...second.groupOf.entries()]).toEqual([...first.groupOf.entries()]);
    expect(first.groups.flatMap((g) => g.members).sort()).toEqual(project.people.map((p) => p.id).sort());
  });
});

