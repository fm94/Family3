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

  // ---- 3. Longest path layering (Kahn). Malformed cyclic imports are handled gracefully.
  const indegree = new Map<string, number>();
  for (const g of memberSet.keys()) indegree.set(g, 0);
  for (const targets of edges.values()) for (const t of targets) indegree.set(t, (indegree.get(t) ?? 0) + 1);
  const level = new Map<string, number>();
  const queue: string[] = [];
  const byOrder = (a: string, b: string) =>
    (order.get([...(memberSet.get(a) ?? [])][0] ?? '') ?? 0) - (order.get([...(memberSet.get(b) ?? [])][0] ?? '') ?? 0);
  const pushReady = (g: string) => {
    // Insert maintaining deterministic creation order.
    let i = queue.length;
    while (i > 0 && byOrder(queue[i - 1], g) > 0) i -= 1;
    queue.splice(i, 0, g);
  };
  for (const [g, deg] of indegree) {
    if (deg === 0) {
      level.set(g, 0);
      pushReady(g);
    }
  }
  const processed = new Set<string>();
  while (queue.length > 0) {
    const g = queue.shift() as string;
    if (processed.has(g)) continue;
    processed.add(g);
    const lg = level.get(g) ?? 0;
    for (const t of edges.get(g) ?? []) {
      level.set(t, Math.max(level.get(t) ?? 0, lg + 1));
      indegree.set(t, (indegree.get(t) ?? 1) - 1);
      if ((indegree.get(t) ?? 0) <= 0) pushReady(t);
    }
  }
  // Any nodes stuck in a cycle: place them after already-layered predecessors, deterministically.
  if (processed.size < memberSet.size) {
    const rest = [...memberSet.keys()].filter((g) => !processed.has(g)).sort(byOrder);
    for (const g of rest) {
      let lv = 0;
      for (const [from, targets] of edges) {
        if (targets.has(g) && processed.has(from)) lv = Math.max(lv, (level.get(from) ?? 0) + 1);
      }
      level.set(g, lv);
      processed.add(g);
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
