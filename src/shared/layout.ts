import { computeGenerationModel, type Topology } from './generations';
import type { Person, Union } from './types';

/* ───────────────────────────── geometry constants ───────────────────────────── */

export const CARD_W = 236;
export const CARD_H = 96;
/** Gap between partners — wide enough for a readable side-by-side marriage line and drop. */
export const PARTNER_GAP = 48;
export const BLOCK_GAP = 64;
const TOP_PAD = 46;
const BOTTOM_PAD = 64;
const RIGHT_PAD = 72;
/** Space reserved on the left for the "GEN I, GEN II…" markers. */
export const LABEL_GUTTER = 108;
const ROW_GAP_BASE = 112;
const BUS_OFFSET = 30;
const LANE_STEP = 11;

/* ───────────────────────────── public layout types ─────────────────────────── */

export interface LayoutPerson {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  centerX: number;
  centerY: number;
  level: number;
}

export interface LayoutPoint {
  id: string;
  x: number;
  y: number;
}

export interface LayoutUnion {
  id: string;
  partners: string[];
  children: string[];
  level: number;
  lane: number;
  busY: number;
  minX: number;
  maxX: number;
  partnerPoints: LayoutPoint[];
  childPoints: LayoutPoint[];
  anchorX: number;
  anchorY: number;
}

export interface LayoutRow {
  level: number;
  top: number;
  centerY: number;
}

export interface FamilyLayout {
  width: number;
  height: number;
  empty: boolean;
  people: Map<string, LayoutPerson>;
  unions: LayoutUnion[];
  rows: LayoutRow[];
  maxLevel: number;
  /** x coordinate reserved for generation labels. */
  gutter: number;
}

/**
 * How a union is drawn:
 * - a married couple that sits side by side gets a horizontal line between the two cards at
 *   mid-height, and (when there are children) a single vertical line dropping from the middle
 *   of that marriage line to the children's bus;
 * - a single parent, or partners who are not adjacent in a multi-partner block, falls back to
 *   vertical drops from each partner's card bottom down to a shared bus.
 */
export interface UnionConnectorGeometry {
  style: 'couple' | 'fallback';
  marriage: { x1: number; x2: number; y: number } | null;
  stem: { x: number; y1: number; y2: number } | null;
  drops: Array<{ x: number; y1: number; y2: number }>;
  bus: { x1: number; x2: number; y: number } | null;
  childDrops: Array<{ x: number; y1: number; y2: number }>;
}

/** True when a union's two partners are side by side at the standard partner spacing. */
export function partnersSitTogether(union: Pick<LayoutUnion, 'partnerPoints'>): boolean {
  const points = union.partnerPoints;
  if (points.length !== 2) return false;
  return Math.abs(Math.abs(points[0].x - points[1].x) - (CARD_W + PARTNER_GAP)) < 0.5;
}

/** Pure connector geometry shared by the editor, the minimap and all exports. */
export function unionConnectorGeometry(union: LayoutUnion): UnionConnectorGeometry {
  const partners = [...union.partnerPoints].sort((a, b) => a.x - b.x);
  const children = [...union.childPoints].sort((a, b) => a.x - b.x);
  const childDrops = children.map((point) => ({ x: point.x, y1: union.busY, y2: point.y }));

  if (partners.length === 0) {
    return { style: 'fallback', marriage: null, stem: null, drops: [], bus: null, childDrops };
  }

  if (partnersSitTogether(union)) {
    const [left, right] = partners;
    const centerY = left.y - CARD_H / 2;
    const marriage = {
      x1: left.x + CARD_W / 2,
      x2: right.x - CARD_W / 2,
      y: centerY,
    };
    if (children.length === 0) {
      // A marriage line on its own — no dangling vertical until a child is added.
      return { style: 'couple', marriage, stem: null, drops: [], bus: null, childDrops: [] };
    }
    // The drop leaves from the exact middle of the marriage line (also the union anchor).
    const stemX = (left.x + right.x) / 2;
    const xs = [stemX, ...children.map((point) => point.x)];
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    return {
      style: 'couple',
      marriage,
      stem: { x: stemX, y1: centerY, y2: union.busY },
      drops: [],
      bus: maxX - minX > 0.5 ? { x1: minX, x2: maxX, y: union.busY } : null,
      childDrops,
    };
  }

  // Single parent, or a non-adjacent partnership inside a larger block.
  const drops = partners.map((point) => ({ x: point.x, y1: point.y, y2: union.busY }));
  const xs = [...drops.map((drop) => drop.x), ...children.map((point) => point.x)];
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  return {
    style: 'fallback',
    marriage: null,
    stem: null,
    drops,
    bus: maxX - minX > 0.5 ? { x1: minX, x2: maxX, y: union.busY } : null,
    childDrops,
  };
}

