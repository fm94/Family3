import fs from 'node:fs';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import type { FamilyProject } from '../../src/shared/types';

/* ────────────────────────────── helpers ─────────────────────────────────── */

let sequence = 0;
function uniqueName(prefix: string): string {
  sequence += 1;
  return `${prefix} ${Date.now().toString(36)}-${sequence}`;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function apiCreate(request: APIRequestContext, payload: Record<string, unknown>): Promise<FamilyProject> {
  const response = await request.post('/api/projects', { data: payload });
  expect(response.status(), await response.text()).toBe(201);
  return (await response.json()).project as FamilyProject;
}

async function apiGetProject(request: APIRequestContext, id: string): Promise<FamilyProject> {
  const response = await request.get(`/api/projects/${id}`);
  expect(response.status(), await response.text()).toBe(200);
  return (await response.json()).project as FamilyProject;
}

async function selectViaSearch(page: Page, query: string): Promise<void> {
  const desktopInput = page.locator('.topbar-search .searchbox-input');
  if (await desktopInput.isVisible().catch(() => false)) {
    await desktopInput.fill(query);
    await expect(page.locator('.topbar-search .search-result').first()).toBeVisible();
    await page.locator('.topbar-search .search-result').first().click();
  } else {
    await page.locator('.topbar-search-mobile').click();
    const overlay = page.locator('.search-overlay-panel');
    await expect(overlay).toBeVisible();
    await overlay.locator('.searchbox-input').fill(query);
    await expect(overlay.locator('.search-result').first()).toBeVisible();
    await overlay.locator('.search-result').first().click();
    await expect(overlay).toHaveCount(0);
  }
  await expect(page.locator('.inspector')).toBeVisible();
}

async function fillInspectorField(page: Page, label: string, value: string): Promise<void> {
  const field = page.locator('.inspector .field').filter({ hasText: label }).locator('input').first();
  await field.fill(value);
}

async function addPersonInAddModal(
  page: Page,
  details: { given: string; family?: string; gender: 'female' | 'male'; birth?: string },
): Promise<void> {
  const modal = page.locator('.add-modal');
  await expect(modal).toBeVisible();
  const inputs = modal.locator('.relation-form input');
  await inputs.nth(0).fill(details.given);
  if (details.family) await inputs.nth(1).fill(details.family);
  await modal.locator(`.gender-pill--${details.gender}`).click();
  if (details.birth) await modal.locator('.field').filter({ hasText: 'Birth date' }).locator('input').fill(details.birth);
  await modal.locator('button[type=submit]').click();
  await expect(modal).toHaveCount(0);
}

async function addChildrenInBatch(
  page: Page,
  children: Array<{ given: string; gender: 'female' | 'male' }>,
  family?: string,
): Promise<void> {
  const modal = page.locator('.add-modal');
  await expect(modal).toBeVisible();
  const form = modal.locator('.relation-form--children');
  await expect(form).toBeVisible();
  if (family) {
    await form.locator('label.field input.input').first().fill(family);
  }
  for (let index = 0; index < children.length; index += 1) {
    if (index > 0) {
      await form.locator('.add-child-row-btn').click();
      await expect(form.locator('.child-row')).toHaveCount(index + 1);
    }
    const row = form.locator('.child-row').nth(index);
    await row.locator('.child-row-name').fill(children[index].given);
    await row.locator(`.sex-pill--${children[index].gender}`).click();
  }
  // Sex is restricted to male/female everywhere in the child sheet.
  await expect(form.locator('.child-row').first().locator('.sex-pill')).toHaveCount(2);
  await expect(modal).not.toContainText('Non-binary');
  await expect(modal).not.toContainText('Unknown');
  await form.locator('button[type=submit]').click();
  await expect(modal).toHaveCount(0);
}

function projectCard(page: Page, name: string) {
  return page.locator('.project-card').filter({
    has: page.locator('h3', { hasText: new RegExp(`^${escapeRegex(name)}$`) }),
  });
}

async function clickVisibleUnion(page: Page, excludeId: string | null = null): Promise<string> {
  const target = await page.evaluate((exclude) => {
    const paths = Array.from(document.querySelectorAll<SVGPathElement>('.rl-union-hit[data-union-id]'));
    for (const path of paths) {
      const id = path.getAttribute('data-union-id');
      if (!id || id === exclude) continue;
      const total = path.getTotalLength();
      const ctm = path.getScreenCTM();
      if (!total || !ctm) continue;
      for (const fraction of [0.5, 0.35, 0.65, 0.2, 0.8]) {
        const point = path.getPointAtLength(total * fraction);
        const screen = new DOMPoint(point.x, point.y).matrixTransform(ctm);
        if (screen.x < 60 || screen.x > window.innerWidth - 60) continue;
        if (screen.y < 110 || screen.y > window.innerHeight - 100) continue;
        const top = document.elementFromPoint(screen.x, screen.y);
        if (top === path || (top instanceof Element && top.getAttribute('data-union-id') === id)) {
          return { id, x: screen.x, y: screen.y };
        }
      }
    }
    return null;
  }, excludeId);
  expect(target, 'expected a visible connector hit area inside the canvas').not.toBeNull();
  const point = target as NonNullable<typeof target>;
  await page.mouse.click(point.x, point.y);
  return point.id;
}

async function openProjectFromLibrary(page: Page, name: string): Promise<void> {
  await page.goto('/', { waitUntil: 'networkidle' });
  const card = projectCard(page, name);
  await expect(card).toBeVisible();
  await card.locator('.project-title-link').click();
  await expect(page).toHaveURL(/\/project\/fam_/);
  await expect(page.locator('.tree-viewport svg')).toBeVisible();
}

/* ─────────────────────────────── tests ─────────────────────────────────── */

// Rootline ships in French; the flows below assert the English copy, so every test starts with the
// English locale stored. The dedicated French flow removes that key to exercise the default.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    try {
      window.localStorage.setItem('rootline-locale', 'en');
    } catch {
      /* storage unavailable: the app falls back to French */
    }
  });
});
test('saves demo edits and project renames, then restores them after reload', async ({ page, request }) => {
  const name = uniqueName('E2E Demo');
  const project = await apiCreate(request, { template: 'demo', name });

  await page.goto(`/project/${project.id}`, { waitUntil: 'networkidle' });
  await expect(page.locator('.rl-node')).toHaveCount(35);
  await expect(page.locator('.rl-node.rl-node--living')).toHaveCount(30);
  await expect(page.locator('.rl-node.rl-node--deceased')).toHaveCount(5);

  await selectViaSearch(page, 'Elena');
  await expect(page.locator('.inspector-name')).toContainText('Elena Marchetti');
  await fillInspectorField(page, 'OCCUPATION', 'Architect · E2E');
  await expect.poll(async () => {
    const saved = await apiGetProject(request, project.id);
    return saved.people.find((person) => person.id === 'demo_elena')?.occupation;
  }).toBe('Architect · E2E');

  // Rename from the topbar title and let the automatic save settle.
  const renamed = `${name} Renamed`;
  const titleInput = page.locator('.title-input');
  await titleInput.fill(renamed);
  await titleInput.press('Enter');
  await expect(page.locator('.title-input')).not.toBeFocused();
  await expect(page.locator('.save-chip')).toContainText('Saved');
  await expect.poll(async () => (await apiGetProject(request, project.id)).name).toBe(renamed);

  // Everything is read back from the server, not just held in memory.
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.locator('.rl-node')).toHaveCount(35);
  await expect(page.locator('.title-input')).toHaveValue(renamed);
  await selectViaSearch(page, 'Elena');
  await expect(
    page.locator('.inspector .field').filter({ hasText: 'OCCUPATION' }).locator('input').first(),
  ).toHaveValue('Architect · E2E');
});

