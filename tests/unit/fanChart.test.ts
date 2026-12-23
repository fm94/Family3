import { describe, expect, it } from 'vitest';
import { createDemoProject } from '../../src/shared/demo';
import {
  FAN_CHART_HEIGHT,
  FAN_CHART_WIDTH,
  FAN_MAX_GENERATIONS,
  buildAncestorFan,
  renderFanChartSvg,
} from '../../src/shared/fanChart';
import { addChild, addStandalonePerson, createEmptyProject, linkChild } from '../../src/shared/ops';
import type { FamilyProject } from '../../src/shared/types';

const FIXED_DATE = new Date('2026-12-23T12:00:00Z');
const PHOTO = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

describe('ancestor fan chart', () => {
  it('traces both parents, all four grandparents and stops at the available depth', () => {
    const demo = createDemoProject();
    const fan = buildAncestorFan(demo, 'demo_luca');
    expect(fan.generations).toBe(2);
    expect(fan.availableGenerations).toBe(2);
    expect(fan.truncated).toBe(false);
    expect(fan.totalAncestors).toBe(6);
    expect(fan.unknownSlots).toBe(0);
    expect(fan.slots).toHaveLength(2);
    // Father on the left/paternal half, mother on the right/maternal half.
    expect(fan.slots[0]?.map((person) => person?.id)).toEqual(['demo_petr', 'demo_elena']);
    // Gen 2: paternal grandfather, paternal grandmother, maternal grandfather, maternal grandmother.
    expect(fan.slots[1]?.map((person) => person?.id)).toEqual([
      'demo_jiri',
      'demo_marie',
      'demo_giuseppe',
      'demo_rosa',
    ]);
  });

  it('respects an explicit generation limit and reports truncation / empty ancestors', () => {
    const demo = createDemoProject();
    const one = buildAncestorFan(demo, 'demo_luca', { generations: 1 });
    expect(one.generations).toBe(1);
    expect(one.totalAncestors).toBe(2);
    expect(one.truncated).toBe(true);
    expect(one.availableGenerations).toBe(2);
    expect(one.slots).toHaveLength(1);

    const none = buildAncestorFan(demo, 'demo_giuseppe');
    expect(none.generations).toBe(0);
    expect(none.totalAncestors).toBe(0);
    expect(none.unknownSlots).toBe(0);
    expect(none.slots).toHaveLength(0);
    expect(none.truncated).toBe(false);
  });

  it('fills missing parents with null slots only inside the reachable fan and never exceeds the cap', () => {
    const demo = createDemoProject();
    // Matteo's mother has no recorded parents, while his father has two.
    const partial = buildAncestorFan(demo, 'demo_matteo');
    expect(partial.generations).toBe(2);
    expect(partial.totalAncestors).toBe(4);
    expect(partial.unknownSlots).toBe(2);
    expect(partial.slots[1]?.map((person) => person?.id ?? null)).toEqual([
      'demo_giuseppe',
      'demo_rosa',
      null,
      null,
    ]);

    // A single mother occupies the maternal/right slot; the father slot is a dashed unknown.
    let project = createEmptyProject('Single parent fan');
    const mother = addStandalonePerson(project, { givenName: 'Mira', familyName: 'Solo', gender: 'female' });
    project = mother.project;
    const child = addChild(project, mother.personId, null, { givenName: 'Noa', familyName: 'Solo', gender: 'female' });
    project = child.project;
    const single = buildAncestorFan(project, child.personId);
    expect(single.generations).toBe(1);
    expect(single.totalAncestors).toBe(1);
    expect(single.unknownSlots).toBe(1);
    expect(single.slots[0]?.[0]).toBeNull();
    expect(single.slots[0]?.[1]?.id).toBe(mother.personId);

    // A very deep chain is capped at FAN_MAX_GENERATIONS.
    let deep = createEmptyProject('Deep fan');
    const root = addStandalonePerson(deep, { givenName: 'Gen0', familyName: 'Chain', gender: 'male' });
    deep = root.project;
    let currentId = root.personId;
    for (let generation = 1; generation <= FAN_MAX_GENERATIONS + 2; generation += 1) {
      const parent = addStandalonePerson(deep, {
        givenName: `Gen${generation}`,
        familyName: 'Chain',
        gender: 'male',
      });
      deep = parent.project;
      const linked = linkChild(deep, parent.personId, null, currentId);
      deep = linked.project;
      currentId = parent.personId;
    }
    const capped = buildAncestorFan(deep, root.personId);
    expect(capped.generations).toBe(FAN_MAX_GENERATIONS);
    expect(capped.totalAncestors).toBe(FAN_MAX_GENERATIONS);
    expect(capped.availableGenerations).toBeGreaterThan(FAN_MAX_GENERATIONS);
    expect(capped.truncated).toBe(true);
    expect(capped.slots).toHaveLength(FAN_MAX_GENERATIONS);
    expect(capped.slots[0]).toHaveLength(2);
    expect(capped.slots[FAN_MAX_GENERATIONS - 1]).toHaveLength(2 ** FAN_MAX_GENERATIONS);
  });

  it('renders both sides with names, lifespan years, dashed unknowns and deterministic SVG output', () => {
    const demo = createDemoProject();
    const fan = buildAncestorFan(demo, 'demo_luca');
    const rendered = renderFanChartSvg(fan, { exportedAt: FIXED_DATE });
    expect(rendered.width).toBe(FAN_CHART_WIDTH);
    expect(rendered.height).toBe(FAN_CHART_HEIGHT);
    expect(rendered.svg).toContain(`viewBox="0 0 ${FAN_CHART_WIDTH} ${FAN_CHART_HEIGHT}"`);
    expect(rendered.svg).toContain('Ancestors of Luca Novák');
    expect(rendered.svg).toContain('DAD’S SIDE');
    expect(rendered.svg).toContain('MOM’S SIDE');
    expect(rendered.svg).toContain('Dad’s side');
    expect(rendered.svg).toContain('Mom’s side');
    expect(rendered.svg).toContain('Not recorded');
    expect(rendered.svg).toContain('Petr Novák');
    expect(rendered.svg).toContain('Elena Marchetti');
    expect(rendered.svg).toContain('Jiří Novák');
    expect(rendered.svg).toContain('1920 – 1991');
    expect(rendered.svg).toContain('The Marchetti–Novák Family (demo) · 2 generations · 6 ancestors');
    expect(rendered.svg).toContain('Exported 23 December 2026');
    expect(rendered.svg).not.toContain('stroke-dasharray="7 7"');

    const partial = buildAncestorFan(demo, 'demo_matteo');
    const partialSvg = renderFanChartSvg(partial, { exportedAt: FIXED_DATE }).svg;
    // Two dashed unknown-parent wedges for Matteo's mother.
    expect((partialSvg.match(/stroke-dasharray="7 7"/g) ?? []).length).toBe(2);

    const noParents = renderFanChartSvg(buildAncestorFan(demo, 'demo_giuseppe'), { exportedAt: FIXED_DATE }).svg;
    expect(noParents).toContain('No recorded parents yet');
    expect(noParents).toContain('No recorded ancestors yet');
    expect(noParents).toContain('Giuseppe Marchetti');

    const again = renderFanChartSvg(fan, { exportedAt: FIXED_DATE }).svg;
    expect(again).toBe(rendered.svg);
  });

  it('embeds photos on near ancestors and escapes XML special characters', () => {
    const demo = structuredClone(createDemoProject());
    const giuseppe = demo.people.find((person) => person.id === 'demo_giuseppe');
    const luca = demo.people.find((person) => person.id === 'demo_luca');
    if (giuseppe) giuseppe.photo = PHOTO;
    if (luca) luca.photo = PHOTO;
    const fan = buildAncestorFan(demo, 'demo_luca');
    const svg = renderFanChartSvg(fan, { exportedAt: FIXED_DATE }).svg;
    expect(svg).toContain('fan-root-photo');
    expect(svg).toContain('fan-photo-2-2');
    expect((svg.match(/<image /g) ?? []).length).toBeGreaterThanOrEqual(2);
    expect(svg).toContain('preserveAspectRatio="xMidYMid slice"');

    const special = structuredClone(createDemoProject());
    const specialLuca = special.people.find((person) => person.id === 'demo_luca');
    if (specialLuca) specialLuca.givenName = '<Luca & "Co">';
    const specialSvg = renderFanChartSvg(buildAncestorFan(special, 'demo_luca'), { exportedAt: FIXED_DATE }).svg;
    expect(specialSvg).toContain('&lt;Luca &amp; &quot;Co&quot;&gt;');
    expect(specialSvg).not.toContain('<Luca & "Co">');
  });

  it('ignores cycles and malformed duplicate parents without hanging', () => {
    const base = createDemoProject();
    const cycle: FamilyProject = structuredClone(base);
    // Extend the demo with a loop: give Giuseppe a parent who is his own descendant.
    cycle.unions = [
      ...cycle.unions,
      {
        id: 'cycle_u1',
        partners: ['demo_luca'],
        children: ['demo_giuseppe'],
        createdAt: base.createdAt,
      },
    ];
    const fan = buildAncestorFan(cycle, 'demo_luca');
    expect(fan.generations).toBeGreaterThan(0);
    expect(fan.generations).toBeLessThanOrEqual(FAN_MAX_GENERATIONS);
    expect(fan.totalAncestors).toBeGreaterThan(0);
    expect(() => renderFanChartSvg(fan, { exportedAt: FIXED_DATE })).not.toThrow();
  });
});