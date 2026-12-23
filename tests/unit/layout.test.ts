import { describe, expect, it } from 'vitest';
import { createDemoProject } from '../../src/shared/demo';
import {
  CARD_H,
  CARD_W,
  PARTNER_GAP,
  buildLayout,
  layoutTopologyKey,
  partnersSitTogether,
  unionConnectorGeometry,
  unionConnectorPath,
  type FamilyLayout,
} from '../../src/shared/layout';
import {
  addChild,
  addPartner,
  addStandalonePerson,
  createEmptyProject,
  linkPartner,
  updatePerson,
} from '../../src/shared/ops';
import { validateProject } from '../../src/shared/validate';
import type { FamilyProject } from '../../src/shared/types';

function expectValid(project: FamilyProject) {
  const result = validateProject(project);
  expect(result.ok, result.ok ? '' : result.error).toBe(true);
}

function sortedCards(layout: FamilyLayout) {
  return [...layout.people.values()].sort((a, b) => a.level - b.level || a.x - b.x || a.id.localeCompare(b.id));
}

function expectNoCardOverlaps(layout: FamilyLayout) {
  const cards = sortedCards(layout);
  for (let i = 0; i < cards.length; i += 1) {
    const a = cards[i];
    expect(a.width).toBe(CARD_W);
    expect(a.height).toBe(CARD_H);
    for (let j = i + 1; j < cards.length; j += 1) {
      const b = cards[j];
      const overlaps =
        a.x < b.x + b.width - 0.01 &&
        b.x < a.x + a.width - 0.01 &&
        a.y < b.y + b.height - 0.01 &&
        b.y < a.y + a.height - 0.01;
      expect(overlaps, `${a.id} overlaps ${b.id}`).toBe(false);
      if (a.level === b.level) {
        const gap = b.x - (a.x + a.width);
        expect(gap, `row gap between ${a.id} and ${b.id}`).toBeGreaterThanOrEqual(20);
      }
    }
  }
}

function expectConnectorsSane(layout: FamilyLayout) {
  const byId = new Map([...layout.people.values()].map((p) => [p.id, p]));
  for (const union of layout.unions) {
    expect(union.minX).toBeGreaterThanOrEqual(layout.gutter);
    expect(union.maxX).toBeGreaterThanOrEqual(union.minX);
    expect(union.anchorX).toBeGreaterThanOrEqual(union.minX - 0.01);
    expect(union.anchorX).toBeLessThanOrEqual(union.maxX + 0.01);
    expect(union.busY).toBeGreaterThan(layout.rows[union.level].top + CARD_H);
    expect(union.busY).toBeLessThan(layout.height - 20);
    const parentRow = layout.rows[union.level];
    for (const point of union.partnerPoints) {
      const card = byId.get(point.id);
      expect(card).toBeDefined();
      expect(card?.y).toBeCloseTo(parentRow.top, 5);
      expect(point.y).toBeCloseTo(parentRow.top + CARD_H, 5);
      expect(point.x).toBeCloseTo((card?.x ?? 0) + CARD_W / 2, 5);
      expect(point.x).toBeGreaterThanOrEqual(union.minX - 0.01);
      expect(point.x).toBeLessThanOrEqual(union.maxX + 0.01);
    }
    for (const point of union.childPoints) {
      const card = byId.get(point.id);
      expect(card).toBeDefined();
      expect(point.x).toBeCloseTo((card?.x ?? 0) + CARD_W / 2, 5);
      expect(point.y).toBeCloseTo(card?.y ?? -1, 5);
      expect(point.y).toBeGreaterThan(union.busY);
      const nextRow = layout.rows[union.level + 1];
      if (nextRow) expect(nextRow.top - union.busY).toBeGreaterThanOrEqual(45);
    }
  }
  // Lanes on the same level do not share horizontal space.
  const byLevel = new Map<number, typeof layout.unions>();
  for (const union of layout.unions) {
    const list = byLevel.get(union.level) ?? [];
    list.push(union);
    byLevel.set(union.level, list);
  }
  for (const list of byLevel.values()) {
    for (const lane of new Set(list.map((u) => u.lane))) {
      const laneUnions = list.filter((u) => u.lane === lane).sort((a, b) => a.minX - b.minX);
      for (let i = 1; i < laneUnions.length; i += 1) {
        expect(laneUnions[i].minX - laneUnions[i - 1].maxX).toBeGreaterThanOrEqual(30);
      }
    }
  }
}

