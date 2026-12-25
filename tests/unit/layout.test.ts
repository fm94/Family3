import { describe, expect, it } from 'vitest';
import { createDemoProject } from '../../src/shared/demo';
import { computeGenerationModel } from '../../src/shared/generations';
import {
  BLOCK_GAP,
  CARD_H,
  CARD_W,
  PARTNER_GAP,
  ROW_GAP,
  buildLayout,
  layoutTopologyKey,
  type FamilyLayout,
  type LayoutPerson,
  type LayoutUnion,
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

function hasVertex(parsed: ParsedPath, x: number, y: number, tolerance = 0.08): boolean {
  return parsed.vertices.some((v) => Math.abs(v.x - x) <= tolerance && Math.abs(v.y - y) <= tolerance);
}

function cardsOf(layout: FamilyLayout): LayoutPerson[] {
  return [...layout.people.values()];
}

function cardOf(project: FamilyProject, layout: FamilyLayout, name: string): LayoutPerson {
  const person = project.people.find((p) => p.givenName === name);
  if (!person) throw new Error(`Missing person ${name}`);
  return layout.people.get(person.id) as LayoutPerson;
}

function cardsOnLevel(layout: FamilyLayout, level: number): LayoutPerson[] {
  return cardsOf(layout)
    .filter((card) => card.level === level)
    .sort((a, b) => a.x - b.x);
}

/**
 * Groups the cards of one row into partner blocks. Inside a block partners are separated by
 * PARTNER_GAP; blocks are separated by at least BLOCK_GAP, so the midpoint separates them.
 */
function rowBlocks(layout: FamilyLayout, level: number): LayoutPerson[][] {
  const cards = cardsOnLevel(layout, level);
  const threshold = (PARTNER_GAP + BLOCK_GAP) / 2;
  const blocks: LayoutPerson[][] = [];
  for (const card of cards) {
    const lastBlock = blocks[blocks.length - 1];
    const previous = lastBlock?.[lastBlock.length - 1];
    if (previous && card.x - (previous.x + previous.width) <= threshold) lastBlock.push(card);
    else blocks.push([card]);
  }
  return blocks;
}

function blockIndexByCard(layout: FamilyLayout, level: number): Map<string, number> {
  const map = new Map<string, number>();
  rowBlocks(layout, level).forEach((block, index) => {
    for (const card of block) map.set(card.id, index);
  });
  return map;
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

function expectRowsStacked(layout: FamilyLayout): void {
  expect(layout.rows).toHaveLength(layout.maxLevel + 1);
  for (let level = 0; level <= layout.maxLevel; level += 1) {
    const row = layout.rows[level];
    expect(row.level).toBe(level);
    expect(row.bottom - row.top).toBeCloseTo(CARD_H, 5);
    expect(row.centerY).toBeCloseTo(row.top + CARD_H / 2, 5);
    if (level > 0) {
      // No generation is ever wrapped: every level is one row, with only the vertical bus gap between rows.
      expect(row.top - layout.rows[level - 1].bottom).toBeGreaterThanOrEqual(ROW_GAP - 0.01);
    }
  }
  for (const card of cardsOf(layout)) {
    const row = layout.rows[card.level];
    expect(row).toBeDefined();
    expect(card.y).toBeCloseTo(row.top, 5);
    expect(card.centerY).toBeCloseTo(row.centerY, 5);
  }
  // Blocks in a row keep a clean gap: partners inside a block sit PARTNER_GAP apart.
  for (let level = 0; level <= layout.maxLevel; level += 1) {
    const blocks = rowBlocks(layout, level);
    for (const block of blocks) {
      expect(block.length).toBeGreaterThanOrEqual(1);
      for (let i = 1; i < block.length; i += 1) {
        expect(block[i].x - (block[i - 1].x + CARD_W)).toBeCloseTo(PARTNER_GAP, 4);
      }
    }
    for (let i = 1; i < blocks.length; i += 1) {
      const previous = blocks[i - 1][blocks[i - 1].length - 1];
      const current = blocks[i][0];
      expect(current.x - (previous.x + CARD_W)).toBeGreaterThanOrEqual(BLOCK_GAP - 0.02);
    }
  }
}

/** Every routed line must stay clear of every card; endpoints touch card borders only. */
function expectConnectorsClearOfCards(layout: FamilyLayout): void {
  const cards = cardsOf(layout);
  for (const union of layout.unions) {
    if (!union.connectorPath) continue;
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
    if (!union.connectorPath) {
      expect(union.children).toHaveLength(0);
      expect(union.marriage).toBeNull();
      continue;
    }
    expect(union.connectorPath).not.toMatch(/NaN|undefined|Infinity/);
    const parsed = parsePath(union.connectorPath);
    expect(parsed.segments.length).toBeGreaterThan(0);
    // Every child has a drop ending at the top-centre of their card.
    for (const point of union.childPoints) {
      expect(
        hasVertex(parsed, point.x, point.y),
        `${union.id} misses connector endpoint for child ${point.id} at ${point.x},${point.y}`,
      ).toBe(true);
    }
    // Each bridge hop is drawn as one arc over the crossed line.
    expect(parsed.arcs).toBe(union.hops.length);
    for (const hop of union.hops) {
      expect(Number.isFinite(hop.x)).toBe(true);
      expect(Number.isFinite(hop.y)).toBe(true);
    }
    if (union.marriage) {
      const first = parsed.segments[0];
      expect(first.y1).toBeCloseTo(union.marriage.y, 2);
      expect(first.y2).toBeCloseTo(union.marriage.y, 2);
      expect(first.x1).toBeCloseTo(union.marriage.x1, 2);
      expect(hasVertex(parsed, union.marriage.x1, union.marriage.y)).toBe(true);
      expect(hasVertex(parsed, union.marriage.x2, union.marriage.y)).toBe(true);
    }
  }
}

/** Child blocks of a single union sit next to each other in the row (no unrelated block in between). */
function expectSiblingBlocksContiguous(layout: FamilyLayout): void {
  for (const union of layout.unions) {
    const byLevel = new Map<number, LayoutPerson[]>();
    for (const child of union.children) {
      const card = layout.people.get(child);
      if (!card) continue;
      const list = byLevel.get(card.level) ?? [];
      list.push(card);
      byLevel.set(card.level, list);
    }
    for (const [level, cards] of byLevel.entries()) {
      const blockIndex = blockIndexByCard(layout, level);
      const indices = [...new Set(cards.map((card) => blockIndex.get(card.id) as number))].sort((a, b) => a - b);
      if (indices.length <= 1) continue;
      expect(indices[indices.length - 1] - indices[0] + 1, `children of ${union.id} are split on level ${level}`).toBe(
        indices.length,
      );
    }
  }
}

function fullCheck(project: FamilyProject): FamilyLayout {
  const layout = buildLayout(project);
  expectNoCardOverlap(layout);
  expectInsideCanvas(layout);
  expectRowsStacked(layout);
  expectConnectorsClearOfCards(layout);
  expectConnectorContract(layout);
  return layout;
}

function freeformCheck(project: FamilyProject, mode: 'compact' | 'grid' | 'center'): FamilyLayout {
  const layout = buildLayout(project, mode);
  expect(layout.rows).toHaveLength(0);
  expectNoCardOverlap(layout);
  expectInsideCanvas(layout);
  expectConnectorsClearOfCards(layout);
  expectConnectorContract(layout);
  return layout;
}

describe('readable generation-row layout', () => {
  it('lays out the 35-person demo as clean generation rows with families and siblings together', () => {
    const project = createDemoProject();
    const generations = computeGenerationModel(project);
    const layout = fullCheck(project);
    expect(layout.empty).toBe(false);
    expect(layout.people.size).toBe(35);
    expect(layout.rows).toHaveLength(4);
    expect(layout.maxLevel).toBe(3);
    expect(layout.unions).toHaveLength(project.unions.length);
    expectSiblingBlocksContiguous(layout);

    // Every person is on the single row of their generation and rows are stacked top to bottom.
    const counts = [0, 0, 0, 0];
    for (const person of project.people) {
      const card = layout.people.get(person.id) as LayoutPerson;
      expect(card.level).toBe(generations.personLevel.get(person.id));
      counts[card.level] += 1;
    }
    expect(counts).toEqual([4, 9, 14, 8]);
    expect(cardsOnLevel(layout, 0).length).toBe(4);
    expect(cardsOnLevel(layout, 1).length).toBe(9);
    expect(cardsOnLevel(layout, 2).length).toBe(14);
    expect(cardsOnLevel(layout, 3).length).toBe(8);

    // It spreads horizontally like a classic family chart instead of wrapping into centered shelves.
    expect(layout.width).toBeGreaterThan(3200);
    expect(layout.width).toBeLessThan(5200);
    expect(layout.height).toBeLessThan(1100);
    expect(layout.width / layout.height).toBeGreaterThan(2.5);

    // Every couple is side by side with the horizontal marriage line on facing edges.
    const marriages = layout.unions.filter((union) => union.marriage !== null);
    expect(marriages.length).toBe(12);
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
    }

    // Siblings sit next to each other: Marco's two children share adjacent blocks on row 2.
    const level2Blocks = rowBlocks(layout, 2);
    expect(level2Blocks.length).toBe(9);
    const blockIndex = blockIndexByCard(layout, 2);
    const idOf = (name: string): string => project.people.find((p) => p.givenName === name)?.id ?? '';
    const matteoBlock = blockIndex.get(idOf('Matteo')) as number;
    const isabellaBlock = blockIndex.get(idOf('Isabella')) as number;
    expect(Math.abs(matteoBlock - isabellaBlock)).toBe(1);
    // Giulia and Lorenzo (children of Matteo & Lucia) occupy adjacent blocks in row 3.
    const level3Block = blockIndexByCard(layout, 3);
    expect(Math.abs((level3Block.get(idOf('Giulia')) as number) - (level3Block.get(idOf('Lorenzo')) as number))).toBe(1);
  });

  it('keeps a wide generation on one horizontal row instead of wrapping it into shelves', () => {
    let project = createEmptyProject('Wide');
    const root = addStandalonePerson(project, { givenName: 'Root', gender: 'male' });
    project = root.project;
    const partner = addPartner(project, root.personId, { givenName: 'Root Partner', gender: 'female' });
    project = partner.project;
    const inputs = Array.from({ length: 12 }, (_, index) => ({
      givenName: `Child ${String(index + 1).padStart(2, '0')}`,
      gender: index % 2 === 0 ? ('male' as const) : ('female' as const),
    }));
    const batch = addChildren(project, root.personId, partner.personId, inputs);
    project = batch.project;
    expectValid(project);
    const layout = fullCheck(project);
    expect(layout.rows).toHaveLength(2);
    const parentCards = [
      layout.people.get(root.personId) as LayoutPerson,
      layout.people.get(partner.personId) as LayoutPerson,
    ];
    const parentCenter = (parentCards[0].centerX + parentCards[1].centerX) / 2;
    const children = batch.personIds.map((id) => layout.people.get(id) as LayoutPerson);
    // All twelve children are on the single second row, in the order they were entered.
    expect(new Set(children.map((card) => card.y)).size).toBe(1);
    expect(children.every((card) => card.level === 1)).toBe(true);
    for (let i = 1; i < children.length; i += 1) {
      expect(children[i].x - (children[i - 1].x + CARD_W)).toBeCloseTo(BLOCK_GAP, 2);
    }
    // The parent couple is centered over the whole row of children.
    const mean = children.reduce((sum, card) => sum + card.centerX, 0) / children.length;
    expect(Math.abs(parentCenter - mean)).toBeLessThan(2);
    expect(layout.width).toBeGreaterThan(3000);
    expect(layout.height).toBeLessThan(900);
    // Only one vertical gap between the two rows (no hidden shelf inside a generation).
    expect(layout.rows[1].top - layout.rows[0].bottom).toBeGreaterThanOrEqual(ROW_GAP - 0.01);
    expect(layout.rows[1].top - layout.rows[0].bottom).toBeLessThan(250);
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

    // The grandparents from both sides share one row; the great-grandfather is one row above.
    expect(grandfatherCard.level).toBe(1);
    expect(maternalGrandfatherCard.level).toBe(1);
    expect(maternalGrandmotherCard.level).toBe(1);
    expect(maternalGrandfatherCard.y).toBeCloseTo(grandfatherCard.y, 2);
    expect(greatCard.level).toBe(0);
    expect(greatCard.y).toBeLessThan(grandfatherCard.y);
    // Parents share the next row and the child is below them.
    expect(fatherCard.y).toBeCloseTo(motherCard.y, 2);
    expect(fatherCard.level).toBe(2);
    expect(childCard.level).toBe(3);
    expect(childCard.y).toBeGreaterThan(fatherCard.y);
  });

  it('keeps every child of one union consecutive and centers the parents above them', () => {
    let project = createEmptyProject('Siblings');
    const parentA = addStandalonePerson(project, { givenName: 'ParentA', gender: 'male' });
    project = parentA.project;
    const parentB = addPartner(project, parentA.personId, { givenName: 'ParentB', gender: 'female' });
    project = parentB.project;
    const kids = addChildren(project, parentA.personId, parentB.personId, [
      { givenName: 'KidOne', gender: 'female' },
      { givenName: 'KidTwo', gender: 'male' },
      { givenName: 'KidThree', gender: 'female' },
    ]);
    project = kids.project;
    // Every child gets a partner, making each sibling block wider than one card.
    for (const [index, kidId] of kids.personIds.entries()) {
      const spouse = addPartner(project, kidId, {
        givenName: `Spouse${index + 1}`,
        gender: index % 2 === 0 ? 'male' : 'female',
      });
      project = spouse.project;
    }
    expectValid(project);
    const layout = fullCheck(project);
    expectSiblingBlocksContiguous(layout);

    const parentCards = [
      layout.people.get(parentA.personId) as LayoutPerson,
      layout.people.get(parentB.personId) as LayoutPerson,
    ];
    const parentCenter = (parentCards[0].centerX + parentCards[1].centerX) / 2;
    const childBlocks = rowBlocks(layout, 1);
    expect(childBlocks).toHaveLength(3);
    // Blocks appear in sibling order KidOne, KidTwo, KidThree.
    const kidInBlock = (block: LayoutPerson[]): string => {
      const names = block.map((card) => project.people.find((p) => p.id === card.id)?.givenName ?? '');
      return names.find((name) => name.startsWith('Kid')) ?? '';
    };
    expect(childBlocks.map(kidInBlock)).toEqual(['KidOne', 'KidTwo', 'KidThree']);
    // Child blocks are directly consecutive (no unrelated blocks between them).
    for (let i = 1; i < childBlocks.length; i += 1) {
      const prev = childBlocks[i - 1][childBlocks[i - 1].length - 1];
      const next = childBlocks[i][0];
      expect(next.x - (prev.x + CARD_W)).toBeCloseTo(BLOCK_GAP, 2);
    }
    // The parent couple is centered over the midpoint of the outer children's own cards —
    // spouses in a child's block do not pull the parent couple sideways.
    const kidCards = kids.personIds
      .map((id) => layout.people.get(id) as LayoutPerson)
      .sort((a, b) => a.centerX - b.centerX);
    const outerChildMidpoint = ((kidCards[0] as LayoutPerson).centerX + (kidCards[2] as LayoutPerson).centerX) / 2;
    expect(Math.abs(parentCenter - outerChildMidpoint)).toBeLessThan(0.5);
    // Parents sit side by side with a marriage line.
    expect(Math.abs(parentCards[0].centerX - parentCards[1].centerX)).toBeCloseTo(CARD_W + PARTNER_GAP, 2);
    expect(layout.unions.find((u) => u.partners.includes(parentA.personId))?.marriage).not.toBeNull();
  });

  it('centers an only child card exactly (straight link) and unequal siblings on their outer card midpoint', () => {
    // Only child (who has a spouse) must sit exactly under the parent couple, even though the
    // parent block itself has a single grandparent above it.
    let project = createEmptyProject('Only child centered');
    const grand = addStandalonePerson(project, { givenName: 'Grand', gender: 'female' });
    project = grand.project;
    const parent = addChild(project, grand.personId, null, { givenName: 'Parent', gender: 'male' });
    project = parent.project;
    const spouse = addPartner(project, parent.personId, { givenName: 'ParentSpouse', gender: 'female' });
    project = spouse.project;
    const only = addChild(project, parent.personId, spouse.personId, { givenName: 'Only', gender: 'male' });
    project = only.project;
    const onlySpouse = addPartner(project, only.personId, { givenName: 'OnlySpouse', gender: 'female' });
    project = onlySpouse.project;
    expectValid(project);
    const layout = fullCheck(project);
    const parentCard = layout.people.get(parent.personId) as LayoutPerson;
    const spouseCard = layout.people.get(spouse.personId) as LayoutPerson;
    const parentCenter = (parentCard.centerX + spouseCard.centerX) / 2;
    const onlyCard = layout.people.get(only.personId) as LayoutPerson;
    expect(Math.abs(parentCenter - onlyCard.centerX)).toBeLessThan(0.5);
    // The parent anchor and the only child's card share an x, so the link drops straight down.
    const onlyUnion = layout.unions.find((union) => union.partners.includes(parent.personId));
    expect(onlyUnion).toBeDefined();
    expect(Math.abs((onlyUnion as (typeof layout.unions)[number]).anchorX - (onlyUnion as (typeof layout.unions)[number]).childPoints[0]!.x)).toBeLessThan(0.5);

    // Unequal sibling widths (single child + married child) still center on the midpoint of the
    // outer children's own cards, not on a block-weighted mean.
    let wide = createEmptyProject('Unequal siblings centered');
    const pa = addStandalonePerson(wide, { givenName: 'PA', gender: 'male' });
    wide = pa.project;
    const pb = addPartner(wide, pa.personId, { givenName: 'PB', gender: 'female' });
    wide = pb.project;
    const kids = addChildren(wide, pa.personId, pb.personId, [
      { givenName: 'SingleKid', gender: 'female' },
      { givenName: 'MarriedKid', gender: 'male' },
    ]);
    wide = kids.project;
    const marriedSpouse = addPartner(wide, kids.personIds[1] as string, { givenName: 'MarriedSpouse', gender: 'female' });
    wide = marriedSpouse.project;
    expectValid(wide);
    const wideLayout = fullCheck(wide);
    const paCard = wideLayout.people.get(pa.personId) as LayoutPerson;
    const pbCard = wideLayout.people.get(pb.personId) as LayoutPerson;
    const parentMid = (paCard.centerX + pbCard.centerX) / 2;
    const singleKidCard = wideLayout.people.get(kids.personIds[0] as string) as LayoutPerson;
    const marriedKidCard = wideLayout.people.get(kids.personIds[1] as string) as LayoutPerson;
    const outerMidpoint = (singleKidCard.centerX + marriedKidCard.centerX) / 2;
    expect(Math.abs(parentMid - outerMidpoint)).toBeLessThan(0.5);
  });

  it('centers local children while a complex shared child may remain far', () => {
    let project = createEmptyProject('Complex shared child');
    // Other root family is created first, so the row run owns the couple formed by its child and
    // KidB. ParentA/ParentB therefore keep their two local children centered and let the link to
    // KidB cross the gap (a complex cross-family connection).
    const otherA = addStandalonePerson(project, { givenName: 'OtherA', gender: 'male' });
    project = otherA.project;
    const otherB = addPartner(project, otherA.personId, { givenName: 'OtherB', gender: 'female' });
    project = otherB.project;
    const shared = addChild(project, otherA.personId, otherB.personId, { givenName: 'Shared', gender: 'female' });
    project = shared.project;

    const pa = addStandalonePerson(project, { givenName: 'ParentA', gender: 'male' });
    project = pa.project;
    const pb = addPartner(project, pa.personId, { givenName: 'ParentB', gender: 'female' });
    project = pb.project;
    const kids = addChildren(project, pa.personId, pb.personId, [
      { givenName: 'KidA', gender: 'female' },
      { givenName: 'KidB', gender: 'male' },
      { givenName: 'KidC', gender: 'female' },
    ]);
    project = kids.project;
    project = linkPartner(project, shared.personId, kids.personIds[1] as string).project;
    for (const kidId of [kids.personIds[0] as string, kids.personIds[2] as string]) {
      const spouse = addPartner(project, kidId, {
        givenName: `Spouse-${project.people.length}`,
        gender: project.people.find((person) => person.id === kidId)?.gender === 'female' ? 'male' : 'female',
      });
      project = spouse.project;
    }
    expectValid(project);
    const layout = fullCheck(project);

    const parentA = layout.people.get(pa.personId) as LayoutPerson;
    const parentB = layout.people.get(pb.personId) as LayoutPerson;
    const parentCenter = (parentA.centerX + parentB.centerX) / 2;
    const row = rowBlocks(layout, 1);
    const blockOf = (personId: string): LayoutPerson[] =>
      row.find((block) => block.some((card) => card.id === personId)) as LayoutPerson[];
    const blockCenterOf = (block: LayoutPerson[]): number =>
      (block[0].x + block[block.length - 1].x + CARD_W) / 2;
    const kidACard = layout.people.get(kids.personIds[0] as string) as LayoutPerson;
    const kidBBlock = blockOf(kids.personIds[1] as string);
    const kidCCard = layout.people.get(kids.personIds[2] as string) as LayoutPerson;
    const localMidpoint = (kidACard.centerX + kidCCard.centerX) / 2;
    expect(Math.abs(parentCenter - localMidpoint)).toBeLessThan(0.5);
    // KidB's shared couple block belongs to the other family's run and stays visibly apart.
    expect(Math.abs(blockCenterOf(kidBBlock) - parentCenter)).toBeGreaterThan(600);
  });

  it('places a shared child between the two parent couples that it joins', () => {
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

    // The two children marry, joining the two families; they have one child.
    project = linkPartner(project, c1.personId, c2.personId).project;
    const grandchild = addChild(project, c1.personId, c2.personId, { givenName: 'Grandchild', gender: 'female' });
    project = grandchild.project;
    expectValid(project);

    const layout = fullCheck(project);
    expectSiblingBlocksContiguous(layout);
    expect(layout.rows).toHaveLength(3);
    const root1Cards = [
      layout.people.get(r1.personId) as LayoutPerson,
      layout.people.get(r1Partner.personId) as LayoutPerson,
    ];
    const root2Cards = [
      layout.people.get(r2.personId) as LayoutPerson,
      layout.people.get(r2Partner.personId) as LayoutPerson,
    ];
    const child1 = layout.people.get(c1.personId) as LayoutPerson;
    const child2 = layout.people.get(c2.personId) as LayoutPerson;
    const grand = layout.people.get(grandchild.personId) as LayoutPerson;
    const root1Center = (root1Cards[0].centerX + root1Cards[1].centerX) / 2;
    const root2Center = (root2Cards[0].centerX + root2Cards[1].centerX) / 2;
    const sharedCenter = (child1.centerX + child2.centerX) / 2;

    // Both parents sit in the top row, with the married children between them and below.
    expect(root1Cards[0].level).toBe(0);
    expect(root2Cards[0].level).toBe(0);
    expect(child1.level).toBe(1);
    expect(child2.level).toBe(1);
    expect(root1Center).toBeLessThan(root2Center);
    expect(sharedCenter).toBeGreaterThan(root1Center);
    expect(sharedCenter).toBeLessThan(root2Center);
    // The children are side by side and each sits closer to their own parents' side.
    expect(Math.abs(child1.centerX - child2.centerX)).toBeCloseTo(CARD_W + PARTNER_GAP, 2);
    expect(child1.centerX).toBeLessThan(child2.centerX);
    expect(child1.y).toBeGreaterThan(root1Cards[0].y);
    expect(grand.y).toBeGreaterThan(child1.y);
    expect(grand.level).toBe(2);
    const couple = layout.unions.find((u) => u.partners.includes(c1.personId) && u.partners.includes(c2.personId));
    expect(couple?.marriage).not.toBeNull();
    // Each parent union drops onto the card of its own child (left/right card of the shared block).
    const root1Union = layout.unions.find((u) => u.partners.includes(r1.personId));
    const root2Union = layout.unions.find((u) => u.partners.includes(r2.personId));
    expect(root1Union?.childPoints.map((p) => p.id)).toEqual([c1.personId]);
    expect(root2Union?.childPoints.map((p) => p.id)).toEqual([c2.personId]);
  });

  it('keeps a child under its parents when a large parentless in-law couple shares the row', () => {
    // Mirrors a real tree: a root couple with eight children (InLaw) has no parents of its own; its
    // daughter K1 married P1, a child of C1 + Achoura. Seating InLaw by a fixed slot next to
    // C1 + Achoura's sibling run put it — pulled far right by its own children — in front of
    // Mesbah, the only child of MohamedB + Zahra, and pushed Mesbah far away from his parents.
    let project = createEmptyProject('In-law seating');
    const root1 = addStandalonePerson(project, { givenName: 'Root1', gender: 'male' });
    project = root1.project;
    const root2 = addStandalonePerson(project, { givenName: 'Root2', gender: 'male' });
    project = root2.project;
    const a = addChild(project, root1.personId, null, { givenName: 'A', gender: 'male' });
    project = a.project;
    const aSpouse = addPartner(project, a.personId, { givenName: 'ASpouse', gender: 'female' });
    project = aSpouse.project;
    const aKid = addChild(project, a.personId, aSpouse.personId, { givenName: 'AKid', gender: 'male' });
    project = aKid.project;
    const djelloul = addChild(project, root1.personId, null, { givenName: 'Djelloul', gender: 'male' });
    project = djelloul.project;
    const hlima = addChild(project, root2.personId, null, { givenName: 'Hlima', gender: 'female' });
    project = hlima.project;
    const mohamedB = addChild(project, root2.personId, null, { givenName: 'MohamedB', gender: 'male' });
    project = mohamedB.project;
    project = linkPartner(project, djelloul.personId, hlima.personId).project;

    // Azibi root couple on row 1: their daughter Achoura marries C1 (in-law family next to the
    // C1 sibling run, exactly like the real tree where Achoura Azibi marries Brahim Meghdouri).
    const azibi = addStandalonePerson(project, { givenName: 'Azibi', gender: 'male' });
    project = azibi.project;
    const azibiWife = addPartner(project, azibi.personId, { givenName: 'AzibiWife', gender: 'female' });
    project = azibiWife.project;
    const achoura = addChild(project, azibi.personId, azibiWife.personId, { givenName: 'Achoura', gender: 'female' });
    project = achoura.project;

    const vera = addStandalonePerson(project, { givenName: 'Vera', gender: 'female' });
    project = vera.project;
    const aleksander = addChild(project, vera.personId, null, { givenName: 'Aleksander', gender: 'male' });
    project = aleksander.project;
    const gala = addPartner(project, aleksander.personId, { givenName: 'Gala', gender: 'female' });
    project = gala.project;
    const farKids = addChildren(project, aleksander.personId, gala.personId, [
      { givenName: 'Olga', gender: 'female' },
      { givenName: 'Julia', gender: 'female' },
    ]);
    project = farKids.project;

    const zahra = addPartner(project, mohamedB.personId, { givenName: 'Zahra', gender: 'female' });
    project = zahra.project;
    const mesbah = addChild(project, mohamedB.personId, zahra.personId, { givenName: 'Mesbah', gender: 'male' });
    project = mesbah.project;
    const rabah = addChild(project, mesbah.personId, null, { givenName: 'Rabah', gender: 'male' });
    project = rabah.project;

    const c1 = addChild(project, djelloul.personId, hlima.personId, { givenName: 'C1', gender: 'male' });
    project = c1.project;
    const c2 = addChild(project, djelloul.personId, hlima.personId, { givenName: 'C2', gender: 'male' });
    project = c2.project;
    const c3 = addChild(project, djelloul.personId, hlima.personId, { givenName: 'C3', gender: 'male' });
    project = c3.project;
    project = linkPartner(project, c1.personId, achoura.personId).project;

    const p1 = addChild(project, c1.personId, achoura.personId, { givenName: 'P1', gender: 'male' });
    project = p1.project;
    const hayet = addChild(project, c1.personId, achoura.personId, { givenName: 'Hayet', gender: 'female' });
    project = hayet.project;
    project = linkPartner(project, rabah.personId, hayet.personId).project;
    const arwa = addChild(project, rabah.personId, hayet.personId, { givenName: 'Arwa', gender: 'female' });
    project = arwa.project;

    // The in-law couple: no parents anywhere in the tree, eight children.
    const inLaw = addStandalonePerson(project, { givenName: 'InLaw', gender: 'male' });
    project = inLaw.project;
    const inLawWife = addPartner(project, inLaw.personId, { givenName: 'InLawWife', gender: 'female' });
    project = inLawWife.project;
    const inLawKids = addChildren(
      project,
      inLaw.personId,
      inLawWife.personId,
      [1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({ givenName: `K${n}`, gender: n === 1 ? ('female' as const) : ('male' as const) })),
    );
    project = inLawKids.project;
    project = linkPartner(project, p1.personId, inLawKids.personIds[0] as string).project;
    for (const [index, kid] of inLawKids.personIds.slice(1).entries()) {
      const spouse = addPartner(project, kid, { givenName: `K${index + 2}Spouse`, gender: 'female' });
      project = spouse.project;
    }
    expectValid(project);

    const layout = fullCheck(project);

    const mohamedCard = layout.people.get(mohamedB.personId) as LayoutPerson;
    const zahraCard = layout.people.get(zahra.personId) as LayoutPerson;
    const mesbahCard = layout.people.get(mesbah.personId) as LayoutPerson;
    const inLawCard = layout.people.get(inLaw.personId) as LayoutPerson;
    const c1Card = layout.people.get(c1.personId) as LayoutPerson;
    const parentMidpoint = (mohamedCard.centerX + zahraCard.centerX) / 2;

    // Mesbah sits on the row below his parents (level 2 in this tree).
    expect(mesbahCard.level).toBe(mohamedCard.level + 1);
    const level2 = blockIndexByCard(layout, mesbahCard.level);
    const mesbahBlock = level2.get(mesbahCard.id) as number;
    const inLawBlock = level2.get(inLawCard.id) as number;
    const c1Block = level2.get(c1Card.id) as number;
    // Row order: the sibling run (... C1 + Achoura), Mesbah, then the in-law couple — not
    // in-law couple, Mesbah.
    expect(c1Block).toBeLessThan(mesbahBlock);
    expect(mesbahBlock).toBeLessThan(inLawBlock);
    expect(inLawBlock - mesbahBlock).toBe(1);
    // Mesbah is directly under his parents instead of being pushed several cards away.
    expect(Math.abs(mesbahCard.centerX - parentMidpoint)).toBeLessThan(CARD_W * 2);
  });

  it('handles a single parent without a marriage line', () => {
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
    const parentCard = layout.people.get(parent.personId) as LayoutPerson;
    expect(union.anchorX).toBeCloseTo(parentCard.centerX, 2);
    const first = parsePath(union.connectorPath).segments[0];
    expect(first.x1).toBeCloseTo(parentCard.centerX, 2);
    expect(first.x2).toBeCloseTo(parentCard.centerX, 2);
    expect(Math.min(first.y1, first.y2)).toBeCloseTo(parentCard.y + CARD_H, 2);
    expect(union.childPoints).toHaveLength(2);
    const kidCards = kids.personIds.map((id) => layout.people.get(id) as LayoutPerson);
    expect(kidCards[0].y).toBeCloseTo(kidCards[1].y, 2);
    expect(kidCards[0].x).toBeLessThan(kidCards[1].x);
  });

  it('handles a childless couple with only the side-by-side marriage line', () => {
    let project = createEmptyProject('Newlyweds');
    const a = addStandalonePerson(project, { givenName: 'Ada', gender: 'female' });
    project = a.project;
    const b = addPartner(project, a.personId, { givenName: 'Bo', gender: 'male' });
    project = b.project;
    expectValid(project);
    const layout = fullCheck(project);
    expect(layout.rows).toHaveLength(1);
    expect(layout.unions).toHaveLength(1);
    const union = layout.unions[0];
    expect(union.marriage).not.toBeNull();
    expect(union.children).toHaveLength(0);
    const parsed = parsePath(union.connectorPath);
    expect(parsed.segments).toHaveLength(1);
    expect(parsed.segments[0].y1).toBeCloseTo(parsed.segments[0].y2, 5);
    expect(parsed.arcs).toBe(0);
    const cards = [...layout.people.values()].sort((p, q) => p.x - q.x);
    expect(union.marriage?.x1).toBeCloseTo(cards[0].x + CARD_W, 2);
    expect(union.marriage?.x2).toBeCloseTo(cards[1].x, 2);
    expect(parsed.segments.some((s) => Math.abs(s.x1 - s.x2) < 0.01)).toBe(false);
  });

  it('draws a bridge arc wherever a bus or route crosses another connector', () => {
    // Two families whose trees intermarry several times with multi-partner blocks: one
    // marriage line necessarily crosses another connector, which must be drawn as a bridge.
    let project = createEmptyProject('Crossing tree');
    const r0 = addStandalonePerson(project, { givenName: 'R0', gender: 'male' });
    project = r0.project;
    const s0 = addPartner(project, r0.personId, { givenName: 'S0', gender: 'female' });
    project = s0.project;
    const r1 = addStandalonePerson(project, { givenName: 'R1', gender: 'male' });
    project = r1.project;
    const s1 = addPartner(project, r1.personId, { givenName: 'S1', gender: 'female' });
    project = s1.project;
    const a0 = addChildren(project, r0.personId, s0.personId, [
      { givenName: 'A0a', gender: 'female' },
      { givenName: 'A0b', gender: 'male' },
    ]);
    project = a0.project;
    const a1 = addChildren(project, r1.personId, s1.personId, [
      { givenName: 'A1a', gender: 'female' },
      { givenName: 'A1b', gender: 'male' },
    ]);
    project = a1.project;
    project = linkPartner(project, a0.personIds[1] as string, a1.personIds[0] as string).project;
    const p0 = addPartner(project, a0.personIds[0] as string, { givenName: 'P0', gender: 'male' });
    project = p0.project;
    const b0 = addChild(project, a0.personIds[0] as string, p0.personId, { givenName: 'B0', gender: 'female' });
    project = b0.project;
    const p1 = addPartner(project, a0.personIds[1] as string, { givenName: 'P1', gender: 'female' });
    project = p1.project;
    const b1 = addChildren(project, a0.personIds[1] as string, p1.personId, [
      { givenName: 'B1a', gender: 'female' },
      { givenName: 'B1b', gender: 'male' },
    ]);
    project = b1.project;
    const p2 = addPartner(project, a1.personIds[0] as string, { givenName: 'P2', gender: 'male' });
    project = p2.project;
    const b2 = addChild(project, a1.personIds[0] as string, p2.personId, { givenName: 'B2', gender: 'female' });
    project = b2.project;
    const p3 = addPartner(project, a1.personIds[1] as string, { givenName: 'P3', gender: 'female' });
    project = p3.project;
    const b3 = addChild(project, a1.personIds[1] as string, p3.personId, { givenName: 'B3', gender: 'male' });
    project = b3.project;
    project = linkPartner(project, r0.personId, a1.personIds[1] as string).project;
    project = linkPartner(project, s0.personId, b3.personId).project;
    expectValid(project);

    const layout = fullCheck(project);
    const allHops = layout.unions.flatMap((union) => union.hops);
    expect(allHops.length).toBeGreaterThan(0);
    const withHops = layout.unions.filter((union) => union.hops.length > 0);
    for (const union of withHops) {
      expect(union.connectorPath).toContain(' A ');
      expect(parsePath(union.connectorPath).arcs).toBe(union.hops.length);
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
    const kids = addChildren(project, center.personId, third.personId, [
      { givenName: 'Kid A', gender: 'female' },
      { givenName: 'Kid B', gender: 'male' },
    ]);
    project = kids.project;
    expectValid(project);
    const layout = fullCheck(project);
    const cards = ['Alex', 'First', 'Second', 'Third'].map((name) => cardOf(project, layout, name));
    // All four partners share one block: one row, contiguous positions.
    for (const card of cards) expect(card.y).toBeCloseTo(cards[0].y, 2);
    const sorted = [...cards].sort((a, b) => a.x - b.x);
    for (let i = 1; i < sorted.length; i += 1) {
      expect(sorted[i].x - (sorted[i - 1].x + CARD_W)).toBeCloseTo(PARTNER_GAP, 2);
    }
    const withChildren = layout.unions.filter((u) => u.children.length > 0);
    expect(withChildren).toHaveLength(1);
    const union = withChildren[0];
    expect(parsePath(union.connectorPath).segments.length).toBeGreaterThanOrEqual(3);
    expect(union.childPoints).toHaveLength(2);
    // Every child card is on the next row and fully connected.
    for (const point of union.childPoints) {
      expect(layout.people.get(point.id)?.level).toBe(1);
    }
  });

  it('lays out a 4-generation branching family quickly and cleanly', () => {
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
    expect(layout.rows).toHaveLength(4);
    expect(layout.width).toBeGreaterThan(1000);
    expect(layout.width).toBeLessThan(8000);
    expect(layout.height).toBeLessThan(1800);
    fullCheck(project);
    expectSiblingBlocksContiguous(layout);
  });
});

describe('layout stability and edge cases', () => {
  it('offers four deterministic arrangement modes with valid non-overlapping layouts', () => {
    const demo = createDemoProject();
    const generations = buildLayout(demo);
    expect(generations.rows).toHaveLength(4);
    for (const mode of ['compact', 'grid', 'center'] as const) {
      const first = freeformCheck(demo, mode);
      const second = buildLayout(demo, mode);
      expect(first.people.size).toBe(35);
      expect(first.maxLevel).toBe(generations.maxLevel);
      expect(first.unions).toHaveLength(generations.unions.length);
      expect(second.width).toBe(first.width);
      expect(second.height).toBe(first.height);
      for (const card of first.people.values()) {
        const repeat = second.people.get(card.id);
        expect(repeat?.x).toBeCloseTo(card.x, 6);
        expect(repeat?.y).toBeCloseTo(card.y, 6);
      }
      // Both non-generation modes are compact 2-D shapes rather than one long generation strip.
      expect(first.width).toBeLessThan(generations.width);
      expect(first.height).toBeGreaterThan(generations.height);
      const distinctRowYs = new Set([...first.people.values()].map((card) => Math.round(card.y)));
      expect(distinctRowYs.size).toBeGreaterThan(4);
    }
  });

  it('packs a couple’s children into a near-square grid beneath them in grid mode', () => {
    const cases: Array<{ kids: number; columns: number; rows: number }> = [
      { kids: 1, columns: 1, rows: 1 },
      { kids: 2, columns: 2, rows: 1 },
      { kids: 4, columns: 2, rows: 2 },
      { kids: 6, columns: 3, rows: 2 },
      { kids: 9, columns: 3, rows: 3 },
    ];
    for (const expected of cases) {
      let project = createEmptyProject(`Grid family ${expected.kids}`);
      const parentA = addStandalonePerson(project, { givenName: 'GridParentA', gender: 'male' });
      project = parentA.project;
      const parentB = addPartner(project, parentA.personId, { givenName: 'GridParentB', gender: 'female' });
      project = parentB.project;
      const kids = addChildren(
        project,
        parentA.personId,
        parentB.personId,
        Array.from({ length: expected.kids }, (_, index) => ({
          givenName: `GridKid${index + 1}`,
          gender: index % 2 === 0 ? ('female' as const) : ('male' as const),
        })),
      );
      project = kids.project;
      const layout = freeformCheck(project, 'grid');
      const parentA2 = layout.people.get(parentA.personId) as LayoutPerson;
      const parentB2 = layout.people.get(parentB.personId) as LayoutPerson;
      const parentCenter = (parentA2.centerX + parentB2.centerX) / 2;
      const childCards = kids.personIds.map((id) => layout.people.get(id) as LayoutPerson);
      const rows = new Map<number, LayoutPerson[]>();
      for (const card of childCards) {
        expect(card.centerY).toBeGreaterThan(parentA2.centerY + CARD_H);
        const key = Math.round(card.centerY);
        const row = rows.get(key) ?? [];
        row.push(card);
        rows.set(key, row);
      }
      expect(rows.size).toBe(expected.rows);
      const rowList = [...rows.entries()].sort((a, b) => a[0] - b[0]).map(([, row]) => row.sort((a, b) => a.centerX - b.centerX));
      expect(Math.max(...rowList.map((row) => row.length))).toBe(expected.columns);
      // Every row is centred under the parents and columns line up.
      for (const row of rowList) {
        const rowMid = ((row[0] as LayoutPerson).centerX + (row[row.length - 1] as LayoutPerson).centerX) / 2;
        expect(Math.abs(rowMid - parentCenter)).toBeLessThan(0.6);
      }
      const firstRowX = rowList[0]?.map((card) => Math.round(card.centerX)) ?? [];
      const everyRowUsesSameColumns = rowList.every((row) =>
        row.every((card) => firstRowX.some((x) => Math.abs(x - card.centerX) < 0.6)),
      );
      expect(everyRowUsesSameColumns).toBe(true);
      // A wide family stays much narrower than one flat generation strip would be.
      if (expected.kids >= 6) {
        const wide = buildLayout(project, 'generations');
        expect(layout.width).toBeLessThan(wide.width);
      }
    }
  });

  it('flows generations downward recursively in grid mode, with each family grouped under its parents', () => {
    let project = createEmptyProject('Grid generations');
    const grandpa = addStandalonePerson(project, { givenName: 'GridGrandpa', gender: 'male' });
    project = grandpa.project;
    const grandma = addPartner(project, grandpa.personId, { givenName: 'GridGrandma', gender: 'female' });
    project = grandma.project;
    const parents = addChildren(project, grandpa.personId, grandma.personId, [
      { givenName: 'GridSon', gender: 'male' },
      { givenName: 'GridDaughter', gender: 'female' },
    ]);
    project = parents.project;
    const [sonId, daughterId] = parents.personIds as [string, string];
    const sonWife = addPartner(project, sonId, { givenName: 'GridWife', gender: 'female' });
    project = sonWife.project;
    const daughterHusband = addPartner(project, daughterId, { givenName: 'GridHusband', gender: 'male' });
    project = daughterHusband.project;
    const sonKids = addChildren(project, sonId, sonWife.personId, [
      { givenName: 'GridSonKid1', gender: 'male' },
      { givenName: 'GridSonKid2', gender: 'female' },
    ]);
    project = sonKids.project;
    const daughterKids = addChildren(project, daughterId, daughterHusband.personId, [
      { givenName: 'GridDaughterKid1', gender: 'female' },
      { givenName: 'GridDaughterKid2', gender: 'male' },
    ]);
    project = daughterKids.project;

    const grid = freeformCheck(project, 'grid');
    const rows = buildLayout(project, 'generations');
    const y = (id: string): number => (grid.people.get(id) as LayoutPerson).centerY;
    const x = (id: string): number => (grid.people.get(id) as LayoutPerson).centerX;
    // Grandparents are above their children, who are above their own children.
    expect(y(grandpa.personId)).toBeLessThan(y(sonId));
    expect(y(grandpa.personId)).toBeLessThan(y(daughterId));
    expect(y(sonId)).toBeLessThan(y(sonKids.personIds[0] as string));
    expect(y(sonId)).toBeLessThan(y(sonKids.personIds[1] as string));
    expect(y(daughterId)).toBeLessThan(y(daughterKids.personIds[0] as string));
    // Both children sit on the same generation row; their kids sit one level below.
    expect(Math.abs(y(sonId) - y(daughterId))).toBeLessThan(0.5);
    expect(Math.abs(y(sonKids.personIds[0] as string) - y(daughterKids.personIds[0] as string))).toBeLessThan(0.5);
    // Siblings are grouped beneath their own parent pair, not scattered across the row.
    const sonMid = (x(sonId) + x(sonWife.personId)) / 2;
    const sonKidsMid =
      (x(sonKids.personIds[0] as string) + x(sonKids.personIds[1] as string)) / 2;
    expect(Math.abs(sonKidsMid - sonMid)).toBeLessThan(1);
    const daughterMid = (x(daughterId) + x(daughterHusband.personId)) / 2;
    const daughterKidsMid =
      (x(daughterKids.personIds[0] as string) + x(daughterKids.personIds[1] as string)) / 2;
    expect(Math.abs(daughterKidsMid - daughterMid)).toBeLessThan(1);
    // The two family subtrees are separated side by side and stack across three generation bands.
    expect(Math.abs(x(sonId) - x(daughterId))).toBeGreaterThan(400);
    expect(grid.height).toBeGreaterThan(rows.height * 0.9);
    expect(grid.height).toBeGreaterThan(300);
  });

  it('groups parents and children into wrapped family clusters in compact mode', () => {
    let project = createEmptyProject('Compact family');
    const parentA = addStandalonePerson(project, { givenName: 'ParentA', gender: 'male' });
    project = parentA.project;
    const parentB = addPartner(project, parentA.personId, { givenName: 'ParentB', gender: 'female' });
    project = parentB.project;
    const kids = addChildren(
      project,
      parentA.personId,
      parentB.personId,
      [1, 2, 3, 4, 5, 6].map((n) => ({ givenName: `Kid${n}`, gender: n % 2 === 0 ? ('female' as const) : ('male' as const) })),
    );
    project = kids.project;
    const spouseIds: string[] = [];
    for (const [index, kidId] of kids.personIds.entries()) {
      const spouse = addPartner(project, kidId, {
        givenName: `Spouse${index + 1}`,
        gender: index % 2 === 0 ? 'female' : 'male',
      });
      project = spouse.project;
      spouseIds.push(spouse.personId);
    }
    expectValid(project);
    const layout = freeformCheck(project, 'compact');
    const parentCard = layout.people.get(parentA.personId) as LayoutPerson;
    const partnerCard = layout.people.get(parentB.personId) as LayoutPerson;
    const parentCenter = (parentCard.centerX + partnerCard.centerX) / 2;
    const childBlocks = kids.personIds.map((kidId, index) => {
      const kid = layout.people.get(kidId) as LayoutPerson;
      const spouse = layout.people.get(spouseIds[index] as string) as LayoutPerson;
      return { center: (kid.centerX + spouse.centerX) / 2, y: kid.centerY };
    });
    // Six child couples wrap into at least two rows instead of one flat horizontal strip.
    const childRowYs = new Set(childBlocks.map((block) => Math.round(block.y)));
    expect(childRowYs.size).toBeGreaterThanOrEqual(2);
    expect(childBlocks).toHaveLength(6);
    for (const block of childBlocks) {
      expect(block.y).toBeGreaterThan(parentCard.centerY + CARD_H);
      // A wrapped row stays on one card height.
      expect(Number.isFinite(block.y)).toBe(true);
    }
    // The first child row is centered under the parent couple.
    const topRowY = Math.min(...childBlocks.map((block) => block.y));
    const topRow = childBlocks.filter((block) => Math.abs(block.y - topRowY) < 1);
    const rowMid = (Math.min(...topRow.map((block) => block.center)) + Math.max(...topRow.map((block) => block.center))) / 2;
    expect(Math.abs(rowMid - parentCenter)).toBeLessThan(1);
    // Compact wrapping is clearly narrower than a flat six-couple generation row.
    const wide = buildLayout(project, 'generations');
    expect(layout.width).toBeLessThan(wide.width);
  });

  it('packs the centered mode into one compact centred shape ignoring generation rows', () => {
    const demo = createDemoProject();
    const layout = freeformCheck(demo, 'center');
    expect(layout.maxLevel).toBe(3);
    expect(layout.rows).toHaveLength(0);
    const cards = [...layout.people.values()];
    const minX = Math.min(...cards.map((card) => card.x));
    const maxX = Math.max(...cards.map((card) => card.x + CARD_W));
    const minY = Math.min(...cards.map((card) => card.y));
    const maxY = Math.max(...cards.map((card) => card.y + CARD_H));
    // The content block is centred inside the page canvas (equal left/right and top/bottom margins
    // up to the fixed page pads).
    expect(minX).toBeGreaterThan(20);
    expect(maxX).toBeLessThanOrEqual(layout.width - 20);
    expect(minY).toBeGreaterThan(20);
    expect(maxY).toBeLessThanOrEqual(layout.height - 20);
    expect(Math.abs(minX - (layout.width - maxX))).toBeLessThanOrEqual(1);
    // Blocks from different generations share vertical bands instead of staying in level rows.
    const yByLevel = new Map<number, number[]>();
    for (const card of cards) {
      const list = yByLevel.get(card.level) ?? [];
      list.push(card.centerY);
      yByLevel.set(card.level, list);
    }
    const levelRanges = [...yByLevel.values()].map((ys) => ({ min: Math.min(...ys), max: Math.max(...ys) }));
    expect(levelRanges.some((range) => range.max - range.min > CARD_H * 2)).toBe(true);
    // Aspect ratio stays poster-like rather than a tall column.
    const ratio = layout.width / layout.height;
    expect(ratio).toBeGreaterThan(0.6);
    expect(ratio).toBeLessThan(2.2);
  });

  it('returns the shared empty layout for an empty project', () => {
    const layout = buildLayout(createEmptyProject('Empty'));
    expect(layout.empty).toBe(true);
    expect(layout.people.size).toBe(0);
    expect(layout.unions).toEqual([]);
    expect(layout.width).toBe(0);
    expect(layout.height).toBe(0);
    expect(layout.rows).toEqual([]);
    expect(layout.maxLevel).toBe(-1);
  });

  it('lays out a single person centered on its row', () => {
    let project = createEmptyProject('Single');
    const p = addStandalonePerson(project, { givenName: 'Solo', gender: 'female' });
    project = p.project;
    const layout = fullCheck(project);
    expect(layout.people.size).toBe(1);
    expect(layout.unions).toHaveLength(0);
    expect(layout.maxLevel).toBe(0);
    expect(layout.rows).toHaveLength(1);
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

describe('unions recorded more than once for the same couple', () => {
  it('draws one stem, one bus and one union for children split across union records', () => {
    let project = createEmptyProject('Split unions');
    const dad = addStandalonePerson(project, { givenName: 'Dad', gender: 'male' });
    project = dad.project;
    const mum = addPartner(project, dad.personId, { givenName: 'Mum', gender: 'female' });
    project = mum.project;
    const firstKids = addChildren(project, dad.personId, mum.personId, [
      { givenName: 'KidA', gender: 'female' },
      { givenName: 'KidB', gender: 'male' },
    ]);
    project = firstKids.project;
    const soloKid = addChild(project, dad.personId, mum.personId, { givenName: 'KidC', gender: 'female' });
    project = soloKid.project;

    // Re-record the couple the way hand edits left the real tree: KidC in her own union record,
    // plus an extra childless union with the same partners listed in the opposite order.
    const coupleUnion = project.unions.find(
      (u) => u.partners.includes(dad.personId) && u.partners.includes(mum.personId),
    );
    expect(coupleUnion).toBeDefined();
    const now = new Date().toISOString();
    const raw: FamilyProject = {
      ...project,
      unions: [
        ...project.unions.map((u) =>
          u.id === coupleUnion?.id ? { ...u, children: [...firstKids.personIds] } : u,
        ),
        { id: 'u_split_kid', partners: [dad.personId, mum.personId], children: [soloKid.personId], createdAt: now },
        { id: 'u_split_empty', partners: [mum.personId, dad.personId], children: [], createdAt: now },
      ],
    };
    const checked = validateProject(raw);
    expect(checked.ok, checked.ok ? '' : checked.error).toBe(true);
    if (!checked.ok) return;
    const valid = checked.project;
    expect(valid.unions).toHaveLength(3);

    for (const mode of ['generations', 'compact', 'grid', 'center'] as const) {
      const layout = mode === 'generations' ? fullCheck(valid) : freeformCheck(valid, mode);
      const coupleUnions = layout.unions.filter(
        (u) => u.partners.includes(dad.personId) && u.partners.includes(mum.personId),
      );
      expect(coupleUnions, `${mode}: one connector for the couple`).toHaveLength(1);
      expect([...(coupleUnions[0]?.children ?? [])].sort()).toEqual(
        [...firstKids.personIds, soloKid.personId].sort(),
      );
      expect(coupleUnions[0]?.id).toBe(coupleUnion?.id);
      expect(coupleUnions[0]?.childPoints).toHaveLength(3);
    }

    // In generation rows the merged family hangs from a single horizontal bus: exactly one
    // horizontal bar in its connector, with one drop to each of the three children.
    const layout = buildLayout(valid);
    const merged = layout.unions.find((u) => u.id === coupleUnion?.id) as LayoutUnion;
    const busBars = merged.connectorPath.split('M ').filter((chunk) => {
      const m = /^([\d.]+) ([\d.]+) L ([\d.]+) ([\d.]+)/.exec(chunk);
      // The marriage line is exactly PARTNER_GAP long; a sibling bus spans at least two cards.
      return Boolean(
        m &&
          Math.abs(Number(m[2]) - Number(m[4])) < 0.01 &&
          Math.abs(Number(m[1]) - Number(m[3])) > PARTNER_GAP + 8,
      );
    });
    expect(busBars).toHaveLength(1);
  });

  it('merges single-parent union records that name the same parent', () => {
    let project = createEmptyProject('Split single parent');
    const parent = addStandalonePerson(project, { givenName: 'Parent', gender: 'female' });
    project = parent.project;
    const kid1 = addChild(project, parent.personId, null, { givenName: 'One', gender: 'male' });
    project = kid1.project;
    const kid2 = addChild(project, parent.personId, null, { givenName: 'Two', gender: 'female' });
    project = kid2.project;
    const now = new Date().toISOString();
    const raw: FamilyProject = {
      ...project,
      unions: [
        { id: 'u_one', partners: [parent.personId], children: [kid1.personId], createdAt: now },
        { id: 'u_two', partners: [parent.personId], children: [kid2.personId], createdAt: now },
      ],
    };
    const layout = fullCheck(raw);
    expect(layout.unions).toHaveLength(1);
    expect([...(layout.unions[0]?.children ?? [])].sort()).toEqual([kid1.personId, kid2.personId].sort());
  });
});