function pathNumber(value: number): string {
  return String(Math.round(value * 100) / 100);
}

/** SVG path data for a union connector, using the shared geometry above. */
export function unionConnectorPath(union: LayoutUnion): string {
  const geometry = unionConnectorGeometry(union);
  const parts: string[] = [];
  const line = (x1: number, y1: number, x2: number, y2: number) => {
    parts.push(`M ${pathNumber(x1)} ${pathNumber(y1)} L ${pathNumber(x2)} ${pathNumber(y2)}`);
  };
  if (geometry.marriage) {
    line(geometry.marriage.x1, geometry.marriage.y, geometry.marriage.x2, geometry.marriage.y);
  }
  if (geometry.stem) {
    line(geometry.stem.x, geometry.stem.y1, geometry.stem.x, geometry.stem.y2);
  }
  for (const drop of geometry.drops) line(drop.x, drop.y1, drop.x, drop.y2);
  if (geometry.bus) line(geometry.bus.x1, geometry.bus.y, geometry.bus.x2, geometry.bus.y);
  for (const drop of geometry.childDrops) line(drop.x, drop.y1, drop.x, drop.y2);
  return parts.join(' ');
}

export const EMPTY_LAYOUT: FamilyLayout = {
  width: 0,
  height: 0,
  empty: true,
  people: new Map(),
  unions: [],
  rows: [],
  maxLevel: -1,
  gutter: LABEL_GUTTER,
};

/* ───────────────────────────────── internals ───────────────────────────────── */

interface Block {
  id: string;
  level: number;
  members: string[];
  parentBlocks: Set<string>;
  childBlocks: Set<string>;
  width: number;
  minOrder: number;
}

interface RelationEdge {
  from: string;
  to: string;
  fromLevel: number;
  toLevel: number;
}

interface SweepSnapshot {
  rows: string[][];
  members: Map<string, string[]>;
}

interface QTerm {
  constant: number;
  coefs: Array<{ index: number; value: number }>;
}

function safeTopology(project: Topology): { people: Person[]; unions: Union[] } {
  const people = project.people.filter((p) => p && typeof p.id === 'string');
  const ids = new Set(people.map((p) => p.id));
  const seenUnionIds = new Set<string>();
  const unions: Union[] = [];
  for (const raw of project.unions) {
    if (!raw || typeof raw.id !== 'string' || seenUnionIds.has(raw.id)) continue;
    const partners: string[] = [];
    for (const id of raw.partners ?? []) if (ids.has(id) && !partners.includes(id)) partners.push(id);
    if (partners.length === 0 || partners.length > 2) continue;
    const children: string[] = [];
    for (const id of raw.children ?? []) {
      if (ids.has(id) && !children.includes(id) && !partners.includes(id)) children.push(id);
    }
    seenUnionIds.add(raw.id);
    unions.push({ ...raw, partners, children });
  }
  return { people, unions };
}

