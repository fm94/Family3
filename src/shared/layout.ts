import { computeGenerationModel, type Topology } from './generations';
import { familyKey } from './model';
import type { Person, Union } from './types';

/* ───────────────────────────── geometry constants ───────────────────────────── */

export const CARD_W = 236;
export const CARD_H = 96;
/** Gap between partners — holds the side-by-side marriage line. */
export const PARTNER_GAP = 48;
/** Horizontal breathing room between independent blocks in one generation row. */
export const BLOCK_GAP = 56;
/** Minimum vertical gap between two generation rows (room for connector buses). */
export const ROW_GAP = 132;

export const PAGE_PAD_X = 64;
export const TOP_PAD = 54;
export const BOTTOM_PAD = 64;
/** First horizontal bus lane below a row of cards. */
const LANE_BASE = 28;
/** Distance between two neighbouring horizontal bus lanes. */
const LANE_STEP = 12;
/** Minimum space kept between the lowest bus lane and the next row of cards. */
const LANE_BOTTOM_CLEARANCE = 30;
/** Clearance between A*-routed connector lines and cards. */
const ROUTE_CLEARANCE = 12;
const TURN_PENALTY = 26;
const OVERLAP_PENALTY = 2400;
const HOP_RADIUS = 7;
/** Total accelerated projected-gradient iterations for horizontal block placement. */
const X_SOLVER_ITERATIONS = 1500;
/**
 * Soft distance limit (px). Parent↔child pulls inside this distance stay quadratic, keeping
 * tight family clusters tightly packed. Longer pulls become linear (Huber loss) so one
 * far-flung marriage cannot drag a parent away from the relatives sitting next to it.
 */
const LOCAL_EDGE_SOFT_LIMIT = 360;
const X_SOLVER_OUTER_ROUNDS = 5;

/* ───────────────────────────── public layout types ─────────────────────────── */

/** How the family tree is arranged. Only `generations` uses generation rows. */
export type LayoutMode = 'generations' | 'compact' | 'grid' | 'center';

export interface LayoutModeOption {
  id: LayoutMode;
  label: string;
  description: string;
}

export const LAYOUT_MODES: readonly LayoutModeOption[] = [
  {
    id: 'generations',
    label: 'Generations',
    description: 'Classic generation rows with parents centred over their children.',
  },
  {
    id: 'compact',
    label: 'Compact families',
    description:
      'No generation rows: parents and their children are grouped into compact wrapped family tiles, then linked together.',
  },
  {
    id: 'grid',
    label: 'Family grid',
    description:
      'Recursive family-tree layout: parents sit above a near-square grid of their children, generations keep flowing downward, and each child continues its own family tree below.',
  },
  {
    id: 'center',
    label: 'Centered tree',
    description:
      'No generation rows: the whole family is packed as one compact tree centred in the middle.',
  },
];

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
  /** Where the connector leaves the parent side (marriage midpoint or parent column). */
  anchorX: number;
  anchorY: number;
  /** Bottom-centre of each partner card and the attachment point of each child card. */
  partnerPoints: LayoutPoint[];
  childPoints: LayoutPoint[];
  /** Horizontal line between two side-by-side partners at mid-height, when applicable. */
  marriage: { x1: number; x2: number; y: number } | null;
  /** Complete SVG path: marriage line, stems, buses, drops, far routes and crossing bridges. */
  connectorPath: string;
  /** Positions of the bridge arcs drawn where another connector crosses this one. */
  hops: Array<{ x: number; y: number }>;
}

export interface LayoutRow {
  level: number;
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
  /** Left gutter reserved by older renderers; rows start at PAGE_PAD_X so this is 0. */
  gutter: number;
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
};

/* ───────────────────────────────── internals ───────────────────────────────── */

