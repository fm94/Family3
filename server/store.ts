import fs from 'node:fs';
import path from 'node:path';
import type { FamilyProject, ProjectSummary } from '../src/shared/types';
import { MAX_PEOPLE } from '../src/shared/types';
import { computeGenerationModel } from '../src/shared/generations';
import { cloneProjectAs, newId } from '../src/shared/model';
import { createDemoProject, DEMO_PROJECT_DESCRIPTION, DEMO_PROJECT_NAME } from '../src/shared/demo';
import { createEmptyProject } from '../src/shared/ops';
import { validateProject, validateProjectName } from '../src/shared/validate';
import { ApiError } from './errors';

const ID_PATTERN = /^[A-Za-z0-9_-]{1,80}$/;

interface CreateProjectInput {
  name?: unknown;
  description?: unknown;
  template?: unknown;
}

/**
 * File-backed project store. One pretty-printed JSON file per family tree under DATA_DIR,
 * written atomically (temp file + rename). Synchronous methods keep revision checks and
 * writes atomic within the single Node process.
 */
export class ProjectStore {
  readonly dataDir: string;

  constructor(dataDir: string) {
    this.dataDir = path.resolve(dataDir);
    fs.mkdirSync(this.dataDir, { recursive: true });
  }

  private fileFor(id: string): string {
    if (!ID_PATTERN.test(id)) throw new ApiError(404, 'Project not found.');
    return path.join(this.dataDir, `${id}.json`);
  }

  private readFile(file: string, idForError?: string): FamilyProject {
    let raw: string;
    try {
      raw = fs.readFileSync(file, 'utf8');
    } catch {
      throw new ApiError(404, 'Project not found.');
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new ApiError(500, 'This project file is damaged and could not be read.');
    }
    const result = validateProject(parsed);
    if (!result.ok) {
      throw new ApiError(500, `This project file could not be read: ${result.error}`);
    }
    if (idForError && result.project.id !== idForError) {
      throw new ApiError(500, 'This project file has a mismatched id.');
    }
    return result.project;
  }

  private writeFile(project: FamilyProject): void {
    const file = this.fileFor(project.id);
    const temp = `${file}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2)}.tmp`;
    fs.writeFileSync(temp, `${JSON.stringify(project, null, 2)}\n`, 'utf8');
    fs.renameSync(temp, file);
  }

  /** Keep a rolling safety copy of a project before it is overwritten or deleted. */
  private backup(project: FamilyProject): void {
    try {
      const dir = path.join(this.dataDir, '.backups', project.id);
      fs.mkdirSync(dir, { recursive: true });
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      const file = path.join(dir, `rev-${String(project.revision).padStart(6, '0')}-${stamp}.json`);
      fs.writeFileSync(file, `${JSON.stringify(project, null, 2)}\n`, 'utf8');
      const keep = 20;
      const names = fs.readdirSync(dir).filter((name) => name.endsWith('.json')).sort();
      for (const old of names.slice(0, Math.max(0, names.length - keep))) {
        fs.rmSync(path.join(dir, old), { force: true });
      }
    } catch (error) {
      // A failed backup must never block a save; log it for the operator.
      console.warn(`[rootline] Could not back up project ${project.id}: ${error instanceof Error ? error.message : error}`);
    }
  }

  private summaryOf(project: FamilyProject): ProjectSummary {
    const generations = project.people.length > 0 ? computeGenerationModel(project).levelCount : 0;
    const livingCount = project.people.filter((p) => !p.deceased).length;
    return {
      id: project.id,
      name: project.name,
      description: project.description,
      createdAt: project.createdAt,
      updatedAt: project.updatedAt,
      revision: project.revision,
      peopleCount: project.people.length,
      unionCount: project.unions.length,
      generations,
      livingCount,
      deceasedCount: project.people.length - livingCount,
      preview: {
        people: project.people.map((p) => ({
          id: p.id,
          givenName: p.givenName,
          familyName: p.familyName,
          gender: p.gender,
          deceased: p.deceased,
        })),
        unions: project.unions.map((u) => ({
          id: u.id,
          partners: u.partners,
          children: u.children,
          createdAt: u.createdAt,
        })),
      },
    };
  }

