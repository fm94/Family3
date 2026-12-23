import { computeGenerationModel, type Topology } from './generations';
import type { Person, Union } from './types';

/* ───────────────────────────── geometry constants ───────────────────────────── */

export const CARD_W = 236;
export const CARD_H = 96;
/** Gap between partners — holds the side-by-side marriage line and the drop from its centre. */
export const PARTNER_GAP = 48;
/** Horizontal breathing room between blocks inside a shelf; also acts as a routing corridor. */
export const BLOCK_GAP = 64;
/** Vertical gap between two shelves of cards. */
export const SHELF_GAP = 112;

const SHELF_MAX_WIDTH = 2600;
const PAGE_PAD_X = 64;
const TOP_PAD = 54;
const BOTTOM_PAD = 64;
/** Clearance between routed connector lines and cards. */
const ROUTE_CLEARANCE = 12;
const ROUTE_STUB = ROUTE_CLEARANCE + 2;
const TURN_PENALTY = 26;
const OVERLAP_PENALTY = 2400;
const HOP_RADIUS = 7;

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
  /** Start of the connector: centre of the marriage line, or the parent column below a card. */
  anchorX: number;
  anchorY: number;
  /** Bottom-centre of each partner card and top-centre of each child card. */
  partnerPoints: LayoutPoint[];
  childPoints: LayoutPoint[];
  /** Horizontal line between two side-by-side partners at mid-height, when applicable. */
  marriage: { x1: number; x2: number; y: number } | null;
  /** Complete SVG path: marriage line, central stem, routed branches and crossing bridges. */
  connectorPath: string;
  /** Positions of the bridge arcs drawn where another connector crosses this one. */
  hops: Array<{ x: number; y: number }>;
}

export interface LayoutRow {
  level: number;
  /** Top-most card top and bottom-most card bottom of this generation (which may span shelves). */
  top: number;
  bottom: number;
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
  gutter: number;
  /** How many centered shelves the tree was packed into. */
  shelfCount: number;
}