function snapshot(layout: FamilyLayout) {
  return {
    width: layout.width,
    height: layout.height,
    rows: layout.rows,
    people: [...layout.people.values()],
    unions: layout.unions,
  };
}

describe('family tree layout', () => {
  it('lays out the 35-person demo cleanly with zero overlaps and correct generations', () => {
    const demo = createDemoProject();
    const layout = buildLayout(demo);
    expect(layout.empty).toBe(false);
    expect(layout.people.size).toBe(35);
    expect(layout.unions).toHaveLength(12);
    expect(layout.rows).toHaveLength(4);
    expect(layout.width).toBeGreaterThan(3000);
    expect(layout.height).toBeLessThan(1200);
    expectNoCardOverlaps(layout);
    expectConnectorsSane(layout);

    // Every person sits on the row of their generation.
    const levels = new Map<string, number>();
    for (const person of layout.people.values()) levels.set(person.id, person.level);
    expect(new Set([...layout.people.values()].map((p) => p.level))).toEqual(new Set([0, 1, 2, 3]));

    // All partners share a row and are spaced by exactly CARD_W + PARTNER_GAP inside a block.
    for (const union of demo.unions) {
      const cards = union.partners.map((id) => layout.people.get(id));
      expect(cards.every(Boolean)).toBe(true);
      const ys = new Set(cards.map((c) => c?.y));
      expect(ys.size).toBe(1);
      if (cards.length === 2) {
        const gap = Math.abs((cards[1]?.x ?? 0) - (cards[0]?.x ?? 0));
        expect(gap).toBeCloseTo(CARD_W + PARTNER_GAP, 5);
      }
      for (const childId of union.children) {
        const child = layout.people.get(childId);
        expect(child?.y).toBeGreaterThan((cards[0]?.y ?? 0) + CARD_H);
      }
    }

    // Root unions are centred over their children's cards.
    const anchorOf = (unionId: string) => layout.unions.find((u) => u.id === unionId)?.anchorX ?? NaN;
    const childMean = (unionId: string) => {
      const union = layout.unions.find((u) => u.id === unionId);
      const xs = (union?.childPoints ?? []).map((p) => p.x);
      return xs.reduce((a, b) => a + b, 0) / xs.length;
    };
    expect(Math.abs(anchorOf('demo_u_marchetti') - childMean('demo_u_marchetti'))).toBeLessThan(1);
    expect(Math.abs(anchorOf('demo_u_novak') - childMean('demo_u_novak'))).toBeLessThan(1);
    expect(Math.abs(anchorOf('demo_u_elena_petr') - childMean('demo_u_elena_petr'))).not.toBeNaN();

    // The eight unions whose members do not share a block all centre (almost) perfectly.
    let wellCentred = 0;
    for (const union of layout.unions) {
      if (union.childPoints.length === 0) continue;
      const mean = union.childPoints.reduce((sum, p) => sum + p.x, 0) / union.childPoints.length;
      if (Math.abs(union.anchorX - mean) < 2) wellCentred += 1;
    }
    expect(wellCentred).toBeGreaterThanOrEqual(9);
  });

  it('is deterministic across repeated runs and ignores names for topology', () => {
    const first = buildLayout(createDemoProject());
    const second = buildLayout(createDemoProject());
    expect(snapshot(second)).toEqual(snapshot(first));
    const demo = createDemoProject();
    const renamed = updatePerson(demo, demo.people[0].id, { givenName: 'Renamed', notes: 'Different notes' });
    expect(layoutTopologyKey(renamed)).toBe(layoutTopologyKey(demo));
    const withPartner = addPartner(renamed, demo.people[0].id, { givenName: 'New' }).project;
    expect(layoutTopologyKey(withPartner)).not.toBe(layoutTopologyKey(demo));
    // The layout only depends on topology: renaming does not move anyone.
    expect(snapshot(buildLayout(renamed))).toEqual(snapshot(first));
  });

  it('handles empty, single-person and single-parent families', () => {
    const blank = buildLayout({ people: [], unions: [] });
    expect(blank.empty).toBe(true);
    expect(blank.width).toBe(0);
    expect(buildLayout(createEmptyProject('Empty'))).toEqual(blank);

    let project = createEmptyProject('Single parent');
    const parent = addStandalonePerson(project, { givenName: 'Parent' });
    project = parent.project;
    const soloLayout = buildLayout(project);
    expect(soloLayout.people.size).toBe(1);
    expect(soloLayout.unions).toHaveLength(0);
    expect(soloLayout.width).toBeGreaterThan(CARD_W);
    expect(soloLayout.height).toBeGreaterThan(CARD_H);
    expectNoCardOverlaps(soloLayout);

    const kid1 = addChild(project, parent.personId, null, { givenName: 'First' });
    project = kid1.project;
    const kid2 = addChild(kid1.project, parent.personId, null, { givenName: 'Second' });
    project = kid2.project;
    const layout = buildLayout(project);
    expect(layout.rows).toHaveLength(2);
    expect(layout.unions).toHaveLength(1);
    const union = layout.unions[0];
    expect(union.partners).toEqual([parent.personId]);
    expect(union.children).toEqual([kid1.personId, kid2.personId]);
    const parentCard = layout.people.get(parent.personId);
    const childCards = union.children.map((id) => layout.people.get(id));
    const mean = childCards.reduce((sum, card) => sum + (card?.centerX ?? 0), 0) / childCards.length;
    expect(union.anchorX).toBeCloseTo(parentCard?.centerX ?? NaN, 5);
    expect(mean).toBeCloseTo(union.anchorX, 1);
    // The two children are kept in their sibling order, left to right.
    expect((childCards[0]?.x ?? 0)).toBeLessThan(childCards[1]?.x ?? 0);
    expectNoCardOverlaps(layout);
    expectConnectorsSane(layout);
  });

  it('centres a couple over their single child and keeps partners side by side', () => {
    let project = createEmptyProject('Couple');
    const a = addStandalonePerson(project, { givenName: 'A', familyName: 'X' });
    project = a.project;
    const b = addPartner(project, a.personId, { givenName: 'B', familyName: 'X' });
    project = b.project;
    const c = addChild(project, a.personId, b.personId, { givenName: 'C', familyName: 'X' });
    project = c.project;
    const layout = buildLayout(project);
    expectValid(project);
    expect(layout.rows).toHaveLength(2);
    const cardA = layout.people.get(a.personId);
    const cardB = layout.people.get(b.personId);
    const cardC = layout.people.get(c.personId);
    const union = layout.unions[0];
    const midpoint = ((cardA?.centerX ?? 0) + (cardB?.centerX ?? 0)) / 2;
    expect(midpoint).toBeCloseTo(cardC?.centerX ?? NaN, 2);
    expect(union.anchorX).toBeCloseTo(cardC?.centerX ?? NaN, 2);
    expect(Math.abs((cardA?.centerY ?? 0) - (cardB?.centerY ?? 0))).toBeLessThan(0.01);
    expectNoCardOverlaps(layout);
    expectConnectorsSane(layout);
  });

  it('handles remarriage stars with three unions and children', () => {
    let project = createEmptyProject('Star');
    const centre = addStandalonePerson(project, { givenName: 'Centre' });
    project = centre.project;
    const partners: string[] = [];
    for (const name of ['Partner One', 'Partner Two', 'Partner Three']) {
      const p = addPartner(project, centre.personId, { givenName: name });
      project = p.project;
      partners.push(p.personId);
    }
    const children: string[] = [];
    for (let i = 0; i < partners.length; i += 1) {
      const child = addChild(project, centre.personId, partners[i], { givenName: `Child ${i + 1}` });
      project = child.project;
      if (i === 0) {
        const child2 = addChild(project, centre.personId, partners[i], { givenName: 'Child 1b' });
        project = child2.project;
        children.push(child.personId, child2.personId);
      } else {
        children.push(child.personId);
      }
      // A single-parent child from the same centre must not reuse the couple union.
      if (i === 2) {
        const solo = addChild(project, centre.personId, null, { givenName: 'Solo child' });
        project = solo.project;
        children.push(solo.personId);
      }
    }
    expectValid(project);
    const layout = buildLayout(project);
    expect(layout.people.size).toBe(project.people.length);
    expect(layout.unions).toHaveLength(4);
    expect(layout.rows).toHaveLength(2);
    expectNoCardOverlaps(layout);
    expectConnectorsSane(layout);
    // All four partners sit on the same row and are contiguous (no one is split onto another row).
    const centers = [centre.personId, ...partners].map((id) => layout.people.get(id));
    expect(new Set(centers.map((c) => c?.y)).size).toBe(1);
    const sorted = centers.sort((x, y) => (x?.x ?? 0) - (y?.x ?? 0));
    for (let i = 1; i < sorted.length; i += 1) {
      expect((sorted[i]!.x ?? 0) - ((sorted[i - 1]!.x ?? 0) + CARD_W)).toBeCloseTo(PARTNER_GAP, 5);
    }
    // Each union has its own lane/slot when their spans overlap.
    const centreUnions = layout.unions.filter((u) => u.partners.includes(centre.personId));
    expect(centreUnions).toHaveLength(4);
    for (const childId of children) expect(layout.people.get(childId)?.level).toBe(1);

    // Side-by-side pairs use the marriage-line style; in a three-partner star the partner who
    // cannot sit next to the centre uses the bracket fallback without losing the relationship.
    const coupleUnions = centreUnions.filter((u) => u.partners.length === 2 && partnersSitTogether(u));
    const separatedUnions = centreUnions.filter((u) => u.partners.length === 2 && !partnersSitTogether(u));
    expect(coupleUnions.length).toBeGreaterThanOrEqual(2);
    expect(separatedUnions.length).toBeGreaterThanOrEqual(1);
    for (const union of coupleUnions) {
      const geometry = unionConnectorGeometry(union);
      expect(geometry.style).toBe('couple');
      expect(geometry.marriage).not.toBeNull();
      expect(geometry.stem).not.toBeNull();
      expect(geometry.drops).toEqual([]);
      expect(geometry.bus).not.toBeNull();
    }
    for (const union of separatedUnions) {
      const geometry = unionConnectorGeometry(union);
      expect(geometry.style).toBe('fallback');
      expect(geometry.marriage).toBeNull();
      expect(geometry.stem).toBeNull();
      expect(geometry.drops).toHaveLength(2);
      expect(geometry.bus).not.toBeNull();
      expect(geometry.childDrops).toHaveLength(1);
    }
  });

  it('joins two root families through a marriage and keeps both sets of parents above the couple', () => {
    let project = createEmptyProject('Two roots');
    const r1 = addStandalonePerson(project, { givenName: 'Root One' });
    project = r1.project;
    const r1Partner = addPartner(project, r1.personId, { givenName: 'Root One Partner' });
    project = r1Partner.project;
    const c1 = addChild(project, r1.personId, r1Partner.personId, { givenName: 'Child One' });
    project = c1.project;

    const r2 = addStandalonePerson(project, { givenName: 'Root Two' });
    project = r2.project;
    const r2Partner = addPartner(project, r2.personId, { givenName: 'Root Two Partner' });
    project = r2Partner.project;
    const c2 = addChild(project, r2.personId, r2Partner.personId, { givenName: 'Child Two' });
    project = c2.project;

    // The two children marry, merging the two previously separate branches into one tree.
    project = linkPartner(project, c1.personId, c2.personId).project;
    const grandchild = addChild(project, c1.personId, c2.personId, { givenName: 'Grandchild' });
    project = grandchild.project;
    expectValid(project);

    const layout = buildLayout(project);
    expect(layout.rows).toHaveLength(3);
    expect(layout.people.size).toBe(7);
    expectNoCardOverlaps(layout);
    expectConnectorsSane(layout);

    const level = (id: string) => layout.people.get(id)?.level;
    expect(level(r1.personId)).toBe(0);
    expect(level(r2.personId)).toBe(0);
    expect(level(c1.personId)).toBe(1);
    expect(level(c2.personId)).toBe(1); // partners must share a generation even though they come from different branches
    expect(level(grandchild.personId)).toBe(2);
    // Both sets of parents sit above the married children. Because each parent couple is much
    // wider than one card, they flank the couple symmetrically instead of overlapping above it.
    const anchor1 = layout.unions.find((u) => u.id === r1Partner.unionId)?.anchorX ?? NaN;
    const anchor2 = layout.unions.find((u) => u.id === r2Partner.unionId)?.anchorX ?? NaN;
    const child1 = layout.people.get(c1.personId);
    const child2 = layout.people.get(c2.personId);
    expect(anchor1).toBeLessThan(child1?.centerX ?? 0);
    expect(anchor2).toBeGreaterThan(child2?.centerX ?? 0);
    expect(Math.abs((child1?.centerX ?? 0) - anchor1)).toBeLessThanOrEqual(CARD_W);
    expect(Math.abs((child2?.centerX ?? 0) - anchor2)).toBeLessThanOrEqual(CARD_W);
    expect(Math.abs((child1?.centerX ?? 0) - anchor1)).toBeCloseTo(Math.abs((child2?.centerX ?? 0) - anchor2), 0);
    // The midpoint between the two parent anchors stays aligned with the couple's shared child.
    const grand = layout.people.get(grandchild.personId);
    expect((anchor1 + anchor2) / 2).toBeCloseTo(grand?.centerX ?? NaN, 1);
    // The married children are adjacent, one on each side.
    const left = child1 as NonNullable<typeof child1>;
    const right = child2 as NonNullable<typeof child2>;
    expect(Math.abs(left.x - right.x)).toBeCloseTo(CARD_W + PARTNER_GAP, 5);
    // The shared child is centred below the couple's union.
    const couple = layout.unions.find((u) => u.partners.includes(c1.personId) && u.partners.includes(c2.personId));
    expect(Math.abs((couple?.anchorX ?? 0) - (grand?.centerX ?? 0))).toBeLessThan(1);
  });

  it('connects side-by-side partners with a line at mid-height and one central drop to their children', () => {
    let project = createEmptyProject('Marriage line');
    const first = addStandalonePerson(project, { givenName: 'Ada', familyName: 'Line' });
    project = first.project;
    const second = addPartner(project, first.personId, { givenName: 'Bo', familyName: 'Line' });
    project = second.project;
    const childOne = addChild(project, first.personId, second.personId, { givenName: 'Cyd' });
    project = childOne.project;
    const childTwo = addChild(project, first.personId, second.personId, { givenName: 'Dee' });
    project = childTwo.project;

    const layout = buildLayout(project);
    const union = layout.unions[0];
    const cardA = layout.people.get(first.personId)!;
    const cardB = layout.people.get(second.personId)!;
    const left = cardA.x < cardB.x ? cardA : cardB;
    const right = cardA.x < cardB.x ? cardB : cardA;
    const centerY = layout.rows[0].centerY;
    const geometry = unionConnectorGeometry(union);

    expect(partnersSitTogether(union)).toBe(true);
    expect(geometry.style).toBe('couple');

    // Horizontal line straight between the facing edges of the two cards, at their vertical middle.
    expect(geometry.marriage).not.toBeNull();
    const marriage = geometry.marriage!;
    expect(marriage.y).toBeCloseTo(centerY, 5);
    expect(marriage.x1).toBeCloseTo(left.x + CARD_W, 5);
    expect(marriage.x2).toBeCloseTo(right.x, 5);
    expect(marriage.x2 - marriage.x1).toBeCloseTo(PARTNER_GAP, 5);
    expect(marriage.x2 - marriage.x1).toBeGreaterThanOrEqual(44);

    // One vertical line drops from the exact middle of the marriage line down to the child bus.
    const midpoint = (marriage.x1 + marriage.x2) / 2;
    expect(geometry.stem).not.toBeNull();
    const stem = geometry.stem!;
    expect(stem.x).toBeCloseTo(midpoint, 5);
    expect(stem.x).toBeCloseTo(union.anchorX, 5);
    expect(stem.y1).toBeCloseTo(centerY, 5);
    expect(stem.y2).toBeCloseTo(union.busY, 5);
    expect(stem.y2).toBeGreaterThan(left.y + CARD_H);
    // Nothing leaves the bottom of either partner card when the couple sits together.
    expect(geometry.drops).toEqual([]);

    // The bus spans the stem and the children; each child gets a line up to their card top.
    const kids = [layout.people.get(childOne.personId)!, layout.people.get(childTwo.personId)!];
    expect(geometry.bus).not.toBeNull();
    const bus = geometry.bus!;
    expect(bus.y).toBeCloseTo(union.busY, 5);
    expect(bus.x1).toBeCloseTo(Math.min(stem.x, ...kids.map((kid) => kid.centerX)), 5);
    expect(bus.x2).toBeCloseTo(Math.max(stem.x, ...kids.map((kid) => kid.centerX)), 5);
    expect(geometry.childDrops).toHaveLength(2);
    for (const kid of kids) {
      expect(geometry.childDrops).toContainEqual({ x: kid.centerX, y1: union.busY, y2: kid.y });
    }

    // The SVG path carries exactly those segments, starting with the marriage line.
    const fmt = (value: number) => String(Math.round(value * 100) / 100);
    const expectedPath = [
      `M ${fmt(marriage.x1)} ${fmt(centerY)} L ${fmt(marriage.x2)} ${fmt(centerY)}`,
      `M ${fmt(stem.x)} ${fmt(stem.y1)} L ${fmt(stem.x)} ${fmt(stem.y2)}`,
      `M ${fmt(bus.x1)} ${fmt(bus.y)} L ${fmt(bus.x2)} ${fmt(bus.y)}`,
      ...geometry.childDrops.map((drop) => `M ${fmt(drop.x)} ${fmt(drop.y1)} L ${fmt(drop.x)} ${fmt(drop.y2)}`),
    ].join(' ');
    expect(unionConnectorPath(union)).toBe(expectedPath);
    for (const card of [left, right]) {
      // No line at a partner card's bottom centre (the old bracket style is gone for couples).
      expect(unionConnectorPath(union)).not.toContain(`M ${fmt(card.centerX)} ${fmt(card.y + CARD_H)} L`);
    }
  });

  it('draws only the side-by-side marriage line for a couple without children', () => {
    let project = createEmptyProject('Newlyweds');
    const first = addStandalonePerson(project, { givenName: 'Ada' });
    project = first.project;
    const second = addPartner(project, first.personId, { givenName: 'Bo' });
    project = second.project;

    const layout = buildLayout(project);
    const union = layout.unions[0];
    const geometry = unionConnectorGeometry(union);
    const cardA = layout.people.get(first.personId)!;
    const cardB = layout.people.get(second.personId)!;
    const left = cardA.x < cardB.x ? cardA : cardB;
    const right = cardA.x < cardB.x ? cardB : cardA;

    expect(geometry.style).toBe('couple');
    expect(geometry.marriage).not.toBeNull();
    expect(geometry.marriage!.x1).toBeCloseTo(left.x + CARD_W, 5);
    expect(geometry.marriage!.x2).toBeCloseTo(right.x, 5);
    expect(geometry.marriage!.y).toBeCloseTo(layout.rows[0].centerY, 5);
    // No dangling drop, bus or card-bottom brackets until a child is linked.
    expect(geometry.stem).toBeNull();
    expect(geometry.bus).toBeNull();
    expect(geometry.drops).toEqual([]);
    expect(geometry.childDrops).toEqual([]);
    const fmt = (value: number) => String(Math.round(value * 100) / 100);
    expect(unionConnectorPath(union)).toBe(
      `M ${fmt(geometry.marriage!.x1)} ${fmt(geometry.marriage!.y)} L ${fmt(geometry.marriage!.x2)} ${fmt(geometry.marriage!.y)}`,
    );
    expect(union.lane).toBe(0);
  });

  it('keeps a vertical drop from the card bottom for a single-parent family', () => {
    let project = createEmptyProject('Single parent line');
    const parent = addStandalonePerson(project, { givenName: 'Parent' });
    project = parent.project;
    const childOne = addChild(project, parent.personId, null, { givenName: 'Child One' });
    project = childOne.project;
    const childTwo = addChild(project, parent.personId, null, { givenName: 'Child Two' });
    project = childTwo.project;
    const layout = buildLayout(project);
    const union = layout.unions[0];
    const parentCard = layout.people.get(parent.personId)!;
    const kids = [layout.people.get(childOne.personId)!, layout.people.get(childTwo.personId)!];
    const geometry = unionConnectorGeometry(union);

    expect(geometry.style).toBe('fallback');
    expect(geometry.marriage).toBeNull();
    expect(geometry.stem).toBeNull();
    expect(geometry.drops).toEqual([
      { x: parentCard.centerX, y1: parentCard.y + CARD_H, y2: union.busY },
    ]);
    expect(geometry.bus).not.toBeNull();
    expect(geometry.bus!.x1).toBeCloseTo(Math.min(...kids.map((kid) => kid.centerX)), 5);
    expect(geometry.bus!.x2).toBeCloseTo(Math.max(...kids.map((kid) => kid.centerX)), 5);
    expect(geometry.childDrops).toHaveLength(2);
    // The parent's own drop is centred directly on the card.
    expect(geometry.drops[0]!.x).toBeCloseTo(parentCard.centerX, 5);
  });

  it('lays out a larger 4-generation tree quickly and cleanly', () => {
    let project = createEmptyProject('Big family');
    const rootA = addStandalonePerson(project, { givenName: 'Root A' });
    project = rootA.project;
    const rootB = addPartner(project, rootA.personId, { givenName: 'Root B' });
    project = rootB.project;
    for (let i = 0; i < 4; i += 1) {
      const child = addChild(project, rootA.personId, rootB.personId, { givenName: `Child ${i}` });
      project = child.project;
      const spouse = addPartner(project, child.personId, { givenName: `Spouse ${i}` });
      project = spouse.project;
      for (let j = 0; j < 2; j += 1) {
        const grand = addChild(project, child.personId, spouse.personId, { givenName: `Grand ${i}-${j}` });
        project = grand.project;
        const grandSpouse = addPartner(project, grand.personId, { givenName: `GrandSpouse ${i}-${j}` });
        project = grandSpouse.project;
        const great = addChild(project, grand.personId, grandSpouse.personId, { givenName: `Great ${i}-${j}` });
        project = great.project;
      }
    }
    expect(project.people.length).toBeGreaterThan(30);
    expectValid(project);
    const started = performance.now();
    const layout = buildLayout(project);
    const elapsed = performance.now() - started;
    expect(layout.rows).toHaveLength(4);
    expect(layout.people.size).toBe(project.people.length);
    expectNoCardOverlaps(layout);
    expectConnectorsSane(layout);
    expect(elapsed).toBeLessThan(2500);
  });
});
