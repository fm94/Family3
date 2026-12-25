import { describe, expect, it } from 'vitest';
import { createDemoProject } from '../../src/shared/demo';
import { familyNames, filterByFamilyName, matchesFamilyName } from '../../src/shared/filter';
import { buildLayout } from '../../src/shared/layout';
import { displayName } from '../../src/shared/model';

describe('family-name filtering', () => {
  it('lists sorted, deduplicated family names and matches case-insensitively', () => {
    const demo = createDemoProject();
    const names = familyNames(demo);
    expect(names).toContain('Marchetti');
    expect(names).toContain('Novák');
    expect(names).toContain('Bianchi');
    expect(new Set(names.map((name) => name.toLowerCase())).size).toBe(names.length);
    expect([...names].sort((a, b) => a.localeCompare(b))).toEqual(names);
    expect(matchesFamilyName({ familyName: '  Marchetti ' }, 'marchetti')).toBe(true);
    expect(matchesFamilyName({ familyName: 'Novák' }, 'Marchetti')).toBe(false);
    expect(matchesFamilyName({ familyName: '' }, '')).toBe(false);
  });

  it('keeps only matching people, removes spouses with another surname and trims unions', () => {
    const demo = createDemoProject();
    const originalPeople = demo.people.length;
    const originalUnions = demo.unions.length;
    const filtered = filterByFamilyName(demo, 'Marchetti');
    expect(filtered).not.toBe(demo);
    expect(demo.people).toHaveLength(originalPeople);
    expect(demo.unions).toHaveLength(originalUnions);
    expect(filtered.people.length).toBeGreaterThan(0);
    expect(filtered.people.length).toBeLessThan(originalPeople);
    expect(filtered.people.every((person) => person.familyName === 'Marchetti')).toBe(true);
    expect(filtered.people.some((person) => person.givenName === 'Petr')).toBe(false);
    expect(filtered.people.some((person) => person.givenName === 'Sophie')).toBe(false);
    const keptIds = new Set(filtered.people.map((person) => person.id));
    for (const union of filtered.unions) {
      expect(union.partners.length).toBeGreaterThanOrEqual(1);
      expect(union.partners.every((id) => keptIds.has(id))).toBe(true);
      expect(union.children.every((id) => keptIds.has(id))).toBe(true);
      if (union.partners.length === 1) expect(union.children.length).toBeGreaterThan(0);
    }
    // Case-insensitive filtering produces the same view.
    const lower = filterByFamilyName(demo, '  marchetti  ');
    expect(lower.people.map((person) => person.id)).toEqual(filtered.people.map((person) => person.id));
    // The filtered structure lays out cleanly with every layout mode.
    for (const mode of ['generations', 'compact', 'grid', 'center'] as const) {
      const layout = buildLayout(filtered, mode);
      expect(layout.empty).toBe(false);
      expect(layout.people.size).toBe(filtered.people.length);
    }
  });

  it('turns a surviving partner into a single-parent link and drops unions without partners', () => {
    const demo = createDemoProject();
    // Jiří Novák is married to Marie Svobodová; filtering Novák removes Marie but keeps the
    // children, so the union survives as a single-parent link under Jiří.
    const filtered = filterByFamilyName(demo, 'Novák');
    const jiri = filtered.people.find((person) => person.givenName === 'Jiří');
    expect(jiri).toBeDefined();
    expect(filtered.people.some((person) => person.givenName === 'Marie')).toBe(false);
    expect(filtered.people.some((person) => person.givenName === 'Elena')).toBe(false);
    const jiriUnion = filtered.unions.find((union) => union.partners.includes(jiri?.id as string));
    expect(jiriUnion).toBeDefined();
    expect(jiriUnion?.partners).toEqual([jiri?.id]);
    expect((jiriUnion?.children.length ?? 0)).toBeGreaterThan(0);
    expect(jiriUnion?.children.every((id) => filtered.people.some((person) => person.id === id && person.familyName === 'Novák'))).toBe(true);

    // A union whose partners are both filtered out (e.g. Elena Marchetti & Petr Novák when
    // filtering Laurent) must not leave an orphan union behind.
    const laurent = filterByFamilyName(demo, 'Laurent');
    const ids = new Set(laurent.people.map((person) => person.id));
    expect(laurent.people.length).toBeGreaterThan(0);
    for (const union of laurent.unions) {
      expect(union.partners.every((id) => ids.has(id))).toBe(true);
    }
    expect(laurent.people.map((person) => displayName(person))).toContain('Sophie Laurent');
  });

  it('returns the original project when the filter is cleared', () => {
    const demo = createDemoProject();
    expect(filterByFamilyName(demo, null)).toBe(demo);
    expect(filterByFamilyName(demo, '')).toBe(demo);
    expect(filterByFamilyName(demo, '   ')).toBe(demo);
  });
});