test('builds a family from an empty tree with a partner, a child and a parent', async ({ page, request }) => {
  const name = uniqueName('E2E Build');
  const project = await apiCreate(request, { name });

  await page.goto(`/project/${project.id}`, { waitUntil: 'networkidle' });
  await expect(page.locator('.empty-card')).toBeVisible();
  await page.locator('.empty-actions .btn-primary').click();

  // First person. Only female and male are offered.
  await expect(page.locator('.add-modal .modal-title')).toContainText('Add a person');
  await expect(page.locator('.add-modal .gender-pill')).toHaveCount(2);
  await expect(page.locator('.add-modal')).not.toContainText('Non-binary');
  await expect(page.locator('.add-modal')).not.toContainText('Unknown');
  await addPersonInAddModal(page, { given: 'Ava', family: 'Test', gender: 'female', birth: '1950-05-01' });
  await expect(page.locator('.inspector-name')).toContainText('Ava Test');
  await expect(page.locator('.rl-node')).toHaveCount(1);

  // Partner from the inspector quick actions.
  await page.locator('.quick-action').filter({ hasText: 'Partner' }).click();
  await expect(page.locator('.add-modal .modal-title')).toContainText('Add a partner to Ava');
  await addPersonInAddModal(page, { given: 'Ben', family: 'Test', gender: 'male', birth: '1948' });
  await expect(page.locator('.inspector-name')).toContainText('Ben Test');
  await expect(page.locator('.rl-node')).toHaveCount(2);

  // Children of the couple: Ben is selected, so the modal defaults to Ava as the other parent
  // and allows adding several children in one go by name and sex.
  await page.locator('.quick-action').filter({ hasText: 'Child' }).click();
  await expect(page.locator('.add-modal .modal-title')).toContainText('Add children to Ben');
  const otherParent = page.locator('.add-modal .relation-form--children select').first();
  await expect(otherParent.locator('option')).toHaveCount(2);
  expect(await otherParent.inputValue()).not.toBe('');
  await expect(otherParent.locator('option:checked')).toContainText('With Ava Test');
  await expect(page.locator('.add-modal .child-row')).toHaveCount(1);
  await addChildrenInBatch(
    page,
    [
      { given: 'Cora', gender: 'female' },
      { given: 'Dorian', gender: 'male' },
    ],
    'Test',
  );
  await expect(page.locator('.rl-node')).toHaveCount(4);
  await expect(page.locator('.inspector-name')).toContainText('Cora Test');
  // Cora and Dorian are two independent cards in the next generation, not one merged card.
  await expect(page.locator('.rl-node').filter({ hasText: 'Dorian Test' })).toHaveCount(1);

  // Parent of Ava.
  await page.locator('.inspector-close').click();
  await selectViaSearch(page, 'Ava');
  await page.locator('.quick-action').filter({ hasText: 'Parent' }).click();
  await expect(page.locator('.add-modal .modal-title')).toContainText('Add a parent to Ava');
  await addPersonInAddModal(page, { given: 'Nora', family: 'Test', gender: 'female' });
  await expect(page.locator('.rl-node')).toHaveCount(5);
  await expect(page.locator('.save-chip')).toContainText('Saved');

  // Relationships were saved correctly on the server.
  await expect.poll(async () => {
    const saved = await apiGetProject(request, project.id);
    return `${saved.people.length} people / ${saved.unions.length} unions`;
  }).toBe('5 people / 2 unions');
  const saved = await apiGetProject(request, project.id);
  const byName = (given: string) => saved.people.find((person) => person.givenName === given)!;
  const couple = saved.unions.find(
    (union) => union.partners.includes(byName('Ava').id) && union.partners.includes(byName('Ben').id),
  );
  expect(couple?.children).toEqual([byName('Cora').id, byName('Dorian').id]);
  expect(byName('Cora').gender).toBe('female');
  expect(byName('Dorian').gender).toBe('male');
  expect(byName('Cora').familyName).toBe('Test');
  expect(byName('Dorian').familyName).toBe('Test');
  const parents = saved.unions.find((union) => union.children.includes(byName('Ava').id));
  expect(parents?.partners).toEqual([byName('Nora').id]);

  // Reloading restores exactly the same tree.
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.locator('.rl-node')).toHaveCount(5);
  await selectViaSearch(page, 'Dorian');
  await expect(page.locator('.inspector-name')).toContainText('Dorian Test');
  await page.locator('.inspector-close').click();
  await selectViaSearch(page, 'Cora');
  await expect(page.locator('.inspector-name')).toContainText('Cora Test');
  await expect(page.locator('.person-chip').filter({ hasText: 'Ava Test' })).toBeVisible();
  await expect(page.locator('.person-chip').filter({ hasText: 'Ben Test' })).toBeVisible();
});

