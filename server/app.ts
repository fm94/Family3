import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { ProjectStore } from './store';
import { ApiError } from './errors';
import { ModelError } from '../src/shared/ops';
import { getLocale, isLocale, setLocale, t, type Locale } from '../src/shared/i18n';

export interface CreateAppOptions {
  dataDir: string;
  /** Folder with the built web UI. When omitted or missing, only the API is served. */
  staticDir?: string;
}

export function createApp(options: CreateAppOptions): express.Express {
  const app = express();
  const store = new ProjectStore(options.dataDir);
  const staticDir = options.staticDir ? path.resolve(options.staticDir) : undefined;
  const indexHtml = staticDir ? path.join(staticDir, 'index.html') : undefined;
  const hasUi = Boolean(indexHtml && fs.existsSync(indexHtml));
  // Locale active when the app was created (French in production, English in unit tests).
  // Each request may ask for another language with the X-Rootline-Locale header.
  const serverDefaultLocale: Locale = getLocale();

  app.disable('x-powered-by');
  app.use((req: Request, res: Response, next: NextFunction) => {
    void req;
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    next();
  });
  app.use((req: Request, res: Response, next: NextFunction) => {
    const requested = req.header('x-rootline-locale');
    setLocale(isLocale(requested) ? requested : serverDefaultLocale);
    const restore = () => setLocale(serverDefaultLocale);
    res.on('finish', restore);
    res.on('close', restore);
    next();
  });
  app.use(express.json({ limit: '25mb' }));

  // ── API ────────────────────────────────────────────────────────────────────
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, name: 'rootline', time: new Date().toISOString() });
  });

  app.get('/api/projects', (_req, res) => {
    res.json({ projects: store.list() });
  });

  app.post('/api/projects', (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const project = store.create({
      name: body.name,
      description: body.description,
      template: body.template,
    });
    res.status(201).json({ project });
  });

  app.post('/api/projects/import', (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const project = store.importProject(body.project);
    res.status(201).json({ project });
  });

  app.get('/api/projects/:id', (req, res) => {
    res.json({ project: store.get(req.params.id) });
  });

  app.put('/api/projects/:id', (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const project = store.update(req.params.id, body.project, body.baseRevision, body.force);
    res.json({ project });
  });

  app.patch('/api/projects/:id', (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const project = store.rename(req.params.id, body.name);
    res.json({ project });
  });

  app.post('/api/projects/:id/duplicate', (req, res) => {
    const project = store.duplicate(req.params.id);
    res.status(201).json({ project });
  });

  app.delete('/api/projects/:id', (req, res) => {
    store.remove(req.params.id);
    res.status(204).end();
  });

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: t('server.routeNotFound') });
  });

  // ── Built web app (SPA) ────────────────────────────────────────────────────
  if (staticDir && hasUi) {
    app.use(
      express.static(staticDir, {
        index: false,
        maxAge: '1h',
        setHeaders: (res, filePath) => {
          if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        },
      }),
    );
  }

  app.use((req: Request, res: Response, next: NextFunction) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    if (req.path.startsWith('/api')) return next();
    if (!hasUi || !indexHtml) {
      res
        .status(503)
        .type('text/plain')
        .send(t('server.uiNotBuilt'));
      return;
    }
    res.setHeader('Cache-Control', 'no-cache');
    // dotfiles: 'allow' keeps the SPA working when Rootline is installed inside a
    // hidden folder (e.g. ~/.local/share/rootline or a CI temp directory).
    res.sendFile(indexHtml, { dotfiles: 'allow' });
  });

  app.use((_req: Request, res: Response) => {
    res.status(404).json({ error: t('server.notFound') });
  });

  // ── Error handler ──────────────────────────────────────────────────────────
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (res.headersSent) return;
    if (err instanceof ApiError) {
      res.status(err.status).json({ error: err.message, ...err.extra });
      return;
    }
    if (err instanceof ModelError) {
      res.status(400).json({ error: err.message });
      return;
    }
    const maybeBodyError = err as { type?: string; status?: number } | null;
    if (maybeBodyError && maybeBodyError.type === 'entity.too.large') {
      res.status(413).json({ error: t('server.tooLarge') });
      return;
    }
    if (err instanceof SyntaxError && maybeBodyError && 'body' in maybeBodyError) {
      res.status(400).json({ error: t('server.invalidJson') });
      return;
    }
    console.error('[rootline] Unexpected error:', err);
    res.status(500).json({ error: t('server.unexpected') });
  });

  return app;
}
