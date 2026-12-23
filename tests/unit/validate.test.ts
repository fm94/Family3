import { describe, expect, it } from 'vitest';
import { createDemoProject } from '../../src/shared/demo';
import { createEmptyProject } from '../../src/shared/ops';
import { validateProject, validateProjectName } from '../../src/shared/validate';
import type { FamilyProject } from '../../src/shared/types';

function demo(): FamilyProject {
  return createDemoProject();
}

function errorOf(input: unknown): string {
  const result = validateProject(input);
  expect(result.ok).toBe(false);
  return result.ok ? '' : result.error;
}

describe('project validation', () => {
  it('accepts a full valid project and strips unknown fields', () => {
    const input = JSON.parse(JSON.stringify(demo())) as Record<string, unknown>;
    input.extraTopLevel = 'ignored';
    (input.people as Array<Record<string, unknown>>)[0].extraPersonField = 'ignored';
    const result = validateProject(input);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.project.people).toHaveLength(35);
    expect('extraTopLevel' in result.project).toBe(false);
    expect('extraPersonField' in result.project.people[0]).toBe(false);
    expect(result.project.schemaVersion).toBe(1);
  });

  it('trims names and drops death details for living people', () => {
    const project = createEmptyProject('Trim');
    project.name = '  Trimmed  ';
    project.people.push({
      id: 'p_one',
      givenName: '  Ada  ',
      familyName: '  Lovelace ',
      gender: 'female',
      deceased: false,
      birthDate: ' 1815 ',
      deathDate: '1852',
      birthPlace: ' London ',
      deathPlace: ' London ',
      occupation: ' Mathematician ',
      notes: 'notes',
      photo: '',
      createdAt: new Date().toISOString(),
    });
    const result = validateProject(project);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.project.name).toBe('Trimmed');
    expect(result.project.people[0].givenName).toBe('Ada');
    expect(result.project.people[0].birthDate).toBe('1815');
    expect(result.project.people[0].deathDate).toBe('');
    expect(result.project.people[0].deathPlace).toBe('');
  });

  it('rejects malformed top-level payloads', () => {
    expect(errorOf(null)).toMatch(/object/i);
    expect(errorOf([])).toMatch(/object/i);
    expect(errorOf({})).toMatch(/id/i);
    expect(errorOf({ ...demo(), name: '   ' })).toMatch(/name/i);
    expect(errorOf({ ...demo(), name: 'x'.repeat(101) })).toMatch(/too long/i);
    expect(errorOf({ ...demo(), schemaVersion: 99 })).toMatch(/unsupported/i);
    expect(errorOf({ ...demo(), people: 'nope' })).toMatch(/list/i);
    expect(errorOf({ ...demo(), unions: null })).toMatch(/list/i);
  });

  it('rejects invalid people', () => {
    const base = createEmptyProject('Bad people');
    expect(errorOf({ ...base, people: [{ id: 'p1' }, { id: 'p1' }] })).toMatch(/duplicate person/i);
    expect(errorOf({ ...base, people: [{ id: 'bad id!' }] })).toMatch(/invalid id/i);
    expect(errorOf({ ...base, people: [{ id: 'p1', givenName: 5 }] })).toMatch(/given name/i);
    expect(errorOf({ ...base, people: [{ id: 'p1', givenName: 'x'.repeat(121) }] })).toMatch(/too long/i);
    expect(errorOf({ ...base, people: [{ id: 'p1', notes: 'x'.repeat(5001) }] })).toMatch(/too long/i);
    expect(
      errorOf({
        ...base,
        people: [{ id: 'p1', photo: 'https://example.com/photo.jpg' }],
      }),
    ).toMatch(/invalid photo/i);
    // Non-image data URLs are rejected too.
    expect(errorOf({ ...base, people: [{ id: 'p1', photo: 'data:text/html;base64,PHNjcmlwdD4=' }] })).toMatch(/invalid photo/i);
    // Valid small photo data URL is accepted.
    const ok = validateProject({ ...base, people: [{ id: 'p1', photo: 'data:image/png;base64,iVBORw0KGgo=' }] });
    expect(ok.ok).toBe(true);
    // Only male and female exist; missing sex defaults to female, anything else is rejected.
    const soft = validateProject({ ...base, people: [{ id: 'p1', gender: 'martian', birthDate: 12 }] });
    expect(soft.ok).toBe(false); // birthDate must be text
    const badSex = validateProject({ ...base, people: [{ id: 'p1', gender: 'martian' }] });
    expect(badSex.ok).toBe(false);
    if (!badSex.ok) expect(badSex.error).toMatch(/male or female/i);
    const noSex = validateProject({ ...base, people: [{ id: 'p1', gender: '' }] });
    expect(noSex.ok).toBe(true);
    if (noSex.ok) expect(noSex.project.people[0].gender).toBe('female');
    for (const removed of ['nonbinary', 'unknown', 'other']) {
      expect(validateProject({ ...base, people: [{ id: 'p1', gender: removed }] }).ok).toBe(false);
    }
  });

  it('rejects invalid unions', () => {
    const base = demo();
    expect(errorOf({ ...base, unions: 'x' })).toMatch(/list/i);
    expect(errorOf({ ...base, unions: [{ id: 'u1', partners: [], children: [] }] })).toMatch(/one or two partners/i);
    expect(errorOf({ ...base, unions: [{ id: 'u1', partners: ['demo_elena', 'demo_petr', 'demo_marco'], children: [] }] })).toMatch(/one or two partners/i);
    expect(errorOf({ ...base, unions: [{ id: 'u1', partners: ['demo_elena', 'demo_elena'], children: [] }] })).toMatch(/same partner twice/i);
    expect(errorOf({ ...base, unions: [{ id: 'u1', partners: ['ghost'], children: [] }] })).toMatch(/does not exist/i);
    expect(errorOf({ ...base, unions: [{ id: 'u1', partners: ['demo_elena'], children: ['ghost'] }] })).toMatch(/does not exist/i);
    expect(errorOf({ ...base, unions: [{ id: 'u1', partners: ['demo_elena'], children: ['demo_elena'] }] })).toMatch(/their own parent/i);
    expect(errorOf({ ...base, unions: [{ id: 'u1', partners: ['demo_elena'], children: ['demo_luca', 'demo_luca'] }] })).toMatch(/same child twice/i);
    expect(errorOf({ ...base, unions: [{ id: 'u1', partners: ['demo_elena'], children: [] }, { id: 'u1', partners: ['demo_marco'], children: [] }] })).toMatch(/duplicate union/i);
    // A child cannot belong to two families at once.
    const secondParent = {
      id: 'u_extra',
      partners: ['demo_marco'],
      children: ['demo_luca'],
      createdAt: new Date().toISOString(),
    };
    expect(errorOf({ ...base, unions: [...base.unions, secondParent] })).toMatch(/more than one family/i);
  });

  it('rejects ancestry loops and ancestor/descendant partnerships', () => {
    const base = createEmptyProject('Loops');
    const people = ['a', 'b'].map((id) => ({
      id,
      givenName: id.toUpperCase(),
      familyName: '',
      gender: 'female',
      deceased: false,
      birthDate: '',
      deathDate: '',
      birthPlace: '',
      deathPlace: '',
      occupation: '',
      notes: '',
      photo: '',
      createdAt: new Date().toISOString(),
    }));
    const unions = [
      { id: 'u1', partners: ['a'], children: ['b'], createdAt: new Date().toISOString() },
      { id: 'u2', partners: ['b'], children: ['a'], createdAt: new Date().toISOString() },
    ];
    expect(errorOf({ ...base, people, unions })).toMatch(/loop/i);

    // Elena is an ancestor of Luca; making them partners is rejected.
    const demoProject = demo();
    const incest = {
      ...demoProject,
      unions: [
        ...demoProject.unions,
        { id: 'u_bad', partners: ['demo_elena', 'demo_luca'], children: [], createdAt: new Date().toISOString() },
      ],
    };
    expect(errorOf(incest)).toMatch(/partners and ancestor/i);

    // A person cannot have two parent unions even if each is individually valid.
    const twoParents = {
      ...demoProject,
      unions: [
        ...demoProject.unions,
        { id: 'u_other', partners: ['demo_marco'], children: ['demo_luca'], createdAt: new Date().toISOString() },
      ],
    };
    expect(errorOf(twoParents)).toMatch(/more than one family/i);
  });

  it('validates names used by rename and create endpoints', () => {
    expect(validateProjectName('The Rossi Family')).toBe('The Rossi Family');
    expect(validateProjectName('  padded  ')).toBe('padded');
    expect(validateProjectName('')).toBeNull();
    expect(validateProjectName('x'.repeat(101))).toBeNull();
    expect(validateProjectName(12)).toBeNull();
  });
});