test('manages projects from the library: rename, duplicate, open, delete', async ({ page, request }) => {
  const name = uniqueName('E2E Library');
  const project = await apiCreate(request, { name });
  await page.goto('/', { waitUntil: 'networkidle' });

  const card = projectCard(page, name);
  await expect(card).toBeVisible();

  // Rename through the card menu (not the editor title).
  await card.locator('.project-more').click();
  await page.locator('.project-menu .menu-item').filter({ hasText: 'Rename' }).click();
  const dialog = page.locator('.modal-panel');
  await expect(dialog).toContainText('Rename family tree');
  const renamed = `${name} Archive`;
  await dialog.locator('input').fill(renamed);
  await dialog.locator('button[type=submit]').click();
  await expect(dialog).toHaveCount(0);
  const renamedCard = projectCard(page, renamed);
  await expect(renamedCard).toBeVisible();
  await expect(card).toHaveCount(0);
  await expect.poll(async () => (await apiGetProject(request, project.id)).name).toBe(renamed);

  // Duplicate the empty tree.
  await renamedCard.locator('.project-more').click();
  await page.locator('.project-menu .menu-item').filter({ hasText: 'Duplicate' }).click();
  const copyName = `${renamed} (copy)`;
  const copyCard = projectCard(page, copyName);
  await expect(copyCard).toBeVisible();
  const listResponse = await request.get('/api/projects');
  const summaries = (await listResponse.json()).projects as Array<{ id: string; name: string; peopleCount: number }>;
  const originalSummary = summaries.find((summary) => summary.name === renamed);
  const copySummary = summaries.find((summary) => summary.name === copyName);
  expect(originalSummary).toBeTruthy();
  expect(copySummary).toBeTruthy();
  expect(copySummary?.id).not.toBe(originalSummary?.id);
  expect(copySummary?.peopleCount).toBe(0);

  // Open the copy, then leave through the in-app Back button.
  await copyCard.locator('.project-title-link').click();
  await expect(page).toHaveURL(new RegExp(`/project/${copySummary?.id}$`));
  await expect(page.locator('.title-input')).toHaveValue(copyName);
  await expect(page.locator('.tree-viewport svg')).toHaveCount(0);
  await page.locator('.topbar-back').click();
  await expect(page).toHaveURL(/\/$/);
  await expect(copyCard).toBeVisible();

  // Delete the original; the copy stays untouched.
  await renamedCard.locator('.project-more').click();
  await page.locator('.project-menu .menu-item').filter({ hasText: 'Delete tree' }).click();
  await expect(page.locator('.modal-panel')).toContainText(renamed);
  await page.locator('.modal-actions .btn-danger').click();
  await expect(renamedCard).toHaveCount(0);
  await expect(copyCard).toBeVisible();
  await expect.poll(async () => (await request.get(`/api/projects/${project.id}`)).status()).toBe(404);
  await expect.poll(async () => (await request.get(`/api/projects/${copySummary?.id}`)).status()).toBe(200);
});

test('flushes unsaved changes before browser Back leaves the editor', async ({ page, request }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile', 'History-blocker flow is covered on desktop.');

  const name = uniqueName('E2E Back');
  const project = await apiCreate(request, { template: 'demo', name });
  await openProjectFromLibrary(page, name);

  await selectViaSearch(page, 'Elena');
  await fillInspectorField(page, 'OCCUPATION', 'Saved by the Back blocker');
  await expect(page.locator('.save-chip')).toContainText('Unsaved changes');

  // Leave immediately through browser history, before the debounce timer could fire.
  await page.goBack();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator('.project-card').first()).toBeVisible();
  await expect.poll(async () => {
    const saved = await apiGetProject(request, project.id);
    return saved.people.find((person) => person.id === 'demo_elena')?.occupation;
  }).toBe('Saved by the Back blocker');

  await openProjectFromLibrary(page, name);
  await selectViaSearch(page, 'Elena');
  await expect(
    page.locator('.inspector .field').filter({ hasText: 'OCCUPATION' }).locator('input').first(),
  ).toHaveValue('Saved by the Back blocker');
});

test('protects concurrent edits with the save-conflict dialog', async ({ page, context, request }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile', 'Two-tab editing is covered on desktop.');

  const name = uniqueName('E2E Conflict');
  const project = await apiCreate(request, { template: 'demo', name });
  const secondPage = await context.newPage();

  for (const tab of [page, secondPage]) {
    await tab.goto(`/project/${project.id}`, { waitUntil: 'networkidle' });
    await expect(tab.locator('.rl-node')).toHaveCount(35);
  }

  // Tab A saves first.
  await selectViaSearch(page, 'Elena');
  await fillInspectorField(page, 'OCCUPATION', 'Surveyor (tab A)');
  await expect.poll(async () => {
    const saved = await apiGetProject(request, project.id);
    return saved.people.find((person) => person.id === 'demo_elena')?.occupation;
  }).toBe('Surveyor (tab A)');

  // Tab B is still on the old revision and gets a visible conflict instead of overwriting silently.
  await selectViaSearch(secondPage, 'Elena');
  await fillInspectorField(secondPage, 'OCCUPATION', 'Cartographer (tab B)');
  const conflict = secondPage.locator('.conflict-modal');
  await expect(conflict).toBeVisible();
  await expect(conflict).toContainText('This tree was saved somewhere else');
  await expect(secondPage.locator('.save-chip')).toContainText('Save conflict');

  await conflict.locator('button').filter({ hasText: 'Overwrite with mine' }).click();
  await expect(conflict).toHaveCount(0);
  await expect.poll(async () => {
    const saved = await apiGetProject(request, project.id);
    return saved.people.find((person) => person.id === 'demo_elena')?.occupation;
  }).toBe('Cartographer (tab B)');
  expect((await apiGetProject(request, project.id)).revision).toBeGreaterThan(1);
  await secondPage.close();
});

test('selects a relationship link, highlights its whole path, and clears it again', async ({ page, request }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile', 'Fine pointer link targeting is exercised on desktop.');

  const name = uniqueName('E2E Link');
  const project = await apiCreate(request, { template: 'demo', name });
  await page.goto(`/project/${project.id}`, { waitUntil: 'networkidle' });
  await expect(page.locator('.rl-node')).toHaveCount(35);

  const unionId = await clickVisibleUnion(page);
  await expect(page.locator(`.rl-union--selected[data-union-id="${unionId}"]`)).toHaveCount(1);
  await expect(page.locator('.rl-union-halo')).toHaveCount(1);
  await expect(page.locator('.rl-link-end-ring').first()).toBeVisible();
  const chip = page.locator('.link-chip');
  await expect(chip).toBeVisible();
  await expect(chip.locator('.link-chip-text strong')).not.toBeEmpty();
  await expect(chip.locator('.link-chip-text span')).not.toBeEmpty();
  await expect(page.locator('.inspector')).toHaveCount(0);

  // Another link replaces the highlight.
  const secondId = await clickVisibleUnion(page, unionId);
  await expect(page.locator(`.rl-union--selected[data-union-id="${secondId}"]`)).toHaveCount(1);
  await expect(page.locator('.rl-union--selected')).toHaveCount(1);

  // Escape clears the link selection.
  await page.keyboard.press('Escape');
  await expect(page.locator('.rl-union--selected')).toHaveCount(0);
  await expect(chip).toHaveCount(0);

  // The chip's close button also clears it.
  await clickVisibleUnion(page);
  await expect(chip).toBeVisible();
  await chip.locator('.link-chip-close').click();
  await expect(chip).toHaveCount(0);
  await expect(page.locator('.rl-union--selected')).toHaveCount(0);

  // Selecting a person closes the link highlight and opens the inspector.
  await clickVisibleUnion(page);
  await expect(chip).toBeVisible();
  const visiblePersonId = await page.locator('.rl-node[data-person-id]').evaluateAll((elements) => {
    for (const element of elements) {
      const rect = element.getBoundingClientRect();
      if (rect.left > 20 && rect.right < window.innerWidth - 20 && rect.top > 90 && rect.bottom < window.innerHeight - 90) {
        return element.getAttribute('data-person-id');
      }
    }
    return null;
  });
  expect(visiblePersonId).not.toBeNull();
  await page.locator(`.rl-node[data-person-id="${visiblePersonId}"]`).click();
  // Selecting the person lights up every link they belong to (parents, partner, children) and
  // clears the single-link chip.
  await expect(page.locator('.rl-union--selected').first()).toHaveClass(/rl-union--selected/);
  expect(await page.locator('.rl-union--selected').count()).toBeGreaterThan(0);
  await expect(chip).toHaveCount(0);
  await expect(page.locator('.inspector')).toBeVisible();
  await expect(page.locator(`.rl-node--selected[data-person-id="${visiblePersonId}"]`)).toHaveCount(1);
});

