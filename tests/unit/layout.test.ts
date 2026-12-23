import { describe, expect, it } from 'vitest';
import { createDemoProject } from '../../src/shared/demo';
import {
  buildLayout,
  CARD_H,
  CARD_W,
  PARTNER_GAP,
  SHELF_GAP,
  layoutTopologyKey,
  type FamilyLayout,
  type LayoutPerson,
} from '../../src/shared/layout';
import {
  addChild,
  addChildren,
  addPartner,
  addStandalonePerson,
  createEmptyProject,
  linkPartner,
  renameProject,
  updatePerson,
} from '../../src/shared/ops';
import { validateProject } from '../../src/shared/validate';
import type { FamilyProject } from '../../src/shared/types';

function expectValid(project: FamilyProject): FamilyProject {
  const result = validateProject(project);
  expect(result.ok, result.ok ? '' : result.error).toBe(true);
  if (!result.ok) throw new Error('unreachable');
  return result.project;
}

interface PathSeg {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

interface ParsedPath {
  segments: PathSeg[];
  vertices: Array<{ x: number; y: number }>;
  arcs: number;
}

/** Parses M/L/A connector paths. An arc contributes its chord as a segment and counts as an arc. */
function parsePath(d: string): ParsedPath {
  const tokens = d.trim().length ? d.trim().split(/\s+/) : [];
  const segments: PathSeg[] = [];
  const vertices: Array<{ x: number; y: number }> = [];
  let arcs = 0;
  let cx = 0;
  let cy = 0;
  let i = 0;
  const next = (): number => {
    const value = Number(tokens[i]);
    i += 1;
    return value;
  };
  while (i < tokens.length) {
    const command = tokens[i];
    i += 1;
    if (command === 'M') {
      cx = next();
      cy = next();
      vertices.push({ x: cx, y: cy });
    } else if (command === 'L') {
      const x = next();
      const y = next();
      segments.push({ x1: cx, y1: cy, x2: x, y2: y });
      vertices.push({ x, y });
      cx = x;
      cy = y;
    } else if (command === 'A') {
      i += 5; // rx, ry, x-axis-rotation, large-arc-flag, sweep-flag
      const x = next();
      const y = next();
      arcs += 1;
      segments.push({ x1: cx, y1: cy, x2: x, y2: y });
      vertices.push({ x, y });
      cx = x;
      cy = y;
    } else {
      throw new Error(`Unexpected path command "${command}" in ${d.slice(0, 80)}`);
    }
  }
  return { segments, vertices, arcs };
}

function cardsOf(layout: FamilyLayout): LayoutPerson[] {
  return [...layout.people.values()];
}

function cardOf(project: FamilyProject, layout: FamilyLayout, name: string): LayoutPerson {
  const person = project.people.find((p) => p.givenName === name);
  if (!person) throw new Error(`Missing person ${name}`);
  return layout.people.get(person.id) as LayoutPerson;
}

function expectNoCardOverlap(layout: FamilyLayout): void {
  const cards = cardsOf(layout);
  for (let i = 0; i < cards.length; i += 1) {
    for (let j = i + 1; j < cards.length; j += 1) {
      const a = cards[i];
      const b = cards[j];
      const overlap =
        a.x < b.x + CARD_W - 0.01 &&
        b.x < a.x + CARD_W - 0.01 &&
        a.y < b.y + CARD_H - 0.01 &&
        b.y < a.y + CARD_H - 0.01;
      expect(overlap, `${a.id} overlaps ${b.id}`).toBe(false);
    }
  }
}

function expectInsideCanvas(layout: FamilyLayout): void {
  for (const card of cardsOf(layout)) {
    expect(card.x).toBeGreaterThanOrEqual(0);
    expect(card.y).toBeGreaterThanOrEqual(0);
    expect(card.x + card.width).toBeLessThanOrEqual(layout.width + 0.01);
    expect(card.y + card.height).toBeLessThanOrEqual(layout.height + 0.01);
  }
}

function shelvesOf(layout: FamilyLayout): LayoutPerson[][] {
  const byY = new Map<number, LayoutPerson[]>();
  for (const card of cardsOf(layout)) {
    const key = Math.round(card.y * 100) / 100;
    const list = byY.get(key) ?? [];
    list.push(card);
    byY.set(key, list);
  }
  return [...byY.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([, list]) => list.sort((a, b) => a.x - b.x));
}

function expectCenteredShelves(layout: FamilyLayout): void {
  for (const shelf of shelvesOf(layout)) {
    const left = Math.min(...shelf.map((c) => c.x));
    const right = Math.max(...shelf.map((c) => c.x + CARD_W));
    expect(Math.abs((left + right) / 2 - layout.width / 2)).toBeLessThan(0.6);
  }
}

/** Every routed line must stay clear of every card; endpoints touch card borders only. */
function expectConnectorsClearOfCards(layout: FamilyLayout): void {
  const cards = cardsOf(layout);
  for (const union of layout.unions) {
    const parsed = parsePath(union.connectorPath);
    for (const seg of parsed.segments) {
      const sx1 = Math.min(seg.x1, seg.x2);
      const sx2 = Math.max(seg.x1, seg.x2);
      const sy1 = Math.min(seg.y1, seg.y2);
      const sy2 = Math.max(seg.y1, seg.y2);
      for (const card of cards) {
        const ix1 = card.x + 0.5;
        const ix2 = card.x + CARD_W - 0.5;
        const iy1 = card.y + 0.5;
        const iy2 = card.y + CARD_H - 0.5;
        const overlap = sx1 < ix2 && sx2 > ix1 && sy1 < iy2 && sy2 > iy1;
        expect(
          overlap,
          `${union.id} segment (${seg.x1},${seg.y1})->(${seg.x2},${seg.y2}) crosses ${card.id}`,
        ).toBe(false);
      }
    }
  }
}

function expectConnectorContract(layout: FamilyLayout): void {
  for (const union of layout.unions) {
    expect(union.connectorPath).not.toMatch(/NaN|undefined|Infinity/);
    expect(union.connectorPath.length).toBeGreaterThan(0);
    const parsed = parsePath(union.connectorPath);
    expect(parsed.segments.length).toBeGreaterThan(0);
    // Child drops always finish at the top-centre of every child card.
    const vertexKeys = new Set(parsed.vertices.map((v) => `${v.x.toFixed(1)},${v.y.toFixed(1)}`));
    for (const point of union.childPoints) {
      expect(vertexKeys.has(`${point.x.toFixed(1)},${point.y.toFixed(1)}`), `${union.id} misses child ${point.id}`).toBe(
        true,
      );
    }
    // Each bridge hop is drawn as one arc over the crossed line.
    expect(parsed.arcs).toBe(union.hops.length);
    for (const hop of union.hops) {
      expect(Number.isFinite(hop.x)).toBe(true);
      expect(Number.isFinite(hop.y)).toBe(true);
    }
    // A side-by-side couple's path starts along the marriage line at card centre height.
    if (union.marriage) {
      const first = parsed.segments[0];
      expect(first.y1).toBeCloseTo(union.marriage.y, 2);
      expect(first.y2).toBeCloseTo(union.marriage.y, 2);
      expect(first.x1).toBeCloseTo(union.marriage.x1, 2);
      expect(vertexKeys.has(`${union.marriage.x2.toFixed(1)},${union.marriage.y.toFixed(1)}`)).toBe(true);
    }
  }
}

function fullCheck(project: FamilyProject): FamilyLayout {
  const layout = buildLayout(project);
  expectNoCardOverlap(layout);
  expectInsideCanvas(layout);
  expectCenteredShelves(layout);
  expectConnectorsClearOfCards(layout);
  expectConnectorContract(layout);
  // Generations run strictly top-to-bottom across shelves.
  const cards = cardsOf(layout);
  for (const upper of cards) {
    for (const lower of cards) {
      if (upper.level < lower.level) {
        expect(lower.y - (upper.y + CARD_H)).toBeGreaterThanOrEqual(SHELF_GAP - 0.01);
      }
    }
  }
  return layout;
}

describe('compact centered layout', () => {
  it('lays out the 35-person demo in a compact, centered, printer-friendly composition', () => {
    const project = createDemoProject();
    const layout = fullCheck(project);
    expect(layout.empty).toBe(false);
    expect(layout.people.size).toBe(35);
    expect(layout.rows).toHaveLength(4);
    expect(layout.maxLevel).toBe(3);
    expect(layout.unions).toHaveLength(project.unions.length);

    // The old single-generation-line layout was ~4390 x 1020 and kept growing horizontally.
    expect(layout.width).toBeLessThan(3100);
    expect(layout.width).toBeGreaterThan(1800);
    expect(layout.height).toBeLessThan(1500);
    expect(layout.height).toBeGreaterThan(700);
    const aspect = layout.width / layout.height;
    expect(aspect).toBeGreaterThan(1.4);
    expect(aspect).toBeLessThan(3.2);

    // A generation too wide for one shelf wraps into several centered shelves on the same axis.
    expect(layout.shelfCount).toBeGreaterThan(layout.rows.length);
    expectCenteredShelves(layout);

    // Every person sits on their generation's level, even when the generation spans shelves.
    expect(new Set(cardsOf(layout).map((p) => p.level))).toEqual(new Set([0, 1, 2, 3]));

    // Every side-by-side couple gets the mid-height marriage line between the facing card edges.
    const marriages = layout.unions.filter((u) => u.marriage !== null);
    expect(marriages.length).toBeGreaterThanOrEqual(10);
    for (const union of marriages) {
      const { x1, x2, y } = union.marriage as { x1: number; x2: number; y: number };
      const a = layout.people.get(union.partners[0]) as LayoutPerson;
      const b = layout.people.get(union.partners[1]) as LayoutPerson;
      expect(Math.abs(a.y - b.y)).toBeLessThan(0.01);
      expect(Math.abs(a.centerX - b.centerX)).toBeCloseTo(CARD_W + PARTNER_GAP, 2);
      const left = a.x < b.x ? a : b;
      const right = a.x < b.x ? b : a;
      expect(x1).toBeCloseTo(left.x + CARD_W, 2);
      expect(x2).toBeCloseTo(right.x, 2);
      expect(y).toBeCloseTo(left.y + CARD_H / 2, 2);
      expect(union.anchorX).toBeCloseTo((x1 + x2) / 2, 2);
      // The central drop starts at the marriage line's exact midpoint.
      const stem = parsePath(union.connectorPath).segments.find(
        (s) => Math.abs(s.x1 - s.x2) < 0.01 && Math.abs(s.x1 - union.anchorX) < 0.02 && s.y1 <= y + 0.02,
      );
      expect(stem, `${union.id} is missing its central stem`).toBeDefined();
      expect(Math.min(stem?.y1 ?? 0, stem?.y2 ?? 0)).toBeLessThanOrEqual(y + 0.02);
    }
  });

  it('wraps a very wide generation into multiple centered shelves instead of one long line', () => {
    let project = createEmptyProject('Wide');
    const root = addStandalonePerson(project, { givenName: 'Root', gender: 'male' });
    project = root.project;
    const partner = addPartner(project, root.personId, { givenName: 'Root Partner', gender: 'female' });
    project = partner.project;
    const inputs = Array.from({ length: 12 }, (_, index) => ({
      givenName: `Child ${index + 1}`,
      gender: index % 2 === 0 ? ('male' as const) : ('female' as const),
    }));
    const batch = addChildren(project, root.personId, partner.personId, inputs);
    project = batch.project;
    expectValid(project);
    const layout = fullCheck(project);
    expect(layout.rows).toHaveLength(2);
    expect(layout.shelfCount).toBeGreaterThanOrEqual(2);
    expect(layout.width).toBeLessThanOrEqual(2800);
    expect(layout.height).toBeLessThan(1200);
    expect(layout.people.size).toBe(14);
  });

  it('aligns maternal grandparents with paternal grandparents instead of the great-grandparent row', () => {
    let project = createEmptyProject('Alignment');
    const great = addStandalonePerson(project, { givenName: 'Great', gender: 'male' });
    project = great.project;
    const grandfather = addChild(project, great.personId, null, { givenName: 'Grandfather', gender: 'male' });
    project = grandfather.project;
    const father = addChild(project, grandfather.personId, null, { givenName: 'Father', gender: 'male' });
    project = father.project;

    const maternalGrandfather = addStandalonePerson(project, { givenName: 'MaternalGrandfather', gender: 'male' });
    project = maternalGrandfather.project;
    const maternalGrandmother = addPartner(project, maternalGrandfather.personId, {
      givenName: 'MaternalGrandmother',
      gender: 'female',
    });
    project = maternalGrandmother.project;
    const maternal = addChildren(project, maternalGrandfather.personId, maternalGrandmother.personId, [
      { givenName: 'Mother', gender: 'female' },
      { givenName: 'Aunt', gender: 'female' },
    ]);
    project = maternal.project;
    project = linkPartner(project, father.personId, maternal.personIds[0] as string).project;
    project = addChild(project, father.personId, maternal.personIds[0] as string, {
      givenName: 'Child',
      gender: 'female',
    }).project;
    expectValid(project);

    const layout = fullCheck(project);
    const greatCard = cardOf(project, layout, 'Great');
    const grandfatherCard = cardOf(project, layout, 'Grandfather');
    const maternalGrandfatherCard = cardOf(project, layout, 'MaternalGrandfather');
    const maternalGrandmotherCard = cardOf(project, layout, 'MaternalGrandmother');
    const fatherCard = cardOf(project, layout, 'Father');
    const motherCard = cardOf(project, layout, 'Mother');
    const childCard = cardOf(project, layout, 'Child');

    // The grandparents from both sides share one row: same level and (for this small tree) one shelf.
    expect(grandfatherCard.level).toBe(1);
    expect(maternalGrandfatherCard.level).toBe(1);
    expect(maternalGrandmotherCard.level).toBe(1);
    expect(maternalGrandfatherCard.y).toBeCloseTo(grandfatherCard.y, 2);
    // The great-grandfather stays one generation above them.
    expect(greatCard.level).toBe(0);
    expect(greatCard.y).toBeLessThan(grandfatherCard.y);
    // Parents are together on the next row, child below.
    expect(fatherCard.y).toBeCloseTo(motherCard.y, 2);
    expect(fatherCard.level).toBe(2);
    expect(childCard.level).toBe(3);
    expect(childCard.y).toBeGreaterThan(fatherCard.y);
  });

  it('handles single parents without a marriage line', () => {
    let project = createEmptyProject('Single parent');
    const parent = addStandalonePerson(project, { givenName: 'Parent', gender: 'female' });
    project = parent.project;
    const kids = addChildren(project, parent.personId, null, [
      { givenName: 'Kid One', gender: 'male' },
      { givenName: 'Kid Two', gender: 'female' },
    ]);
    project = kids.project;
    expectValid(project);
    const layout = fullCheck(project);
    expect(layout.unions).toHaveLength(1);
    const union = layout.unions[0];
    expect(union.marriage).toBeNull();
    expect(union.partners).toEqual([parent.personId]);
    // Starts under the parent card (not at a marriage midpoint) and drops to both children.
    const parentCard = layout.people.get(parent.personId) as LayoutPerson;
    expect(union.anchorX).toBeCloseTo(parentCard.centerX, 2);
    const first = parsePath(union.connectorPath).segments[0];
    expect(first.x1).toBeCloseTo(parentCard.centerX, 2);
    expect(Math.min(first.y1, first.y2)).toBeCloseTo(parentCard.y + CARD_H, 2);
    expect(union.childPoints).toHaveLength(2);
    for (const kidId of kids.personIds) {
      expect(layout.people.has(kidId)).toBe(true);
    }
  });

  it('handles a childless couple with only the side-by-side marriage line', () => {
    let project = createEmptyProject('Newlyweds');
    const a = addStandalonePerson(project, { givenName: 'Ada', gender: 'female' });
    project = a.project;
    const b = addPartner(project, a.personId, { givenName: 'Bo', gender: 'male' });
    project = b.project;
    expectValid(project);
    const layout = fullCheck(project);
    expect(layout.unions).toHaveLength(1);
    const union = layout.unions[0];
    expect(union.marriage).not.toBeNull();
    expect(union.children).toHaveLength(0);
    const parsed = parsePath(union.connectorPath);
    // Exactly one segment: the horizontal marriage line between the two cards.
    expect(parsed.segments).toHaveLength(1);
    expect(parsed.segments[0].y1).toBeCloseTo(parsed.segments[0].y2, 5);
    expect(parsed.arcs).toBe(0);
    const cards = [...layout.people.values()].sort((p, q) => p.x - q.x);
    expect(union.marriage?.x1).toBeCloseTo(cards[0].x + CARD_W, 2);
    expect(union.marriage?.x2).toBeCloseTo(cards[1].x, 2);
    // No vertical stem at all.
    expect(parsed.segments.some((s) => Math.abs(s.x1 - s.x2) < 0.01)).toBe(false);
  });

  it('draws a clear bridge arc wherever one connector has to cross another', () => {
    const project = createDemoProject();
    const layout = buildLayout(project);
    const allHops = layout.unions.flatMap((u) => u.hops);
    expect(allHops.length).toBeGreaterThan(0);
    const withHops = layout.unions.filter((u) => u.hops.length > 0);
    expect(withHops.length).toBeGreaterThan(0);
    for (const union of withHops) {
      expect(union.connectorPath).toContain(' A ');
      expect(parsePath(union.connectorPath).arcs).toBe(union.hops.length);
      // Hops are small bridges (radius around 7-14), never giant loops.
      for (const match of union.connectorPath.matchAll(/ A ([\d.]+) /g)) {
        expect(Number(match[1])).toBeGreaterThanOrEqual(5);
        expect(Number(match[1])).toBeLessThanOrEqual(20);
      }
    }
  });

  it('keeps multiple partnerships in one block, including a partner who is not adjacent', () => {
    let project = createEmptyProject('Remarriage');
    const center = addStandalonePerson(project, { givenName: 'Alex', gender: 'female' });
    project = center.project;
    const first = addPartner(project, center.personId, { givenName: 'First', gender: 'male' });
    project = first.project;
    const second = addPartner(project, center.personId, { givenName: 'Second', gender: 'male' });
    project = second.project;
    const third = addPartner(project, center.personId, { givenName: 'Third', gender: 'male' });
    project = third.project;
    // Children belong to the third partnership, which cannot sit side by side in a 4-card block.
    const kids = addChildren(project, center.personId, third.personId, [
      { givenName: 'Kid A', gender: 'female' },
      { givenName: 'Kid B', gender: 'male' },
    ]);
    project = kids.project;
    expectValid(project);
    const layout = fullCheck(project);
    const cards = ['Alex', 'First', 'Second', 'Third'].map((name) => cardOf(project, layout, name));
    // All four partners share one block: one shelf, contiguous positions.
    for (const card of cards) expect(card.y).toBeCloseTo(cards[0].y, 2);
    const sorted = [...cards].sort((a, b) => a.x - b.x);
    for (let i = 1; i < sorted.length; i += 1) {
      expect(sorted[i].x - (sorted[i - 1].x + CARD_W)).toBeCloseTo(PARTNER_GAP, 2);
    }
    const centerCard = cardOf(project, layout, 'Alex');
    const adjacentCount = sorted.filter(
      (card) => card.id !== centerCard.id && Math.abs(card.x - centerCard.x) === CARD_W + PARTNER_GAP,
    ).length;
    expect(adjacentCount).toBeGreaterThanOrEqual(1);

    const withChildren = layout.unions.filter((u) => u.children.length > 0);
    expect(withChildren).toHaveLength(1);
    const union = withChildren[0];
    const partnerCards = union.partners.map((id) => layout.people.get(id) as LayoutPerson);
    const adjacentPartners = Math.abs(partnerCards[0].x - partnerCards[1].x) === CARD_W + PARTNER_GAP;
    if (adjacentPartners) {
      expect(union.marriage).not.toBeNull();
    } else {
      // Non-adjacent co-parents still connect cleanly to both children without touching cards.
      expect(union.marriage).toBeNull();
      expect(parsePath(union.connectorPath).segments.length).toBeGreaterThanOrEqual(3);
    }
    // Nearby childless partnerships keep their side-by-side marriage line (or a valid line).
    for (const other of layout.unions.filter((u) => u.children.length === 0)) {
      expect(other.marriage).not.toBeNull();
      expect(other.marriage?.x2).toBeCloseTo((other.marriage?.x1 ?? 0) + PARTNER_GAP, 2);
      const parsedOther = parsePath(other.connectorPath);
      expect(parsedOther.segments.every((s) => Math.abs(s.y1 - s.y2) < 0.01)).toBe(true);
    }
  });

  it('joins two root families through a marriage and keeps both sets of parents above the couple', () => {
    let project = createEmptyProject('Two roots');
    const r1 = addStandalonePerson(project, { givenName: 'Root One', gender: 'male' });
    project = r1.project;
    const r1Partner = addPartner(project, r1.personId, { givenName: 'Root One Partner', gender: 'female' });
    project = r1Partner.project;
    const c1 = addChild(project, r1.personId, r1Partner.personId, { givenName: 'Child One', gender: 'female' });
    project = c1.project;

    const r2 = addStandalonePerson(project, { givenName: 'Root Two', gender: 'female' });
    project = r2.project;
    const r2Partner = addPartner(project, r2.personId, { givenName: 'Root Two Partner', gender: 'male' });
    project = r2Partner.project;
    const c2 = addChild(project, r2.personId, r2Partner.personId, { givenName: 'Child Two', gender: 'male' });
    project = c2.project;

    // The two children marry, merging the two previously separate branches into one tree.
    project = linkPartner(project, c1.personId, c2.personId).project;
    const grandchild = addChild(project, c1.personId, c2.personId, { givenName: 'Grandchild', gender: 'female' });
    project = grandchild.project;
    expectValid(project);

    const layout = fullCheck(project);
    expect(layout.rows).toHaveLength(3);
    expect(layout.people.size).toBe(7);
    const level = (id: string) => layout.people.get(id)?.level;
    expect(level(r1.personId)).toBe(0);
    expect(level(r2.personId)).toBe(0);
    expect(level(c1.personId)).toBe(1);
    // Partners share a generation even though they come from different branches.
    expect(level(c2.personId)).toBe(1);
    expect(level(grandchild.personId)).toBe(2);

    // Both parent couples are above the married children; the married children are adjacent.
    for (const parentId of [r1.personId, r1Partner.personId, r2.personId, r2Partner.personId]) {
      expect(layout.people.get(parentId)?.y).toBeLessThan((layout.people.get(c1.personId)?.y ?? 0) - CARD_H);
    }
    const child1 = layout.people.get(c1.personId) as LayoutPerson;
    const child2 = layout.people.get(c2.personId) as LayoutPerson;
    expect(Math.abs(child1.x - child2.x)).toBeCloseTo(CARD_W + PARTNER_GAP, 2);
    expect(child1.y).toBeCloseTo(child2.y, 2);
    const couple = layout.unions.find((u) => u.partners.includes(c1.personId) && u.partners.includes(c2.personId));
    expect(couple?.marriage).not.toBeNull();
    // The couple's stem starts at the marriage midpoint and ends at the grandchild's card top.
    const parsed = parsePath(couple?.connectorPath ?? '');
    const grand = layout.people.get(grandchild.personId) as LayoutPerson;
    expect(parsed.vertices.some((v) => Math.abs(v.x - grand.centerX) < 0.02 && Math.abs(v.y - grand.y) < 0.02)).toBe(
      true,
    );
  });

  it('lays out a 4-generation branching family quickly and within the width cap', () => {
    let project = createEmptyProject('Performance');
    const roots = addStandalonePerson(project, { givenName: 'Gen1A', gender: 'male' });
    project = roots.project;
    const rootPartner = addPartner(project, roots.personId, { givenName: 'Gen1B', gender: 'female' });
    project = rootPartner.project;
    const gen2 = addChildren(
      project,
      roots.personId,
      rootPartner.personId,
      [1, 2, 3].map((n) => ({
        givenName: `Gen2-${n}`,
        gender: n % 2 ? ('male' as const) : ('female' as const),
      })),
    );
    project = gen2.project;
    const gen3Ids: string[] = [];
    for (const [index, parentId] of gen2.personIds.entries()) {
      const spouse = addPartner(project, parentId, {
        givenName: `Spouse-${index + 1}`,
        gender: index % 2 ? ('male' as const) : ('female' as const),
      });
      project = spouse.project;
      const kids = addChildren(project, parentId, spouse.personId, [
        { givenName: `Gen3-${index + 1}a`, gender: 'female' },
        { givenName: `Gen3-${index + 1}b`, gender: 'male' },
      ]);
      project = kids.project;
      gen3Ids.push(...kids.personIds);
    }
    // Marry two grandchildren from different branches and add great-grandchildren.
    const spouseForFirst = addPartner(project, gen3Ids[0] as string, { givenName: 'InLaw', gender: 'male' });
    project = spouseForFirst.project;
    project = linkPartner(project, gen3Ids[1] as string, gen3Ids[2] as string).project;
    const gen4a = addChildren(project, gen3Ids[0] as string, spouseForFirst.personId, [
      { givenName: 'Gen4-1', gender: 'female' },
      { givenName: 'Gen4-2', gender: 'male' },
    ]);
    project = gen4a.project;
    const gen4b = addChildren(project, gen3Ids[1] as string, gen3Ids[2] as string, [
      { givenName: 'Gen4-3', gender: 'female' },
      { givenName: 'Gen4-4', gender: 'male' },
    ]);
    project = gen4b.project;
    expectValid(project);
    expect(project.people.length).toBeGreaterThanOrEqual(18);

    const started = performance.now();
    const layout = buildLayout(project);
    const elapsed = performance.now() - started;
    expect(elapsed).toBeLessThan(2500);
    expect(layout.empty).toBe(false);
    expect(layout.rows.length).toBe(4);
    expect(layout.width).toBeLessThanOrEqual(2800);
    expect(layout.height).toBeLessThan(4000);
    fullCheck(project);
  });
});

describe('layout stability and edge cases', () => {
  it('returns the shared empty layout for an empty project', () => {
    const layout = buildLayout(createEmptyProject('Empty'));
    expect(layout.empty).toBe(true);
    expect(layout.people.size).toBe(0);
    expect(layout.unions).toEqual([]);
    expect(layout.width).toBe(0);
    expect(layout.height).toBe(0);
    expect(layout.shelfCount).toBe(0);
    expect(layout.maxLevel).toBe(-1);
  });

  it('lays out a single person on a centered shelf', () => {
    let project = createEmptyProject('Single');
    const p = addStandalonePerson(project, { givenName: 'Solo', gender: 'female' });
    project = p.project;
    const layout = fullCheck(project);
    expect(layout.people.size).toBe(1);
    expect(layout.unions).toHaveLength(0);
    expect(layout.maxLevel).toBe(0);
    expect(layout.rows).toHaveLength(1);
    expect(layout.shelfCount).toBe(1);
    const card = layout.people.get(p.personId) as LayoutPerson;
    expect(card.centerX).toBeCloseTo(layout.width / 2, 2);
    expect(card.y).toBeLessThan(layout.height);
  });

  it('produces identical geometry on repeated calls and ignores non-topology edits', () => {
    const project = createDemoProject();
    const key1 = layoutTopologyKey(project);
    const first = buildLayout(project);
    const second = buildLayout(project);
    expect(second.width).toBe(first.width);
    expect(second.height).toBe(first.height);
    for (const union of first.unions) {
      const again = second.unions.find((u) => u.id === union.id);
      expect(again?.connectorPath).toBe(union.connectorPath);
    }
    const renamed = updatePerson(renameProject(project, 'A new name'), project.people[0]?.id ?? '', {
      givenName: 'Renamed',
      notes: 'Different text should not move cards',
    });
    expect(layoutTopologyKey(renamed)).toBe(key1);
    const afterRename = buildLayout(renamed);
    expect(afterRename.width).toBe(first.width);
    expect([...afterRename.people.entries()].map(([id, p]) => [id, p.x, p.y])).toEqual(
      [...first.people.entries()].map(([id, p]) => [id, p.x, p.y]),
    );

    const extra = addStandalonePerson(project, { givenName: 'Newcomer', gender: 'male' });
    expect(layoutTopologyKey(extra.project)).not.toBe(key1);
    const withNewcomer = buildLayout(extra.project);
    expect(withNewcomer.people.size).toBe(first.people.size + 1);
    expectNoCardOverlap(withNewcomer);
  });
});
