import { describe, expect, it } from 'vitest';
import { createDemoProject } from '../../src/shared/demo';
import {
  FAN_CHART_HEIGHT,
  FAN_CHART_WIDTH,
  FAN_MAX_GENERATIONS,
  FULL_FAN_CHART_HEIGHT,
  FULL_FAN_CHART_WIDTH,
  buildAncestorFan,
  renderFanChartSvg,
  renderFullFanChartSvg,
} from '../../src/shared/fanChart';
import { addChild, addStandalonePerson, createEmptyProject, linkChild, linkPartner } from '../../src/shared/ops';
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

/** A single-parent chain of `depth` ancestors above a focus child (one known ancestor per ring). */
function deepChain(
  depth: number,
  overrides: Record<number, { given: string; family: string }> = {},
): { project: FamilyProject; rootId: string } {
  let project = createEmptyProject('Deep fan');
  const root = addStandalonePerson(project, { givenName: 'Child', familyName: 'Focus', gender: 'female' });
  project = root.project;
  let currentId = root.personId;
  for (let generation = 1; generation <= depth; generation += 1) {
    const custom = overrides[generation];
    const parent = addStandalonePerson(project, {
      givenName: custom?.given ?? `Gen${generation}Given`,
      familyName: custom?.family ?? `Chain${generation}`,
      gender: generation % 2 === 0 ? 'female' : 'male',
    });
    project = parent.project;
    project = linkChild(project, parent.personId, null, currentId).project;
    currentId = parent.personId;
  }
  return { project, rootId: root.personId };
}

/** A complete binary ancestor tree: every slot of every generation in `depth` is filled. */
function fullAncestorTree(depth: number): { project: FamilyProject; rootId: string } {
  let project = createEmptyProject('Binary fan');
  const root = addStandalonePerson(project, { givenName: 'Root', familyName: 'Fan', gender: 'female' });
  project = root.project;
  let frontier = [root.personId];
  for (let generation = 1; generation <= depth; generation += 1) {
    const next: string[] = [];
    for (const childId of frontier) {
      const father = addStandalonePerson(project, {
        givenName: `Fa${generation}`,
        familyName: `Fam${generation}`,
        gender: 'male',
      });
      project = father.project;
      const mother = addStandalonePerson(project, {
        givenName: `Ma${generation}`,
        familyName: `Fam${generation}`,
        gender: 'female',
      });
      project = mother.project;
      project = linkPartner(project, father.personId, mother.personId).project;
      project = linkChild(project, father.personId, mother.personId, childId).project;
      next.push(father.personId, mother.personId);
    }
    frontier = next;
  }
  return { project, rootId: root.personId };
}

