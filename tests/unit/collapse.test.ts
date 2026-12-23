import { describe, expect, it } from 'vitest';
import { createDemoProject } from '../../src/shared/demo';
import {
  addChild,
  addChildren,
  addPartner,
  addStandalonePerson,
  createEmptyProject,
} from '../../src/shared/ops';
import { validateProject } from '../../src/shared/validate';
import {
  collapsedKeysHiding,
  expandFamilies,
  familyKey,
  familyToggles,
  hiddenPeopleFor,
  parentFamilies,
  toggleCollapsedFamily,
  visibleProject,
} from '../../src/shared/collapse';
import { buildLayout } from '../../src/shared/layout';
import { renderExportSvg, renderTreeSvg } from '../../src/shared/render';
import type { FamilyProject } from '../../src/shared/types';

function expectValid(project: FamilyProject): FamilyProject {
  const result = validateProject(project);
  expect(result.ok, result.ok ? '' : result.error).toBe(true);
  if (!result.ok) throw new Error('unreachable');
  return result.project;
}

/**
 * Two separate branches. The "R" couple has children A (partner SA, child GA) and B (single
 * parent of GB); the "X" couple has child Z and is not related to them.
 */
function buildTwoBranches(): { project: FamilyProject; ids: Record<string, string> } {
  let project = createEmptyProject('Fold test');
  const root1 = addStandalonePerson(project, { givenName: 'Root', gender: 'male' });
  project = root1.project;
  const root2 = addPartner(project, root1.personId, { givenName: 'Rootess', gender: 'female' });
  project = root2.project;
  const kids = addChildren(project, root1.personId, root2.personId, [
    { givenName: 'A', gender: 'female' },
    { givenName: 'B', gender: 'male' },
  ]);
  project = kids.project;
  const [a, b] = kids.personIds as [string, string];
  const sa = addPartner(project, a, { givenName: 'SA', gender: 'male' });
  project = sa.project;
  const ga = addChild(project, a, sa.personId, { givenName: 'GA', gender: 'female' });
  project = ga.project;
  const gb = addChild(project, b, null, { givenName: 'GB', gender: 'male' });
  project = gb.project;

  const x1 = addStandalonePerson(project, { givenName: 'X', gender: 'male' });
  project = x1.project;
  const x2 = addPartner(project, x1.personId, { givenName: 'Y', gender: 'female' });
  project = x2.project;
  const z = addChild(project, x1.personId, x2.personId, { givenName: 'Z', gender: 'female' });
  project = z.project;

  return {
    project: expectValid(project),
    ids: {
      root1: root1.personId,
      root2: root2.personId,
      a,
      b,
      sa: sa.personId,
      ga: ga.personId,
      gb: gb.personId,
      x1: x1.personId,
      x2: x2.personId,
      z: z.personId,
    },
  };
}