/** Order the members of one generation group so partners sit next to each other. */
function orderMembersInGroup(members: string[], unions: Union[]): string[] {
  const memberSet = new Set(members);
  const orderIndex = new Map(members.map((m, i) => [m, i]));
  const adj = new Map<string, Set<string>>(members.map((m) => [m, new Set<string>()]));
  for (const union of unions) {
    if (union.partners.length !== 2) continue;
    const [a, b] = union.partners;
    if (a !== b && memberSet.has(a) && memberSet.has(b)) {
      adj.get(a)?.add(b);
      adj.get(b)?.add(a);
    }
  }
  const remaining = new Set(members);
  const remainingDegree = (id: string): number => {
    let count = 0;
    for (const n of adj.get(id) ?? []) if (remaining.has(n)) count += 1;
    return count;
  };
  const result: string[] = [];
  while (remaining.size > 0) {
    // Start a new chain from the lowest-degree remaining member (deterministic tie-break).
    let start: string | null = null;
    let bestDeg = Infinity;
    for (const m of members) {
      if (!remaining.has(m)) continue;
      const deg = remainingDegree(m);
      if (deg < bestDeg) {
        bestDeg = deg;
        start = m;
      }
    }
    if (!start) break;
    let current: string | null = start;
    while (current) {
      remaining.delete(current);
      result.push(current);
      let next: string | null = null;
      let bestNextDeg = Infinity;
      for (const n of adj.get(current) ?? []) {
        if (!remaining.has(n)) continue;
        const deg = remainingDegree(n);
        if (deg < bestNextDeg || (deg === bestNextDeg && next && (orderIndex.get(n) ?? 0) < (orderIndex.get(next) ?? 0))) {
          bestNextDeg = deg;
          next = n;
        }
      }
      current = next;
    }
  }
  return result;
}

function average(values: number[]): number {
  let sum = 0;
  for (const v of values) sum += v;
  return values.length ? sum / values.length : 0;
}

/** Project onto the row constraints blockLeft[k+1] >= blockLeft[k] + width[k] + gap (isotonic PAVA). */
function projectRows(
  vector: number[],
  rows: number[][],
  widthsByVar: number[],
  out: number[],
): number[] {
  const n = vector.length;
  out.length = n;
  for (let i = 0; i < n; i += 1) out[i] = 0;
  for (const rowVars of rows) {
    if (rowVars.length === 0) continue;
    const cumulative: number[] = [];
    let acc = 0;
    for (let i = 0; i < rowVars.length; i += 1) {
      if (i > 0) acc += widthsByVar[rowVars[i - 1]] + BLOCK_GAP;
      cumulative.push(acc);
    }
    // Pool adjacent violators on y = left - cumulativeOffset (must be non-decreasing).
    const pooledValues: number[] = [];
    const pooledCounts: number[] = [];
    for (let i = 0; i < rowVars.length; i += 1) {
      let value = vector[rowVars[i]] - cumulative[i];
      let count = 1;
      while (pooledValues.length > 0 && pooledValues[pooledValues.length - 1] > value + 1e-12) {
        const prevValue = pooledValues.pop() as number;
        const prevCount = pooledCounts.pop() as number;
        value = (prevValue * prevCount + value * count) / (prevCount + count);
        count += prevCount;
      }
      pooledValues.push(value);
      pooledCounts.push(count);
    }
    let index = 0;
    for (let p = 0; p < pooledValues.length; p += 1) {
      for (let c = 0; c < pooledCounts[p]; c += 1) {
        out[rowVars[index]] = pooledValues[p] + cumulative[index];
        index += 1;
      }
    }
  }
  return out;
}