describe('ancestor fan chart labels on thin outer wedges', () => {
  it('rotates labels along narrow outer wedges instead of dropping old ancestors', () => {
    const { project, rootId } = deepChain(8);
    const fan = buildAncestorFan(project, rootId);
    expect(fan.generations).toBe(8);
    const svg = renderFanChartSvg(fan, { exportedAt: FIXED_DATE }).svg;
    expect(svg).not.toMatch(/NaN|undefined|Infinity/);

    for (let generation = 1; generation <= 8; generation += 1) {
      // Exactly one label in every ring, including the two outermost rings that used to vanish.
      const groups = svg.match(new RegExp(`data-fan-label="${generation}-\\d+"`, 'g')) ?? [];
      expect(groups, `generation ${generation} has a label`).toHaveLength(1);
    }
    // The eight-generation chain's oldest ancestors are now named on the sheet (a thin wedge
    // shows the full name on one radial line or split over two).
    for (let generation = 5; generation <= 8; generation += 1) {
      const start = svg.indexOf(`data-fan-label="${generation}-`);
      const label = svg.slice(start, start + 900);
      expect(label, `generation ${generation} shows the given name`).toContain(`Gen${generation}Given`);
      expect(label, `generation ${generation} shows the family name`).toContain(`Chain${generation}`);
    }

    // Wide inner wedges keep horizontal labels; thin outer wedges carry a rotation.
    const firstTag = svg.match(/<g [^>]*data-fan-label="1-\d+"[^>]*>/)?.[0] ?? '';
    expect(firstTag).toContain('data-fan-label="1-0"');
    expect(firstTag).not.toContain('data-fan-rotate');
    for (let generation = 5; generation <= 8; generation += 1) {
      const start = svg.indexOf(`data-fan-label="${generation}-`);
      const block = svg.slice(start, start + 900);
      expect(block, `generation ${generation} label is rotated`).toContain('data-fan-rotate="');
      expect(block).toContain('<g transform="translate(');
      expect(block).toContain(' rotate(');
    }
  });

  it('uses the given name alone when the full name would be too thin to read', () => {
    const longFamily = 'Vandenberghe-Montgomery-Worthington-Ashcombe-Blackwood-Carrington';
    const { project, rootId } = deepChain(8, { 7: { given: 'Wilhelmina', family: longFamily } });
    const svg = renderFanChartSvg(buildAncestorFan(project, rootId), { exportedAt: FIXED_DATE }).svg;
    expect(svg).toContain('>Wilhelmina</text>');
    expect(svg).not.toContain('Vandenberghe');
    expect(svg).not.toContain('>Chain7</text>');
    // The short-first-name label still runs along its wedge.
    const tag = svg.match(/<g [^>]*data-fan-label="7-\d+"[^>]*>/)?.[0] ?? '';
    expect(tag).toContain('data-fan-rotate="');
  });

  it('keeps every rotated label upright on both halves of a full binary fan', () => {
    const { project, rootId } = fullAncestorTree(7);
    const fan = buildAncestorFan(project, rootId);
    expect(fan.generations).toBe(7);
    const svg = renderFanChartSvg(fan, { exportedAt: FIXED_DATE }).svg;
    expect(svg).not.toMatch(/NaN|undefined|Infinity/);

    const rotated = [...svg.matchAll(/data-fan-label="(\d+)-(\d+)" data-fan-rotate="(-?[\d.]+)"/g)];
    // Generations 1–4 (span 11.25°+) stay horizontal; 5–7 (2+4+… ) are radial: 32 + 64 + 128 labels.
    expect(rotated).toHaveLength(32 + 64 + 128);

    for (const [, genText, slotText, rotText] of rotated) {
      const generation = Number(genText);
      const slot = Number(slotText);
      const rotation = Number(rotText);
      const count = 2 ** generation;
      const spanDeg = 180 / count;
      const midDeg = 180 + (slot + 0.5) * spanDeg;
      const expected = midDeg < 270 ? midDeg - 180 : midDeg - 360;
      // Expected rotation: 0..90° on Dad's (left) half reading rim-inwards, -90..0° on Mom's half
      // reading outwards — never upside down.
      expect(rotation).toBeCloseTo(expected, 1);
      expect(Math.abs(rotation)).toBeLessThanOrEqual(90);
      expect(midDeg < 270 ? rotation >= 0 : rotation <= 0).toBe(true);
      // Each ancestor is named inside its own label group.
      const start = svg.indexOf(`data-fan-label="${generation}-${slot}"`);
      expect(svg.slice(start, start + 900)).toContain(`Fam${generation}`);
    }
  });

  it('leaves wide fan labels horizontal (the two-generation demo has no rotated labels)', () => {
    const demo = createDemoProject();
    const svg = renderFanChartSvg(buildAncestorFan(demo, 'demo_luca'), { exportedAt: FIXED_DATE }).svg;
    expect(svg).not.toContain('data-fan-rotate');
    expect(svg).toContain('Petr Novák');
    expect(svg).toContain('Elena Marchetti');
    expect(svg).toContain('Giuseppe Marchetti');
  });

  it('renders the full-circle fan with Mom in the upper half and Dad in the lower half', () => {
    const demo = createDemoProject();
    const fan = buildAncestorFan(demo, 'demo_luca');
    const rendered = renderFullFanChartSvg(fan, { exportedAt: FIXED_DATE });
    expect(rendered.width).toBe(FULL_FAN_CHART_WIDTH);
    expect(rendered.height).toBe(FULL_FAN_CHART_HEIGHT);
    expect(rendered.svg).toContain(`viewBox="0 0 ${FULL_FAN_CHART_WIDTH} ${FULL_FAN_CHART_HEIGHT}"`);
    expect(rendered.svg).toContain('FULL-CIRCLE ANCESTOR FAN');
    expect(rendered.svg).toContain('Ancestors of Luca Novák');
    expect(rendered.svg).toContain('MOM’S SIDE · UPPER HALF');
    expect(rendered.svg).toContain('DAD’S SIDE · LOWER HALF');
    expect(rendered.svg).toContain('Full-circle ancestor fan chart for Luca Novák');
    expect(rendered.svg).toContain('Petr Novák');
    expect(rendered.svg).toContain('Elena Marchetti');
    expect(rendered.svg).toContain('Jiří Novák');
    expect(rendered.svg).toContain('Giuseppe Marchetti');
    expect(rendered.svg).not.toMatch(/NaN|undefined|Infinity/);

    const labelPos = (key: string): { x: number; y: number; side: string } => {
      const start = rendered.svg.indexOf(`data-fan-label="${key}"`);
      expect(start).toBeGreaterThanOrEqual(0);
      const tag = rendered.svg.slice(start, start + 240);
      const mx = /data-fan-mid-x="([\d.-]+)"/.exec(tag);
      const my = /data-fan-mid-y="([\d.-]+)"/.exec(tag);
      const side = /data-fan-side="([a-z]+)"/.exec(tag);
      expect(mx).not.toBeNull();
      expect(my).not.toBeNull();
      expect(side).not.toBeNull();
      expect(tag).toContain('data-fan-curve="1"');
      return { x: Number((mx as RegExpExecArray)[1]), y: Number((my as RegExpExecArray)[1]), side: (side as RegExpExecArray)[1] as string };
    };
    const cy = 1120;
    // Generation 1: slot 0 is Dad (lower half), slot 1 is Mom (upper half).
    expect(labelPos('1-0').y).toBeGreaterThan(cy);
    expect(labelPos('1-0').side).toBe('paternal');
    expect(labelPos('1-1').y).toBeLessThan(cy);
    expect(labelPos('1-1').side).toBe('maternal');
    // Generation 2: slots 0/1 are Dad's parents (lower), slots 2/3 are Mom's parents (upper).
    expect(labelPos('2-0').y).toBeGreaterThan(cy);
    expect(labelPos('2-1').y).toBeGreaterThan(cy);
    expect(labelPos('2-2').y).toBeLessThan(cy);
    expect(labelPos('2-3').y).toBeLessThan(cy);
    // Left-to-right order within each half: the father's father is to the left of the father's mother.
    expect(labelPos('2-0').x).toBeLessThan(labelPos('2-1').x);
    expect(labelPos('2-2').x).toBeLessThan(labelPos('2-3').x);
    // Every visible label is curved along the ring, not set horizontally.
    expect(rendered.svg.match(/data-fan-curve="1"/g)?.length ?? 0).toBe(6);
    expect(rendered.svg).toContain('full-fan-arc-1-0-0');
    expect(rendered.svg).toContain('<textPath href="#full-fan-arc-1-0-0" startOffset="50%">Petr Novák</textPath>');
    expect(rendered.svg).toContain('<textPath href="#full-fan-arc-2-2-0" startOffset="50%">Giuseppe Marchetti</textPath>');
    // The curved text paths are real arcs on concentric rings in each half.
    expect((rendered.svg.match(/<path id="full-fan-arc-[^"]+" d="M [\d.-]+ [\d.-]+ A [\d.-]+ [\d.-]+ 0 0 [01] /g) ?? []).length).toBeGreaterThanOrEqual(6);

    // Half the canvas is used by each side, and the other side continues referencing the same slots.
    const partial = buildAncestorFan(demo, 'demo_matteo');
    const partialSvg = renderFullFanChartSvg(partial, { exportedAt: FIXED_DATE }).svg;
    expect((partialSvg.match(/stroke-dasharray="7 7"/g) ?? []).length).toBe(2);
    const noParents = renderFullFanChartSvg(buildAncestorFan(demo, 'demo_giuseppe'), {
      exportedAt: FIXED_DATE,
    }).svg;
    expect(noParents).toContain('No recorded parents yet');
    expect(noParents).not.toContain('MOM’S SIDE · UPPER HALF');
    expect(renderFullFanChartSvg(fan, { exportedAt: FIXED_DATE }).svg).toBe(rendered.svg);
  });

  it('embeds portraits and escapes names in the full-circle fan too', () => {
    const demo = structuredClone(createDemoProject());
    const giuseppe = demo.people.find((person) => person.id === 'demo_giuseppe');
    const luca = demo.people.find((person) => person.id === 'demo_luca');
    if (giuseppe) giuseppe.photo = PHOTO;
    if (luca) {
      luca.photo = PHOTO;
      luca.givenName = '<Luca & "Co">';
    }
    const svg = renderFullFanChartSvg(buildAncestorFan(demo, 'demo_luca'), { exportedAt: FIXED_DATE }).svg;
    expect(svg).toContain('full-fan-root-photo');
    expect(svg).toContain('full-fan-photo-2-2');
    expect((svg.match(/<image /g) ?? []).length).toBeGreaterThanOrEqual(2);
    expect(svg).toContain('&lt;Luca &amp; &quot;Co&quot;&gt;');
    expect(svg).not.toContain('<Luca & "Co">');
  });
});