describe('parent families and folding', () => {
  it('derives an order-independent family key from the partners', () => {
    expect(familyKey(['p_b', 'p_a'])).toBe('p_a+p_b');
    expect(familyKey(['p_a', 'p_b'])).toBe('p_a+p_b');
    expect(familyKey(['p_solo'])).toBe('p_solo');
  });

  it('treats unions that list the same partners as one family with all of their children', () => {
    const { project, ids } = buildTwoBranches();
    const extra = { id: 'u_split', partners: [ids.root2, ids.root1], children: [ids.z], createdAt: new Date().toISOString() };
    // A child cannot belong to two families in validated data; use a fresh child of the same couple.
    let split = {
      ...project,
      people: [...project.people, { ...(project.people[0] as FamilyProject['people'][number]), id: 'p_extra', givenName: 'Extra', familyName: '' }],
      unions: [...project.unions, { ...extra, children: ['p_extra'] }],
    };
    split = expectValid(split);
    const families = parentFamilies(split.unions);
    const rootFamily = families.get(familyKey([ids.root1, ids.root2]));
    expect(rootFamily).toBeDefined();
    expect(rootFamily?.partnerIds).toEqual([ids.root1, ids.root2]);
    expect(rootFamily?.children).toEqual([ids.a, ids.b, 'p_extra']);
    expect(rootFamily?.unionIds).toHaveLength(2);
  });

  it('hides children, their partners and every descendant below them, but nothing else', () => {
    const { project, ids } = buildTwoBranches();
    const hidden = hiddenPeopleFor(project, [familyKey([ids.root1, ids.root2])]);
    expect([...hidden].sort()).toEqual([ids.a, ids.b, ids.ga, ids.gb, ids.sa].sort());
    expect(hidden.has(ids.root1)).toBe(false);
    expect(hidden.has(ids.root2)).toBe(false);
    expect(hidden.has(ids.x1)).toBe(false);
    expect(hidden.has(ids.z)).toBe(false);
    expect(hiddenPeopleFor(project, [])).toEqual(new Set());
  });

  it('keeps the folded couple together with a marriage line and drops the hidden unions', () => {
    const { project, ids } = buildTwoBranches();
    const key = familyKey([ids.root1, ids.root2]);
    // Nothing folded: the very same project comes back.
    expect(visibleProject(project)).toBe(project);

    const folded = toggleCollapsedFamily(project, key);
    expect(folded.collapsedFamilies).toEqual([key]);
    const view = visibleProject(folded);
    expect(view.people.map((p) => p.id).sort()).toEqual([ids.root1, ids.root2, ids.x1, ids.x2, ids.z].sort());
    const coupleUnion = view.unions.find((u) => u.partners.includes(ids.root1));
    expect(coupleUnion?.partners).toEqual([ids.root1, ids.root2]);
    expect(coupleUnion?.children).toEqual([]);
    // The single-parent union of B and the A + SA marriage only belong to hidden people.
    expect(view.unions.some((u) => u.id === project.unions.find((x) => x.partners.length === 1)?.id)).toBe(false);
    // The untouched family keeps its original union object.
    expect(view.unions.find((u) => u.partners.includes(ids.x1))).toBe(project.unions.find((u) => u.partners.includes(ids.x1)));
  });

  it('toggles, expands and reports which folded family hides a person', () => {
    const { project, ids } = buildTwoBranches();
    const key = familyKey([ids.root1, ids.root2]);
    const folded = toggleCollapsedFamily(project, key);
    const again = toggleCollapsedFamily(folded, key);
    expect(again.collapsedFamilies).toEqual([]);
    expect(again).not.toBe(folded);

    expect(collapsedKeysHiding(folded, ids.sa)).toEqual([key]);
    expect(collapsedKeysHiding(folded, ids.gb)).toEqual([key]);
    expect(collapsedKeysHiding(folded, ids.root1)).toEqual([]);
    expect(collapsedKeysHiding(folded, ids.z)).toEqual([]);

    // Expanding an unrelated key leaves the object untouched; expanding the real key opens it.
    expect(expandFamilies(folded, ['p_nobody'])).toBe(folded);
    expect(expandFamilies(folded, [key]).collapsedFamilies).toEqual([]);
  });

  it('validates folded keys: defaults to none, drops stale or malformed entries and duplicates', () => {
    const { project, ids } = buildTwoBranches();
    const key = familyKey([ids.root1, ids.root2]);
    const withoutField = JSON.parse(JSON.stringify(project)) as Record<string, unknown>;
    delete withoutField.collapsedFamilies;
    const defaults = validateProject(withoutField);
    expect(defaults.ok && defaults.project.collapsedFamilies).toEqual([]);

    const noisy = validateProject({
      ...project,
      collapsedFamilies: [key, key, 'p_nobody+p_ghost', 42, '', `${ids.z}`],
    });
    expect(noisy.ok).toBe(true);
    if (noisy.ok) expect(noisy.project.collapsedFamilies).toEqual([key]);

    const notList = validateProject({ ...project, collapsedFamilies: 'everything' });
    expect(notList.ok).toBe(false);
    if (!notList.ok) expect(notList.error).toMatch(/folded families/i);
  });
});

