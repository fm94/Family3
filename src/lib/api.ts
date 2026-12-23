import type { FamilyProject, ProjectSummary } from '../shared/types';
import { getLocale, t } from '../shared/i18n';

export class ApiError extends Error {
  status: number;
  code?: string;
  current?: FamilyProject;

  constructor(message: string, status: number, payload?: { code?: string; current?: FamilyProject }) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = payload?.code;
    this.current = payload?.current;
  }
}

interface RequestOptions {
  method?: string;
  body?: unknown;
  signal?: AbortSignal;
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      method: options.method ?? 'GET',
      headers: {
        // Lets the server answer API errors in the language the visitor is using.
        'X-Rootline-Locale': getLocale(),
        ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: options.signal,
      cache: 'no-store',
    });
  } catch (error) {
    if ((error as Error).name === 'AbortError') throw new ApiError(t('api.timeout'), 0);
    throw new ApiError(t('api.unreachable'), 0);
  }
  if (response.status === 204) return undefined as T;
  let data: unknown = null;
  const text = await response.text();
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!response.ok) {
    const payload = (data ?? {}) as { error?: string; code?: string; current?: FamilyProject };
    const message = payload.error || t('api.failed', { status: response.status });
    throw new ApiError(message, response.status, payload);
  }
  return data as T;
}

export const api = {
  health(): Promise<{ ok: boolean }> {
    return request('/api/health');
  },

  async listProjects(): Promise<ProjectSummary[]> {
    const data = await request<{ projects: ProjectSummary[] }>('/api/projects');
    return data.projects ?? [];
  },

  async getProject(id: string): Promise<FamilyProject> {
    const data = await request<{ project: FamilyProject }>(`/api/projects/${encodeURIComponent(id)}`);
    return data.project;
  },

  async createProject(input: { name?: string; description?: string; template?: 'empty' | 'demo' }): Promise<FamilyProject> {
    const data = await request<{ project: FamilyProject }>('/api/projects', { method: 'POST', body: input });
    return data.project;
  },

  async updateProject(id: string, project: FamilyProject, baseRevision: number, force = false): Promise<FamilyProject> {
    const data = await request<{ project: FamilyProject }>(`/api/projects/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: { project, baseRevision, force },
    });
    return data.project;
  },

  async renameProject(id: string, name: string): Promise<FamilyProject> {
    const data = await request<{ project: FamilyProject }>(`/api/projects/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: { name },
    });
    return data.project;
  },

  async duplicateProject(id: string): Promise<FamilyProject> {
    const data = await request<{ project: FamilyProject }>(`/api/projects/${encodeURIComponent(id)}/duplicate`, {
      method: 'POST',
    });
    return data.project;
  },

  async deleteProject(id: string): Promise<void> {
    await request<void>(`/api/projects/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  async importProject(project: unknown): Promise<FamilyProject> {
    const data = await request<{ project: FamilyProject }>('/api/projects/import', {
      method: 'POST',
      body: { project },
    });
    return data.project;
  },
};