export const EMPTY_LAYOUT: FamilyLayout = {
  width: 0,
  height: 0,
  empty: true,
  people: new Map(),
  unions: [],
  rows: [],
  maxLevel: -1,
  gutter: 0,
  shelfCount: 0,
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

interface Shelf {
  level: number;
  blocks: string[];
  width: number;
  top: number;
}

interface Point {
  x: number;
  y: number;
}

interface Segment {
  horizontal: boolean;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  hops: Array<{ center: number; radius: number }>;
}

interface Rect {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

interface RouteTarget {
  childId: string;
  blockId: string;
  cx: number;
  topY: number;
}

interface RouteSpec {
  union: Union;
  level: number;
  partners: string[];
  partnerPoints: LayoutPoint[];
  childPoints: LayoutPoint[];
  targets: RouteTarget[];
  marriage: { x1: number; x2: number; y: number } | null;
  anchorX: number;
  /** Fixed line from the marriage centre / parent bottom to the point where routing starts. */
  prefixLines: Point[][];
  /** Where the routed tree begins (outside the parent cards). */
  start: Point;
  anchorY: number;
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

/** Order a partner block so partners linked by a union sit next to each other. */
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

function uniqueSorted(values: number[], tolerance = 0.25): number[] {
  const sorted = [...values].sort((a, b) => a - b);
  const out: number[] = [];
  for (const value of sorted) {
    if (!Number.isFinite(value)) continue;
    if (out.length === 0 || value - out[out.length - 1] > tolerance) out.push(value);
  }
  return out;
}

function nearestIndex(values: number[], target: number): number {
  let lo = 0;
  let hi = values.length - 1;
  if (hi < 0) return 0;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (values[mid] < target) lo = mid + 1;
    else hi = mid;
  }
  if (lo > 0 && Math.abs(values[lo - 1] - target) <= Math.abs(values[lo] - target)) return lo - 1;
  return lo;
}

function fmt(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  return Object.is(rounded, -0) ? '0' : String(rounded);
}

/* ───────────────────────────── routing grid (A*) ───────────────────────────── */

class MinHeap {
  private readonly items: Array<{ f: number; state: number }> = [];

  get size(): number {
    return this.items.length;
  }

  push(f: number, state: number): void {
    const items = this.items;
    items.push({ f, state });
    let index = items.length - 1;
    while (index > 0) {
      const parent = (index - 1) >> 1;
      if (items[parent].f <= items[index].f) break;
      [items[parent], items[index]] = [items[index], items[parent]];
      index = parent;
    }
  }

  pop(): { f: number; state: number } | undefined {
    const items = this.items;
    if (items.length === 0) return undefined;
    const top = items[0];
    const last = items.pop() as { f: number; state: number };
    if (items.length > 0) {
      items[0] = last;
      let index = 0;
      for (;;) {
        const left = index * 2 + 1;
        const right = left + 1;
        let smallest = index;
        if (left < items.length && items[left].f < items[smallest].f) smallest = left;
        if (right < items.length && items[right].f < items[smallest].f) smallest = right;
        if (smallest === index) break;
        [items[smallest], items[index]] = [items[index], items[smallest]];
        index = smallest;
      }
    }
    return top;
  }
}

interface Router {
  nx: number;
  ny: number;
  occupiedH: Set<number>;
  occupiedV: Set<number>;
  nodeIdAt(point: Point): number;
  route(start: Point, target: Point, treeNodes: Set<number>): { points: Point[]; nodeIds: number[] } | null;
}

const DIRS = [
  { dx: 1, dy: 0, dir: 1, axis: 1 },
  { dx: -1, dy: 0, dir: 2, axis: 1 },
  { dx: 0, dy: 1, dir: 3, axis: 2 },
  { dx: 0, dy: -1, dir: 4, axis: 2 },
] as const;

function axisOf(dir: number): number {
  return dir === 0 ? 0 : dir <= 2 ? 1 : 2;
}

function oppositeOf(dir: number): number {
  return dir === 1 ? 2 : dir === 2 ? 1 : dir === 3 ? 4 : dir === 4 ? 3 : 0;
}

function buildRouter(cards: LayoutPerson[], specs: RouteSpec[], width: number, height: number): Router {
  const obstacles: Rect[] = cards.map((card) => ({
    x1: card.x - ROUTE_CLEARANCE,
    y1: card.y - ROUTE_CLEARANCE,
    x2: card.x + CARD_W + ROUTE_CLEARANCE,
    y2: card.y + CARD_H + ROUTE_CLEARANCE,
  }));

  const xsRaw: number[] = [0, width];
  const ysRaw: number[] = [0, height];
  for (const rect of obstacles) {
    xsRaw.push(rect.x1 - 4, rect.x1, (rect.x1 + rect.x2) / 2, rect.x2, rect.x2 + 4);
    ysRaw.push(rect.y1 - 4, rect.y1, (rect.y1 + rect.y2) / 2, rect.y2, rect.y2 + 4);
  }
  for (const spec of specs) {
    xsRaw.push(spec.anchorX, spec.start.x);
    ysRaw.push(spec.start.y);
    for (const target of spec.targets) {
      xsRaw.push(target.cx);
      ysRaw.push(target.topY - ROUTE_CLEARANCE, target.topY);
    }
  }
  const xs = uniqueSorted(xsRaw);
  const ys = uniqueSorted(ysRaw);
  const nx = xs.length;
  const ny = ys.length;
  const blockedNode = new Uint8Array(nx * ny);
  const blockedH = new Uint8Array(nx * ny);
  const blockedV = new Uint8Array(nx * ny);

  const lowerBound = (arr: number[], value: number): number => {
    let lo = 0;
    let hi = arr.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (arr[mid] < value - 0.01) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };

  for (const rect of obstacles) {
    const ix1 = lowerBound(xs, rect.x1);
    const ix2 = lowerBound(xs, rect.x2);
    const iy1 = lowerBound(ys, rect.y1);
    const iy2 = lowerBound(ys, rect.y2);
    // Grid nodes strictly inside the inflated card are blocked.
    for (let iy = 0; iy < ny; iy += 1) {
      if (ys[iy] <= rect.y1 + 0.05 || ys[iy] >= rect.y2 - 0.05) continue;
      for (let ix = Math.max(0, ix1); ix <= Math.min(nx - 1, ix2); ix += 1) {
        if (xs[ix] > rect.x1 + 0.05 && xs[ix] < rect.x2 - 0.05) blockedNode[iy * nx + ix] = 1;
      }
    }
    // Grid edges whose midpoint crosses the card interior are blocked (no jumping over it).
    for (let iy = 0; iy < ny; iy += 1) {
      if (ys[iy] <= rect.y1 + 0.05 || ys[iy] >= rect.y2 - 0.05) continue;
      for (let ix = Math.max(0, ix1 - 1); ix < Math.min(nx - 1, ix2 + 2); ix += 1) {
        const mid = (xs[ix] + xs[ix + 1]) / 2;
        if (mid > rect.x1 && mid < rect.x2) blockedH[iy * nx + ix] = 1;
      }
    }
    for (let ix = 0; ix < nx; ix += 1) {
      if (xs[ix] <= rect.x1 + 0.05 || xs[ix] >= rect.x2 - 0.05) continue;
      for (let iy = Math.max(0, iy1 - 1); iy < Math.min(ny - 1, iy2 + 2); iy += 1) {
        const mid = (ys[iy] + ys[iy + 1]) / 2;
        if (mid > rect.y1 && mid < rect.y2) blockedV[iy * nx + ix] = 1;
      }
    }
  }

  const stateCount = nx * ny * 5;
  const dist = new Float64Array(stateCount);
  const came = new Int32Array(stateCount);
  const closed = new Uint8Array(stateCount);
  const occupiedH = new Set<number>();
  const occupiedV = new Set<number>();

  const nodeIdAt = (point: Point): number => {
    const ix = nearestIndex(xs, point.x);
    const iy = nearestIndex(ys, point.y);
    return iy * nx + ix;
  };

  function route(start: Point, target: Point, treeNodes: Set<number>): { points: Point[]; nodeIds: number[] } | null {
    const startNode = nodeIdAt(start);
    const targetIx = nearestIndex(xs, target.x);
    const targetIy = nearestIndex(ys, target.y);
    const targetNode = targetIy * nx + targetIx;
    treeNodes.add(startNode);
    if (blockedNode[targetNode] || blockedNode[startNode]) return null;

    dist.fill(Number.POSITIVE_INFINITY);
    came.fill(-1);
    closed.fill(0);
    const heap = new MinHeap();
    const heuristic = (node: number): number => {
      const ix = node % nx;
      const iy = (node - ix) / nx;
      return Math.abs(xs[ix] - xs[targetIx]) + Math.abs(ys[iy] - ys[targetIy]);
    };
    for (const node of treeNodes) {
      const state = node * 5;
      dist[state] = 0;
      came[state] = -2;
      heap.push(heuristic(node), state);
    }

    let goalState = -1;
    while (heap.size > 0) {
      const top = heap.pop();
      if (!top) break;
      const state = top.state;
      if (closed[state]) continue;
      closed[state] = 1;
      const node = Math.floor(state / 5);
      const dir = state % 5;
      if (node === targetNode) {
        goalState = state;
        break;
      }
      const ix = node % nx;
      const iy = (node - ix) / nx;
      for (const move of DIRS) {
        if (dir !== 0 && move.dir === oppositeOf(dir)) continue;
        const jx = ix + move.dx;
        const jy = iy + move.dy;
        if (jx < 0 || jy < 0 || jx >= nx || jy >= ny) continue;
        const nextNode = jy * nx + jx;
        if (blockedNode[nextNode]) continue;
        let edgeKey: number;
        if (move.dx === 1) {
          edgeKey = iy * nx + ix;
          if (blockedH[edgeKey]) continue;
        } else if (move.dx === -1) {
          edgeKey = iy * nx + (ix - 1);
          if (blockedH[edgeKey]) continue;
        } else if (move.dy === 1) {
          edgeKey = iy * nx + ix;
          if (blockedV[edgeKey]) continue;
        } else {
          edgeKey = (iy - 1) * nx + ix;
          if (blockedV[edgeKey]) continue;
        }
        let extra = 0;
        if (dir !== 0 && axisOf(dir) !== move.axis) extra += TURN_PENALTY;
        if (move.axis === 1 && occupiedH.has(edgeKey)) extra += OVERLAP_PENALTY;
        if (move.axis === 2 && occupiedV.has(edgeKey)) extra += OVERLAP_PENALTY;
        const step = Math.abs(xs[jx] - xs[ix]) + Math.abs(ys[jy] - ys[iy]);
        const nextState = nextNode * 5 + move.dir;
        const nextDist = dist[state] + step + extra;
        if (nextDist + 1e-9 < dist[nextState]) {
          dist[nextState] = nextDist;
          came[nextState] = state;
          heap.push(nextDist + heuristic(nextNode), nextState);
        }
      }
    }
    if (goalState < 0) return null;

    const nodesReversed: number[] = [];
    let cursor = goalState;
    let guard = 0;
    while (cursor >= 0 && guard < stateCount + 5) {
      nodesReversed.push(Math.floor(cursor / 5));
      const previous = came[cursor];
      if (previous === -2) break;
      cursor = previous;
      guard += 1;
    }
    const nodeIds = nodesReversed.reverse();
    const points = nodeIds.map((node) => {
      const ix = node % nx;
      const iy = (node - ix) / nx;
      return { x: xs[ix], y: ys[iy] };
    });
    return { points, nodeIds };
  }

  return { nx, ny, occupiedH, occupiedV, nodeIdAt, route };
}

/* ───────────────────────────── connector segments ──────────────────────────── */

function simplifyPolyline(points: Point[]): Point[] {
  const cleaned: Point[] = [];
  for (const point of points) {
    const last = cleaned[cleaned.length - 1];
    if (!last || Math.abs(last.x - point.x) > 0.01 || Math.abs(last.y - point.y) > 0.01) cleaned.push(point);
  }
  const out: Point[] = [];
  for (const point of cleaned) {
    while (out.length >= 2) {
      const a = out[out.length - 2];
      const b = out[out.length - 1];
      const collinearX = Math.abs(a.x - b.x) <= 0.01 && Math.abs(b.x - point.x) <= 0.01;
      const collinearY = Math.abs(a.y - b.y) <= 0.01 && Math.abs(b.y - point.y) <= 0.01;
      if (collinearX || collinearY) out.pop();
      else break;
    }
    out.push(point);
  }
  return out;
}

function polylineToSegments(points: Point[]): Segment[] {
  const simplified = simplifyPolyline(points);
  const out: Segment[] = [];
  for (let i = 1; i < simplified.length; i += 1) {
    const a = simplified[i - 1];
    const b = simplified[i];
    const horizontal = Math.abs(a.y - b.y) <= 0.01;
    if (!horizontal && Math.abs(a.x - b.x) > 0.01) continue; // only orthogonal segments are emitted
    out.push({
      horizontal,
      x1: Math.min(a.x, b.x),
      y1: Math.min(a.y, b.y),
      x2: Math.max(a.x, b.x),
      y2: Math.max(a.y, b.y),
      hops: [],
    });
  }
  return out;
}

function segmentPath(segment: Segment): string {
  if (!segment.horizontal) {
    return `M ${fmt(segment.x1)} ${fmt(segment.y1)} L ${fmt(segment.x1)} ${fmt(segment.y2)}`;
  }
  const y = segment.y1;
  if (segment.hops.length === 0) {
    return `M ${fmt(segment.x1)} ${fmt(y)} L ${fmt(segment.x2)} ${fmt(y)}`;
  }
  let d = `M ${fmt(segment.x1)} ${fmt(y)}`;
  for (const hop of segment.hops) {
    const left = hop.center - hop.radius;
    const right = hop.center + hop.radius;
    // A small semicircle bridges over the crossing line; sweep=1 arches upward in SVG.
    d += ` L ${fmt(left)} ${fmt(y)} A ${fmt(hop.radius)} ${fmt(hop.radius)} 0 0 1 ${fmt(right)} ${fmt(y)}`;
  }
  d += ` L ${fmt(segment.x2)} ${fmt(y)}`;
  return d;
}

/* ───────────────────────────────── layout ──────────────────────────────────── */

/**
 * Deterministic layout for a family tree.
 *
 * True generations (parents always one row above children) are computed in `generations.ts`,
 * but instead of stretching every generation into one long horizontal line, blocks are packed
 * into centered shelves of at most ~2600 px. Each shelf sits on the same centre axis, so the
 * whole diagram stays compact and balanced for printing.
 *
 * Connectors are routed orthogonally around the cards on a shared grid (A* with bend and
 * overlap penalties). Side-by-side couples get the short horizontal marriage line with one
 * vertical drop from its exact centre; where another connector has to cross a horizontal run,
 * the line jumps over it with a small bridge arc so crossings are unambiguous.
 */
export function buildLayout(project: Topology): FamilyLayout {
  const { people, unions } = safeTopology(project);
  if (people.length === 0) return EMPTY_LAYOUT;

  const generations = computeGenerationModel({ people, unions });
  const maxLevel = Math.max(0, generations.levelCount - 1);
  const unionWithPartners = unions.filter((u) => u.partners.length >= 1);
  const groupOf = generations.groupOf;
  const personOrder = new Map(people.map((p, i) => [p.id, i]));

  // ── Blocks (partners stay together as one rigid horizontal unit)
  const blocks = new Map<string, Block>();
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
  const blockList = [...blocks.values()];

  // ── Order blocks: family discovery first, then barycentre sweeps.
  const discovery = new Map<string, number>();
  let discoveryCounter = 0;
  const visit = (blockId: string): void => {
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
  const roots = blockList.filter((b) => b.parentBlocks.size === 0).sort((a, b) => a.minOrder - b.minOrder);
  for (const root of roots) visit(root.id);
  for (const block of [...blockList].sort((a, b) => a.minOrder - b.minOrder)) visit(block.id);

  const rows: string[][] = Array.from({ length: maxLevel + 1 }, () => []);
  for (const block of blockList) rows[block.level]?.push(block.id);
  for (const row of rows) row.sort((a, b) => (discovery.get(a) ?? 0) - (discovery.get(b) ?? 0));

  const sortLevel = (level: number, useParents: boolean): void => {
    const current = rows[level];
    if (!current || current.length < 2) return;
    const neighbourLevel = useParents ? level - 1 : level + 1;
    const neighbours = rows[neighbourLevel];
    if (!neighbours || neighbours.length === 0) return;
    const pos = new Map(neighbours.map((id, index) => [id, index]));
    const currentIndex = new Map(current.map((id, index) => [id, index]));
    const scored = current.map((id) => {
      const block = blocks.get(id) as Block;
      const linked = [...(useParents ? block.parentBlocks : block.childBlocks)];
      const positions = linked.map((n) => pos.get(n)).filter((v): v is number => v !== undefined);
      return {
        id,
        score: positions.length > 0 ? average(positions) : (currentIndex.get(id) ?? 0),
        index: currentIndex.get(id) ?? 0,
      };
    });
    scored.sort((a, b) => a.score - b.score || a.index - b.index || a.id.localeCompare(b.id));
    rows[level] = scored.map((entry) => entry.id);
  };
  for (let sweep = 0; sweep < 5; sweep += 1) {
    for (let level = 1; level <= maxLevel; level += 1) sortLevel(level, true);
    for (let level = maxLevel - 1; level >= 0; level -= 1) sortLevel(level, false);
  }

  // ── Shelf packing: wrap each generation into centered slices no wider than SHELF_MAX_WIDTH.
  const shelves: Shelf[] = [];
  for (let level = 0; level <= maxLevel; level += 1) {
    const ids = rows[level] ?? [];
    let current: string[] = [];
    let currentWidth = 0;
    const flush = (): void => {
      if (current.length === 0) return;
      shelves.push({ level, blocks: current, width: currentWidth, top: 0 });
      current = [];
      currentWidth = 0;
    };
    for (const id of ids) {
      const block = blocks.get(id) as Block;
      const candidateWidth = current.length === 0 ? block.width : currentWidth + BLOCK_GAP + block.width;
      if (current.length > 0 && candidateWidth > SHELF_MAX_WIDTH) {
        flush();
        current = [id];
        currentWidth = block.width;
      } else {
        current.push(id);
        currentWidth = candidateWidth;
      }
    }
    flush();
  }
  const maxShelfWidth = shelves.reduce((max, shelf) => Math.max(max, shelf.width), 0);
  const contentWidth = Math.max(CARD_W, maxShelfWidth);
  const width = Math.ceil(contentWidth + PAGE_PAD_X * 2);
  let shelfY = TOP_PAD;
  for (const shelf of shelves) {
    shelf.top = shelfY;
    shelfY += CARD_H + SHELF_GAP;
  }
  const height = Math.ceil((shelves.length > 0 ? shelves[shelves.length - 1].top + CARD_H : TOP_PAD) + BOTTOM_PAD);

  // ── Assign coordinates. Every shelf is centred on the same vertical axis.
  const layoutPeople = new Map<string, LayoutPerson>();
  for (const shelf of shelves) {
    let cursor = PAGE_PAD_X + (contentWidth - shelf.width) / 2;
    for (const blockId of shelf.blocks) {
      const block = blocks.get(blockId) as Block;
      block.members.forEach((member, index) => {
        const x = cursor + index * (CARD_W + PARTNER_GAP);
        const y = shelf.top;
        layoutPeople.set(member, {
          id: member,
          x,
          y,
          width: CARD_W,
          height: CARD_H,
          centerX: x + CARD_W / 2,
          centerY: y + CARD_H / 2,
          level: block.level,
        });
      });
      cursor += block.width + BLOCK_GAP;
    }
  }

  // ── Generation metadata (for counters; a generation may occupy several shelves).
  const layoutRows: LayoutRow[] = [];
  for (let level = 0; level <= maxLevel; level += 1) {
    const own = shelves.filter((shelf) => shelf.level === level);
    const top = own.length ? Math.min(...own.map((shelf) => shelf.top)) : 0;
    const bottom = own.length ? Math.max(...own.map((shelf) => shelf.top + CARD_H)) : 0;
    layoutRows.push({ level, top, bottom, centerY: (top + bottom) / 2 });
  }

  // ── Connector specifications (one per visible union).
  const specs: RouteSpec[] = [];
  for (const union of unionWithPartners) {
    if (union.partners.length < 2 && union.children.length === 0) continue;
    const partnerCards = union.partners
      .map((id) => layoutPeople.get(id))
      .filter((card): card is LayoutPerson => Boolean(card))
      .sort((a, b) => a.x - b.x);
    if (partnerCards.length === 0) continue;
    const childCards = union.children
      .map((id) => layoutPeople.get(id))
      .filter((card): card is LayoutPerson => card !== undefined && card.y > partnerCards[0].y);
    const partnerPoints: LayoutPoint[] = partnerCards.map((card) => ({
      id: card.id,
      x: card.centerX,
      y: card.y + CARD_H,
    }));
    const childPoints: LayoutPoint[] = childCards.map((card) => ({ id: card.id, x: card.centerX, y: card.y }));
    const sideBySide =
      partnerCards.length === 2 &&
      Math.abs(partnerCards[1].centerX - partnerCards[0].centerX - (CARD_W + PARTNER_GAP)) < 0.5;
    const bottomY = Math.max(...partnerCards.map((card) => card.y + CARD_H));
    const centerY = partnerCards[0].y + CARD_H / 2;
    let anchorX: number;
    let marriage: { x1: number; x2: number; y: number } | null = null;
    const prefixLines: Point[][] = [];
    if (sideBySide) {
      const left = partnerCards[0];
      const right = partnerCards[1];
      marriage = { x1: left.x + CARD_W, x2: right.x, y: centerY };
      anchorX = (marriage.x1 + marriage.x2) / 2;
    } else {
      anchorX = average(partnerCards.map((card) => card.centerX));
    }
    const startY = bottomY + ROUTE_STUB;
    const start: Point = { x: anchorX, y: startY };
    if (childCards.length > 0) {
      const trunkStartY = sideBySide ? centerY : bottomY;
      prefixLines.push([
        { x: anchorX, y: trunkStartY },
        { x: anchorX, y: startY },
      ]);
    }
    specs.push({
      union,
      level: partnerCards[0].level,
      partners: union.partners,
      partnerPoints,
      childPoints,
      targets: childCards.map((card) => ({
        childId: card.id,
        blockId: groupOf.get(card.id) ?? '',
        cx: card.centerX,
        topY: card.y,
      })),
      marriage,
      anchorX,
      prefixLines,
      start,
      anchorY: childCards.length > 0 ? startY : centerY,
    });
  }

  // ── Orthogonal routing on a shared grid, with occupancy penalties to avoid stacked lines.
  const router = buildRouter([...layoutPeople.values()], specs, width, height);
  const unionSegments = new Map<string, Segment[]>();

  for (const spec of specs) {
    const segments: Segment[] = [];
    const addPolyline = (points: Point[]): void => {
      for (const segment of polylineToSegments(points)) segments.push(segment);
    };
    if (spec.marriage) {
      addPolyline([
        { x: spec.marriage.x1, y: spec.marriage.y },
        { x: spec.marriage.x2, y: spec.marriage.y },
      ]);
    }
    for (const line of spec.prefixLines) addPolyline(line);

    if (spec.targets.length > 0) {
      const startNode = router.nodeIdAt(spec.start);
      const treeNodes = new Set<number>([startNode]);
      const usedH: number[] = [];
      const usedV: number[] = [];
      for (const target of spec.targets) {
        const endPoint: Point = { x: target.cx, y: target.topY - ROUTE_CLEARANCE };
        const routed = router.route(spec.start, endPoint, treeNodes);
        if (routed) {
          for (const node of routed.nodeIds) treeNodes.add(node);
          // Collect used grid edges for this union only; sharing a trunk between siblings is
          // desirable, so these are committed to the shared occupancy map after all children.
          for (let i = 1; i < routed.nodeIds.length; i += 1) {
            const a = routed.nodeIds[i - 1];
            const b = routed.nodeIds[i];
            const aix = a % router.nx;
            const aiy = (a - aix) / router.nx;
            const bix = b % router.nx;
            const biy = (b - bix) / router.nx;
            if (aiy === biy) usedH.push(aiy * router.nx + Math.min(aix, bix));
            else usedV.push(Math.min(aiy, biy) * router.nx + aix);
          }
          addPolyline(simplifyPolyline([...routed.points, { x: target.cx, y: target.topY }]));
        } else {
          // Deterministic fallback: simple elbow via the parent's column.
          addPolyline(
            simplifyPolyline([
              spec.start,
              { x: target.cx, y: spec.start.y },
              { x: target.cx, y: target.topY - ROUTE_CLEARANCE },
              { x: target.cx, y: target.topY },
            ]),
          );
        }
      }
      // Later unions should avoid corridors this union already uses, so different families do
      // not stack on top of each other; siblings inside this union could share them freely.
      for (const key of usedH) router.occupiedH.add(key);
      for (const key of usedV) router.occupiedV.add(key);
    }
    unionSegments.set(spec.union.id, segments);
  }

  // ── Crossing bridges: a horizontal segment hops over any other union's vertical segment.
  const allSegments = [...unionSegments.values()];
  for (const segments of allSegments) {
    for (const horizontal of segments) {
      if (!horizontal.horizontal) continue;
      const xsCross: number[] = [];
      for (const other of allSegments) {
        if (other === segments) continue;
        for (const vertical of other) {
          if (vertical.horizontal) continue;
          const x = vertical.x1;
          if (x <= horizontal.x1 + 1.5 || x >= horizontal.x2 - 1.5) continue;
          if (horizontal.y1 <= vertical.y1 + 1.5 || horizontal.y1 >= vertical.y2 - 1.5) continue;
          xsCross.push(x);
        }
      }
      if (xsCross.length === 0) continue;
      xsCross.sort((a, b) => a - b);
      const clusters: Array<{ min: number; max: number }> = [];
      for (const x of xsCross) {
        const last = clusters[clusters.length - 1];
        if (last && x - last.max <= 2 * HOP_RADIUS + 3) last.max = x;
        else clusters.push({ min: x, max: x });
      }
      for (const cluster of clusters) {
        const center = (cluster.min + cluster.max) / 2;
        const radius = HOP_RADIUS + (cluster.max - cluster.min) / 2;
        if (center - radius <= horizontal.x1 + 1 || center + radius >= horizontal.x2 - 1) continue;
        horizontal.hops.push({ center, radius });
      }
    }
  }

  const layoutUnions: LayoutUnion[] = specs.map((spec) => {
    const segments = unionSegments.get(spec.union.id) ?? [];
    const hops = segments.flatMap((segment) => segment.hops.map((hop) => ({ x: hop.center, y: segment.y1 })));
    return {
      id: spec.union.id,
      partners: spec.partners,
      children: spec.union.children,
      level: spec.level,
      anchorX: spec.anchorX,
      anchorY: spec.anchorY,
      partnerPoints: spec.partnerPoints,
      childPoints: spec.childPoints,
      marriage: spec.marriage,
      connectorPath: segments.map(segmentPath).join(' '),
      hops,
    };
  });

  return {
    width,
    height,
    empty: false,
    people: layoutPeople,
    unions: layoutUnions,
    rows: layoutRows,
    maxLevel,
    gutter: 0,
    shelfCount: shelves.length,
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