interface Block {
  id: string;
  level: number;
  /** Final left-to-right card order inside the block (two-partner blocks may be flipped). */
  members: string[];
  width: number;
  minOrder: number;
  /** Unions whose parent block is this block, in project order. */
  unions: string[];
  parentBlocks: Set<string>;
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

interface WeightedEdge {
  a: string;
  b: string;
  w: number;
}

/** A union's complete layout description while connectors are being built. */
interface ConnectorSpec {
  union: Union;
  level: number;
  parentBlockId: string;
  partnerPoints: LayoutPoint[];
  childPoints: LayoutPoint[];
  marriage: { x1: number; x2: number; y: number } | null;
  anchorX: number;
  anchorY: number;
  nearChildren: Array<{ id: string; cx: number; topY: number }>;
  farChildren: Array<{ id: string; cx: number; topY: number }>;
  segments: Segment[];
  farStart: Point | null;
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

/**
 * Unions that list the same partners describe one family (children are sometimes recorded in
 * separate union entries). Coalesce them — partners unchanged, children merged in project order —
 * so the couple gets one stem and one bus in the diagram instead of one connector per record.
 */
function coalesceUnionRecords(unions: Union[]): Union[] {
  const byFamily = new Map<string, Union>();
  for (const union of unions) {
    const key = familyKey(union.partners);
    const existing = byFamily.get(key);
    if (!existing) {
      byFamily.set(key, { ...union, partners: [...union.partners], children: [...union.children] });
      continue;
    }
    const seen = new Set(existing.children);
    for (const child of union.children) {
      if (seen.has(child)) continue;
      seen.add(child);
      existing.children.push(child);
    }
  }
  return [...byFamily.values()];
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
        if (
          deg < bestNextDeg ||
          (deg === bestNextDeg && next && (orderIndex.get(n) ?? 0) < (orderIndex.get(next) ?? 0))
        ) {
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

interface RouteRequest {
  start: Point;
  targets: Array<{ cx: number; topY: number }>;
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

function buildRouter(
  cards: LayoutPerson[],
  requests: RouteRequest[],
  width: number,
  height: number,
  seedPoints: Point[] = [],
  coordinateTolerance = 0.25,
): Router {
  const obstacles: Rect[] = cards.map((card) => ({
    x1: card.x - ROUTE_CLEARANCE,
    y1: card.y - ROUTE_CLEARANCE,
    x2: card.x + CARD_W + ROUTE_CLEARANCE,
    y2: card.y + CARD_H + ROUTE_CLEARANCE,
  }));

  const xsRaw: number[] = [0, width];
  const ysRaw: number[] = [0, height];
  for (const point of seedPoints) {
    xsRaw.push(point.x);
    ysRaw.push(point.y);
  }
  for (const rect of obstacles) {
    xsRaw.push(rect.x1 - 4, rect.x1, (rect.x1 + rect.x2) / 2, rect.x2, rect.x2 + 4);
    ysRaw.push(rect.y1 - 4, rect.y1, (rect.y1 + rect.y2) / 2, rect.y2, rect.y2 + 4);
  }
  for (const request of requests) {
    xsRaw.push(request.start.x);
    ysRaw.push(request.start.y);
    for (const target of request.targets) {
      xsRaw.push(target.cx);
      ysRaw.push(target.topY - ROUTE_CLEARANCE, target.topY);
    }
  }
  const xs = uniqueSorted(xsRaw, coordinateTolerance);
  const ys = uniqueSorted(ysRaw, coordinateTolerance);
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
    for (let iy = 0; iy < ny; iy += 1) {
      if (ys[iy] <= rect.y1 + 0.05 || ys[iy] >= rect.y2 - 0.05) continue;
      for (let ix = Math.max(0, ix1); ix <= Math.min(nx - 1, ix2); ix += 1) {
        if (xs[ix] > rect.x1 + 0.05 && xs[ix] < rect.x2 - 0.05) blockedNode[iy * nx + ix] = 1;
      }
    }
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

function addPolyline(segments: Segment[], points: Point[]): void {
  const simplified = simplifyPolyline(points);
  for (let i = 1; i < simplified.length; i += 1) {
    const a = simplified[i - 1];
    const b = simplified[i];
    const horizontal = Math.abs(a.y - b.y) <= 0.01;
    if (!horizontal && Math.abs(a.x - b.x) > 0.01) continue; // only orthogonal segments are emitted
    const segment: Segment = {
      horizontal,
      x1: Math.min(a.x, b.x),
      y1: Math.min(a.y, b.y),
      x2: Math.max(a.x, b.x),
      y2: Math.max(a.y, b.y),
      hops: [],
    };
    if (segment.x2 - segment.x1 <= 0.01 && segment.y2 - segment.y1 <= 0.01) continue;
    segments.push(segment);
  }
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

/** A horizontal segment hops over any other union's vertical segment it crosses. */
function addCrossingBridges(allSegments: Segment[][]): void {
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
}

/* ───────────────────────── horizontal placement solver ─────────────────────── */

/** Project onto the nondecreasing cone using pool-adjacent-violators (isotonic regression). */
function isotonicNondecreasing(values: number[]): number[] {
  const sums: number[] = [];
  const counts: number[] = [];
  for (const value of values) {
    let sum = value;
    let count = 1;
    while (sums.length > 0 && sums[sums.length - 1] / counts[counts.length - 1] > sum / count) {
      const previousSum = sums.pop() as number;
      const previousCount = counts.pop() as number;
      sum += previousSum;
      count += previousCount;
    }
    sums.push(sum);
    counts.push(count);
  }
  const out: number[] = [];
  for (let k = 0; k < sums.length; k += 1) {
    const value = sums[k] / counts[k];
    for (let j = 0; j < counts[k]; j += 1) out.push(value);
  }
  return out;
}

/**
 * 1-D horizontal placement for all blocks.
 *
 * Each row has a fixed left-to-right block order. Adjacent blocks must keep
 * `(widthA + widthB) / 2 + BLOCK_GAP` between their centres; that feasible set is projected
 * exactly with isotonic regression after subtracting cumulative offsets. Inside that set we
 * keep tight parent↔child clusters together: local links pull quadratically while very long
 * links pull only linearly (Huber-style, via IRLS), so the layout does not force every family
 * into a compromise centre between distant branches. Siblings still pack side by side, and the
 * solver allows arbitrary empty space between unrelated clusters. FISTA (accelerated projected
 * gradient) solves each weighted round deterministically.
 */
function solveBlockCenters(
  blocks: Map<string, Block>,
  rows: string[][],
  edges: WeightedEdge[],
): Map<string, number> {
  const maxLevel = rows.length - 1;
  const x = new Map<string, number>();
  const cumulative = new Map<number, Map<string, number>>();
  for (let level = 0; level <= maxLevel; level += 1) {
    const ids = rows[level];
    const cum = new Map<string, number>();
    let offset = 0;
    let cursor = 0;
    for (let i = 0; i < ids.length; i += 1) {
      const block = blocks.get(ids[i]) as Block;
      if (i > 0) {
        const prev = blocks.get(ids[i - 1]) as Block;
        offset += (prev.width + block.width) / 2 + BLOCK_GAP;
      }
      cum.set(ids[i], offset);
      const center = cursor + block.width / 2;
      x.set(ids[i], center);
      cursor += block.width + BLOCK_GAP;
    }
    const rowWidth = Math.max(0, cursor - BLOCK_GAP);
    const shift = -rowWidth / 2;
    for (const id of ids) x.set(id, (x.get(id) ?? 0) + shift);
    cumulative.set(level, cum);
  }

  const projectRow = (vals: number[], level: number): number[] => {
    const ids = rows[level];
    const cum = cumulative.get(level) as Map<string, number>;
    const z = ids.map((id, i) => vals[i] - (cum.get(id) ?? 0));
    const projected = isotonicNondecreasing(z);
    return ids.map((id, i) => projected[i] + (cum.get(id) ?? 0));
  };

  const projectAll = (vec: Map<string, number>): Map<string, number> => {
    const out = new Map<string, number>();
    for (let level = 0; level <= maxLevel; level += 1) {
      const ids = rows[level];
      const projected = projectRow(ids.map((id) => vec.get(id) ?? 0), level);
      ids.forEach((id, i) => out.set(id, projected[i]));
    }
    return out;
  };

  let current = projectAll(x);
  const innerIterations = Math.max(1, Math.round(X_SOLVER_ITERATIONS / X_SOLVER_OUTER_ROUNDS));

  // Iteratively reweighted least squares for a Huber-style objective: short family links keep
  // their full quadratic pull, while links already longer than LOCAL_EDGE_SOFT_LIMIT pull
  // linearly. Tight clusters therefore stay together and the layout does not centre itself
  // between distant branches; an outlier branch keeps one long link, everyone else stays near.
  for (let round = 0; round < X_SOLVER_OUTER_ROUNDS; round += 1) {
    const effectiveEdges =
      round === 0
        ? edges
        : edges.map((edge) => {
            const distance = Math.abs((current.get(edge.a) ?? 0) - (current.get(edge.b) ?? 0));
            if (distance <= LOCAL_EDGE_SOFT_LIMIT) return edge;
            return { ...edge, w: (edge.w * LOCAL_EDGE_SOFT_LIMIT) / distance };
          });
    const incident = new Map<string, number>();
    for (const edge of effectiveEdges) {
      incident.set(edge.a, (incident.get(edge.a) ?? 0) + edge.w);
      incident.set(edge.b, (incident.get(edge.b) ?? 0) + edge.w);
    }
    let maxDegree = 0;
    for (const degree of incident.values()) maxDegree = Math.max(maxDegree, degree);
    const step = 1 / Math.max(1e-6, 2 * maxDegree);

    let y = new Map(current);
    let t = 1;
    for (let iteration = 0; iteration < innerIterations; iteration += 1) {
      const gradient = new Map<string, number>();
      for (const edge of effectiveEdges) {
        const diff = (y.get(edge.a) ?? 0) - (y.get(edge.b) ?? 0);
        gradient.set(edge.a, (gradient.get(edge.a) ?? 0) + edge.w * diff);
        gradient.set(edge.b, (gradient.get(edge.b) ?? 0) - edge.w * diff);
      }
      const next = new Map<string, number>();
      for (const [id, value] of y) next.set(id, value - step * (gradient.get(id) ?? 0));
      const projected = projectAll(next);
      const tNext = (1 + Math.sqrt(1 + 4 * t * t)) / 2;
      const momentum = (t - 1) / tNext;
      const yNext = new Map<string, number>();
      for (const [id, value] of projected) {
        yNext.set(id, value + momentum * (value - (current.get(id) ?? 0)));
      }
      current = projected;
      y = yNext;
      t = tNext;
    }
  }
  return current;
}

interface CenterTarget {
  block: string;
  /** Child card centre offset inside the child block. */
  offset: number;
  /** 1 for an only child; 0.5 each for the outer first/last children of a group. */
  weight: number;
}

interface LocalCenterConstraint {
  parent: string;
  targets: CenterTarget[];
}

/**
 * Enforce parent-centred child groups as hard conditions: every parent block with locally owned
 * children has its centre equal to the midpoint of the outer children's own cards (or exactly on
 * an only child's card). Spouses in a child's block do not pull the parent sideways, so a link to
 * an only child (or to the outer children) runs straight down. Cyclic orthogonal projections
 * alternate those equalities with the per-row order/minimum-gap projection; gaps between
 * unrelated families open as needed instead of compromising the centring.
 */
function enforceLocalCentering(
  blocks: Map<string, Block>,
  rows: string[][],
  start: Map<string, number>,
  constraints: LocalCenterConstraint[],
): Map<string, number> {
  if (constraints.length === 0) return start;
  const x = new Map(start);
  const rowOffsets = rows.map((row) => {
    const offsets: number[] = [0];
    for (let i = 1; i < row.length; i += 1) {
      const prev = blocks.get(row[i - 1] as string) as Block;
      const cur = blocks.get(row[i] as string) as Block;
      offsets.push((offsets[i - 1] as number) + (prev.width + cur.width) / 2 + BLOCK_GAP);
    }
    return offsets;
  });
  const projectRows = (): void => {
    rows.forEach((row, level) => {
      const offsets = rowOffsets[level] as number[];
      const z = row.map((id, i) => (x.get(id) ?? 0) - (offsets[i] ?? 0));
      const projected = isotonicNondecreasing(z);
      row.forEach((id, i) => x.set(id, (projected[i] ?? 0) + (offsets[i] ?? 0)));
    });
  };
  const constraintResidual = (constraint: LocalCenterConstraint): number => {
    let residual = x.get(constraint.parent) ?? 0;
    for (const target of constraint.targets) {
      residual -= target.weight * ((x.get(target.block) ?? 0) + target.offset);
    }
    return residual;
  };
  const residual = (): number => {
    let worst = 0;
    for (const constraint of constraints) {
      worst = Math.max(worst, Math.abs(constraintResidual(constraint)));
    }
    return worst;
  };

  let best = new Map(x);
  let bestResidual = residual();
  for (let sweep = 0; sweep < 1200; sweep += 1) {
    for (const constraint of constraints) {
      const r = constraintResidual(constraint);
      if (Math.abs(r) < 1e-9) continue;
      const coefficients = new Map<string, number>();
      coefficients.set(constraint.parent, 1);
      for (const target of constraint.targets) {
        coefficients.set(target.block, (coefficients.get(target.block) ?? 0) - target.weight);
      }
      let normSquared = 0;
      for (const coef of coefficients.values()) normSquared += coef * coef;
      if (normSquared < 1e-12) continue;
      const alpha = r / normSquared;
      for (const [id, coef] of coefficients) {
        x.set(id, (x.get(id) ?? 0) - alpha * coef);
      }
    }
    projectRows();
    const res = residual();
    if (res < bestResidual) {
      bestResidual = res;
      best = new Map(x);
    }
    if (res < 0.05) break;
  }
  return best;
}

/* ───────────────────────── connector bus lane ordering ─────────────────────── */

interface LaneCandidate {
  spec: ConnectorSpec;
  anchorX: number;
  childXs: number[];
  spanMin: number;
  spanMax: number;
  originalIndex: number;
}

/** Count crossings that lane ordering alone can prevent between two buses in the same gap. */
function pairLaneCrossings(higher: LaneCandidate, lower: LaneCandidate): number {
  const inside = (x: number, spanMin: number, spanMax: number): boolean => x > spanMin + 0.5 && x < spanMax - 0.5;
  let crossings = 0;
  // The lower bus's stem rises through the higher lane.
  if (inside(lower.anchorX, higher.spanMin, higher.spanMax)) crossings += 1;
  // Drops of the higher bus pass through the lower lane on their way to the children.
  for (const x of higher.childXs) {
    if (inside(x, lower.spanMin, lower.spanMax)) crossings += 1;
  }
  return crossings;
}

function countLaneCrossings(order: LaneCandidate[]): number {
  let crossings = 0;
  for (let i = 0; i < order.length; i += 1) {
    for (let j = i + 1; j < order.length; j += 1) crossings += pairLaneCrossings(order[i], order[j]);
  }
  return crossings;
}

/** Order bus lanes top-to-bottom to minimise crossings, staying as close to parent order as possible. */
function optimizeLaneOrder(candidates: LaneCandidate[]): ConnectorSpec[] {
  const n = candidates.length;
  if (n <= 1) return candidates.map((c) => c.spec);
  const original = [...candidates];
  const originalPositions = new Map(candidates.map((c) => [c, c.originalIndex]));
  const inversions = (order: LaneCandidate[]): number => {
    let count = 0;
    for (let i = 0; i < order.length; i += 1) {
      for (let j = i + 1; j < order.length; j += 1) {
        if ((originalPositions.get(order[i]) ?? 0) > (originalPositions.get(order[j]) ?? 0)) count += 1;
      }
    }
    return count;
  };

  const descendingRight = [...original].sort(
    (a, b) => b.spanMax - a.spanMax || a.originalIndex - b.originalIndex,
  );
  const starts: LaneCandidate[][] =
    n > 24
      ? [
          [...original],
          descendingRight,
          [...original].sort((a, b) => a.spanMin - b.spanMin || a.originalIndex - b.originalIndex),
        ]
      : [
          [...original],
          [...original].reverse(),
          descendingRight,
          [...original].sort((a, b) => a.spanMin - b.spanMin || a.originalIndex - b.originalIndex),
          [...original].sort(
            (a, b) => b.spanMax - b.spanMin - (a.spanMax - a.spanMin) || a.originalIndex - b.originalIndex,
          ),
          [...original].sort((a, b) => a.anchorX - b.anchorX || a.originalIndex - b.originalIndex),
        ];
  const maxRounds = n <= 20 ? n + 4 : 8;

  let best = [...original];
  let bestCrossings = countLaneCrossings(best);
  let bestInversions = inversions(best);
  const seen = new Set<string>();

  for (const start of starts) {
    const signature = start.map((c) => c.originalIndex).join(',');
    if (seen.has(signature)) continue;
    seen.add(signature);
    let current = [...start];
    let currentCrossings = countLaneCrossings(current);
    let improved = true;
    let rounds = 0;
    while (improved && rounds < maxRounds) {
      improved = false;
      rounds += 1;
      for (let i = 0; i + 1 < n; i += 1) {
        [current[i], current[i + 1]] = [current[i + 1], current[i]];
        const candidateCrossings = countLaneCrossings(current);
        if (candidateCrossings < currentCrossings) {
          currentCrossings = candidateCrossings;
          improved = true;
          break;
        }
        [current[i], current[i + 1]] = [current[i + 1], current[i]];
      }
      if (!improved && n <= 20) {
        for (let i = 0; i < n && !improved; i += 1) {
          for (let j = i + 2; j < n; j += 1) {
            [current[i], current[j]] = [current[j], current[i]];
            const candidateCrossings = countLaneCrossings(current);
            if (candidateCrossings < currentCrossings) {
              currentCrossings = candidateCrossings;
              improved = true;
              break;
            }
            [current[i], current[j]] = [current[j], current[i]];
          }
        }
      }
    }
    const currentInversions = inversions(current);
    if (
      currentCrossings < bestCrossings ||
      (currentCrossings === bestCrossings && currentInversions < bestInversions)
    ) {
      best = current;
      bestCrossings = currentCrossings;
      bestInversions = currentInversions;
    }
  }
  return best.map((c) => c.spec);
}

/* ───────────────────────────────── layout ──────────────────────────────────── */

/**
 * Deterministic, readable generation-row layout.
 *
 * 1. Partner groups are rigid blocks; generations come from `generations.ts`.
 * 2. Rows are ordered family-first: for each parent block (left to right), its children
 *    appear together in sibling order, with a child shared by two couples placed between
 *    the two parent groups. Blocks without parents slot in next to a co-parent.
 * 3. Horizontal positions start from a constrained least-squares pass (blocks in a row never
 *    overlap, tight families stay close), then parent-centred child groups are enforced: each
 *    parent block sits exactly over the midpoint of its local children blocks (or exactly over
 *    an only child), with empty space allowed between families. Only complex cross-family
 *    connections (a shared child placed with the other parent family) keep a long link.
 * 4. Near children (next generation) connect through clean horizontal buses in the gap below
 *    their parents, with one stem per union. Only links that span more than one generation use
 *    the orthogonal A* router. Crossing lines get a bridge arc wherever a horizontal bus or
 *    route crosses another union's vertical line.
 */
export function buildLayout(project: Topology, mode: LayoutMode = 'generations'): FamilyLayout {
  const safe = safeTopology(project);
  const people = safe.people;
  const unions = coalesceUnionRecords(safe.unions);
  if (people.length === 0) return EMPTY_LAYOUT;

  const generations = computeGenerationModel({ people, unions });
  const maxLevel = Math.max(0, generations.levelCount - 1);
  const unionWithPartners = unions.filter((u) => u.partners.length >= 1);
  const groupOf = generations.groupOf;
  const personOrder = new Map(people.map((p, i) => [p.id, i]));
  const unionById = new Map(unionWithPartners.map((u) => [u.id, u]));

  // ── Blocks (partners stay together as one rigid horizontal unit)
  const blocks = new Map<string, Block>();
  for (const group of generations.groups) {
    const members = orderMembersInGroup(group.members, unionWithPartners);
    blocks.set(group.id, {
      id: group.id,
      level: group.level,
      members,
      width: members.length * CARD_W + Math.max(0, members.length - 1) * PARTNER_GAP,
      minOrder: Math.min(...group.members.map((m) => personOrder.get(m) ?? 0)),
      unions: [],
      parentBlocks: new Set(),
    });
  }
  const memberParents = new Map<string, Set<string>>();
  for (const union of unionWithPartners) {
    const parentBlockId = groupOf.get(union.partners[0]);
    const parent = parentBlockId ? blocks.get(parentBlockId) : undefined;
    if (!parent) continue;
    parent.unions.push(union.id);
    for (const child of union.children) {
      const childBlockId = groupOf.get(child);
      if (!childBlockId || childBlockId === parent.id) continue;
      const childBlock = blocks.get(childBlockId);
      if (!childBlock) continue;
      childBlock.parentBlocks.add(parent.id);
      const set = memberParents.get(child) ?? new Set<string>();
      set.add(parent.id);
      memberParents.set(child, set);
    }
  }

  if (mode !== 'generations') {
    return buildFreeformLayout(
      { people, unions, unionWithPartners, unionById, groupOf, blocks, generations, maxLevel },
      mode,
    );
  }

  // Co-parent adjacency: two blocks that share a child (used to seat a root family next to
  // the family its child married into).
  const coParents = new Map<string, Set<string>>();
  for (const block of blocks.values()) {
    const parents = [...block.parentBlocks];
    for (let i = 0; i < parents.length; i += 1) {
      for (let j = i + 1; j < parents.length; j += 1) {
        const a = coParents.get(parents[i]) ?? new Set<string>();
        a.add(parents[j]);
        coParents.set(parents[i], a);
        const b = coParents.get(parents[j]) ?? new Set<string>();
        b.add(parents[i]);
        coParents.set(parents[j], b);
      }
    }
  }

  const blocksAtLevel = (level: number): Block[] =>
    [...blocks.values()]
      .filter((b) => b.level === level)
      .sort((a, b) => a.minOrder - b.minOrder || a.id.localeCompare(b.id));

  // ── Row ordering: family groups together, shared children at the boundary.
  // Runs twice: the first pass seats parentless blocks with local heuristics, the solver then
  // reveals where each family actually wants to sit, and the second pass re-seats those blocks
  // by that ideal position (see below).
  const orderRows = (
    preferred: Map<string, number> | null,
    keys: Map<string, number> | null,
  ): { rows: string[][]; unanchored: string[] } => {
    const ordered: string[][] = Array.from({ length: maxLevel + 1 }, () => []);
    const unanchoredIds: string[] = [];
    ordered[0] = blocksAtLevel(0).map((b) => b.id);
    for (let level = 1; level <= maxLevel; level += 1) {
      const previous = ordered[level - 1] as string[];
      const prevIndex = new Map(previous.map((id, i) => [id, i]));
      const levelBlocks = blocksAtLevel(level);
      const primaryParent = new Map<string, string>();
      const otherParents = new Map<string, string[]>();
      for (const block of levelBlocks) {
        const parentsHere = [...block.parentBlocks]
          .filter((p) => prevIndex.has(p))
          .sort((a, b) => (prevIndex.get(a) ?? 0) - (prevIndex.get(b) ?? 0));
        if (parentsHere.length === 0) continue;
        primaryParent.set(block.id, parentsHere[0] as string);
        otherParents.set(block.id, parentsHere.slice(1));
      }

      const emitted = new Set<string>();
      const base: string[] = [];
      const runOf = new Map<string, string>();
      for (const parentId of previous) {
        const parent = blocks.get(parentId) as Block;
        const normal: string[] = [];
        const sharedWithRight: string[] = [];
        for (const unionId of parent.unions) {
          const union = unionById.get(unionId);
          if (!union) continue;
          for (const child of union.children) {
            const childBlockId = groupOf.get(child);
            if (!childBlockId) continue;
            const childBlock = blocks.get(childBlockId);
            if (!childBlock || childBlock.level !== level) continue;
            if (primaryParent.get(childBlockId) !== parentId) continue;
            if (emitted.has(childBlockId)) continue;
            emitted.add(childBlockId);
            const parentPosition = prevIndex.get(parentId) ?? 0;
            const hasRightCoParent = (otherParents.get(childBlockId) ?? []).some(
              (p) => (prevIndex.get(p) ?? 0) > parentPosition,
            );
            // A child shared with a co-parent to the right sits at the end of this group so it
            // becomes the bridge between the two families' children groups.
            if (hasRightCoParent) sharedWithRight.push(childBlockId);
            else normal.push(childBlockId);
          }
        }
        const groupRun = `${level}:${parentId}`;
        for (const id of [...normal, ...sharedWithRight]) runOf.set(id, groupRun);
        base.push(...normal, ...sharedWithRight);
      }

      const unanchored = levelBlocks
        .map((b) => b.id)
        .filter((id) => !emitted.has(id))
        .sort((a, b) => {
          const ba = blocks.get(a) as Block;
          const bb = blocks.get(b) as Block;
          return ba.minOrder - bb.minOrder || a.localeCompare(b);
        });
      const order = [...base];
      for (const uid of unanchored) {
        unanchoredIds.push(uid);
        const pref = preferred?.get(uid);
        if (pref !== undefined && keys) {
          // Seat the block where its own family pulls it: among the blocks already placed, find
          // the first one whose ideal centre lies to the right. Sibling runs stay intact.
          let index = order.length;
          for (let i = 0; i < order.length; i += 1) {
            const key = keys.get(order[i] as string);
            if (key !== undefined && key > pref) {
              index = i;
              break;
            }
          }
          if (index > 0 && index < order.length) {
            const runId = runOf.get(order[index - 1] as string);
            if (runId && runOf.get(order[index] as string) === runId) {
              let start = index - 1;
              while (start > 0 && runOf.get(order[start - 1] as string) === runId) start -= 1;
              let end = index;
              while (end + 1 < order.length && runOf.get(order[end + 1] as string) === runId) end += 1;
              index = index - start <= end + 1 - index ? start : end + 1;
            }
          }
          order.splice(index, 0, uid);
          continue;
        }
        let anchorId: string | null = null;
        for (const other of order) {
          if (coParents.get(uid)?.has(other)) {
            anchorId = other;
            break;
          }
        }
        if (!anchorId) {
          order.push(uid);
          continue;
        }
        const anchorIndex = order.indexOf(anchorId);
        const runId = runOf.get(anchorId);
        if (!runId) {
          // Anchor is another unanchored block that was already inserted; sit right before it.
          order.splice(anchorIndex, 0, uid);
          continue;
        }
        // Never split a sibling group: seat the co-parent just outside the anchor's run on the
        // nearer side. This keeps all children of one union consecutive while co-parents stay
        // adjacent to the family their child married into.
        let start = anchorIndex;
        let end = anchorIndex;
        while (start > 0 && runOf.get(order[start - 1]) === runId) start -= 1;
        while (end + 1 < order.length && runOf.get(order[end + 1]) === runId) end += 1;
        if (anchorIndex - start <= end - anchorIndex) order.splice(start, 0, uid);
        else order.splice(end + 1, 0, uid);
      }
      ordered[level] = order;
    }
    return { rows: ordered, unanchored: unanchoredIds };
  };

  // ── Alignment graph for horizontal placement: parent block ↔ child block
  const edgeMap = new Map<string, WeightedEdge>();
  for (const union of unionWithPartners) {
    const parentBlockId = groupOf.get(union.partners[0]);
    const parentBlock = parentBlockId ? blocks.get(parentBlockId) : undefined;
    if (!parentBlock || !parentBlockId) continue;
    for (const child of union.children) {
      const childBlockId = groupOf.get(child);
      if (!childBlockId || childBlockId === parentBlockId) continue;
      const childBlock = blocks.get(childBlockId);
      if (!childBlock) continue;
      const gap = Math.max(1, childBlock.level - parentBlock.level);
      const w = 1 / Math.pow(gap, 1.25);
      const key = parentBlockId < childBlockId ? `${parentBlockId}|${childBlockId}` : `${childBlockId}|${parentBlockId}`;
      const existing = edgeMap.get(key);
      if (!existing) edgeMap.set(key, { a: parentBlockId, b: childBlockId, w });
      else existing.w = Math.max(existing.w, w);
    }
  }

  const firstPass = orderRows(null, null);
  let rows = firstPass.rows;
  let blockCenterRaw = solveBlockCenters(blocks, rows, [...edgeMap.values()]);

  // Parentless blocks (in-law couples, single roots) have no parents above to order them, and a
  // fixed "next to the anchor" slot can put a big root family in front of another family's child
  // and shove that child away from its parents. Measure where each block's edges want it to sit
  // (weighted mean of its neighbours' solved centres), seat parentless blocks there, then re-solve.
  if (firstPass.unanchored.length > 0) {
    const neighbours = new Map<string, Array<{ id: string; w: number }>>();
    const linkNeighbour = (a: string, b: string, w: number): void => {
      const list = neighbours.get(a);
      if (list) list.push({ id: b, w });
      else neighbours.set(a, [{ id: b, w }]);
    };
    for (const edge of edgeMap.values()) {
      linkNeighbour(edge.a, edge.b, edge.w);
      linkNeighbour(edge.b, edge.a, edge.w);
    }
    const idealCenter = (id: string): number | null => {
      const list = neighbours.get(id);
      if (!list || list.length === 0) return null;
      let sum = 0;
      let weight = 0;
      for (const neighbour of list) {
        const center = blockCenterRaw.get(neighbour.id);
        if (center === undefined) continue;
        sum += center * neighbour.w;
        weight += neighbour.w;
      }
      return weight > 0 ? sum / weight : null;
    };
    const keys = new Map<string, number>();
    for (const [id, center] of blockCenterRaw) keys.set(id, idealCenter(id) ?? center);
    const preferred = new Map<string, number>();
    for (const uid of firstPass.unanchored) {
      const ideal = idealCenter(uid);
      if (ideal !== null) preferred.set(uid, ideal);
    }
    if (preferred.size > 0) {
      const secondPass = orderRows(preferred, keys);
      const reordered = secondPass.rows.some((row, level) => row.join('|') !== (rows[level] as string[]).join('|'));
      if (reordered) {
        rows = secondPass.rows;
        blockCenterRaw = solveBlockCenters(blocks, rows, [...edgeMap.values()]);
      }
    }
  }
  // ── Orient two-partner blocks BEFORE solving child-card centring
  // Each partner sits toward their own parents' side, judged from the compact base solver.
  // Doing this before the centring constraints means the solver sees the final left/right card
  // offsets, so a parent centred over a child's card stays perfectly straight after orientation.
  for (const block of blocks.values()) {
    if (block.members.length !== 2) continue;
    const leftMember = block.members[0] as string;
    const rightMember = block.members[1] as string;
    const center = blockCenterRaw.get(block.id) ?? 0;
    const parentMean = (member: string): number | null => {
      const parents = [...(memberParents.get(member) ?? [])]
        .map((id) => blockCenterRaw.get(id))
        .filter((v): v is number => typeof v === 'number');
      return parents.length ? average(parents) : null;
    };
    const leftParentX = parentMean(leftMember);
    const rightParentX = parentMean(rightMember);
    let flip = false;
    if (leftParentX !== null && rightParentX !== null) {
      if (Math.abs(leftParentX - rightParentX) > 1) flip = leftParentX > rightParentX;
    } else if (leftParentX !== null) {
      flip = leftParentX > center;
    } else if (rightParentX !== null) {
      flip = rightParentX < center;
    }
    if (flip) block.members = [rightMember, leftMember];
  }

  // ── Parent-centred local child groups
  // Every block owns the children blocks emitted in its row run (primary parent); other parents
  // of a shared child keep a long "complex" link instead of fighting for the same position.
  // The centring equalities use the children's own card centres — spouses in a child's block
  // never pull a parent off a straight parent→child line — and are projected to feasibility
  // together with the row order.
  {
    const rowIndexByLevel = rows.map((row) => new Map(row.map((id, i) => [id, i])));
    const primaryOwner = new Map<string, string>();
    for (let level = 1; level <= maxLevel; level += 1) {
      const prevIndex = rowIndexByLevel[level - 1];
      for (const id of rows[level] as string[]) {
        const block = blocks.get(id);
        if (!block) continue;
        let bestParent: string | null = null;
        let bestIndex = Infinity;
        for (const parentId of block.parentBlocks) {
          const index = prevIndex?.get(parentId);
          if (index !== undefined && index < bestIndex) {
            bestIndex = index;
            bestParent = parentId;
          }
        }
        if (bestParent) primaryOwner.set(id, bestParent);
      }
    }
    const cardOffsetInBlock = (block: Block, personId: string): number => {
      const index = block.members.indexOf(personId);
      if (index < 0) return 0;
      return index * (CARD_W + PARTNER_GAP) + CARD_W / 2 - block.width / 2;
    };
    const constraints: LocalCenterConstraint[] = [];
    for (const block of blocks.values()) {
      const childLevel = block.level + 1;
      const levelIndex = rowIndexByLevel[childLevel];
      if (!levelIndex) continue;
      interface LocalChildCard {
        blockId: string;
        offset: number;
        rowIndex: number;
      }
      const localChildCards: LocalChildCard[] = [];
      const seenCards = new Set<string>();
      for (const unionId of block.unions) {
        const union = unionById.get(unionId);
        if (!union) continue;
        for (const child of union.children) {
          if (seenCards.has(child)) continue;
          const childBlockId = groupOf.get(child);
          if (!childBlockId || childBlockId === block.id) continue;
          const childBlock = blocks.get(childBlockId);
          if (!childBlock || childBlock.level !== childLevel) continue;
          if (primaryOwner.get(childBlockId) !== block.id) continue;
          const rowIndex = levelIndex.get(childBlockId);
          if (rowIndex === undefined) continue;
          seenCards.add(child);
          localChildCards.push({
            blockId: childBlockId,
            offset: cardOffsetInBlock(childBlock, child),
            rowIndex,
          });
        }
      }
      if (localChildCards.length === 0) continue;
      localChildCards.sort((a, b) => a.rowIndex - b.rowIndex || a.offset - b.offset);
      const clusters: LocalChildCard[][] = [];
      for (const card of localChildCards) {
        const last = clusters[clusters.length - 1];
        if (last && card.rowIndex - (last[last.length - 1] as LocalChildCard).rowIndex <= 1) last.push(card);
        else clusters.push([card]);
      }
      clusters.sort((a, b) => b.length - a.length || (a[0] as LocalChildCard).rowIndex - (b[0] as LocalChildCard).rowIndex);
      const local = clusters[0] as LocalChildCard[];
      const first = local[0] as LocalChildCard;
      const last = local[local.length - 1] as LocalChildCard;
      constraints.push({
        parent: block.id,
        targets:
          local.length === 1
            ? [{ block: first.blockId, offset: first.offset, weight: 1 }]
            : [
                { block: first.blockId, offset: first.offset, weight: 0.5 },
                { block: last.blockId, offset: last.offset, weight: 0.5 },
              ],
      });
    }
    blockCenterRaw = enforceLocalCentering(blocks, rows, blockCenterRaw, constraints);
  }
  // Normalise horizontal coordinates into page coordinates.
  let minLeft = Infinity;
  let maxRight = -Infinity;
  for (const block of blocks.values()) {
    const center = blockCenterRaw.get(block.id) ?? 0;
    minLeft = Math.min(minLeft, center - block.width / 2);
    maxRight = Math.max(maxRight, center + block.width / 2);
  }
  const contentWidth = Math.max(CARD_W, maxRight - minLeft);
  const width = Math.ceil(contentWidth + PAGE_PAD_X * 2);
  const blockCenter = new Map<string, number>();
  for (const block of blocks.values()) {
    blockCenter.set(block.id, (blockCenterRaw.get(block.id) ?? 0) - minLeft + PAGE_PAD_X);
  }

  // ── Vertical rows: count bus lanes per gap so every near union gets its own lane
  const laneCounts = Array.from({ length: Math.max(0, maxLevel) }, () => 0);
  for (const union of unionWithPartners) {
    if (union.partners.length < 2 && union.children.length === 0) continue;
    const parentBlockId = groupOf.get(union.partners[0]);
    const parentBlock = parentBlockId ? blocks.get(parentBlockId) : undefined;
    if (!parentBlock) continue;
    const hasNearChild = union.children.some((child) => {
      const childBlockId = groupOf.get(child);
      const childBlock = childBlockId ? blocks.get(childBlockId) : undefined;
      return Boolean(childBlock && childBlock.level === parentBlock.level + 1);
    });
    if (hasNearChild && parentBlock.level < laneCounts.length) laneCounts[parentBlock.level] += 1;
  }
  const rowTops: number[] = [TOP_PAD];
  for (let level = 1; level <= maxLevel; level += 1) {
    const laneCount = laneCounts[level - 1] ?? 0;
    const gap = Math.max(ROW_GAP, LANE_BASE + laneCount * LANE_STEP + LANE_BOTTOM_CLEARANCE);
    rowTops[level] = rowTops[level - 1] + CARD_H + gap;
  }
  const height = Math.ceil(rowTops[maxLevel] + CARD_H + BOTTOM_PAD);
  const layoutRows: LayoutRow[] = [];
  for (let level = 0; level <= maxLevel; level += 1) {
    layoutRows.push({
      level,
      top: rowTops[level],
      bottom: rowTops[level] + CARD_H,
      centerY: rowTops[level] + CARD_H / 2,
    });
  }

  // ── Assign card coordinates
  const layoutPeople = new Map<string, LayoutPerson>();
  for (const block of blocks.values()) {
    const left = (blockCenter.get(block.id) ?? 0) - block.width / 2;
    const top = rowTops[block.level];
    block.members.forEach((member, index) => {
      const x = left + index * (CARD_W + PARTNER_GAP);
      layoutPeople.set(member, {
        id: member,
        x,
        y: top,
        width: CARD_W,
        height: CARD_H,
        centerX: x + CARD_W / 2,
        centerY: top + CARD_H / 2,
        level: block.level,
      });
    });
  }

  // ── Connector specs: one per visible union, ordered by parent block left→right
  const specs: ConnectorSpec[] = [];
  for (let level = 0; level <= maxLevel; level += 1) {
    for (const blockId of rows[level]) {
      const parent = blocks.get(blockId) as Block;
      for (const unionId of parent.unions) {
        const union = unionById.get(unionId);
        if (!union) continue;
        if (union.partners.length < 2 && union.children.length === 0) continue;
        const partnerCards = union.partners
          .map((id) => layoutPeople.get(id))
          .filter((card): card is LayoutPerson => Boolean(card))
          .sort((a, b) => a.x - b.x);
        if (partnerCards.length === 0) continue;
        const childCards = union.children
          .map((id) => layoutPeople.get(id))
          .filter((card): card is LayoutPerson => card !== undefined && card.level > level);
        const nearCards = childCards.filter((card) => card.level === level + 1);
        const farCards = childCards.filter((card) => card.level > level + 1);
        const partnerPoints: LayoutPoint[] = partnerCards.map((card) => ({
          id: card.id,
          x: card.centerX,
          y: card.y + CARD_H,
        }));
        const childPoints: LayoutPoint[] = childCards.map((card) => ({
          id: card.id,
          x: card.centerX,
          y: card.y,
        }));

        const sideBySide =
          partnerCards.length === 2 &&
          Math.abs(partnerCards[1].x - partnerCards[0].x - (CARD_W + PARTNER_GAP)) < 0.5;
        const centerY = partnerCards[0].y + CARD_H / 2;
        const bottomY = Math.max(...partnerCards.map((card) => card.y + CARD_H));
        let anchorX: number;
        let anchorY: number;
        let marriage: { x1: number; x2: number; y: number } | null = null;
        if (sideBySide) {
          const left = partnerCards[0];
          const right = partnerCards[1];
          marriage = { x1: left.x + CARD_W, x2: right.x, y: centerY };
          anchorX = (marriage.x1 + marriage.x2) / 2;
          anchorY = centerY;
        } else {
          anchorX = average(partnerCards.map((card) => card.centerX));
          anchorY = bottomY;
        }

        const spec: ConnectorSpec = {
          union,
          level,
          parentBlockId: blockId,
          partnerPoints,
          childPoints,
          marriage,
          anchorX,
          anchorY,
          nearChildren: nearCards.map((card) => ({ id: card.id, cx: card.centerX, topY: card.y })),
          farChildren: farCards.map((card) => ({ id: card.id, cx: card.centerX, topY: card.y })),
          segments: [],
          farStart: null,
        };

        // Marriage line always comes first.
        if (spec.marriage) {
          addPolyline(spec.segments, [
            { x: spec.marriage.x1, y: spec.marriage.y },
            { x: spec.marriage.x2, y: spec.marriage.y },
          ]);
        }

        specs.push(spec);
      }
    }
  }

  // ── Assign one horizontal bus lane per near union in each gap, ordered to avoid crossings
  const busesByLevel = new Map<number, ConnectorSpec[]>();
  for (const spec of specs) {
    if (spec.nearChildren.length === 0) continue;
    const list = busesByLevel.get(spec.level) ?? [];
    list.push(spec);
    busesByLevel.set(spec.level, list);
  }
  for (const [level, busSpecs] of busesByLevel) {
    const candidates: LaneCandidate[] = busSpecs.map((spec, index) => {
      const childXs = spec.nearChildren.map((child) => child.cx);
      return {
        spec,
        anchorX: spec.anchorX,
        childXs,
        spanMin: Math.min(spec.anchorX, ...childXs),
        spanMax: Math.max(spec.anchorX, ...childXs),
        originalIndex: index,
      };
    });
    const ordered = optimizeLaneOrder(candidates);
    ordered.forEach((spec, lane) => {
      const busY = rowTops[level] + CARD_H + LANE_BASE + lane * LANE_STEP;
      const childXs = spec.nearChildren.map((child) => child.cx);
      const busMin = Math.min(spec.anchorX, ...childXs);
      const busMax = Math.max(spec.anchorX, ...childXs);
      // Stem from the marriage centre (or parent bottom) to this union's bus lane.
      addPolyline(spec.segments, [
        { x: spec.anchorX, y: spec.anchorY },
        { x: spec.anchorX, y: busY },
      ]);
      if (busMax - busMin > 0.01) {
        addPolyline(spec.segments, [
          { x: busMin, y: busY },
          { x: busMax, y: busY },
        ]);
      }
      for (const child of spec.nearChildren) {
        addPolyline(spec.segments, [
          { x: child.cx, y: busY },
          { x: child.cx, y: child.topY },
        ]);
      }
      if (spec.farChildren.length > 0) spec.farStart = { x: spec.anchorX, y: busY };
    });
  }
  // Far-only unions leave from a free point below the parent row with a short stem.
  for (const spec of specs) {
    if (spec.farChildren.length === 0 || spec.farStart) continue;
    const startY = rowTops[spec.level] + CARD_H + ROUTE_CLEARANCE + 2;
    spec.farStart = { x: spec.anchorX, y: startY };
    addPolyline(spec.segments, [
      { x: spec.anchorX, y: spec.anchorY },
      { x: spec.anchorX, y: startY },
    ]);
  }

  // ── Route only the multi-generation ("far") connections with A*
  const farSpecs = specs.filter((spec) => spec.farChildren.length > 0 && spec.farStart);
  if (farSpecs.length > 0) {
    const router = buildRouter(
      [...layoutPeople.values()],
      farSpecs.map((spec) => ({
        start: spec.farStart as Point,
        targets: spec.farChildren.map((child) => ({ cx: child.cx, topY: child.topY })),
      })),
      width,
      height,
    );
    for (const spec of farSpecs) {
      const start = spec.farStart as Point;
      const startNode = router.nodeIdAt(start);
      const treeNodes = new Set<number>([startNode]);
      const usedH: number[] = [];
      const usedV: number[] = [];
      for (const child of spec.farChildren) {
        const endPoint: Point = { x: child.cx, y: child.topY - ROUTE_CLEARANCE };
        const routed = router.route(start, endPoint, treeNodes);
        if (routed) {
          for (const node of routed.nodeIds) treeNodes.add(node);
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
          addPolyline(spec.segments, [...routed.points, { x: child.cx, y: child.topY }]);
        } else {
          addPolyline(spec.segments, [
            start,
            { x: child.cx, y: start.y },
            { x: child.cx, y: child.topY - ROUTE_CLEARANCE },
            { x: child.cx, y: child.topY },
          ]);
        }
      }
      for (const key of usedH) router.occupiedH.add(key);
      for (const key of usedV) router.occupiedV.add(key);
    }
  }

  // ── Crossing bridges: a horizontal segment hops over any other union's vertical segment.
  addCrossingBridges(specs.map((spec) => spec.segments));

  const layoutUnions: LayoutUnion[] = specs.map((spec) => {
    const hops = spec.segments.flatMap((segment) => segment.hops.map((hop) => ({ x: hop.center, y: segment.y1 })));
    return {
      id: spec.union.id,
      partners: spec.union.partners,
      children: spec.union.children,
      level: spec.level,
      anchorX: spec.anchorX,
      anchorY: spec.anchorY,
      partnerPoints: spec.partnerPoints,
      childPoints: spec.childPoints,
      marriage: spec.marriage,
      connectorPath: spec.segments.map(segmentPath).join(' '),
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
  };
}


/* ───────────────────── non-generation layout modes ─────────────────────────── */

interface FreeformContext {
  people: Person[];
  unions: Union[];
  unionWithPartners: Union[];
  unionById: Map<string, Union>;
  groupOf: Map<string, string>;
  blocks: Map<string, Block>;
  generations: ReturnType<typeof computeGenerationModel>;
  maxLevel: number;
}

interface CompactTile {
  id: string;
  anchor: string;
  blocks: string[];
  width: number;
  height: number;
  /** Block card-centre offsets relative to the tile centre. */
  local: Map<string, Point>;
}

interface TileEdge {
  a: string;
  b: string;
  count: number;
}

const COMPACT_CHILD_GAP = 56;
const COMPACT_PARENT_CHILD_GAP = 132;
const COMPACT_ROW_GAP = 104;
const COMPACT_TARGET_ROW_WIDTH = 1200;
const COMPACT_TILE_GAP_X = 112;
const COMPACT_TILE_GAP_Y = 104;
const GRID_H_GAP = 72;
const GRID_V_GAP = 126;
const GRID_ROW_GAP = 108;
const GRID_ROOT_GAP = 190;
const CENTER_BLOCK_GAP_X = 78;
const CENTER_BLOCK_GAP_Y = 58;

/** Parent block → direct child blocks (unique, in union / child order). */
function buildChildBlocks(ctx: FreeformContext): Map<string, string[]> {
  const childMap = new Map<string, string[]>();
  for (const block of ctx.blocks.values()) childMap.set(block.id, []);
  for (const union of ctx.unionWithPartners) {
    const parentBlockId = ctx.groupOf.get(union.partners[0]);
    if (!parentBlockId || !ctx.blocks.has(parentBlockId)) continue;
    const list = childMap.get(parentBlockId) as string[];
    for (const child of union.children) {
      const childBlockId = ctx.groupOf.get(child);
      if (!childBlockId || childBlockId === parentBlockId || !ctx.blocks.has(childBlockId)) continue;
      if (!list.includes(childBlockId)) list.push(childBlockId);
    }
  }
  return childMap;
}

function buildCompactTile(anchorId: string, leafChildIds: string[], ctx: FreeformContext): CompactTile {
  const byOrder = (a: string, b: string): number => {
    const ba = ctx.blocks.get(a) as Block;
    const bb = ctx.blocks.get(b) as Block;
    return ba.minOrder - bb.minOrder || a.localeCompare(b);
  };
  const parent = ctx.blocks.get(anchorId) as Block;
  const children = [...leafChildIds].sort(byOrder);
  const targetRowWidth = Math.max(parent.width, COMPACT_TARGET_ROW_WIDTH);
  const rows: string[][] = [];
  let current: string[] = [];
  let currentWidth = 0;
  for (const id of children) {
    const block = ctx.blocks.get(id) as Block;
    const add = (current.length ? COMPACT_CHILD_GAP : 0) + block.width;
    if (current.length > 0 && currentWidth + add > targetRowWidth) {
      rows.push(current);
      current = [];
      currentWidth = 0;
    }
    currentWidth += (current.length ? COMPACT_CHILD_GAP : 0) + block.width;
    current.push(id);
  }
  if (current.length > 0) rows.push(current);

  let widestRow = 0;
  for (const row of rows) {
    let width = 0;
    row.forEach((id, i) => {
      const block = ctx.blocks.get(id) as Block;
      if (i > 0) width += COMPACT_CHILD_GAP;
      width += block.width;
    });
    widestRow = Math.max(widestRow, width);
  }
  const width = Math.max(parent.width, widestRow);
  const raw = new Map<string, Point>();
  raw.set(anchorId, { x: 0, y: CARD_H / 2 });
  let rowTop = CARD_H + COMPACT_PARENT_CHILD_GAP;
  for (const row of rows) {
    let rowWidth = 0;
    row.forEach((id, i) => {
      const block = ctx.blocks.get(id) as Block;
      if (i > 0) rowWidth += COMPACT_CHILD_GAP;
      rowWidth += block.width;
    });
    let cursor = -rowWidth / 2;
    for (const id of row) {
      const block = ctx.blocks.get(id) as Block;
      raw.set(id, { x: cursor + block.width / 2, y: rowTop + CARD_H / 2 });
      cursor += block.width + COMPACT_CHILD_GAP;
    }
    rowTop += CARD_H + COMPACT_ROW_GAP;
  }
  const height = rows.length > 0 ? rowTop - COMPACT_ROW_GAP : CARD_H;
  const local = new Map<string, Point>();
  for (const [id, point] of raw) local.set(id, { x: point.x, y: point.y - height / 2 });
  return {
    id: `tile:${anchorId}`,
    anchor: anchorId,
    blocks: [anchorId, ...children],
    width,
    height,
    local,
  };
}

/**
 * Compact mode: each block that has children anchors a compact family tile containing itself
 * plus its childless child blocks wrapped in centred rows underneath. Adult children that have
 * children of their own anchor their own tile; links between tiles are the family connections.
 * Tiles are packed by a deterministic graph walk + nearest-free spiral search, so connected
 * families settle next to each other with empty connector channels around them.
 */
function placeCompactBlocks(ctx: FreeformContext, childMap: Map<string, string[]>): Map<string, Point> {
  const sortedBlocks = [...ctx.blocks.values()].sort(
    (a, b) => a.minOrder - b.minOrder || a.id.localeCompare(b.id),
  );
  const leafOwner = new Map<string, string>();
  for (const block of sortedBlocks) {
    if ((childMap.get(block.id)?.length ?? 0) > 0 || block.parentBlocks.size === 0) continue;
    const owners = [...block.parentBlocks]
      .filter((id) => (childMap.get(id)?.length ?? 0) > 0 && ctx.blocks.has(id))
      .sort((a, b) => {
        const ba = ctx.blocks.get(a) as Block;
        const bb = ctx.blocks.get(b) as Block;
        return ba.minOrder - bb.minOrder || a.localeCompare(b);
      });
    if (owners.length > 0) leafOwner.set(block.id, owners[0] as string);
  }

  const tiles: CompactTile[] = [];
  for (const block of sortedBlocks) {
    const hasChildren = (childMap.get(block.id)?.length ?? 0) > 0;
    if (hasChildren) {
      const leafChildren = sortedBlocks
        .filter((candidate) => leafOwner.get(candidate.id) === block.id)
        .map((candidate) => candidate.id);
      tiles.push(buildCompactTile(block.id, leafChildren, ctx));
    } else if (!leafOwner.has(block.id)) {
      tiles.push(buildCompactTile(block.id, [], ctx));
    }
  }
  const tileOfBlock = new Map<string, string>();
  const tileById = new Map<string, CompactTile>();
  for (const tile of tiles) {
    tileById.set(tile.id, tile);
    for (const blockId of tile.blocks) tileOfBlock.set(blockId, tile.id);
  }

  // Connections between tiles are all parent→child block links whose endpoints live in
  // different family tiles (shared/married cross-family connections).
  const edgeMap = new Map<string, TileEdge>();
  for (const union of ctx.unionWithPartners) {
    const parentBlockId = ctx.groupOf.get(union.partners[0]);
    if (!parentBlockId) continue;
    for (const child of union.children) {
      const childBlockId = ctx.groupOf.get(child);
      if (!childBlockId || childBlockId === parentBlockId || !ctx.blocks.has(childBlockId)) continue;
      const ta = tileOfBlock.get(parentBlockId);
      const tb = tileOfBlock.get(childBlockId);
      if (!ta || !tb || ta === tb) continue;
      const [a, b] = ta < tb ? [ta, tb] : [tb, ta];
      const key = `${a}|${b}`;
      const existing = edgeMap.get(key);
      if (existing) existing.count += 1;
      else edgeMap.set(key, { a, b, count: 1 });
    }
  }
  const tileEdges = [...edgeMap.values()].sort((x, y) => x.a.localeCompare(y.a) || x.b.localeCompare(y.b));

  // Deterministic BFS order from the best-connected tile, so connected families radiate from
  // the middle of the compact packing.
  const adjacency = new Map<string, Array<{ id: string; count: number }>>();
  for (const tile of tiles) adjacency.set(tile.id, []);
  for (const edge of tileEdges) {
    (adjacency.get(edge.a) as Array<{ id: string; count: number }>).push({ id: edge.b, count: edge.count });
    (adjacency.get(edge.b) as Array<{ id: string; count: number }>).push({ id: edge.a, count: edge.count });
  }
  const tileOrder = new Map(tiles.map((tile, index) => [tile.id, index]));
  for (const list of adjacency.values()) {
    list.sort((a, b) => b.count - a.count || (tileOrder.get(a.id) ?? 0) - (tileOrder.get(b.id) ?? 0));
  }
  const degree = (id: string): number =>
    (adjacency.get(id) ?? []).reduce((sum, neighbour) => sum + neighbour.count, 0);
  const visitOrder: string[] = [];
  const visited = new Set<string>();
  const enqueueComponent = (): void => {
    let best: string | null = null;
    for (const tile of tiles) {
      if (visited.has(tile.id)) continue;
      if (
        best === null ||
        degree(tile.id) > degree(best) ||
        (degree(tile.id) === degree(best) && (tileOrder.get(tile.id) ?? 0) < (tileOrder.get(best) ?? 0))
      ) {
        best = tile.id;
      }
    }
    if (best === null) return;
    const queue: string[] = [best];
    visited.add(best);
    while (queue.length > 0) {
      const current = queue.shift() as string;
      visitOrder.push(current);
      for (const neighbour of adjacency.get(current) ?? []) {
        if (visited.has(neighbour.id)) continue;
        visited.add(neighbour.id);
        queue.push(neighbour.id);
      }
    }
  };
  while (visitOrder.length < tiles.length) enqueueComponent();

  const centers = new Map<string, Point>();
  const overlaps = (candidate: Point, tile: CompactTile): boolean => {
    for (const [otherId, otherCenter] of centers) {
      const other = tileById.get(otherId) as CompactTile;
      const halfW = (tile.width + other.width) / 2 + COMPACT_TILE_GAP_X;
      const halfH = (tile.height + other.height) / 2 + COMPACT_TILE_GAP_Y;
      if (Math.abs(candidate.x - otherCenter.x) < halfW && Math.abs(candidate.y - otherCenter.y) < halfH) {
        return true;
      }
    }
    return false;
  };
  for (const tileId of visitOrder) {
    const tile = tileById.get(tileId) as CompactTile;
    if (centers.size === 0) {
      centers.set(tileId, { x: 0, y: 0 });
      continue;
    }
    let sumX = 0;
    let sumY = 0;
    let totalWeight = 0;
    for (const edge of tileEdges) {
      const otherId = edge.a === tileId ? edge.b : edge.b === tileId ? edge.a : null;
      if (!otherId) continue;
      const placed = centers.get(otherId);
      if (!placed) continue;
      sumX += placed.x * edge.count;
      sumY += placed.y * edge.count;
      totalWeight += edge.count;
    }
    const desired =
      totalWeight > 0 ? { x: sumX / totalWeight, y: sumY / totalWeight } : { x: 0, y: 0 };
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const [otherId, otherCenter] of centers) {
      const other = tileById.get(otherId) as CompactTile;
      minX = Math.min(minX, otherCenter.x - other.width / 2);
      maxX = Math.max(maxX, otherCenter.x + other.width / 2);
      minY = Math.min(minY, otherCenter.y - other.height / 2);
      maxY = Math.max(maxY, otherCenter.y + other.height / 2);
    }
    const currentArea = Math.max(1, (maxX - minX) * (maxY - minY));
    const candidates: Point[] = [{ x: desired.x, y: desired.y }];
    for (const [otherId, otherCenter] of centers) {
      const other = tileById.get(otherId) as CompactTile;
      const dx = (tile.width + other.width) / 2 + COMPACT_TILE_GAP_X + 0.5;
      const dy = (tile.height + other.height) / 2 + COMPACT_TILE_GAP_Y + 0.5;
      candidates.push(
        { x: otherCenter.x + dx, y: otherCenter.y },
        { x: otherCenter.x - dx, y: otherCenter.y },
        { x: otherCenter.x, y: otherCenter.y + dy },
        { x: otherCenter.x, y: otherCenter.y - dy },
        { x: otherCenter.x + dx, y: otherCenter.y + dy },
        { x: otherCenter.x - dx, y: otherCenter.y + dy },
        { x: otherCenter.x + dx, y: otherCenter.y - dy },
        { x: otherCenter.x - dx, y: otherCenter.y - dy },
      );
    }
    let chosen: Point | null = null;
    let bestScore = Infinity;
    for (const candidate of candidates) {
      if (overlaps(candidate, tile)) continue;
      const nMinX = Math.min(minX, candidate.x - tile.width / 2);
      const nMaxX = Math.max(maxX, candidate.x + tile.width / 2);
      const nMinY = Math.min(minY, candidate.y - tile.height / 2);
      const nMaxY = Math.max(maxY, candidate.y + tile.height / 2);
      const w = nMaxX - nMinX;
      const h = nMaxY - nMinY;
      const growth = Math.max(0, w * h - currentArea);
      const aspect = Math.max(w / h, h / w);
      const score =
        Math.hypot(candidate.x - desired.x, candidate.y - desired.y) +
        Math.sqrt(growth) * 0.55 +
        Math.max(0, aspect - 1.35) * 1200;
      if (score < bestScore) {
        bestScore = score;
        chosen = candidate;
      }
    }
    if (!chosen) {
      for (let k = 0; k < 8000; k += 1) {
        const radius = k === 0 ? 0 : 140 * Math.sqrt(k);
        const angle = k * 2.399963229728653;
        const candidate = {
          x: desired.x + Math.cos(angle) * radius,
          y: desired.y + Math.sin(angle) * radius,
        };
        if (!overlaps(candidate, tile)) {
          chosen = candidate;
          break;
        }
      }
    }
    if (!chosen) {
      chosen = { x: maxX + tile.width / 2 + COMPACT_TILE_GAP_X + 0.5, y: desired.y };
    }
    centers.set(tileId, chosen);
  }

  const placements = new Map<string, Point>();
  for (const tile of tiles) {
    const center = centers.get(tile.id) as Point;
    for (const blockId of tile.blocks) {
      const local = tile.local.get(blockId) as Point;
      placements.set(blockId, { x: center.x + local.x, y: center.y + local.y });
    }
  }
  return placements;
}

/**
 * Centered mode: no rows, no family tiles. Blocks are drawn together by a deterministic
 * force simulation (parent↔child springs, rectangle collision, mild gravity) surrounded by
 * one shared bounding box centred in the middle of the page.
 */
function placeCenteredBlocks(ctx: FreeformContext): Map<string, Point> {
  const blocks = [...ctx.blocks.values()].sort((a, b) => a.minOrder - b.minOrder || a.id.localeCompare(b.id));
  const count = blocks.length;
  if (count === 0) return new Map();
  const indexOf = new Map(blocks.map((block, index) => [block.id, index]));
  const pairMap = new Map<string, { a: number; b: number; count: number }>();
  for (const union of ctx.unionWithPartners) {
    const parentBlockId = ctx.groupOf.get(union.partners[0]);
    if (!parentBlockId) continue;
    const a = indexOf.get(parentBlockId);
    if (a === undefined) continue;
    for (const child of union.children) {
      const childBlockId = ctx.groupOf.get(child);
      if (!childBlockId || childBlockId === parentBlockId) continue;
      const b = indexOf.get(childBlockId);
      if (b === undefined) continue;
      const [lo, hi] = a < b ? [a, b] : [b, a];
      const key = `${lo}|${hi}`;
      const existing = pairMap.get(key);
      if (existing) existing.count += 1;
      else pairMap.set(key, { a: lo, b: hi, count: 1 });
    }
  }
  const edges = [...pairMap.values()].map((edge) => ({
    ...edge,
    weight: 1 + 0.25 * Math.min(6, edge.count - 1),
  }));
  const adjacency: Array<Array<{ j: number; weight: number }>> = blocks.map(() => []);
  for (const edge of edges) {
    adjacency[edge.a]?.push({ j: edge.b, weight: edge.weight });
    adjacency[edge.b]?.push({ j: edge.a, weight: edge.weight });
  }
  for (const list of adjacency) list.sort((x, y) => y.weight - x.weight || x.j - y.j);

  // BFS order gives a deterministic initial spiral that already puts relatives near each other.
  const degrees = adjacency.map((list) => list.reduce((sum, item) => sum + item.weight, 0));
  const bfs: number[] = [];
  const seen = new Set<number>();
  while (bfs.length < count) {
    let root = -1;
    for (let i = 0; i < count; i += 1) {
      if (seen.has(i)) continue;
      if (root < 0 || (degrees[i] as number) > (degrees[root] as number)) root = i;
    }
    if (root < 0) break;
    const queue = [root];
    seen.add(root);
    while (queue.length > 0) {
      const current = queue.shift() as number;
      bfs.push(current);
      for (const neighbour of adjacency[current] ?? []) {
        if (seen.has(neighbour.j)) continue;
        seen.add(neighbour.j);
        queue.push(neighbour.j);
      }
    }
  }
  const x = new Float64Array(count);
  const y = new Float64Array(count);
  bfs.forEach((blockIndex, rank) => {
    if (rank === 0) {
      x[blockIndex] = 0;
      y[blockIndex] = 0;
    } else {
      const angle = rank * 2.399963229728653;
      const radius = 380 * Math.sqrt(rank);
      x[blockIndex] = Math.cos(angle) * radius;
      y[blockIndex] = Math.sin(angle) * radius;
    }
  });
  const halfWidth = (a: number, b: number): number =>
    ((blocks[a] as Block).width + (blocks[b] as Block).width) / 2 + CENTER_BLOCK_GAP_X;
  const halfHeight = CARD_H + CENTER_BLOCK_GAP_Y;
  const separate = (passes: number): void => {
    for (let pass = 0; pass < passes; pass += 1) {
      for (let i = 0; i < count; i += 1) {
        for (let j = i + 1; j < count; j += 1) {
          const dx = (x[j] as number) - (x[i] as number);
          const dy = (y[j] as number) - (y[i] as number);
          const adx = Math.abs(dx);
          const ady = Math.abs(dy);
          const hw = halfWidth(i, j);
          const hh = halfHeight;
          if (adx >= hw || ady >= hh) continue;
          const ox = hw - adx;
          const oy = hh - ady;
          if (ox < oy) {
            const sign = dx > 0 ? 1 : dx < 0 ? -1 : (i + j) % 2 === 0 ? 1 : -1;
            const push = ox * 0.52 + 0.01;
            x[i] = (x[i] as number) - sign * push;
            x[j] = (x[j] as number) + sign * push;
          } else {
            const sign = dy > 0 ? 1 : dy < 0 ? -1 : (i + j) % 2 === 0 ? 1 : -1;
            const push = oy * 0.52 + 0.01;
            y[i] = (y[i] as number) - sign * push;
            y[j] = (y[j] as number) + sign * push;
          }
        }
      }
    }
  };
  const iterations = 650;
  for (let iteration = 0; iteration < iterations; iteration += 1) {
    const cool = 1 - iteration / (iterations + 60);
    const fx = new Float64Array(count);
    const fy = new Float64Array(count);
    for (const edge of edges) {
      const dx = (x[edge.b] as number) - (x[edge.a] as number);
      const dy = (y[edge.b] as number) - (y[edge.a] as number);
      const distance = Math.hypot(dx, dy);
      if (distance < 0.001) continue;
      const ideal = Math.max(
        280,
        ((blocks[edge.a] as Block).width + (blocks[edge.b] as Block).width) * 0.275 + 120,
      );
      if (distance <= ideal) continue;
      const pull = Math.min(80, (distance - ideal) * 0.065 * edge.weight * (0.22 + 0.78 * cool));
      fx[edge.a] = (fx[edge.a] as number) + (dx / distance) * pull;
      fy[edge.a] = (fy[edge.a] as number) + (dy / distance) * pull;
      fx[edge.b] = (fx[edge.b] as number) - (dx / distance) * pull;
      fy[edge.b] = (fy[edge.b] as number) - (dy / distance) * pull;
    }
    const gravity = 0.0024 * (0.3 + 0.7 * cool);
    for (let i = 0; i < count; i += 1) {
      fx[i] = (fx[i] as number) - (x[i] as number) * gravity;
      fy[i] = (fy[i] as number) - (y[i] as number) * gravity;
      x[i] = (x[i] as number) + Math.max(-60, Math.min(60, fx[i] as number));
      y[i] = (y[i] as number) + Math.max(-60, Math.min(60, fy[i] as number));
    }
    separate(2);
    let meanX = 0;
    let meanY = 0;
    for (let i = 0; i < count; i += 1) {
      meanX += x[i] as number;
      meanY += y[i] as number;
    }
    meanX /= count;
    meanY /= count;
    for (let i = 0; i < count; i += 1) {
      x[i] = (x[i] as number) - meanX;
      y[i] = (y[i] as number) - meanY;
    }
  }
  separate(180);
  // Stretch the shorter axis when the packed shape is very tall or very wide. Scaling one axis
  // away from collisions never creates card overlap and settles the tree into a centred, roughly
  // poster-shaped composition instead of a long column.
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < count; i += 1) {
    const halfW = (blocks[i] as Block).width / 2;
    minX = Math.min(minX, (x[i] as number) - halfW);
    maxX = Math.max(maxX, (x[i] as number) + halfW);
    minY = Math.min(minY, (y[i] as number) - CARD_H / 2);
    maxY = Math.max(maxY, (y[i] as number) + CARD_H / 2);
  }
  const spanX = Math.max(1, maxX - minX);
  const spanY = Math.max(1, maxY - minY);
  if (spanY > spanX * 1.2) {
    const scaleX = spanY / (spanX * 1.2);
    for (let i = 0; i < count; i += 1) x[i] = (x[i] as number) * scaleX;
  } else if (spanX > spanY * 1.8) {
    const scaleY = spanX / (spanY * 1.8);
    for (let i = 0; i < count; i += 1) y[i] = (y[i] as number) * scaleY;
  }
  const placements = new Map<string, Point>();
  blocks.forEach((block, index) => {
    placements.set(block.id, { x: x[index] as number, y: y[index] as number });
  });
  return placements;
}

function segmentClearOfObstacles(a: Point, b: Point, obstacles: Rect[]): boolean {
  const horizontal = Math.abs(a.y - b.y) <= 0.01;
  const vertical = Math.abs(a.x - b.x) <= 0.01;
  if (!horizontal && !vertical) return false;
  if (horizontal) {
    const yCoord = a.y;
    const x1 = Math.min(a.x, b.x);
    const x2 = Math.max(a.x, b.x);
    for (const rect of obstacles) {
      if (yCoord > rect.y1 + 0.5 && yCoord < rect.y2 - 0.5 && x2 > rect.x1 + 0.5 && x1 < rect.x2 - 0.5) {
        return false;
      }
    }
    return true;
  }
  const xCoord = a.x;
  const y1 = Math.min(a.y, b.y);
  const y2 = Math.max(a.y, b.y);
  for (const rect of obstacles) {
    if (xCoord > rect.x1 + 0.5 && xCoord < rect.x2 - 0.5 && y2 > rect.y1 + 0.5 && y1 < rect.y2 - 0.5) {
      return false;
    }
  }
  return true;
}

function orthogonalCandidates(start: Point, target: Point, verticalAttach: boolean): Point[][] {
  const paths: Point[][] = [];
  const add = (points: Point[]): void => {
    paths.push(points);
  };
  if (Math.abs(start.x - target.x) <= 0.01 || Math.abs(start.y - target.y) <= 0.01) {
    add([start, target]);
  }
  add([start, { x: start.x, y: target.y }, target]);
  add([start, { x: target.x, y: start.y }, target]);
  const midY = (start.y + target.y) / 2;
  add([start, { x: start.x, y: midY }, { x: target.x, y: midY }, target]);
  const midX = (start.x + target.x) / 2;
  add([start, { x: midX, y: start.y }, { x: midX, y: target.y }, target]);
  if (verticalAttach) {
    const sign = target.y >= start.y ? 1 : -1;
    for (const offset of [20, 34, 54, 86, 124]) {
      const laneAtTarget = target.y - sign * offset;
      if ((laneAtTarget - start.y) * sign > 4) {
        add([start, { x: start.x, y: laneAtTarget }, { x: target.x, y: laneAtTarget }, target]);
      }
      const laneAtStart = start.y + sign * offset;
      if ((target.y - laneAtStart) * sign > 4) {
        add([start, { x: start.x, y: laneAtStart }, { x: target.x, y: laneAtStart }, target]);
      }
    }
  } else {
    const sign = target.x >= start.x ? 1 : -1;
    for (const offset of [20, 34, 54, 86, 124]) {
      const laneAtTarget = target.x - sign * offset;
      if ((laneAtTarget - start.x) * sign > 4) {
        add([start, { x: laneAtTarget, y: start.y }, { x: laneAtTarget, y: target.y }, target]);
      }
      const laneAtStart = start.x + sign * offset;
      if ((target.x - laneAtStart) * sign > 4) {
        add([start, { x: laneAtStart, y: start.y }, { x: laneAtStart, y: target.y }, target]);
      }
    }
  }
  return paths;
}

function pathScore(points: Point[]): number {
  let length = 0;
  let turns = 0;
  let lastHorizontal: boolean | null = null;
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1] as Point;
    const b = points[i] as Point;
    const dx = Math.abs(b.x - a.x);
    const dy = Math.abs(b.y - a.y);
    if (dx <= 0.01 && dy <= 0.01) continue;
    length += dx + dy;
    const horizontal = dy <= 0.01;
    if (lastHorizontal !== null && lastHorizontal !== horizontal) turns += 1;
    lastHorizontal = horizontal;
  }
  return length + turns * 24;
}

function pathIsClear(points: Point[], obstacles: Rect[]): boolean {
  for (let i = 1; i < points.length; i += 1) {
    if (!segmentClearOfObstacles(points[i - 1] as Point, points[i] as Point, obstacles)) return false;
  }
  return true;
}

interface GenericRoute {
  childId: string;
  dir: 'up' | 'down';
  start: Point;
  target: Point;
  attach: Point;
  verticalAttach: boolean;
  needsFallback: boolean;
}

interface GenericPlan {
  union: Union;
  level: number;
  partnerCards: LayoutPerson[];
  childCards: LayoutPerson[];
  marriage: { x1: number; x2: number; y: number } | null;
  anchorX: number;
  anchorY: number;
  segments: Segment[];
  routes: GenericRoute[];
}

/** Generic 2-D connector builder shared by compact and centered modes. */
function buildGenericUnions(
  ctx: FreeformContext,
  layoutPeople: Map<string, LayoutPerson>,
  width: number,
  height: number,
): LayoutUnion[] {
  const cards = [...layoutPeople.values()];
  const obstacles: Rect[] = cards.map((card) => ({
    x1: card.x - ROUTE_CLEARANCE,
    y1: card.y - ROUTE_CLEARANCE,
    x2: card.x + CARD_W + ROUTE_CLEARANCE,
    y2: card.y + CARD_H + ROUTE_CLEARANCE,
  }));
  const plans: GenericPlan[] = [];
  for (const union of ctx.unionWithPartners) {
    if (union.partners.length < 2 && union.children.length === 0) continue;
    const partnerCards = union.partners
      .map((id) => layoutPeople.get(id))
      .filter((card): card is LayoutPerson => Boolean(card))
      .sort((a, b) => a.x - b.x);
    if (partnerCards.length === 0) continue;
    const parentBlockId = ctx.groupOf.get(union.partners[0]);
    const parentBlock = parentBlockId ? ctx.blocks.get(parentBlockId) : undefined;
    if (!parentBlock || !parentBlockId) continue;
    const childCards = union.children
      .map((id) => layoutPeople.get(id))
      .filter((card): card is LayoutPerson => Boolean(card));
    const sideBySide =
      partnerCards.length === 2 &&
      Math.abs(partnerCards[1]!.x - (partnerCards[0] as LayoutPerson).x - (CARD_W + PARTNER_GAP)) < 0.5 &&
      Math.abs((partnerCards[1] as LayoutPerson).y - (partnerCards[0] as LayoutPerson).y) < 0.5;
    const centerY = (partnerCards[0] as LayoutPerson).y + CARD_H / 2;
    let marriage: { x1: number; x2: number; y: number } | null = null;
    let anchorX: number;
    let anchorY: number;
    if (sideBySide) {
      const left = partnerCards[0] as LayoutPerson;
      const right = partnerCards[1] as LayoutPerson;
      marriage = { x1: left.x + CARD_W, x2: right.x, y: centerY };
      anchorX = (marriage.x1 + marriage.x2) / 2;
      anchorY = centerY;
    } else {
      anchorX = average(partnerCards.map((card) => card.centerX));
      anchorY = (partnerCards[0] as LayoutPerson).y + CARD_H;
    }
    const segments: Segment[] = [];
    if (marriage) {
      addPolyline(segments, [
        { x: marriage.x1, y: marriage.y },
        { x: marriage.x2, y: marriage.y },
      ]);
    }
    const parentCards = parentBlock.members
      .map((id) => layoutPeople.get(id))
      .filter((card): card is LayoutPerson => Boolean(card));
    const minX = Math.min(...parentCards.map((card) => card.x));
    const maxX = Math.max(...parentCards.map((card) => card.x + CARD_W));
    const minY = Math.min(...parentCards.map((card) => card.y));
    const maxY = Math.max(...parentCards.map((card) => card.y + CARD_H));
    const blockCenterX = (minX + maxX) / 2;
    const blockCenterY = (minY + maxY) / 2;
    const stems = new Map<'up' | 'down', { start: Point; from: Point }>();
    const routes: GenericRoute[] = [];
    const addStem = (dir: 'up' | 'down'): Point => {
      const existing = stems.get(dir);
      if (existing) return existing.start;
      const start =
        dir === 'down'
          ? { x: anchorX, y: maxY + ROUTE_CLEARANCE + 2 }
          : { x: anchorX, y: minY - ROUTE_CLEARANCE - 2 };
      const from = marriage
        ? { x: anchorX, y: marriage.y }
        : { x: anchorX, y: dir === 'down' ? maxY : minY };
      stems.set(dir, { start, from });
      addPolyline(segments, [from, start]);
      return start;
    };
    for (const child of childCards) {
      const dir: 'up' | 'down' = child.centerY >= blockCenterY ? 'down' : 'up';
      const start = addStem(dir);
      const dx = child.centerX - blockCenterX;
      const dy = child.centerY - blockCenterY;
      let attach: Point;
      let target: Point;
      let verticalAttach: boolean;
      if (Math.abs(dy) >= Math.abs(dx) * 0.8) {
        verticalAttach = true;
        if (dy >= 0) {
          attach = { x: child.centerX, y: child.y };
          target = { x: child.centerX, y: child.y - ROUTE_CLEARANCE };
        } else {
          attach = { x: child.centerX, y: child.y + CARD_H };
          target = { x: child.centerX, y: child.y + CARD_H + ROUTE_CLEARANCE };
        }
      } else {
        verticalAttach = false;
        if (dx >= 0) {
          attach = { x: child.x, y: child.centerY };
          target = { x: child.x - ROUTE_CLEARANCE, y: child.centerY };
        } else {
          attach = { x: child.x + CARD_W, y: child.centerY };
          target = { x: child.x + CARD_W + ROUTE_CLEARANCE, y: child.centerY };
        }
      }
      const candidates = orthogonalCandidates(start, target, verticalAttach);
      let best: Point[] | null = null;
      let bestScore = Infinity;
      for (const candidate of candidates) {
        if (!pathIsClear(candidate, obstacles)) continue;
        const score = pathScore(candidate);
        if (score < bestScore) {
          bestScore = score;
          best = candidate;
        }
      }
      if (best) addPolyline(segments, [...best, attach]);
      routes.push({
        childId: child.id,
        dir,
        start,
        target,
        attach,
        verticalAttach,
        needsFallback: best === null,
      });
    }
    plans.push({
      union,
      level: parentBlock.level,
      partnerCards,
      childCards,
      marriage,
      anchorX,
      anchorY,
      segments,
      routes,
    });
  }

  const fallbackRoutes = plans.flatMap((plan) => plan.routes.filter((route) => route.needsFallback));
  if (fallbackRoutes.length > 0) {
    const seeds: Point[] = [];
    for (const route of fallbackRoutes) seeds.push(route.start, route.target);
    const router = buildRouter(cards, [], width, height, seeds, 0.01);
    const groups = new Map<string, { plan: GenericPlan; start: Point; routes: GenericRoute[] }>();
    plans.forEach((plan, planIndex) => {
      for (const route of plan.routes) {
        if (!route.needsFallback) continue;
        const key = `${planIndex}:${route.dir}`;
        const group = groups.get(key) ?? { plan, start: route.start, routes: [] };
        group.routes.push(route);
        groups.set(key, group);
      }
    });
    for (const group of groups.values()) {
      const treeNodes = new Set<number>([router.nodeIdAt(group.start)]);
      const usedH: number[] = [];
      const usedV: number[] = [];
      for (const route of group.routes) {
        const routed = router.route(group.start, route.target, treeNodes);
        if (routed) {
          for (const node of routed.nodeIds) treeNodes.add(node);
          for (let i = 1; i < routed.nodeIds.length; i += 1) {
            const a = routed.nodeIds[i - 1] as number;
            const b = routed.nodeIds[i] as number;
            const aix = a % router.nx;
            const aiy = (a - aix) / router.nx;
            const bix = b % router.nx;
            const biy = (b - bix) / router.nx;
            if (aiy === biy) usedH.push(aiy * router.nx + Math.min(aix, bix));
            else usedV.push(Math.min(aiy, biy) * router.nx + aix);
          }
          const pts = [...routed.points];
          const last = pts[pts.length - 1] as Point;
          if (Math.abs(last.x - route.target.x) > 0.005 || Math.abs(last.y - route.target.y) > 0.005) {
            pts.push({ x: last.x, y: route.target.y }, route.target);
          }
          addPolyline(group.plan.segments, [...pts, route.attach]);
        } else {
          addPolyline(group.plan.segments, [
            route.start,
            { x: route.start.x, y: route.target.y },
            route.target,
            route.attach,
          ]);
        }
      }
      for (const key of usedH) router.occupiedH.add(key);
      for (const key of usedV) router.occupiedV.add(key);
    }
  }

  addCrossingBridges(plans.map((plan) => plan.segments));
  return plans.map((plan) => {
    const attachById = new Map(plan.routes.map((route) => [route.childId, route.attach]));
    const childPoints: LayoutPoint[] = plan.childCards.map((card) => {
      const attach = attachById.get(card.id) as Point;
      return { id: card.id, x: attach.x, y: attach.y };
    });
    const hops = plan.segments.flatMap((segment) =>
      segment.hops.map((hop) => ({ x: hop.center, y: segment.y1 })),
    );
    return {
      id: plan.union.id,
      partners: plan.union.partners,
      children: plan.union.children,
      level: plan.level,
      anchorX: plan.anchorX,
      anchorY: plan.anchorY,
      partnerPoints: plan.partnerCards.map((card) => ({
        id: card.id,
        x: card.centerX,
        y: card.y + CARD_H,
      })),
      childPoints,
      marriage: plan.marriage,
      connectorPath: plan.segments.map(segmentPath).join(' '),
      hops,
    };
  });
}

interface GridSubtreeLayout {
  width: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
  height: number;
  /** Block centres relative to this subtree root block centre. */
  placements: Map<string, Point>;
}

/**
 * Family-grid layout: a true recursive tree with generations flowing downward. Each partner
 * block anchors a subtree; its directly owned child blocks are laid out beneath it in a
 * near-square grid (columns = ceil(sqrt(n)), rows = ceil(n / columns)), and every child carries
 * its own descendants recursively below. Sibling rows are packed into uniform cells so columns
 * line up, parent blocks sit centred over their child grid, and separate root families stand
 * side by side like a forest. Shared children keep a complex link from their secondary parent
 * blocks, exactly as in the other layouts.
 */
interface GridArrangement {
  positions: Point[];
  width: number;
  left: number;
  right: number;
  bottom: number;
  height: number;
}

function arrangeGridRows(
  childLayouts: GridSubtreeLayout[],
  columns: number,
  uniformCells: boolean,
  parentWidth: number,
  horizontalGap: number,
  verticalGap: number,
  rowGap: number,
): GridArrangement {
  const cellWidth = childLayouts.reduce((widest, child) => Math.max(widest, child.width), 0);
  const positions: Point[] = new Array(childLayouts.length);
  const hasParent = parentWidth > 0;
  let left = hasParent ? -parentWidth / 2 : Infinity;
  let right = hasParent ? parentWidth / 2 : -Infinity;
  let bottom = hasParent ? CARD_H / 2 : 0;
  let rowTop = hasParent ? CARD_H / 2 + verticalGap : 0;
  let index = 0;
  for (let start = 0; start < childLayouts.length; start += columns) {
    const row = childLayouts.slice(start, start + columns);
    const rowWidth = uniformCells
      ? row.length * cellWidth + (row.length - 1) * horizontalGap
      : row.reduce((sum, child) => sum + child.width, 0) + (row.length - 1) * horizontalGap;
    const rowHeight = row.reduce((tallest, child) => Math.max(tallest, child.height), 0);
    const childRootCenterY = rowTop + CARD_H / 2;
    let cursor = -rowWidth / 2;
    for (const child of row) {
      let rootCenterX: number;
      if (uniformCells) {
        const cellCenterX = cursor + cellWidth / 2;
        rootCenterX = cellCenterX - (child.left + child.right) / 2;
        cursor += cellWidth + horizontalGap;
      } else {
        rootCenterX = cursor - child.left;
        cursor += child.width + horizontalGap;
      }
      positions[index] = { x: rootCenterX, y: childRootCenterY };
      index += 1;
      left = Math.min(left, rootCenterX + child.left);
      right = Math.max(right, rootCenterX + child.right);
      bottom = Math.max(bottom, childRootCenterY + child.bottom);
    }
    rowTop += rowHeight + rowGap;
  }
  return {
    positions,
    width: right - left,
    left,
    right,
    bottom,
    height: hasParent ? bottom + CARD_H / 2 : bottom,
  };
}

function gridArrangementCost(arrangement: GridArrangement): number {
  const aspect = arrangement.width / Math.max(1, arrangement.height);
  const widePenalty = aspect > 1.6 ? 1 + (aspect - 1.6) * 2.8 : 1;
  return arrangement.width * arrangement.height * widePenalty;
}

/**
 * Family-grid layout: a real recursive tree with generations flowing downward. Each partner
 * block sits above its directly owned children, which are arranged in a near-square grid:
 * leaf children always use `ceil(sqrt(n))` columns (1 child 1×1, 2 → 2×1, 4 → 2×2, 6 → 3×2,
 * 9 → 3×3), while children that carry their own subtrees choose the column count that keeps the
 * whole subtree compact and tree-shaped instead of growing into a very wide strip. Every child
 * recursively carries its own descendants below it; separate root families are packed into a
 * compact forest grid. Shared children keep a complex link from their secondary parents, as in
 * the other layouts.
 */
function placeGridBlocks(ctx: FreeformContext): Map<string, Point> {
  const sortedBlocks = [...ctx.blocks.values()].sort(
    (a, b) => a.minOrder - b.minOrder || a.id.localeCompare(b.id),
  );
  const childrenOf = new Map<string, string[]>();
  for (const block of sortedBlocks) childrenOf.set(block.id, []);
  const primaryParent = new Map<string, string>();
  for (const block of sortedBlocks) {
    const candidates = [...block.parentBlocks]
      .filter((id) => id !== block.id && ctx.blocks.has(id))
      .sort((a, b) => {
        const pa = ctx.blocks.get(a) as Block;
        const pb = ctx.blocks.get(b) as Block;
        return pa.level - pb.level || pa.minOrder - pb.minOrder || a.localeCompare(b);
      });
    const parent = candidates[0];
    if (!parent) continue;
    primaryParent.set(block.id, parent);
    (childrenOf.get(parent) as string[]).push(block.id);
  }
  for (const list of childrenOf.values()) {
    list.sort((a, b) => {
      const ba = ctx.blocks.get(a) as Block;
      const bb = ctx.blocks.get(b) as Block;
      return ba.minOrder - bb.minOrder || a.localeCompare(b);
    });
  }

  const layoutSubtree = (blockId: string, ancestors: Set<string>): GridSubtreeLayout => {
    const block = ctx.blocks.get(blockId) as Block;
    const placements = new Map<string, Point>();
    placements.set(blockId, { x: 0, y: 0 });
    let left = -block.width / 2;
    let right = block.width / 2;
    let bottom = CARD_H / 2;
    const childIds = (childrenOf.get(blockId) ?? []).filter((id) => !ancestors.has(id));
    if (childIds.length > 0) {
      const nextAncestors = new Set(ancestors);
      nextAncestors.add(blockId);
      const childLayouts = childIds.map((id) => layoutSubtree(id, nextAncestors));
      const allLeafChildren = childLayouts.every((child) => child.height <= CARD_H + 0.01);
      let chosen: GridArrangement;
      if (allLeafChildren) {
        const columns = Math.ceil(Math.sqrt(childIds.length));
        chosen = arrangeGridRows(
          childLayouts,
          columns,
          true,
          block.width,
          GRID_H_GAP,
          GRID_V_GAP,
          GRID_ROW_GAP,
        );
      } else {
        let best: GridArrangement | null = null;
        let bestCost = Infinity;
        for (let columns = Math.min(2, childIds.length); columns <= childIds.length; columns += 1) {
          const candidate = arrangeGridRows(
            childLayouts,
            columns,
            false,
            block.width,
            GRID_H_GAP,
            GRID_V_GAP,
            GRID_ROW_GAP,
          );
          const cost = gridArrangementCost(candidate);
          if (cost < bestCost - 1e-6) {
            bestCost = cost;
            best = candidate;
          }
        }
        chosen = best as GridArrangement;
      }
      childLayouts.forEach((child, index) => {
        const position = chosen.positions[index] as Point;
        for (const [id, point] of child.placements) {
          placements.set(id, { x: point.x + position.x, y: point.y + position.y });
        }
      });
      left = chosen.left;
      right = chosen.right;
      bottom = chosen.bottom;
    }
    return {
      width: right - left,
      left,
      right,
      top: -CARD_H / 2,
      bottom,
      height: bottom + CARD_H / 2,
      placements,
    };
  };

  // Build undirected connected components over blocks (partner pairs already collapsed into
  // blocks; parent-child links from every union, including shared children, connect them).
  const adjacency = new Map<string, Set<string>>();
  for (const block of sortedBlocks) adjacency.set(block.id, new Set());
  for (const block of sortedBlocks) {
    for (const parentId of block.parentBlocks) {
      if (parentId === block.id || !ctx.blocks.has(parentId)) continue;
      (adjacency.get(block.id) as Set<string>).add(parentId);
      (adjacency.get(parentId) as Set<string>).add(block.id);
    }
  }
  const seen = new Set<string>();
  const componentBlocks: Block[][] = [];
  for (const block of sortedBlocks) {
    if (seen.has(block.id)) continue;
    const stack = [block.id];
    seen.add(block.id);
    const members: Block[] = [];
    while (stack.length > 0) {
      const id = stack.pop() as string;
      const current = ctx.blocks.get(id);
      if (!current) continue;
      members.push(current);
      for (const next of adjacency.get(id) ?? []) {
        if (!seen.has(next)) {
          seen.add(next);
          stack.push(next);
        }
      }
    }
    members.sort((a, b) => a.minOrder - b.minOrder || a.id.localeCompare(b.id));
    componentBlocks.push(members);
  }
  componentBlocks.sort((a, b) => {
    const fa = a[0] as Block;
    const fb = b[0] as Block;
    return fa.minOrder - fb.minOrder || fa.id.localeCompare(fb.id);
  });

  interface ComponentLayout {
    width: number;
    height: number;
    placements: Map<string, Point>;
  }
  const componentLayouts: ComponentLayout[] = [];
  for (const members of componentBlocks) {
    const memberIds = new Set(members.map((block) => block.id));
    const rootIds = members
      .filter((block) => {
        const parent = primaryParent.get(block.id);
        return !parent || !memberIds.has(parent);
      })
      .map((block) => block.id);
    if (rootIds.length === 0) rootIds.push((members[0] as Block).id);
    // A root that is a secondary parent of a shared child inside another root's tree must stay
    // on the top row, otherwise it would be drawn below its own child when roots are packed.
    const rootIdSet = new Set(rootIds);
    const constrainedRoots = new Set<string>();
    for (const member of members) {
      const primary = primaryParent.get(member.id);
      for (const parentId of member.parentBlocks) {
        if (parentId !== primary && rootIdSet.has(parentId)) constrainedRoots.add(parentId);
      }
    }
    if (constrainedRoots.size > 0) {
      rootIds.sort((a, b) => {
        const ca = constrainedRoots.has(a) ? 0 : 1;
        const cb = constrainedRoots.has(b) ? 0 : 1;
        return ca - cb;
      });
    }
    const constrainedCount = rootIds.filter((id) => constrainedRoots.has(id)).length;
    const rootLayouts = rootIds.map((id) => layoutSubtree(id, new Set()));
    const covered = new Set<string>();
    for (const layout of rootLayouts) for (const id of layout.placements.keys()) covered.add(id);
    for (const member of members) {
      if (covered.has(member.id)) continue;
      const extra = layoutSubtree(member.id, new Set());
      for (const id of extra.placements.keys()) covered.add(id);
      rootLayouts.push(extra);
    }
    // A small set of roots stands side by side on the top generation. When a big connected
    // family has many unrelated root couples, pack those root trees into a compact forest grid.
    let rootArrangement: GridArrangement;
    if (rootLayouts.length <= 3) {
      rootArrangement = arrangeGridRows(
        rootLayouts,
        rootLayouts.length,
        false,
        0,
        GRID_ROOT_GAP,
        GRID_V_GAP,
        GRID_ROW_GAP,
      );
    } else {
      const chooseBest = (layouts: GridSubtreeLayout[]): GridArrangement => {
        let best: GridArrangement | null = null;
        let bestCost = Infinity;
        for (let columns = 1; columns <= layouts.length; columns += 1) {
          const candidate = arrangeGridRows(
            layouts,
            columns,
            false,
            0,
            GRID_ROOT_GAP,
            GRID_V_GAP,
            GRID_ROW_GAP,
          );
          const cost = gridArrangementCost(candidate);
          if (cost < bestCost - 1e-6) {
            bestCost = cost;
            best = candidate;
          }
        }
        return best as GridArrangement;
      };
      if (constrainedCount > 0 && constrainedCount < rootLayouts.length) {
        const topLayouts = rootLayouts.slice(0, constrainedCount);
        const restLayouts = rootLayouts.slice(constrainedCount);
        const topArrangement = arrangeGridRows(
          topLayouts,
          topLayouts.length,
          false,
          0,
          GRID_ROOT_GAP,
          GRID_V_GAP,
          GRID_ROW_GAP,
        );
        const restArrangement = chooseBest(restLayouts);
        const restOffset = topArrangement.bottom + GRID_ROW_GAP;
        const positions = [
          ...topArrangement.positions,
          ...restArrangement.positions.map((position) => ({
            x: position.x,
            y: position.y + restOffset,
          })),
        ];
        const left = Math.min(topArrangement.left, restArrangement.left);
        const right = Math.max(topArrangement.right, restArrangement.right);
        const bottom = Math.max(topArrangement.bottom, restArrangement.bottom + restOffset);
        rootArrangement = { positions, left, right, bottom, width: right - left, height: bottom };
      } else {
        rootArrangement = chooseBest(rootLayouts);
      }
    }
    const raw = new Map<string, Point>();
    rootLayouts.forEach((root, index) => {
      const rootPosition = rootArrangement.positions[index] as Point;
      for (const [id, point] of root.placements) {
        raw.set(id, { x: point.x + rootPosition.x, y: point.y + rootPosition.y });
      }
    });
    // Normalise the component box so its top-left corner is (0, 0).
    const left = rootArrangement.left;
    const placements = new Map<string, Point>();
    for (const [id, point] of raw) placements.set(id, { x: point.x - left, y: point.y });
    componentLayouts.push({
      width: rootArrangement.width,
      height: rootArrangement.bottom,
      placements,
    });
  }

  // Pack separate, disconnected family trees into a compact forest grid.
  const arrangeComponents = (columns: number): GridArrangement => {
    const positions: Point[] = new Array(componentLayouts.length);
    let left = Infinity;
    let right = -Infinity;
    let bottom = 0;
    let rowTop = 0;
    let index = 0;
    for (let start = 0; start < componentLayouts.length; start += columns) {
      const row = componentLayouts.slice(start, start + columns);
      const rowWidth =
        row.reduce((sum, component) => sum + component.width, 0) +
        (row.length - 1) * GRID_ROOT_GAP;
      const rowHeight = row.reduce((tallest, component) => Math.max(tallest, component.height), 0);
      let cursor = -rowWidth / 2;
      for (const component of row) {
        positions[index] = { x: cursor, y: rowTop };
        index += 1;
        left = Math.min(left, cursor);
        right = Math.max(right, cursor + component.width);
        bottom = Math.max(bottom, rowTop + component.height);
        cursor += component.width + GRID_ROOT_GAP;
      }
      rowTop += rowHeight + GRID_ROW_GAP;
    }
    return {
      positions,
      width: right - left,
      left,
      right,
      bottom,
      height: bottom,
    };
  };
  let bestForest: GridArrangement | null = null;
  let bestForestCost = Infinity;
  for (let columns = 1; columns <= componentLayouts.length; columns += 1) {
    const candidate = arrangeComponents(columns);
    const cost = gridArrangementCost(candidate);
    if (cost < bestForestCost - 1e-6) {
      bestForestCost = cost;
      bestForest = candidate;
    }
  }
  const forestArrangement = bestForest as GridArrangement;
  const centers = new Map<string, Point>();
  componentLayouts.forEach((component, index) => {
    const position = forestArrangement.positions[index] as Point;
    for (const [id, point] of component.placements) {
      centers.set(id, { x: point.x + position.x, y: point.y + position.y });
    }
  });
  return centers;
}

function finalizeFreeformLayout(ctx: FreeformContext, blockCenters: Map<string, Point>): FamilyLayout {
  let minLeft = Infinity;
  let maxRight = -Infinity;
  let minTop = Infinity;
  let maxBottom = -Infinity;
  for (const block of ctx.blocks.values()) {
    const center = blockCenters.get(block.id) ?? { x: 0, y: 0 };
    minLeft = Math.min(minLeft, center.x - block.width / 2);
    maxRight = Math.max(maxRight, center.x + block.width / 2);
    minTop = Math.min(minTop, center.y - CARD_H / 2);
    maxBottom = Math.max(maxBottom, center.y + CARD_H / 2);
  }
  const width = Math.ceil(Math.max(CARD_W, maxRight - minLeft) + PAGE_PAD_X * 2);
  const height = Math.ceil(Math.max(CARD_H, maxBottom - minTop) + TOP_PAD + BOTTOM_PAD);
  const shiftX = -minLeft + PAGE_PAD_X;
  const shiftY = -minTop + TOP_PAD;
  const layoutPeople = new Map<string, LayoutPerson>();
  for (const block of ctx.blocks.values()) {
    const center = blockCenters.get(block.id) ?? { x: 0, y: 0 };
    const left = center.x + shiftX - block.width / 2;
    const top = center.y + shiftY - CARD_H / 2;
    block.members.forEach((member, index) => {
      const cardX = left + index * (CARD_W + PARTNER_GAP);
      layoutPeople.set(member, {
        id: member,
        x: cardX,
        y: top,
        width: CARD_W,
        height: CARD_H,
        centerX: cardX + CARD_W / 2,
        centerY: top + CARD_H / 2,
        level: block.level,
      });
    });
  }
  const unions = buildGenericUnions(ctx, layoutPeople, width, height);
  return {
    width,
    height,
    empty: false,
    people: layoutPeople,
    unions,
    rows: [],
    maxLevel: ctx.maxLevel,
    gutter: 0,
  };
}

function buildFreeformLayout(ctx: FreeformContext, mode: Exclude<LayoutMode, 'generations'>): FamilyLayout {
  const childMap = buildChildBlocks(ctx);
  const blockCenters =
    mode === 'compact'
      ? placeCompactBlocks(ctx, childMap)
      : mode === 'grid'
        ? placeGridBlocks(ctx)
        : placeCenteredBlocks(ctx);
  return finalizeFreeformLayout(ctx, blockCenters);
}

/** Stable key describing only the topology that affects layout (so typing names never re-runs layout). */
export function layoutTopologyKey(project: { people: Array<{ id: string }>; unions: Union[] }): string {
  const people = project.people.map((p) => p.id).join(',');
  const unions = project.unions
    .map((u) => `${u.id}:${u.partners.join('+')}>${u.children.join('+')}`)
    .join('|');
  return `${people}::${unions}`;
}