  list(): ProjectSummary[] {
    let names: string[];
    try {
      names = fs.readdirSync(this.dataDir);
    } catch {
      return [];
    }
    const summaries: ProjectSummary[] = [];
    for (const name of names) {
      if (!name.endsWith('.json') || name.startsWith('.')) continue;
      try {
        const project = this.readFile(path.join(this.dataDir, name));
        summaries.push(this.summaryOf(project));
      } catch (error) {
        // A damaged/unrelated JSON file should never take down the whole library.
        console.warn(`[rootline] Skipping unreadable project file ${name}: ${error instanceof Error ? error.message : error}`);
      }
    }
    summaries.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : a.name.localeCompare(b.name)));
    return summaries;
  }

  create(input: CreateProjectInput): FamilyProject {
    const template = input?.template;
    let project: FamilyProject;
    if (template === 'demo') {
      const requested = typeof input.name === 'string' && input.name.trim() ? input.name : DEMO_PROJECT_NAME;
      project = createDemoProject(requested.slice(0, 100));
      if (typeof input.description === 'string' && input.description.trim()) {
        project.description = input.description.trim().slice(0, 600);
      } else {
        project.description = DEMO_PROJECT_DESCRIPTION;
      }
    } else if (template === undefined || template === 'empty') {
      const name = validateProjectName(input?.name ?? '');
      if (!name) throw new ApiError(400, 'Please give your family tree a name (1–100 characters).');
      const description = typeof input.description === 'string' ? input.description.trim() : '';
      if (description.length > 600) throw new ApiError(400, 'Description is too long (maximum 600 characters).');
      project = createEmptyProject(name, description);
    } else {
      throw new ApiError(400, 'Unknown project template.');
    }
    const checked = validateProject(project);
    if (!checked.ok) throw new ApiError(500, `Could not create the project: ${checked.error}`);
    this.writeFile(checked.project);
    return checked.project;
  }

  get(id: string): FamilyProject {
    return this.readFile(this.fileFor(id), id);
  }

  /**
   * Save a full project. Without `force`, the caller's baseRevision must match the stored
   * revision; otherwise a 409 conflict with the latest server copy is returned.
   */
  update(id: string, input: unknown, baseRevision: unknown, force: unknown): FamilyProject {
    const existing = this.get(id);
    if (force !== true) {
      if (typeof baseRevision !== 'number' || !Number.isFinite(baseRevision)) {
        throw new ApiError(400, 'baseRevision is required when saving.');
      }
      if (baseRevision !== existing.revision) {
        throw new ApiError(409, 'This family tree was changed in another tab or browser.', {
          code: 'conflict',
          current: existing,
        });
      }
    }
    const checked = validateProject(input);
    if (!checked.ok) throw new ApiError(400, checked.error);
    if (checked.project.id !== id) throw new ApiError(400, 'The project id does not match the URL.');
    const now = new Date().toISOString();
    const saved: FamilyProject = {
      ...checked.project,
      id,
      createdAt: existing.createdAt,
      updatedAt: now,
      revision: existing.revision + 1,
    };
    this.backup(existing);
    this.writeFile(saved);
    return saved;
  }

  rename(id: string, nameInput: unknown): FamilyProject {
    const existing = this.get(id);
    const name = validateProjectName(nameInput);
    if (!name) throw new ApiError(400, 'Please enter a name between 1 and 100 characters.');
    const saved: FamilyProject = {
      ...existing,
      name,
      updatedAt: new Date().toISOString(),
      revision: existing.revision + 1,
    };
    this.backup(existing);
    this.writeFile(saved);
    return saved;
  }

  duplicate(id: string): FamilyProject {
    const existing = this.get(id);
    const baseName = existing.name.replace(/\s+\(copy( \d+)?\)$/i, '');
    let candidate = `${baseName} (copy)`.slice(0, 100);
    let counter = 2;
    const taken = new Set(this.list().map((p) => p.name));
    while (taken.has(candidate)) {
      candidate = `${baseName} (copy ${counter})`.slice(0, 100);
      counter += 1;
    }
    const copy = cloneProjectAs(existing, candidate);
    const checked = validateProject(copy);
    if (!checked.ok) throw new ApiError(500, `Could not duplicate the project: ${checked.error}`);
    this.writeFile(checked.project);
    return checked.project;
  }

  importProject(input: unknown): FamilyProject {
    const checked = validateProject(input);
    if (!checked.ok) throw new ApiError(400, checked.error);
    if (checked.project.people.length > MAX_PEOPLE) throw new ApiError(400, 'This project has too many people.');
    const now = new Date().toISOString();
    const project: FamilyProject = {
      ...checked.project,
      id: newId('fam'),
      revision: 1,
      createdAt: now,
      updatedAt: now,
    };
    this.writeFile(project);
    return project;
  }

  remove(id: string): void {
    const file = this.fileFor(id);
    const existing = this.get(id); // 404 if it does not exist / is unreadable
    this.backup(existing);
    fs.rmSync(file, { force: true });
  }
}