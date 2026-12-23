import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../server/app';
import type { FamilyProject, ProjectSummary } from '../../src/shared/types';

function nowForTest(): string {
  return new Date().toISOString();
}

function makeStaticSite(root: string): string {
  const staticDir = path.join(root, 'web');
  fs.mkdirSync(path.join(staticDir, 'assets'), { recursive: true });
  fs.writeFileSync(path.join(staticDir, 'index.html'), '<!doctype html><title>Rootline test UI</title>', 'utf8');
  fs.writeFileSync(path.join(staticDir, 'assets', 'app.js'), 'console.log("ui")', 'utf8');
  return staticDir;
}

describe('Rootline HTTP API', () => {
  let root: string;
  let dataDir: string;
  let app: ReturnType<typeof createApp>;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'rootline-api-'));
    dataDir = path.join(root, 'data');
    app = createApp({ dataDir, staticDir: makeStaticSite(root) });
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  async function createDemo(): Promise<FamilyProject> {
    const response = await request(app).post('/api/projects').send({ template: 'demo' }).expect(201);
    return response.body.project as FamilyProject;
  }

  async function createEmpty(name = 'Test Family'): Promise<FamilyProject> {
    const response = await request(app).post('/api/projects').send({ name }).expect(201);
    return response.body.project as FamilyProject;
  }

  it('answers health checks, lists an empty library and serves the SPA shell', async () => {
    const health = await request(app).get('/api/health').expect(200);
    expect(health.body.ok).toBe(true);
    expect(health.headers['x-content-type-options']).toBe('nosniff');
    expect(health.headers['x-powered-by']).toBeUndefined();

    const list = await request(app).get('/api/projects').expect(200);
    expect(list.body).toEqual({ projects: [] });

    const home = await request(app).get('/').expect(200);
    expect(home.text).toContain('Rootline test UI');
    expect(home.headers['cache-control']).toBe('no-cache');

    const deepLink = await request(app).get('/project/fam_does_not_matter').expect(200);
    expect(deepLink.text).toContain('Rootline test UI');

    const asset = await request(app).get('/assets/app.js').expect(200);
    expect(asset.headers['cache-control']).toContain('immutable');

    const missingApi = await request(app).get('/api/does-not-exist').expect(404);
    expect(missingApi.body.error).toMatch(/not found/i);
    await request(app).post('/api/projects/whatever').expect(404);
  });

  it('returns 503 for the UI when the static build is missing', async () => {
    const apiOnly = createApp({ dataDir });
    const response = await request(apiOnly).get('/').expect(503);
    expect(response.text).toMatch(/web UI has not been built/i);
    const health = await request(apiOnly).get('/api/health').expect(200);
    expect(health.body.ok).toBe(true);
  });

  it('validates new project requests and creates empty trees', async () => {
    await request(app).post('/api/projects').send({}).expect(400);
    await request(app).post('/api/projects').send({ name: '   ' }).expect(400);
    await request(app).post('/api/projects').send({ name: 'x'.repeat(101) }).expect(400);
    await request(app).post('/api/projects').send({ template: 'unknown' }).expect(400);
    await request(app).post('/api/projects').send({ name: 'Family', template: 'unknown' }).expect(400);
    await request(app).post('/api/projects').send({ name: 'Family', description: 'x'.repeat(601) }).expect(400);

    const created = await request(app)
      .post('/api/projects')
      .send({ name: '  The Rossi Family  ', description: '  Our branch  ' })
      .expect(201);
    const project = created.body.project as FamilyProject;
    expect(project.id).toMatch(/^fam_[0-9a-f]+$/);
    expect(project.name).toBe('The Rossi Family');
    expect(project.description).toBe('Our branch');
    expect(project.people).toEqual([]);
    expect(project.unions).toEqual([]);
    expect(project.revision).toBe(1);
    expect(Number.isNaN(Date.parse(project.createdAt))).toBe(false);

    // Persisted as a readable JSON file.
    const file = path.join(dataDir, `${project.id}.json`);
    expect(fs.existsSync(file)).toBe(true);
    const onDisk = JSON.parse(fs.readFileSync(file, 'utf8')) as FamilyProject;
    expect(onDisk.id).toBe(project.id);
    expect(fs.readdirSync(dataDir).filter((name) => name.endsWith('.tmp'))).toEqual([]);

    const fetched = await request(app).get(`/api/projects/${project.id}`).expect(200);
    expect(fetched.body.project.name).toBe('The Rossi Family');

    const summary = (await request(app).get('/api/projects').expect(200)).body.projects[0] as ProjectSummary;
    expect(summary).toMatchObject({
      id: project.id,
      name: 'The Rossi Family',
      peopleCount: 0,
      unionCount: 0,
      generations: 0,
      livingCount: 0,
      deceasedCount: 0,
    });
    expect(summary.preview).toEqual({ people: [], unions: [] });
  });

  it('creates the demo family with summaries and preview data', async () => {
    const demo = await createDemo();
    expect(demo.people).toHaveLength(35);
    expect(demo.unions).toHaveLength(12);
    expect(demo.name).toBe('The Marchetti–Novák Family (demo)');
    expect(demo.description).toMatch(/Four generations/);
    expect(demo.revision).toBe(1);

    const list = await request(app).get('/api/projects').expect(200);
    expect(list.body.projects).toHaveLength(1);
    const summary = list.body.projects[0] as ProjectSummary;
    expect(summary.peopleCount).toBe(35);
    expect(summary.unionCount).toBe(12);
    expect(summary.generations).toBe(4);
    expect(summary.livingCount).toBe(30);
    expect(summary.deceasedCount).toBe(5);
    expect(summary.preview.people).toHaveLength(35);
    expect(summary.preview.people[0]).toEqual({
      id: 'demo_giuseppe',
      givenName: 'Giuseppe',
      familyName: 'Marchetti',
      gender: 'male',
      deceased: true,
    });
    expect(summary.preview.people[0]).not.toHaveProperty('notes');
    expect(summary.preview.people[0]).not.toHaveProperty('createdAt');
    expect(summary.preview.unions).toHaveLength(12);

    const named = await request(app)
      .post('/api/projects')
      .send({ template: 'demo', name: 'Custom Demo', description: 'Custom description' })
      .expect(201);
    expect(named.body.project.name).toBe('Custom Demo');
    expect(named.body.project.description).toBe('Custom description');
  });

  it('saves updates with optimistic concurrency and returns the latest copy on conflict', async () => {
    const project = await createDemo();
    const id = project.id;
    const originalCreatedAt = project.createdAt;

    // Simulate the client adding a person and saving with the correct base revision.
    const edited: FamilyProject = {
      ...project,
      name: 'Renamed by tab A',
      people: [
        ...project.people,
        {
          id: 'p_new',
          givenName: 'New',
          familyName: 'Person',
          gender: 'female',
          deceased: false,
          birthDate: '2000',
          deathDate: '',
          birthPlace: '',
          deathPlace: '',
          occupation: '',
          notes: '',
          photo: '',
          createdAt: nowForTest(),
        },
      ],
    };
    const saved = await request(app).put(`/api/projects/${id}`).send({ project: edited, baseRevision: 1 }).expect(200);
    expect(saved.body.project.revision).toBe(2);
    expect(saved.body.project.name).toBe('Renamed by tab A');
    expect(saved.body.project.people).toHaveLength(36);
    expect(saved.body.project.createdAt).toBe(originalCreatedAt);
    expect(Date.parse(saved.body.project.updatedAt)).toBeGreaterThanOrEqual(Date.parse(project.updatedAt));

    // Tab B still has revision 1: its save must not overwrite tab A's work.
    const staleEdit: FamilyProject = { ...project, name: 'Stale edit from tab B' };
    const conflict = await request(app).put(`/api/projects/${id}`).send({ project: staleEdit, baseRevision: 1 }).expect(409);
    expect(conflict.body.code).toBe('conflict');
    expect(conflict.body.error).toMatch(/changed in another tab/i);
    expect(conflict.body.current.revision).toBe(2);
    expect(conflict.body.current.name).toBe('Renamed by tab A');
    expect((await request(app).get(`/api/projects/${id}`).expect(200)).body.project.name).toBe('Renamed by tab A');

    // Missing/invalid baseRevision is rejected unless force is explicitly true.
    await request(app).put(`/api/projects/${id}`).send({ project: staleEdit }).expect(400);
    await request(app).put(`/api/projects/${id}`).send({ project: staleEdit, baseRevision: 'one' }).expect(400);

    // Force overwrite ignores the stale token and still bumps the revision.
    const forced = await request(app)
      .put(`/api/projects/${id}`)
      .send({ project: staleEdit, baseRevision: 1, force: true })
      .expect(200);
    expect(forced.body.project.revision).toBe(3);
    expect(forced.body.project.name).toBe('Stale edit from tab B');
    expect(forced.body.project.people).toHaveLength(35);
    expect(forced.body.project.createdAt).toBe(originalCreatedAt);

    // A matching revision succeeds again.
    const freshest: FamilyProject = { ...forced.body.project, name: 'Back in sync' };
    const next = await request(app).put(`/api/projects/${id}`).send({ project: freshest, baseRevision: 3 }).expect(200);
    expect(next.body.project.revision).toBe(4);
    expect(next.body.project.name).toBe('Back in sync');
  });

  it('rejects malformed updates without touching the saved project', async () => {
    const project = await createDemo();
    const id = project.id;

    await request(app).put(`/api/projects/${id}`).send({ project: { ...project, id: 'fam_other' }, baseRevision: 1 }).expect(400);
    await request(app)
      .put(`/api/projects/${id}`)
      .send({ project: { ...project, unions: [{ id: 'u', partners: ['missing'], children: [] }] }, baseRevision: 1 })
      .expect(400);
    await request(app)
      .put(`/api/projects/${id}`)
      .send({ project: { ...project, name: '' }, baseRevision: 1 })
      .expect(400);
    await request(app).put(`/api/projects/${id}`).send({ baseRevision: 1 }).expect(400);

    const unchanged = await request(app).get(`/api/projects/${id}`).expect(200);
    expect(unchanged.body.project.revision).toBe(1);
    expect(unchanged.body.project.name).toBe(project.name);
  });

  it('handles invalid JSON bodies cleanly', async () => {
    const response = await request(app)
      .post('/api/projects')
      .set('Content-Type', 'application/json')
      .send('{"name": "Broken"')
      .expect(400);
    expect(response.body.error).toMatch(/not valid JSON/i);
  });

  it('renames projects through PATCH with validation and revision bumps', async () => {
    const project = await createDemo();
    const id = project.id;
    const renamed = await request(app).patch(`/api/projects/${id}`).send({ name: '  The New Name  ' }).expect(200);
    expect(renamed.body.project.name).toBe('The New Name');
    expect(renamed.body.project.revision).toBe(2);
    expect(renamed.body.project.people).toHaveLength(35);

    await request(app).patch(`/api/projects/${id}`).send({ name: '' }).expect(400);
    await request(app).patch(`/api/projects/${id}`).send({ name: 'x'.repeat(101) }).expect(400);
    await request(app).patch('/api/projects/fam_missing').send({ name: 'Nope' }).expect(404);

    // A stale editor session conflicts with the rename.
    const stale = await request(app).put(`/api/projects/${id}`).send({ project, baseRevision: 1 }).expect(409);
    expect(stale.body.current.revision).toBe(2);
    expect(stale.body.current.name).toBe('The New Name');
  });

  it('duplicates projects with unique copy names and deletes them independently', async () => {
    const demo = await createDemo();
    const copy1 = (await request(app).post(`/api/projects/${demo.id}/duplicate`).expect(201)).body.project as FamilyProject;
    expect(copy1.id).not.toBe(demo.id);
    expect(copy1.name).toBe(`${demo.name} (copy)`);
    expect(copy1.revision).toBe(1);
    expect(copy1.people).toHaveLength(35);
    expect(copy1.createdAt).not.toBe(demo.createdAt);

    const copy2 = (await request(app).post(`/api/projects/${demo.id}/duplicate`).expect(201)).body.project as FamilyProject;
    expect(copy2.name).toBe(`${demo.name} (copy 2)`);
    expect(new Set([demo.id, copy1.id, copy2.id]).size).toBe(3);

    const list = (await request(app).get('/api/projects').expect(200)).body.projects as ProjectSummary[];
    expect(list).toHaveLength(3);
    // Most recently updated first; both copies are at least as new as the original.
    for (let i = 1; i < list.length; i += 1) {
      expect(list[i - 1].updatedAt >= list[i].updatedAt).toBe(true);
    }

    // Editing a copy does not touch the original.
    const changed = { ...copy1, name: 'Independent copy' };
    await request(app).put(`/api/projects/${copy1.id}`).send({ project: changed, baseRevision: 1 }).expect(200);
    expect((await request(app).get(`/api/projects/${demo.id}`).expect(200)).body.project.name).toBe(demo.name);

    await request(app).delete(`/api/projects/${copy2.id}`).expect(204);
    await request(app).get(`/api/projects/${copy2.id}`).expect(404);
    expect(fs.existsSync(path.join(dataDir, `${copy2.id}.json`))).toBe(false);
    await request(app).delete(`/api/projects/${copy2.id}`).expect(404);
    await request(app).post('/api/projects/fam_missing/duplicate').expect(404);
    expect((await request(app).get('/api/projects').expect(200)).body.projects).toHaveLength(2);
  });

  it('imports valid backups as new projects and rejects invalid ones', async () => {
    const demo = await createDemo();
    const imported = await request(app).post('/api/projects/import').send({ project: demo }).expect(201);
    const copy = imported.body.project as FamilyProject;
    expect(copy.id).not.toBe(demo.id);
    expect(copy.id).toMatch(/^fam_/);
    expect(copy.revision).toBe(1);
    expect(copy.name).toBe(demo.name);
    expect(copy.people).toHaveLength(35);
    expect(copy.unions).toEqual(demo.unions);
    // The original is untouched and still at revision 1.
    expect((await request(app).get(`/api/projects/${demo.id}`).expect(200)).body.project.revision).toBe(1);

    const missing = await request(app).post('/api/projects/import').send({}).expect(400);
    expect(missing.body.error).toMatch(/object/i);
    const invalid = await request(app)
      .post('/api/projects/import')
      .send({ project: { ...demo, unions: [{ id: 'bad', partners: ['ghost'], children: [] }] } })
      .expect(400);
    expect(invalid.body.error).toMatch(/does not exist/i);
    expect((await request(app).get('/api/projects').expect(200)).body.projects).toHaveLength(2);
  });

  it('skips damaged files in the library and reports them when opened directly', async () => {
    const project = await createEmpty('Healthy');
    fs.writeFileSync(path.join(dataDir, 'not-a-project.json'), '{ this is not json', 'utf8');
    fs.writeFileSync(
      path.join(dataDir, 'unrelated.json'),
      JSON.stringify({ hello: 'world' }),
      'utf8',
    );
    fs.writeFileSync(path.join(dataDir, 'notes.txt'), 'ignore me', 'utf8');

    const list = await request(app).get('/api/projects').expect(200);
    expect(list.body.projects).toHaveLength(1);
    expect(list.body.projects[0].id).toBe(project.id);

    const broken = await request(app).get('/api/projects/not-a-project').expect(500);
    expect(broken.body.error).toMatch(/damaged|could not be read/i);
    await request(app).delete('/api/projects/unrelated').expect(500);
  });

  it('keeps rolling safety backups before overwriting or deleting a project', async () => {
    const created = await request(app).post('/api/projects').send({ name: 'Backup me' }).expect(201);
    const id = created.body.project.id as string;
    await request(app)
      .put(`/api/projects/${id}`)
      .send({ project: { ...created.body.project, name: 'Backup me v2' }, baseRevision: 1 })
      .expect(200);
    const backupDir = path.join(dataDir, '.backups', id);
    const afterFirst = fs.readdirSync(backupDir).filter((name) => name.endsWith('.json'));
    expect(afterFirst).toHaveLength(1);
    const first = JSON.parse(fs.readFileSync(path.join(backupDir, afterFirst[0]), 'utf8'));
    expect(first.revision).toBe(1);
    expect(first.name).toBe('Backup me');

    // Deleting the project also preserves its last saved copy.
    await request(app).delete(`/api/projects/${id}`).expect(204);
    const afterDelete = fs.readdirSync(backupDir).filter((name) => name.endsWith('.json')).sort();
    expect(afterDelete).toHaveLength(2);
    expect(afterDelete).toContain(afterFirst[0]);
    expect(afterDelete.some((name) => /^rev-000002-/.test(name))).toBe(true);
    const backups = afterDelete.map((name) => JSON.parse(fs.readFileSync(path.join(backupDir, name), 'utf8')));
    expect(backups.map((p) => p.revision).sort()).toEqual([1, 2]);
  });

  it('never lets dangerous project ids escape the data directory', async () => {
    for (const bad of ['..', '../etc/passwd', 'a/b', 'a\\b', 'x'.repeat(81), 'name with spaces']) {
      const response = await request(app).get(`/api/projects/${encodeURIComponent(bad)}`);
      expect(response.status).toBe(404);
      expect(response.body.error).toMatch(/not found/i);
    }
    const traversal = await request(app).get('/api/projects/..%2F..%2Fetc%2Fpasswd').expect(404);
    expect(traversal.body.error).toMatch(/not found/i);
    await request(app).delete('/api/projects/..%2Fsecret').expect(404);
    await request(app).put('/api/projects/not-valid-id').send({ project: {}, baseRevision: 1 }).expect(404);
    // Project files (plus hidden safety backups) are the only things in the data directory.
    expect(
      fs.readdirSync(dataDir).every((name) => name.endsWith('.json') || name === '.backups'),
    ).toBe(true);
  });
});