function solvePositions(
  rows: string[][],
  blockVar: Map<string, number>,
  widthsByVar: number[],
  terms: QTerm[],
): number[] {
  const n = widthsByVar.length;
  const rowVars = rows.map((row) => row.map((id) => blockVar.get(id) as number));
  const left = new Array<number>(n).fill(0);

  // Initialise: each row packed from left to right and centred around zero.
  for (let r = 0; r < rows.length; r += 1) {
    const vars = rowVars[r];
    if (vars.length === 0) continue;
    let cursor = 0;
    for (let i = 0; i < vars.length; i += 1) {
      left[vars[i]] = cursor;
      cursor += widthsByVar[vars[i]] + BLOCK_GAP;
    }
    const totalWidth = cursor - BLOCK_GAP;
    const shift = -totalWidth / 2;
    for (const v of vars) left[v] += shift;
  }
  if (n === 0 || terms.length === 0) return left;

  const applyATA = (vec: number[]): number[] => {
    const result = new Array<number>(n).fill(0);
    for (const term of terms) {
      let dot = 0;
      for (const c of term.coefs) dot += c.value * vec[c.index];
      for (const c of term.coefs) result[c.index] += c.value * dot;
    }
    return result;
  };

  // Largest eigenvalue of AᵀA via power iteration gives a safe gradient step (1/L).
  // Note: every term sums to zero across blocks (translation invariance), so a uniform
  // start vector would sit in the nullspace and falsely report L = 0. Use a varied start.
  let v = Array.from({ length: n }, (_, i) => Math.sin((i + 1) * 1.6180339887) + 0.1 * ((i % 5) - 2));
  let lipschitz = 0;
  for (let it = 0; it < 60; it += 1) {
    const w = applyATA(v);
    let norm = 0;
    for (const value of w) norm += value * value;
    norm = Math.sqrt(norm);
    if (norm < 1e-12) {
      lipschitz = 0;
      break;
    }
    lipschitz = norm;
    v = w.map((value) => value / norm);
  }
  if (lipschitz < 1e-12) return left;

  const step = 1 / lipschitz;
  const projected = new Array<number>(n).fill(0);
  const grad = new Array<number>(n).fill(0);
  const projectedY = new Array<number>(n).fill(0);
  let x = left.slice();
  let y = left.slice();
  let t = 1;
  const MAX_ITER = 8000;

  const fillGradient = (point: number[]) => {
    for (let i = 0; i < n; i += 1) grad[i] = 0;
    for (const term of terms) {
      let residual = term.constant;
      for (const c of term.coefs) residual += c.value * point[c.index];
      for (const c of term.coefs) grad[c.index] += c.value * residual;
    }
  };

  for (let iter = 0; iter < MAX_ITER; iter += 1) {
    fillGradient(y);
    for (let i = 0; i < n; i += 1) projectedY[i] = y[i] - step * grad[i];
    projectRows(projectedY, rowVars, widthsByVar, projected);
    const nextX = projected.slice();

    const tNext = (1 + Math.sqrt(1 + 4 * t * t)) / 2;
    const beta = (t - 1) / tNext;
    for (let i = 0; i < n; i += 1) y[i] = nextX[i] + beta * (nextX[i] - x[i]);
    x = nextX;
    t = tNext;

    // Stop once the projected-gradient step is negligible (the true KKT-style criterion,
    // unlike raw iterate movement which FISTA can make temporarily small too early).
    if (iter % 100 === 99) {
      fillGradient(x);
      for (let i = 0; i < n; i += 1) projectedY[i] = x[i] - step * grad[i];
      projectRows(projectedY, rowVars, widthsByVar, projected);
      let projectedStep = 0;
      for (let i = 0; i < n; i += 1) projectedStep = Math.max(projectedStep, Math.abs(projected[i] - x[i]));
      if (projectedStep < 0.005) break;
    }
  }
  // The final iterate is always projected; make sure of it and return.
  projectRows(x, rowVars, widthsByVar, projected);
  return projected.slice();
}

/* ─────────────────────────────── main layout ───────────────────────────────── */

/**
 * Deterministic, dependency-free family tree layout.
 *
 * 1. Partners share a generation group; generations come from the longest path DAG.
 * 2. Each group is a horizontal block with partners adjacent inside it.
 * 3. Block order is refined by barycentric sweeps (down + up) to reduce crossings.
 * 4. A constrained least-squares solve centres every union over its children while
 *    keeping blocks apart on each row (projected gradient / FISTA + PAVA projection).
 * 5. Union connectors get lanes so their horizontal buses never overlap.
 */