describe('full-circle ancestor fan labels on deep rings', () => {
  it('flips labels to radial from the sixth generation on so names never wrap', () => {
    const { project, rootId } = deepChain(6, {
      6: { given: 'Bartholomew', family: 'LongSurname' },
    });
    const fan = buildAncestorFan(project, rootId);
    expect(fan.generations).toBe(6);
    const svg = renderFullFanChartSvg(fan, { exportedAt: FIXED_DATE }).svg;
    expect(svg).not.toMatch(/NaN|undefined|Infinity/);
    // Generations 1-5 keep their curved tangential labels.
    for (let generation = 1; generation <= 5; generation += 1) {
      const groups = svg.match(new RegExp(`data-fan-label="${generation}-\\d+"`, 'g')) ?? [];
      expect(groups, `generation ${generation} has one known ancestor`).toHaveLength(1);
      expect(svg).toMatch(new RegExp(`data-fan-label="${generation}-\\d+"[^>]*data-fan-curve="1"`));
    }
    // Generation 6 rotates 90 degrees along the wedge radius.
    const gen6 = svg.match(/data-fan-label="6-\d+"[^>]*data-fan-radial="1"/g) ?? [];
    expect(gen6).toHaveLength(1);
    expect(svg).not.toMatch(/data-fan-label="6-\d+"[^>]*data-fan-curve="1"/);
    const start = svg.indexOf('data-fan-label="6-');
    expect(start).toBeGreaterThanOrEqual(0);
    const group = svg.slice(start, svg.indexOf('</g></g>', start) + 8);
    const rotation = /data-fan-rotate="([\d.-]+)"/.exec(group);
    expect(rotation).not.toBeNull();
    expect(Math.abs(Number((rotation as RegExpExecArray)[1]))).toBeLessThanOrEqual(90);
    // Single-line radial labels: one name text element plus at most one date line.
    expect((group.match(/<text /g) ?? []).length).toBeLessThanOrEqual(2);
    expect(group).not.toContain('<textPath');
    expect(group).toContain('Bartholomew');
    const nameLines = [...group.matchAll(/<text [^>]*>([^<]*)<\/text>/g)]
      .map((match) => match[1] as string)
      .filter((text) => !/^\d/.test(text));
    expect(nameLines).toHaveLength(1);
  });

  it('renders every sixth-generation label radially in a full binary fan', () => {
    const { project, rootId } = fullAncestorTree(6);
    const fan = buildAncestorFan(project, rootId);
    expect(fan.generations).toBe(6);
    const svg = renderFullFanChartSvg(fan, { exportedAt: FIXED_DATE }).svg;
    const radial6 = svg.match(/data-fan-label="6-\d+"[^>]*data-fan-radial="1"/g) ?? [];
    expect(radial6).toHaveLength(64);
    expect(svg).not.toMatch(/data-fan-label="6-\d+"[^>]*data-fan-curve="1"/);
    const curved5 = svg.match(/data-fan-label="5-\d+"[^>]*data-fan-curve="1"/g) ?? [];
    expect(curved5).toHaveLength(32);
    // Rotations stay within [-90, 90] so no radial name is upside down anywhere on the circle.
    const rotations = [...svg.matchAll(/data-fan-label="6-\d+"[^>]*data-fan-rotate="([\d.-]+)"/g)].map((m) => Number(m[1]));
    expect(rotations).toHaveLength(64);
    expect(rotations.every((value) => value >= -90 && value <= 90)).toBe(true);
    expect(new Set(rotations.map((value) => Math.round(value))).size).toBeGreaterThan(6);
    expect(svg).not.toContain('NaN');
  });
});