describe('fold controls and rendering', () => {
  it('offers one fold button per family with children and a +N pill once folded', () => {
    const demo = expectValid(createDemoProject());
    const openLayout = buildLayout(demo);
    const openToggles = familyToggles(demo, openLayout);
    expect(openToggles).toHaveLength(12);
    expect(openToggles.every((t) => !t.collapsed && t.hiddenCount === 0)).toBe(true);
    expect(openToggles.every((t) => t.title.startsWith('Hide the children of '))).toBe(true);
    // Demo family keys match the unions that have children.
    const expectedKeys = new Set(demo.unions.filter((u) => u.children.length > 0).map((u) => familyKey(u.partners)));
    expect(new Set(openToggles.map((t) => t.key))).toEqual(expectedKeys);

    const key = familyKey(['demo_giuseppe', 'demo_rosa']);
    const folded = toggleCollapsedFamily(demo, key);
    const view = visibleProject(folded);
    expect(view.people).toHaveLength(10);
    const layout = buildLayout(view);
    const toggles = familyToggles(folded, layout);
    const marcher = toggles.find((t) => t.key === key);
    expect(marcher).toMatchObject({ collapsed: true, hiddenCount: 25 });
    expect(marcher?.title).toBe('Show 25 hidden people below Giuseppe Marchetti & Rosa Bianchi');
    // Fold buttons of families inside the folded branch disappear with their people.
    expect(toggles.some((t) => t.key === familyKey(['demo_elena', 'demo_petr']))).toBe(false);
    // The couple is still on screen, side by side, with the pill centred in their marriage gap.
    const left = layout.people.get('demo_giuseppe');
    const right = layout.people.get('demo_rosa');
    expect(left).toBeDefined();
    expect(right).toBeDefined();
    if (left && right && marcher) {
      expect(marcher.y).toBeCloseTo(left.y + left.height + 15, 2);
      expect(marcher.x).toBeGreaterThan(Math.min(left.x, right.x));
      expect(marcher.x).toBeLessThan(Math.max(left.x, right.x));
    }
  });

  it('keeps an inner fold remembered while its ancestor is folded and shows no button for it yet', () => {
    const demo = expectValid(createDemoProject());
    const outer = familyKey(['demo_giuseppe', 'demo_rosa']);
    const inner = familyKey(['demo_elena', 'demo_petr']);
    const both = toggleCollapsedFamily(toggleCollapsedFamily(demo, outer), inner);
    const hiddenOuter = familyToggles(both, buildLayout(visibleProject(both)));
    expect(hiddenOuter.some((t) => t.key === inner)).toBe(false);

    const reopened = expandFamilies(both, [outer]);
    const view = visibleProject(reopened);
    expect(view.people).toHaveLength(35 - 9);
    const toggles = familyToggles(reopened, buildLayout(view));
    const innerToggle = toggles.find((t) => t.key === inner);
    expect(innerToggle).toMatchObject({ collapsed: true, hiddenCount: 9 });
    expect(toggles.find((t) => t.key === outer)).toMatchObject({ collapsed: false, hiddenCount: 0 });
  });

  it('folds a single parent family even though its union has no marriage line', () => {
    let project = createEmptyProject('Single parent fold');
    const parent = addStandalonePerson(project, { givenName: 'Parent', gender: 'female' });
    project = parent.project;
    const child = addChild(project, parent.personId, null, { givenName: 'Child', gender: 'male' });
    project = child.project;
    const grandchild = addChild(project, child.personId, null, { givenName: 'Grandchild', gender: 'female' });
    project = grandchild.project;
    const valid = expectValid(project);
    const key = familyKey([parent.personId]);

    const openToggles = familyToggles(valid, buildLayout(valid));
    // Parent -> Child and Child -> Grandchild are both foldable while everything is open.
    expect(openToggles).toHaveLength(2);
    expect(openToggles.find((t) => t.key === key)).toMatchObject({ collapsed: false, hiddenCount: 0 });

    const folded = toggleCollapsedFamily(valid, key);
    const view = visibleProject(folded);
    expect(view.people.map((p) => p.id)).toEqual([parent.personId]);
    const layout = buildLayout(view);
    const toggles = familyToggles(folded, layout);
    expect(toggles).toHaveLength(1);
    expect(toggles[0]).toMatchObject({ key, collapsed: true, hiddenCount: 2 });
    const card = layout.people.get(parent.personId);
    expect(card).toBeDefined();
    if (card) {
      expect(toggles[0]?.x).toBeCloseTo(card.centerX, 4);
      expect(toggles[0]?.y).toBeCloseTo(card.y + card.height + 15, 4);
    }
  });

  it('renders the fold buttons only in the interactive editor, never in exports', () => {
    const demo = expectValid(createDemoProject());
    const key = familyKey(['demo_giuseppe', 'demo_rosa']);
    const folded = toggleCollapsedFamily(demo, key);
    const view = visibleProject(folded);
    const layout = buildLayout(view);
    const toggles = familyToggles(folded, layout);

    const interactive = renderTreeSvg(view, layout, { interactive: true, familyToggles: toggles });
    expect(interactive).toContain('data-action="toggle-family"');
    expect(interactive).toContain(`data-family-key="${key}"`);
    expect(interactive).toContain('rl-family-toggle--collapsed');
    expect(interactive).toContain('>+25</text>');
    expect(interactive).toContain('aria-label="Show 25 hidden people below Giuseppe Marchetti &amp; Rosa Bianchi"');
    expect(interactive.match(/data-action="toggle-family"/g)).toHaveLength(toggles.length);
    expect(interactive).toContain('rl-family-toggle--open');

    // Without toggles (e.g. a caller that does not fold) nothing is drawn.
    expect(renderTreeSvg(view, layout, { interactive: true })).not.toContain('toggle-family');
    // Exports never carry the fold UI.
    expect(renderExportSvg(view, layout).svg).not.toContain('toggle-family');
  });
});