test('switches between generations, compact families, family grid and centered tree layouts, and remembers the mode', async ({ page, request }) => {
  const name = uniqueName('E2E Modes');
  const project = await apiCreate(request, { template: 'demo', name });
  await page.goto(`/project/${project.id}`, { waitUntil: 'networkidle' });
  await expect(page.locator('.rl-node')).toHaveCount(35);

  const select = page.locator('.layout-mode-select');
  await expect(select).toBeVisible();
  await expect(select).toHaveValue('generations');
  const card = page.locator('.rl-node[data-person-id="demo_giuseppe"]');
  const readTransform = async (): Promise<string> => (await card.getAttribute('transform')) ?? '';
  const generationTransform = await readTransform();

  await select.selectOption('compact');
  await expect(select).toHaveValue('compact');
  await expect.poll(readTransform).not.toBe(generationTransform);
  await expect(page.locator('.rl-node')).toHaveCount(35);
  // The editor reports the real generation count even though compact mode has no row bands.
  await expect(page.locator('.canvas-stats')).toContainText('4');
  await expect(page.locator('.canvas-stats')).toContainText('generations');

  // Recursive family grid has no generation row bands but still reports the real generation
  // count; detailed grid geometry and recursion are covered by the unit layout suite.
  await select.selectOption('grid');
  await expect(select).toHaveValue('grid');
  await expect(page.locator('.rl-node')).toHaveCount(35);
  const gridTransform = await readTransform();
  await expect(page.locator('.canvas-stats')).toContainText('4');
  await expect(page.locator('.canvas-stats')).toContainText('generations');

  await select.selectOption('center');
  await expect(select).toHaveValue('center');
  await expect.poll(readTransform).not.toBe(gridTransform);
  await expect(page.locator('.rl-node')).toHaveCount(35);
  await expect.poll(readTransform).not.toBe(generationTransform);
  const centerTransform = await readTransform();

  // The chosen mode is remembered after a reload.
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.locator('.rl-node')).toHaveCount(35);
  await expect(page.locator('.layout-mode-select')).toHaveValue('center');
  await expect(card).toHaveAttribute('transform', centerTransform);

  await page.locator('.layout-mode-select').selectOption('generations');
  await expect(page.locator('.layout-mode-select')).toHaveValue('generations');
  await expect.poll(readTransform).toBe(generationTransform);
});

