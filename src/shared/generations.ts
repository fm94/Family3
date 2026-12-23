import type { FamilyProject, Union } from './types';

export interface GenerationGroup {
  id: string;
  level: number;
  /** Members of the group in a partner-adjacent order chosen by the layout. */
  members: string[];
}

export interface GenerationModel {
  personLevel: Map<string, number>;
  groupOf: Map<string, string>;
  groups: GenerationGroup[];
  levelCount: number;
}

export type Topology = Pick<FamilyProject, 'people' | 'unions'>;

/**
 * Generation assignment for arbitrary family graphs.
 *
 * Partners are merged into a single generation group; every parent→child link
 * then requires the child's group to sit at least one row below its parents'
 * group. The longest path through that DAG gives each group its row. This is
 * what keeps remarried couples on one row and aligns two families of origin
 * above the same couple.
 */
export function computeGenerationModel(project: Topology): GenerationModel {
  const personIds = project.people.map((p) => p.id);
  const personSet = new Set(personIds);
  const order = new Map(personIds.map((id, index) => [id, index]));

  // ---- 1. Union-find: everyone connected through partnerships shares a generation.
  const root = new Map<string, string>();
  const find = (x: string): string => {
    let r = x;
    while (root.get(r) !== r) r = root.get(r) as string;
    let cur = x;
    while (root.get(cur) !== r) {
      const next = root.get(cur) as string;
      root.set(cur, r);
      cur = next;
    }
    return r;
  };
  const unite = (a: string, b: string) => {
    const ra = find(a);
    const rb = find(b);
    if (ra === rb) return;
    // Keep the earlier-created person as the representative for deterministic ids.
    if ((order.get(ra) ?? 0) <= (order.get(rb) ?? 0)) root.set(rb, ra);
    else root.set(ra, rb);
  };
  for (const id of personIds) root.set(id, id);
  for (const union of project.unions) {
    const partners = union.partners.filter((id) => personSet.has(id));
    for (let i = 1; i < partners.length; i += 1) unite(partners[0], partners[i]);
  }

  // ---- 2. Group graph: parent group → child group.
  const memberSet = new Map<string, Set<string>>();
  for (const id of personIds) {
    const r = find(id);
    if (!memberSet.has(r)) memberSet.set(r, new Set());
    memberSet.get(r)?.add(id);
  }
  const edges = new Map<string, Set<string>>();
  for (const g of memberSet.keys()) edges.set(g, new Set());
  for (const union of project.unions) {
    const partners = union.partners.filter((id) => personSet.has(id));
    if (partners.length === 0) continue;
    const parentGroup = find(partners[0]);
    for (const child of union.children) {
      if (!personSet.has(child)) continue;
      const childGroup = find(child);
      if (childGroup !== parentGroup) edges.get(parentGroup)?.add(childGroup);
    }
  }

  // ---- 3. Generation levels ----
  // A naive longest-path-from-roots assigns every root generation 0. In real trees that puts
  // a mother's parents on the same row as a great-grandparent on the father's side whenever
  // the mother married into a deeper paternal line. Instead we solve for levels that keep
  // every parent→child edge as close as possible to exactly one row, per connected family.
  const byOrder = (a: string, b: string) =>
    (order.get([...(memberSet.get(a) ?? [])][0] ?? '') ?? 0) - (order.get([...(memberSet.get(b) ?? [])][0] ?? '') ?? 0);
  const allGroups = [...memberSet.keys()].sort(byOrder);
  const directed = new Map<string, string[]>();
  const undirected = new Map<string, string[]>();
  for (const g of allGroups) {
    directed.set(g, []);
    undirected.set(g, []);
  }
  for (const [from, targets] of edges) {
    for (const to of targets) {
      directed.get(from)?.push(to);
      undirected.get(from)?.push(to);
      undirected.get(to)?.push(from);
    }
  }

  // Weakly connected components (each family/group of unrelated people is solved separately
  // so that disconnected people still start on the first row).
  const components: string[][] = [];
  const seen = new Set<string>();
  for (const start of allGroups) {
    if (seen.has(start)) continue;
    const comp: string[] = [];
    const stack = [start];
    seen.add(start);
    while (stack.length > 0) {
      const g = stack.pop() as string;
      comp.push(g);
      for (const neighbour of undirected.get(g) ?? []) {
        if (!seen.has(neighbour)) {
          seen.add(neighbour);
          stack.push(neighbour);
        }
      }
    }
    comp.sort(byOrder);
    components.push(comp);
  }

  const rawLevel = new Map<string, number>();
  for (const comp of components) {
    if (comp.length === 1) {
      rawLevel.set(comp[0], 0);
      continue;
    }
    const index = new Map(comp.map((g, i) => [g, i]));
    const n = comp.length;
    const degree = new Float64Array(n);
    const neighbours: number[][] = Array.from({ length: n }, () => []);
    const rhs = new Float64Array(n);
    let edgeCount = 0;
    for (const g of comp) {
      const gi = index.get(g) as number;
      for (const target of directed.get(g) ?? []) {
        const ti = index.get(target);
        if (ti === undefined) continue;
        // Normal equations for Σ (level[child] - level[parent] - 1)² + λ Σ level².
        degree[gi] += 1;
        degree[ti] += 1;
        neighbours[gi].push(ti);
        neighbours[ti].push(gi);
        rhs[gi] -= 1;
        rhs[ti] += 1;
        edgeCount += 1;
      }
    }
    if (edgeCount === 0) {
      for (const g of comp) rawLevel.set(g, 0);
      continue;
    }
    const lambda = 1e-3;
    for (let i = 0; i < n; i += 1) degree[i] += lambda;
    // Conjugate gradient on the symmetric positive-definite system (L + λI) x = rhs.
    const x = new Float64Array(n);
    const r = new Float64Array(rhs);
    const p = new Float64Array(rhs);
    const applyA = (input: Float64Array): Float64Array => {
      const out = new Float64Array(n);
      for (let i = 0; i < n; i += 1) {
        let sum = degree[i] * input[i];
        for (const j of neighbours[i]) sum -= input[j];
        out[i] = sum;
      }
      return out;
    };
    const dot = (a: Float64Array, b: Float64Array): number => {
      let sum = 0;
      for (let i = 0; i < n; i += 1) sum += a[i] * b[i];
      return sum;
    };
    let rsOld = dot(r, r);
    const rhsNorm = Math.max(1, rsOld);
    const maxIterations = Math.min(6000, Math.max(200, n * 12));
    for (let iteration = 0; iteration < maxIterations && rsOld > 1e-15 * rhsNorm; iteration += 1) {
      const Ap = applyA(p);
      const pAp = dot(p, Ap);
      if (pAp <= 1e-18) break;
      const alpha = rsOld / pAp;
      for (let i = 0; i < n; i += 1) {
        x[i] += alpha * p[i];
        r[i] -= alpha * Ap[i];
      }
      const rsNew = dot(r, r);
      const beta = rsNew / Math.max(rsOld, 1e-30);
      for (let i = 0; i < n; i += 1) p[i] = r[i] + beta * p[i];
      rsOld = rsNew;
    }
    let minRaw = Infinity;
    for (let i = 0; i < n; i += 1) minRaw = Math.min(minRaw, x[i]);
    for (let i = 0; i < n; i += 1) rawLevel.set(comp[i], x[i] - minRaw);
  }

  // Round to whole rows, then repair in topological order so every child sits at least one
  // row below every parent (the exact constraint the family tree drawing relies on).
  const level = new Map<string, number>();
  for (const g of allGroups) level.set(g, Math.max(0, Math.round(rawLevel.get(g) ?? 0)));

  const indegree = new Map<string, number>();
  for (const g of allGroups) indegree.set(g, 0);
  for (const targets of directed.values()) for (const t of targets) indegree.set(t, (indegree.get(t) ?? 0) + 1);
  const queue: string[] = [];
  const pushReady = (g: string) => {
    let i = queue.length;
    while (i > 0 && byOrder(queue[i - 1], g) > 0) i -= 1;
    queue.splice(i, 0, g);
  };
  for (const [g, deg] of indegree) if (deg === 0) pushReady(g);
  const processed = new Set<string>();
  while (queue.length > 0) {
    const g = queue.shift() as string;
    if (processed.has(g)) continue;
    processed.add(g);
    const lg = level.get(g) ?? 0;
    for (const t of directed.get(g) ?? []) {
      level.set(t, Math.max(level.get(t) ?? 0, lg + 1));
      indegree.set(t, (indegree.get(t) ?? 1) - 1);
      if ((indegree.get(t) ?? 0) <= 0) pushReady(t);
    }
  }
  // Malformed cyclic imports: keep a deterministic placement after solved predecessors.
  if (processed.size < allGroups.length) {
    const rest = allGroups.filter((g) => !processed.has(g));
    for (const g of rest) {
      let lv = level.get(g) ?? 0;
      for (const [from, targets] of directed) {
        if (processed.has(from) && targets.includes(g)) lv = Math.max(lv, (level.get(from) ?? 0) + 1);
      }
      level.set(g, Math.max(0, lv));
      processed.add(g);
    }
  }
  // Normalise each family so its earliest member sits on row 0.
  for (const comp of components) {
    let min = Infinity;
    for (const g of comp) min = Math.min(min, level.get(g) ?? 0);
    if (Number.isFinite(min) && min > 0) {
      for (const g of comp) level.set(g, (level.get(g) ?? 0) - min);
    }
  }

  // ---- 4. Materialise groups and per-person maps.
  const groupOf = new Map<string, string>();
  const personLevel = new Map<string, number>();
  const groups: GenerationGroup[] = [];
  let maxLevel = 0;
  for (const g of [...memberSet.keys()].sort(byOrder)) {
    const members = [...(memberSet.get(g) ?? [])].sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0));
    const lv = level.get(g) ?? 0;
    maxLevel = Math.max(maxLevel, lv);
    groups.push({ id: g, level: lv, members });
    for (const m of members) {
      groupOf.set(m, g);
      personLevel.set(m, lv);
    }
  }
  return {
    personLevel,
    groupOf,
    groups,
    levelCount: personIds.length === 0 ? 0 : maxLevel + 1,
  };
}

/** Which unions list this person as a child (any number in malformed data, normally 0 or 1). */
export function parentUnionsOf(unions: Union[], personId: string): Union[] {
  return unions.filter((u) => u.children.includes(personId));
}