export function buildLayout(project: Topology): FamilyLayout {
  const { people, unions } = safeTopology(project);
  if (people.length === 0) return EMPTY_LAYOUT;

  const generations = computeGenerationModel({ people, unions });
  const maxLevel = Math.max(0, generations.levelCount - 1);
  const unionWithPartners = unions.filter((u) => u.partners.length >= 1);
  const groupOf = generations.groupOf;

  // Lookup tables reused by ordering, orientation and centring.
  const parentUnionByPerson = new Map<string, Union>();
  for (const union of unionWithPartners) {
    for (const child of union.children) if (!parentUnionByPerson.has(child)) parentUnionByPerson.set(child, union);
  }
  const partnerUnionsByPerson = new Map<string, Union[]>();
  for (const union of unionWithPartners) {
    for (const partner of union.partners) {
      const list = partnerUnionsByPerson.get(partner) ?? [];
      list.push(union);
      partnerUnionsByPerson.set(partner, list);
    }
  }

  // ── Blocks
  const blocks = new Map<string, Block>();
  const personOrder = new Map(people.map((p, i) => [p.id, i]));
  for (const group of generations.groups) {
    const members = orderMembersInGroup(group.members, unionWithPartners);
    blocks.set(group.id, {
      id: group.id,
      level: group.level,
      members,
      parentBlocks: new Set(),
      childBlocks: new Set(),
      width: members.length * CARD_W + Math.max(0, members.length - 1) * PARTNER_GAP,
      minOrder: Math.min(...group.members.map((m) => personOrder.get(m) ?? 0)),
    });
  }
  for (const union of unionWithPartners) {
    const parent = blocks.get(groupOf.get(union.partners[0]) as string);
    if (!parent) continue;
    for (const child of union.children) {
      const childBlock = blocks.get(groupOf.get(child) as string);
      if (!childBlock || childBlock.id === parent.id) continue;
      parent.childBlocks.add(childBlock.id);
      childBlock.parentBlocks.add(parent.id);
    }
  }

  // ── Seed order: DFS through families in creation order (keeps siblings together).
  const discovery = new Map<string, number>();
  let discoveryCounter = 0;
  const visit = (blockId: string) => {
    if (discovery.has(blockId)) return;
    discovery.set(blockId, discoveryCounter);
    discoveryCounter += 1;
    const block = blocks.get(blockId);
    if (!block) return;
    for (const member of block.members) {
      for (const union of unionWithPartners) {
        if (!union.partners.includes(member)) continue;
        for (const child of union.children) {
          const childGroup = groupOf.get(child);
          if (childGroup && childGroup !== blockId) visit(childGroup);
        }
      }
    }
  };
  const blockList = [...blocks.values()];
  const roots = blockList.filter((b) => b.parentBlocks.size === 0).sort((a, b) => a.minOrder - b.minOrder);
  for (const root of roots) visit(root.id);
  for (const block of [...blockList].sort((a, b) => a.minOrder - b.minOrder)) visit(block.id);

  let rows: string[][] = Array.from({ length: maxLevel + 1 }, () => []);
  for (const block of blockList) rows[block.level]?.push(block.id);
  rows = rows.map((row) =>
    row.sort((a, b) => (discovery.get(a) ?? 0) - (discovery.get(b) ?? 0)),
  );

  const positionMap = (currentRows: string[][]): Map<string, number> => {
    const map = new Map<string, number>();
    for (const row of currentRows) row.forEach((id, index) => map.set(id, index));
    return map;
  };

  const relations: RelationEdge[] = [];
  for (const block of blockList) {
    for (const childId of block.childBlocks) {
      const child = blocks.get(childId);
      if (child) relations.push({ from: block.id, to: child.id, fromLevel: block.level, toLevel: child.level });
    }
  }

  const crossingCount = (currentRows: string[][]): number => {
    if (relations.length > 1500) return 0;
    const pos = positionMap(currentRows);
    let crossings = 0;
    for (let i = 0; i < relations.length; i += 1) {
      const a = relations[i];
      const af = pos.get(a.from) ?? 0;
      const at = pos.get(a.to) ?? 0;
      for (let j = i + 1; j < relations.length; j += 1) {
        const b = relations[j];
        if (a.fromLevel !== b.fromLevel || a.toLevel !== b.toLevel) continue;
        const bf = pos.get(b.from) ?? 0;
        const bt = pos.get(b.to) ?? 0;
        if ((af - bf) * (at - bt) < 0) crossings += 1;
      }
    }
    return crossings;
  };

  const orientBlocks = (currentRows: string[][]) => {
    const pos = positionMap(currentRows);
    for (const row of currentRows) {
      for (let rowIndex = 0; rowIndex < row.length; rowIndex += 1) {
        const block = blocks.get(row[rowIndex]);
        if (!block || block.members.length < 2) continue;
        const k = block.members.length;
        const ideals: Array<{ i: number; target: number }> = [];
        block.members.forEach((member, i) => {
          let sum = 0;
          let count = 0;
          const parentUnion = parentUnionByPerson.get(member);
          if (parentUnion) {
            const parentBlockId = groupOf.get(parentUnion.partners[0]);
            if (parentBlockId && pos.has(parentBlockId)) {
              sum += (pos.get(parentBlockId) as number) + 0.5;
              count += 1;
            }
          }
          for (const union of partnerUnionsByPerson.get(member) ?? []) {
            const childPositions: number[] = [];
            for (const child of union.children) {
              const childBlockId = groupOf.get(child);
              if (childBlockId && pos.has(childBlockId)) childPositions.push(pos.get(childBlockId) as number);
            }
            if (childPositions.length > 0) {
              sum += average(childPositions) + 0.5;
              count += 1;
            }
          }
          if (count > 0) ideals.push({ i, target: sum / count });
        });
        if (ideals.length === 0) continue;
        const cost = (reversed: boolean): number => {
          let total = 0;
          for (const { i, target } of ideals) {
            const idx = reversed ? k - 1 - i : i;
            const predicted = rowIndex + ((idx - (k - 1) / 2) / Math.max(0.5, k - 1)) * 0.45;
            const diff = predicted - target;
            total += diff * diff;
          }
          return total;
        };
        if (cost(true) + 1e-9 < cost(false)) block.members = [...block.members].reverse();
      }
    }
  };

  const sortRow = (row: string[], pos: Map<string, number>, direction: 'down' | 'up'): string[] => {
    const scored = row.map((id, index) => {
      const block = blocks.get(id) as Block;
      const neighbours = direction === 'down' ? [...block.parentBlocks] : [...block.childBlocks];
      const positions = neighbours.map((n) => pos.get(n)).filter((v): v is number => v !== undefined);
      const score = positions.length > 0 ? average(positions) : index;
      return { id, index, score };
    });
    scored.sort((a, b) => a.score - b.score || a.index - b.index);
    return scored.map((entry) => entry.id);
  };

  const snapshot = (currentRows: string[][]): SweepSnapshot => ({
    rows: currentRows.map((row) => [...row]),
    members: new Map(blockList.map((b) => [b.id, [...b.members]])),
  });

  orientBlocks(rows);
  let best = snapshot(rows);
  let bestCrossings = crossingCount(rows);

  const SWEEPS = 10;
  for (let sweep = 0; sweep < SWEEPS; sweep += 1) {
    // Downward pass: place children under their parents.
    for (let level = 1; level <= maxLevel; level += 1) {
      const pos = positionMap(rows);
      rows[level] = sortRow(rows[level], pos, 'down');
    }
    // Upward pass: centre parents over their children.
    for (let level = maxLevel - 1; level >= 0; level -= 1) {
      const pos = positionMap(rows);
      rows[level] = sortRow(rows[level], pos, 'up');
    }
    orientBlocks(rows);
    const crossings = crossingCount(rows);
    if (crossings < bestCrossings) {
      bestCrossings = crossings;
      best = snapshot(rows);
    }
  }

  rows = best.rows;
  for (const [id, members] of best.members) {
    const block = blocks.get(id);
    if (block) block.members = members;
  }

  // ── Block variables in row order
  const blockVar = new Map<string, number>();
  const widthsByVar: number[] = [];
  for (const row of rows) {
    for (const id of row) {
      const block = blocks.get(id) as Block;
      blockVar.set(id, widthsByVar.length);
      widthsByVar.push(block.width);
    }
  }
  const membersOf = (id: string): string[] => (blocks.get(id) as Block).members;
  const centerOffset = (blockId: string, personId: string): number => {
    const members = membersOf(blockId);
    const i = members.indexOf(personId);
    return CARD_W / 2 + i * (CARD_W + PARTNER_GAP);
  };

  // ── Centring objective: every union's anchor should sit above the mean of its children.
  const terms: QTerm[] = [];
  for (const union of unionWithPartners) {
    if (union.children.length === 0) continue;
    const coefficients = new Map<number, number>();
    let constant = 0;
    const partnerWeight = 1 / union.partners.length;
    for (const partner of union.partners) {
      const blockId = groupOf.get(partner) as string;
      const v = blockVar.get(blockId);
      if (v === undefined) continue;
      coefficients.set(v, (coefficients.get(v) ?? 0) + partnerWeight);
      constant += partnerWeight * centerOffset(blockId, partner);
    }
    const childWeight = 1 / union.children.length;
    for (const child of union.children) {
      const blockId = groupOf.get(child) as string;
      const v = blockVar.get(blockId);
      if (v === undefined) continue;
      coefficients.set(v, (coefficients.get(v) ?? 0) - childWeight);
      constant -= childWeight * centerOffset(blockId, child);
    }
    const coefs = [...coefficients.entries()]
      .filter(([, value]) => Math.abs(value) > 1e-12)
      .map(([index, value]) => ({ index, value }));
    if (coefs.length > 0) terms.push({ constant, coefs });
  }

  const left = solvePositions(rows, blockVar, widthsByVar, terms);
  let minLeft = Infinity;
  for (const value of left) minLeft = Math.min(minLeft, value);
  if (!Number.isFinite(minLeft)) minLeft = 0;
  const shift = -minLeft;

  // ── Person geometry (block left edge → card top-left)
  const personX = new Map<string, number>();
  const layoutPeople = new Map<string, LayoutPerson>();
  for (const block of blockList) {
    const v = blockVar.get(block.id) as number;
    const blockLeft = left[v] + shift;
    block.members.forEach((member, i) => {
      const x = blockLeft + i * (CARD_W + PARTNER_GAP) + LABEL_GUTTER;
      const level = block.level;
      const centerX = x + CARD_W / 2;
      personX.set(member, centerX);
      layoutPeople.set(member, {
        id: member,
        x,
        y: 0,
        width: CARD_W,
        height: CARD_H,
        centerX,
        centerY: 0,
        level,
      });
    });
  }

  // ── Connector lanes
  interface PendingUnion {
    union: Union;
    level: number;
    lane: number;
    partnerXs: number[];
    childXs: number[];
    minX: number;
    maxX: number;
    anchorX: number;
    /** Childless side-by-side couples only draw a marriage line, so they need no bus lane. */
    needsLane: boolean;
  }
  const pending: PendingUnion[] = [];
  for (const union of unionWithPartners) {
    if (union.partners.length < 2 && union.children.length === 0) continue;
    const partnerXs = union.partners.map((id) => personX.get(id) as number).filter((v) => Number.isFinite(v));
    const childXs = union.children.map((id) => personX.get(id) as number).filter((v) => Number.isFinite(v));
    const all = [...partnerXs, ...childXs];
    if (all.length === 0) continue;
    const level = generations.personLevel.get(union.partners[0]) ?? 0;
    const adjacentCouple =
      partnerXs.length === 2 && Math.abs(Math.abs(partnerXs[0] - partnerXs[1]) - (CARD_W + PARTNER_GAP)) < 0.5;
    pending.push({
      union,
      level,
      lane: 0,
      partnerXs,
      childXs,
      minX: Math.min(...all),
      maxX: Math.max(...all),
      anchorX: average(partnerXs),
      needsLane: union.children.length > 0 || !adjacentCouple,
    });
  }
  const laneEndsByLevel = new Map<number, number[]>();
  const maxLaneByLevel = new Map<number, number>();
  for (const entry of [...pending].sort((a, b) => a.minX - b.minX || a.maxX - b.maxX || a.union.id.localeCompare(b.union.id))) {
    if (!entry.needsLane) {
      entry.lane = 0;
      continue;
    }
    const start = entry.minX - 12;
    const end = entry.maxX + 12;
    const laneEnds = laneEndsByLevel.get(entry.level) ?? [];
    let lane = laneEnds.findIndex((laneEnd) => laneEnd + 10 <= start);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(end);
    } else {
      laneEnds[lane] = end;
    }
    laneEndsByLevel.set(entry.level, laneEnds);
    entry.lane = lane;
    maxLaneByLevel.set(entry.level, Math.max(maxLaneByLevel.get(entry.level) ?? 0, lane));
  }

  // ── Vertical rhythm (extra lanes push following rows down).
  const rowTop: number[] = [TOP_PAD];
  for (let level = 0; level < maxLevel; level += 1) {
    const extraLanes = Math.max(0, (maxLaneByLevel.get(level) ?? 0) - 3);
    rowTop.push(rowTop[level] + CARD_H + ROW_GAP_BASE + extraLanes * LANE_STEP);
  }

  let maxBottom = 0;
  for (const person of layoutPeople.values()) {
    person.y = rowTop[person.level];
    person.centerY = person.y + CARD_H / 2;
    maxBottom = Math.max(maxBottom, person.y + CARD_H);
  }

  const layoutUnions: LayoutUnion[] = pending.map((entry) => {
    const busY = rowTop[entry.level] + CARD_H + BUS_OFFSET + entry.lane * LANE_STEP;
    maxBottom = Math.max(maxBottom, busY);
    return {
      id: entry.union.id,
      partners: entry.union.partners,
      children: entry.union.children,
      level: entry.level,
      lane: entry.lane,
      busY,
      minX: entry.minX,
      maxX: entry.maxX,
      partnerPoints: entry.union.partners
        .map((id) => ({ id, x: personX.get(id) as number, y: rowTop[entry.level] + CARD_H }))
        .filter((pt) => Number.isFinite(pt.x)),
      childPoints: entry.union.children
        .map((id) => ({ id, x: personX.get(id) as number, y: (layoutPeople.get(id)?.y ?? busY) }))
        .filter((pt) => Number.isFinite(pt.x)),
      anchorX: entry.anchorX,
      anchorY: busY,
    };
  });

  let rightEdge = 0;
  for (const person of layoutPeople.values()) rightEdge = Math.max(rightEdge, person.x + CARD_W);
  for (const union of layoutUnions) rightEdge = Math.max(rightEdge, union.maxX + CARD_W / 2);

  const layoutRows: LayoutRow[] = [];
  for (let level = 0; level <= maxLevel; level += 1) {
    layoutRows.push({ level, top: rowTop[level], centerY: rowTop[level] + CARD_H / 2 });
  }

  return {
    width: Math.ceil(rightEdge + RIGHT_PAD),
    height: Math.ceil(maxBottom + BOTTOM_PAD),
    empty: false,
    people: layoutPeople,
    unions: layoutUnions,
    rows: layoutRows,
    maxLevel,
    gutter: LABEL_GUTTER,
  };
}

/** Stable key describing only the topology that affects layout (so typing names never re-runs layout). */
export function layoutTopologyKey(project: { people: Array<{ id: string }>; unions: Union[] }): string {
  const people = project.people.map((p) => p.id).join(',');
  const unions = project.unions
    .map((u) => `${u.id}:${u.partners.join('+')}>${u.children.join('+')}`)
    .join('|');
  return `${people}::${unions}`;
}