test('filters the tree with family-name checkboxes, hides unticked families and restores the full tree', async ({ page, request }) => {
  const name = uniqueName('E2E Family Filter');
  const project = await apiCreate(request, { template: 'demo', name });
  await page.goto(`/project/${project.id}`, { waitUntil: 'networkidle' });
  await expect(page.locator('.rl-node')).toHaveCount(35);

  const filterButton = page.locator('[data-testid="family-filter-button"]');
  await expect(filterButton).toBeVisible();
  await expect(filterButton).toContainText('All names');
  await filterButton.click();
  const panel = page.locator('.family-filter-panel');
  await expect(panel).toBeVisible();
  await expect(filterButton).toHaveAttribute('aria-expanded', 'true');

  const familyNames = [...new Set(project.people.map((person) => person.familyName.trim()).filter(Boolean))];
  const optionNames = await page.locator('.family-filter-option-name').allTextContents();
  expect(optionNames.length).toBe(familyNames.length);
  expect(optionNames).toContain('Marchetti');
  expect(optionNames).toContain('Novák');
  const checkboxes = page.locator('.family-filter-option input');
  expect(await checkboxes.count()).toBe(familyNames.length);
  for (let index = 0; index < (await checkboxes.count()); index += 1) {
    await expect(checkboxes.nth(index)).toBeChecked();
  }

  // Unticking one family removes exactly its people, including spouses with that surname.
  const novakOption = page.locator('.family-filter-option', {
    has: page.locator('.family-filter-option-name', { hasText: /^Novák$/ }),
  });
  await novakOption.locator('input').uncheck();
  const expectedWithoutNovak = project.people.filter((person) => person.familyName !== 'Novák').length;
  await expect(page.locator('.rl-node')).toHaveCount(expectedWithoutNovak);
  await expect(page.locator('.canvas-stats')).toContainText(String(expectedWithoutNovak));
  await expect(filterButton).toContainText(`${familyNames.length - 1} of ${familyNames.length}`);
  const withoutNovakText = (await page.locator('.rl-node').allTextContents()).join(' ');
  expect(withoutNovakText).not.toMatch(/\bNOVÁK\b/);
  expect(withoutNovakText).toContain('Elena');

  // Ticking it back on restores all 35 people.
  await novakOption.locator('input').check();
  await expect(page.locator('.rl-node')).toHaveCount(35);
  await expect(filterButton).toContainText('All names');

  // Keep only Marchetti enabled by unticking every other family checkbox.
  const expectedMarchetti = project.people.filter((person) => person.familyName === 'Marchetti');
  expect(expectedMarchetti.length).toBeGreaterThan(2);
  expect(expectedMarchetti.length).toBeLessThan(35);
  for (const familyName of familyNames) {
    if (familyName === 'Marchetti') continue;
    const option = page.locator('.family-filter-option', {
      has: page.locator('.family-filter-option-name', { hasText: new RegExp(`^${familyName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) }),
    });
    const box = option.locator('input');
    if (await box.isChecked()) await box.uncheck();
  }
  await expect(page.locator('.rl-node')).toHaveCount(expectedMarchetti.length);
  await expect(page.locator('.canvas-stats')).toContainText(String(expectedMarchetti.length));
  await expect(filterButton).toContainText(`1 of ${familyNames.length}`);
  const marchettiText = (await page.locator('.rl-node').allTextContents()).join(' ');
  expect(marchettiText).toContain('MARCHETTI');
  expect(marchettiText).not.toMatch(/\bNOVÁK\b/);
  expect(marchettiText).not.toContain('LAURENT');
  expect(marchettiText).toContain('Elena');
  expect(marchettiText).not.toContain('Petr');
  // The last enabled family cannot be unticked, so the canvas never becomes inaccessible.
  const marchettiOption = page.locator('.family-filter-option', {
    has: page.locator('.family-filter-option-name', { hasText: /^Marchetti$/ }),
  });
  await expect(marchettiOption.locator('input')).toBeDisabled();

  // Filtering is view-only; the server copy stays untouched.
  const serverProject = await apiGetProject(request, project.id);
  expect(serverProject.people).toHaveLength(35);
  expect(serverProject.revision).toBe(project.revision);

  // Show all resets every checkbox and closes cleanly with Escape.
  await page.locator('[data-testid="family-filter-all"]').click();
  await expect(page.locator('.rl-node')).toHaveCount(35);
  await expect(filterButton).toContainText('All names');
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect(filterButton).toHaveAttribute('aria-expanded', 'false');
});

test('exports an ancestor fan chart for any chosen person as a PNG or SVG keepsake', async ({ page, request }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile', 'Full-size fan downloads are exercised on desktop.');

  const name = uniqueName('E2E Fan');
  const project = await apiCreate(request, { template: 'demo', name });
  await page.goto(`/project/${project.id}`, { waitUntil: 'networkidle' });
  await expect(page.locator('.rl-node')).toHaveCount(35);

  await page.locator('.topbar-export').click();
  const modal = page.locator('.export-modal');
  await expect(modal).toBeVisible();
  await page.locator('[data-testid="export-view-fan"]').click();
  await expect(modal).toContainText('Export an ancestor fan chart');
  await expect(page.locator('[data-testid="export-view-fan"]')).toHaveAttribute('aria-selected', 'true');

  const input = page.locator('[data-testid="fan-person-input"]');
  await input.fill('Luca');
  const option = page.locator('[data-testid="fan-person-option-demo_luca"]');
  await expect(option).toBeVisible();
  await option.click();
  await expect(input).toHaveValue('Luca Novák');
  await expect(page.locator('[data-testid="fan-summary"]')).toContainText('2 generations above · 6 ancestors');
  await expect(modal.locator('[data-testid="metric-png"]')).toContainText('4,800 × 3,440 px');

  // Depth control recomputes the fan; back to all ancestors for export.
  await page.locator('[data-testid="fan-depth-select"]').selectOption('1');
  await expect(page.locator('[data-testid="fan-summary"]')).toContainText('1 generation above · 2 ancestors');
  await page.locator('[data-testid="fan-depth-select"]').selectOption('all');
  await expect(page.locator('[data-testid="fan-summary"]')).toContainText('2 generations above · 6 ancestors');

  // Pick a sibling with no parents recorded to verify the empty-fan state stays exportable.
  await input.fill('Giuseppe');
  await page.locator('[data-testid="fan-person-option-demo_giuseppe"]').click();
  await expect(page.locator('[data-testid="fan-summary"]')).toContainText('No recorded parents yet');
  await expect(page.locator('[data-testid="export-submit"]')).toBeEnabled();
  await input.fill('Luca');
  await page.locator('[data-testid="fan-person-option-demo_luca"]').click();

  const pngDownload = page.waitForEvent('download', { timeout: 60_000 });
  await page.locator('[data-testid="export-submit"]').click();
  const png = await pngDownload;
  const pngPath = await png.path();
  expect(pngPath).toBeTruthy();
  const pngBuffer = fs.readFileSync(pngPath as string);
  await expect(modal).toHaveCount(0, { timeout: 15_000 });
  expect(png.suggestedFilename()).toMatch(/-ancestor-fan-.*\.png$/);
  expect(pngBuffer.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  expect(pngBuffer.readUInt32BE(16)).toBe(4800);
  expect(pngBuffer.readUInt32BE(20)).toBe(3440);
  expect(pngBuffer.length).toBeGreaterThan(80_000);

  // SVG export keeps the fan vector and labels.
  await page.locator('.topbar-export').click();
  await expect(page.locator('.export-modal')).toBeVisible();
  await page.locator('[data-testid="export-view-fan"]').click();
  await page.locator('[data-testid="format-card-svg"], .format-card[data-format="svg"]').click();
  const svgInput = page.locator('[data-testid="fan-person-input"]');
  await svgInput.fill('Luca');
  await page.locator('[data-testid="fan-person-option-demo_luca"]').click();
  const svgDownload = page.waitForEvent('download', { timeout: 60_000 });
  await page.locator('[data-testid="export-submit"]').click();
  const svg = await svgDownload;
  const svgText = fs.readFileSync((await svg.path()) as string, 'utf8');
  expect(svg.suggestedFilename()).toMatch(/-ancestor-fan-.*\.svg$/);
  expect(svgText).toContain('<svg');
  expect(svgText).toContain('Ancestors of Luca Novák');
  expect(svgText).toContain('Petr Novák');
  expect(svgText).toContain('Jiří Novák');
  expect(svgText).toContain('Dad’s side');

  // Full-circle variant: Mom upper half, Dad lower half.
  await page.locator('.topbar-export').click();
  await expect(page.locator('.export-modal')).toBeVisible();
  await page.locator('[data-testid="export-view-fullfan"]').click();
  await expect(page.locator('.export-modal')).toContainText('Export a full-circle ancestor fan');
  await expect(page.locator('[data-testid="export-view-fullfan"]')).toHaveAttribute('aria-selected', 'true');
  await page.locator('.format-card[data-format="png"]').click();
  const circleInput = page.locator('[data-testid="fan-person-input"]');
  await circleInput.fill('Luca');
  await page.locator('[data-testid="fan-person-option-demo_luca"]').click();
  await expect(page.locator('[data-testid="metric-png"]')).toContainText('4,800 × 4,400 px');
  const circleDownload = page.waitForEvent('download', { timeout: 60_000 });
  await page.locator('[data-testid="export-submit"]').click();
  const circle = await circleDownload;
  const circleBuffer = fs.readFileSync((await circle.path()) as string);
  await expect(page.locator('.export-modal')).toHaveCount(0, { timeout: 15_000 });
  expect(circle.suggestedFilename()).toMatch(/-ancestor-circle-.*\.png$/);
  expect(circleBuffer.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  expect(circleBuffer.readUInt32BE(16)).toBe(4800);
  expect(circleBuffer.readUInt32BE(20)).toBe(4400);
  expect(circleBuffer.length).toBeGreaterThan(80_000);
});

test('exports a transparent PNG, a tiled multi-page A4 PDF and an SVG vector file', async ({ page, request }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile', 'Full-size downloads are exercised on desktop.');

  const name = uniqueName('E2E Export');
  const project = await apiCreate(request, { template: 'demo', name });
  await page.goto(`/project/${project.id}`, { waitUntil: 'networkidle' });
  await expect(page.locator('.rl-node')).toHaveCount(35);

  async function downloadFormat(format: 'png' | 'pdf' | 'svg') {
    await page.locator('.topbar-export').click();
    const modal = page.locator('.export-modal');
    await expect(modal).toBeVisible();
    await page.locator(`.format-card[data-format="${format}"]`).click();
    await expect(page.locator(`.format-card[data-format="${format}"]`)).toHaveAttribute('aria-checked', 'true');
    // The metric for the selected format must be populated (regression: PDF used to show 0 × 0).
    await expect(modal.locator(`[data-testid="metric-${format}"]`)).not.toContainText('0.0 × 0.0');

    const downloadPromise = page.waitForEvent('download', { timeout: 60_000 });
    await page.locator('[data-testid="export-submit"]').click();
    const download = await downloadPromise;
    const filePath = await download.path();
    expect(filePath).toBeTruthy();
    const buffer = fs.readFileSync(filePath as string);
    await expect(modal).toHaveCount(0, { timeout: 15_000 });
    return { filename: download.suggestedFilename(), buffer };
  }

  // ── PNG ──
  const png = await downloadFormat('png');
  expect(png.filename).toBe(`${name.replace(/\s+/g, '-')}-family-tree.png`);
  expect(png.filename).not.toMatch(/[–—]/);
  expect(png.buffer.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const pngWidth = png.buffer.readUInt32BE(16);
  const pngHeight = png.buffer.readUInt32BE(20);
  // Readable generation rows spread horizontally instead of wrapping families into shelves.
  expect(pngWidth).toBeGreaterThan(4000);
  expect(pngHeight).toBeGreaterThan(1800);
  expect(pngWidth / pngHeight).toBeGreaterThan(1.3);
  expect(pngWidth / pngHeight).toBeLessThan(4.5);
  expect(png.buffer.length).toBeGreaterThan(150_000);
  // PNG carries an alpha channel and the corners are fully transparent.
  expect(png.buffer[25]).toBe(6);
  const alphaProbe = await page.evaluate(async (base64) => {
    const bin = atob(base64);
    const bytes = new Uint8Array(bin.length);
    for (let index = 0; index < bin.length; index += 1) bytes[index] = bin.charCodeAt(index);
    const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext('2d') as CanvasRenderingContext2D;
    context.drawImage(bitmap, 0, 0);
    const corners = [
      context.getImageData(0, 0, 1, 1).data[3],
      context.getImageData(bitmap.width - 1, 0, 1, 1).data[3],
      context.getImageData(0, bitmap.height - 1, 1, 1).data[3],
      context.getImageData(bitmap.width - 1, bitmap.height - 1, 1, 1).data[3],
    ];
    return { corners };
  }, png.buffer.toString('base64'));
  expect(alphaProbe.corners).toEqual([0, 0, 0, 0]);

  // ── PDF ──
  const pdf = await downloadFormat('pdf');
  expect(pdf.filename).toBe(`${name.replace(/\s+/g, '-')}-family-tree.pdf`);
  expect(pdf.buffer.subarray(0, 5).toString('latin1')).toBe('%PDF-');
  expect(pdf.buffer.includes(Buffer.from('%%EOF'))).toBe(true);
  expect(pdf.buffer.length).toBeGreaterThan(150_000);
  const pdfText = pdf.buffer.toString('latin1');
  const pageCount = (pdfText.match(/\/Type\s*\/Page(?![s])/g) ?? []).length;
  expect(pageCount).toBeGreaterThan(1);
  const mediaBoxes = [...pdfText.matchAll(/\/MediaBox\s*\[\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*\]/g)].map(
    (match) => match.slice(1).map(Number) as [number, number, number, number],
  );
  expect(mediaBoxes).toHaveLength(pageCount);
  for (const [x0, y0, pageWidth, pageHeight] of mediaBoxes) {
    expect(x0).toBe(0);
    expect(y0).toBe(0);
    // Portrait A4 pages (210 × 297 mm in points).
    expect(pageWidth).toBeCloseTo(595.28, 1);
    expect(pageHeight).toBeCloseTo(841.89, 1);
    expect(pageHeight).toBeGreaterThan(pageWidth);
  }
  // Every page keeps an alpha mask and the tiled diagram is drawn across all pages.
  expect((pdfText.match(/\/SMask/g) ?? []).length).toBeGreaterThanOrEqual(pageCount);
  expect((pdfText.match(/\/Subtype\s*\/Image/g) ?? []).length).toBeGreaterThanOrEqual(pageCount);

  // ── SVG ──
  const svg = await downloadFormat('svg');
  expect(svg.filename).toBe(`${name.replace(/\s+/g, '-')}-family-tree.svg`);
  const svgText = svg.buffer.toString('utf8');
  expect(svgText.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
  expect(svgText).toContain(name);
  expect(svgText).toContain('id="rl-paper"');
  expect(svgText).toContain('Drawn with Rootline');
  expect(svgText).not.toContain('rl-quick-menu');
  expect(svgText).not.toContain('rl-select-ring');
  expect(svgText).not.toContain('class="rl-union-hit"');
  expect(svgText).not.toContain('class="rl-union rl-union--selected"');
  expect((svgText.match(/class="rl-node /g) ?? []).length).toBe(35);
  const svgWidth = Number(/<svg[^>]*\swidth="([\d.]+)"/.exec(svgText)?.[1]);
  const svgHeight = Number(/<svg[^>]*\sheight="([\d.]+)"/.exec(svgText)?.[1]);
  expect(svgWidth).toBeGreaterThan(2000);
  expect(svgHeight).toBeGreaterThan(900);
  expect(svg.buffer.length).toBeGreaterThan(100_000);
});

test('keeps the export sheet and its action bar usable on a phone screen', async ({ page, request }, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile', 'Phone layout check.');

  const name = uniqueName('E2E Phone Export');
  const project = await apiCreate(request, { template: 'demo', name });
  await page.goto(`/project/${project.id}`, { waitUntil: 'networkidle' });
  await expect(page.locator('.rl-node')).toHaveCount(35);

  await page.locator('.topbar-export').click();
  const modal = page.locator('.export-modal');
  await expect(modal).toBeVisible();
  // Let the bottom-sheet slide-up animation settle before measuring boxes.
  await page.waitForTimeout(350);
  const viewport = page.viewportSize();
  expect(viewport).not.toBeNull();

  async function expectInsideViewport(locator: ReturnType<Page['locator']>) {
    const box = await locator.boundingBox();
    expect(box).not.toBeNull();
    const rect = box as NonNullable<typeof box>;
    expect(rect.y).toBeGreaterThanOrEqual(0);
    expect(rect.x).toBeGreaterThanOrEqual(0);
    expect(rect.y + rect.height).toBeLessThanOrEqual((viewport as NonNullable<typeof viewport>).height + 1);
    expect(rect.x + rect.width).toBeLessThanOrEqual((viewport as NonNullable<typeof viewport>).width + 1);
  }

  await expectInsideViewport(page.locator('.export-actions'));
  await expectInsideViewport(page.locator('[data-testid="export-submit"]'));
  await expect(page.locator('[data-testid="export-submit"]')).toBeInViewport();

  // Switch to PDF; the metric must be real, then the button stays reachable after scrolling content.
  await page.locator('.format-card[data-format="pdf"]').click();
  await expect(page.locator('[data-testid="metric-pdf"]')).toContainText('A4 page');
  await expect(page.locator('[data-testid="metric-pdf"]')).not.toContainText('0.0 × 0.0');
  await page.locator('.format-card[data-format="svg"]').click();
  await expectInsideViewport(page.locator('.export-actions'));
  await expect(page.locator('[data-testid="export-submit"]')).toBeInViewport();
  await expect(page.locator('[data-testid="export-submit"]')).toContainText('Export SVG');
});

test('folds a family branch, redraws the tree, remembers it after reload and unfolds again', async ({ page, request }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile', 'Fold controls are exercised with a fine pointer on desktop.');

  const name = uniqueName('E2E Fold');
  const project = await apiCreate(request, { template: 'demo', name });
  await page.goto(`/project/${project.id}`, { waitUntil: 'networkidle' });
  await expect(page.locator('.rl-node')).toHaveCount(35);
  await expect(page.locator('.rl-family-toggle')).toHaveCount(12);

  const key = 'demo_giuseppe+demo_rosa';
  const toggle = page.locator(`.rl-family-toggle[data-family-key="${key}"]`);
  await expect(toggle).toHaveCount(1);
  await expect(toggle).toHaveAttribute('data-collapsed', 'false');
  await toggle.click();

  // 25 people in that branch fold away; the remaining 10 are drawn as a freshly laid-out tree.
  await expect(page.locator('.rl-node')).toHaveCount(10);
  await expect(page.locator('.rl-node[data-person-id="demo_elena"]')).toHaveCount(0);
  const pill = page.locator(`.rl-family-toggle--collapsed[data-family-key="${key}"]`);
  await expect(pill).toBeVisible();
  await expect(pill).toContainText('+25');
  await expect(page.locator('.canvas-show-all')).toContainText('25 hidden');
  await expect(page.locator('.canvas-stats')).toContainText('10');
  await expect(page.locator('.canvas-stats')).toContainText('people');
  // The folded couple itself stays on the canvas.
  await expect(page.locator('.rl-node[data-person-id="demo_giuseppe"]')).toBeVisible();
  await expect(page.locator('.rl-node[data-person-id="demo_rosa"]')).toBeVisible();

  // The fold is saved with the project and restored after a reload.
  await expect.poll(async () => (await apiGetProject(request, project.id)).collapsedFamilies).toEqual([key]);
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.locator('.rl-node')).toHaveCount(10);
  await expect(page.locator(`.rl-family-toggle--collapsed[data-family-key="${key}"]`)).toContainText('+25');

  // The pill opens the branch again; all 35 people are back.
  await page.locator(`.rl-family-toggle--collapsed[data-family-key="${key}"]`).click();
  await expect(page.locator('.rl-node')).toHaveCount(35);
  await expect(page.locator('.canvas-show-all')).toHaveCount(0);

  // Fold a second family, then bring everything back with "Show all".
  await page.locator('.rl-family-toggle[data-family-key="demo_jiri+demo_marie"]').click();
  await expect(page.locator('.rl-node')).toHaveCount(18);
  await expect(page.locator('.canvas-show-all')).toContainText('17 hidden');
  await page.locator('.canvas-show-all').click();
  await expect(page.locator('.rl-node')).toHaveCount(35);
  await expect(page.locator('.canvas-show-all')).toHaveCount(0);

  // Folding is part of the saved project: show-all clears it on the server too.
  await page.locator(`.rl-family-toggle[data-family-key="${key}"]`).click();
  await expect(page.locator('.rl-node')).toHaveCount(10);
  await page.locator('.canvas-show-all').click();
  await expect(page.locator('.rl-node')).toHaveCount(35);
  await expect.poll(async () => (await apiGetProject(request, project.id)).collapsedFamilies).toEqual([]);
});

test('exports a life timeline sheet with lifespan bars, ongoing lines and single-date markers', async ({ page, request }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile', 'Full-size timeline downloads are exercised on desktop.');

  const name = uniqueName('E2E Timeline');
  const project = await apiCreate(request, { template: 'demo', name });
  await page.goto(`/project/${project.id}`, { waitUntil: 'networkidle' });
  await expect(page.locator('.rl-node')).toHaveCount(35);

  await page.locator('.topbar-export').click();
  const modal = page.locator('.export-modal');
  await expect(modal).toBeVisible();
  await page.locator('[data-testid="export-view-timeline"]').click();
  await expect(modal).toContainText('Export a life timeline');
  await expect(page.locator('[data-testid="export-view-timeline"]')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('[data-testid="timeline-summary"]')).toContainText('35 of 35 people have a birth or death year');
  await expect(page.locator('[data-testid="timeline-summary"]')).toContainText('5 lifespans · 30 ongoing');
  // 2400 x 1532 logical units; the default 2x PNG is 4800 x 3064 px.
  await expect(modal.locator('[data-testid="metric-png"]')).toContainText('4,800 × 3,064 px');

  // SVG export keeps bars, dots, year axis and names as vectors.
  await page.locator('.format-card[data-format="svg"]').click();
  await expect(modal.locator('[data-testid="metric-svg"]')).toContainText('2,400 × 1,532 units');
  const svgDownload = page.waitForEvent('download', { timeout: 60_000 });
  await page.locator('[data-testid="export-submit"]').click();
  const svg = await svgDownload;
  const svgText = fs.readFileSync((await svg.path()) as string, 'utf8');
  expect(svg.suggestedFilename()).toMatch(/-life-timeline\.svg$/);
  expect(svgText).toContain('LIFE TIMELINE');
  expect(svgText).toContain('Giuseppe Marchetti');
  expect(svgText).toContain('b. 1946'); // Elena Marchetti only has a birth year: an ongoing line to today
  expect(svgText).toContain('Ongoing');
  expect(svgText).toContain('Birth only');
  expect(svgText).toContain('Death only');
  expect(svgText).toContain('>TODAY</text>');
  expect((svgText.match(/data-timeline-kind="bar"/g) ?? []).length).toBe(5);
  expect((svgText.match(/data-timeline-kind="ongoing"/g) ?? []).length).toBe(30);
  expect(svgText.match(/data-timeline-kind="point"/g)).toBeNull();
  await expect(modal).toHaveCount(0, { timeout: 15_000 });

  // PNG export renders the same sheet at 2x resolution.
  await page.locator('.topbar-export').click();
  await expect(page.locator('.export-modal')).toBeVisible();
  await page.locator('[data-testid="export-view-timeline"]').click();
  const pngDownload = page.waitForEvent('download', { timeout: 60_000 });
  await page.locator('[data-testid="export-submit"]').click();
  const png = await pngDownload;
  const pngBuffer = fs.readFileSync((await png.path()) as string);
  expect(png.suggestedFilename()).toMatch(/-life-timeline\.png$/);
  expect(pngBuffer.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  expect(pngBuffer.readUInt32BE(16)).toBe(4800);
  expect(pngBuffer.readUInt32BE(20)).toBe(3064);
});

test('ships in French, switches to English from the header and exports French sheets', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile', 'The language switch flow is exercised on desktop.');
  // Drop the English locale stored by beforeEach so the first-visit French default is exercised
  // (only on the first load: the reload later in the test must keep the stored choice).
  await page.addInitScript(() => {
    try {
      if (!window.sessionStorage.getItem('rootline-e2e-fresh')) {
        window.sessionStorage.setItem('rootline-e2e-fresh', '1');
        window.localStorage.removeItem('rootline-locale');
      }
    } catch {
      /* storage unavailable */
    }
  });

  await page.goto('/', { waitUntil: 'networkidle' });
  await expect(page).toHaveTitle('Rootline — Studio d’arbres généalogiques');
  await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
  const switcher = page.locator('[data-testid="language-switch"]');
  await expect(switcher).toBeVisible();
  await expect(page.locator('[data-testid="language-fr"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-testid="language-en"]')).toHaveAttribute('aria-pressed', 'false');
  // The hero shows on an empty library; once other tests have left trees behind, the welcome
  // banner leads instead. Either way it is French and offers the new-tree button.
  if (await page.locator('.hero').count()) {
    await expect(page.locator('.hero')).toContainText('Chaque famille a son histoire.');
    await expect(page.locator('.hero')).toContainText('Dessinez le vôtre.');
    await expect(page.locator('.hero').getByRole('button', { name: 'Nouvel arbre généalogique' })).toBeVisible();
  } else {
    await expect(page.locator('.library-welcome')).toContainText('Les archives familiales.');
    await expect(page.locator('.library-welcome').getByRole('button', { name: 'Nouvel arbre généalogique' })).toBeVisible();
  }

  // Try the demo family straight from the French library: a client-side navigation to the editor,
  // so the stored locale is untouched and the editor topbar (with its own switch) opens in French.
  const heroDemo = page.getByRole('button', { name: 'Explorer la famille de démo' });
  if (await heroDemo.count()) await heroDemo.click();
  else await page.getByRole('button', { name: 'Famille de démo' }).first().click();
  await expect(page).toHaveURL(/\/project\/fam_[0-9a-f]+$/);
  await expect(page.locator('.rl-node')).toHaveCount(35);
  await expect(page.locator('.topbar-right [data-testid="language-switch"]')).toBeVisible();
  await expect(page.locator('.topbar-export')).toContainText('Exporter');
  await expect(page.locator('[data-testid="language-fr"]').first()).toHaveAttribute('aria-pressed', 'true');

  // Export dialog in French: tree / fan / timeline tabs, then a French timeline SVG.
  await page.locator('.topbar-export').click();
  const modal = page.locator('.export-modal');
  await expect(modal).toBeVisible();
  await expect(modal).toContainText('Exporter votre arbre généalogique');
  await expect(modal).toContainText('Arbre généalogique complet');
  await expect(modal).toContainText('Éventail des ancêtres');
  await page.locator('[data-testid="export-view-timeline"]').click();
  await expect(modal).toContainText('Exporter une frise chronologique');
  await expect(page.locator('[data-testid="timeline-summary"]')).toContainText(
    '35 personnes sur 35 ont une année de naissance ou de décès',
  );
  await expect(page.locator('[data-testid="timeline-summary"]')).toContainText('5 durées de vie · 30 en cours');
  await page.locator('.format-card[data-format="svg"]').click();
  const svgDownload = page.waitForEvent('download', { timeout: 60_000 });
  await page.locator('[data-testid="export-submit"]').click();
  const svg = await svgDownload;
  const svgText = fs.readFileSync((await svg.path()) as string, 'utf8');
  expect(svg.suggestedFilename()).toMatch(/-life-timeline\.svg$/);
  expect(svgText).toContain('FRISE CHRONOLOGIQUE');
  expect(svgText).toContain('Giuseppe Marchetti');
  expect(svgText).toContain('Durée de vie');
  expect(svgText).toContain('En cours');
  expect(svgText).toContain('Naissance seule');
  expect(svgText).toContain('Décès seul');
  expect(svgText).toContain('AUJOURD’HUI');
  expect(svgText).toContain('>n. 1946</text>');
  expect(svgText).toContain('Exporté le');
  expect(svgText).not.toContain('LIFE TIMELINE');
  expect(svgText).not.toContain('Single date');
  expect((svgText.match(/data-timeline-kind="bar"/g) ?? []).length).toBe(5);
  expect((svgText.match(/data-timeline-kind="ongoing"/g) ?? []).length).toBe(30);
  expect(svgText.match(/data-timeline-kind="point"/g)).toBeNull();
  await expect(modal).toHaveCount(0, { timeout: 15_000 });

  // Switching to English updates document language, title and open UI immediately…
  await page.locator('.topbar-right [data-testid="language-en"]').click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page).toHaveTitle('Rootline — Family tree studio');
  await expect(page.locator('.topbar-export')).toContainText('Export');
  expect(await page.evaluate(() => window.localStorage.getItem('rootline-locale'))).toBe('en');
  await page.locator('.topbar-export').click();
  await expect(page.locator('.export-modal')).toContainText('Export your family tree');
  await page.locator('[data-testid="export-view-timeline"]').click();
  await expect(page.locator('.export-modal')).toContainText('Export a life timeline');
  await expect(page.locator('.export-modal')).toContainText('Life timeline');
  await page.locator('.export-modal').getByRole('button', { name: 'Cancel' }).click();
  await expect(page.locator('.export-modal')).toHaveCount(0);

  // …and the stored choice survives a reload.
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.locator('.topbar-export')).toContainText('Export');
  await expect(page.locator('.topbar-right [data-testid="language-en"]')).toHaveAttribute('aria-pressed', 'true');

  // Switching back to French from the editor works too and stores the new choice.
  await page.locator('.topbar-right [data-testid="language-fr"]').click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
  await expect(page).toHaveTitle('Rootline — Studio d’arbres généalogiques');
  await expect(page.locator('.topbar-export')).toContainText('Exporter');
  expect(await page.evaluate(() => window.localStorage.getItem('rootline-locale'))).toBe('fr');
});
