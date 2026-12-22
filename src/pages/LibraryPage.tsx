import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { ProjectSummary } from '../shared/types';
import { formatRelative, sanitizeFilename } from '../shared/dates';
import { createDemoProject } from '../shared/demo';
import { api } from '../lib/api';
import { downloadBlob } from '../lib/exportClient';
import { BrandMark } from '../components/BrandMark';
import { Icon, type IconName } from '../components/Icon';
import { MiniPreview, previewFromProject } from '../components/MiniPreview';
import { Modal } from '../components/Modal';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { Toast, useToast } from '../components/Toast';

/* ───────────────────────────── name dialog ─────────────────────────────────── */

interface NameDialogProps {
  mode: 'create' | 'rename';
  initialName?: string;
  onClose: () => void;
  onSubmit: (name: string) => Promise<void>;
}

function NameDialog({ mode, initialName = '', onClose, onSubmit }: NameDialogProps) {
  const [name, setName] = useState(initialName);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const isCreate = mode === 'create';

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const clean = name.trim();
    if (!clean) {
      setError('Please enter a name for your family tree.');
      inputRef.current?.focus();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onSubmit(clean);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.');
      setBusy(false);
    }
  };

  return (
    <Modal
      title={isCreate ? 'Name your family tree' : 'Rename family tree'}
      eyebrow={isCreate ? 'NEW FAMILY TREE' : 'RENAME'}
      subtitle={
        isCreate
          ? 'Usually a family surname. You can change it at any time, and it appears on exports.'
          : 'The new name appears on the library card and on exported posters.'
      }
      onClose={busy ? () => undefined : onClose}
      size="sm"
      dismissible={!busy}
    >
      <form onSubmit={submit} noValidate>
        <label className="field">
          <span className="field-label">Family tree name</span>
          <input
            ref={inputRef}
            className="input input--lg"
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              if (error) setError(null);
            }}
            placeholder="e.g. The Rossi Family"
            maxLength={100}
            autoComplete="off"
            data-autofocus="true"
            disabled={busy}
          />
        </label>
        <p className="field-hint">
          {isCreate ? 'You can add a description and people right after.' : `${name.trim().length}/100 characters`}
        </p>
        {error && (
          <p className="form-error" role="alert">
            <Icon name="alert" size={15} /> {error}
          </p>
        )}
        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? <span className="spinner spinner--sm" aria-hidden="true" /> : isCreate ? <Icon name="plus" size={18} /> : <Icon name="check" size={18} />}
            {isCreate ? 'Create & start' : 'Save name'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

/* ───────────────────────────── project menu ───────────────────────────────── */

interface ProjectMenuProps {
  summary: ProjectSummary;
  anchor: { x: number; y: number };
  onClose: () => void;
  onOpen: () => void;
  onRename: () => void;
  onDuplicate: () => void;
  onExportBackup: () => void;
  onDelete: () => void;
}

function ProjectMenu({
  summary,
  anchor,
  onClose,
  onOpen,
  onRename,
  onDuplicate,
  onExportBackup,
  onDelete,
}: ProjectMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const WIDTH = 248;
  const HEIGHT = 268;
  const [position] = useState(() => {
    if (typeof window === 'undefined') return { left: anchor.x, top: anchor.y };
    return {
      left: Math.max(12, Math.min(anchor.x, window.innerWidth - WIDTH - 12)),
      top: Math.max(12, Math.min(anchor.y, window.innerHeight - HEIGHT - 12)),
    };
  });

  useEffect(() => {
    const previous = document.activeElement;
    menuRef.current?.querySelector<HTMLButtonElement>('.menu-item')?.focus({ preventScroll: true });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        const buttons = Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>('.menu-item') ?? []);
        if (buttons.length === 0) return;
        event.preventDefault();
        const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
        const next =
          event.key === 'ArrowDown'
            ? buttons[(index + 1 + buttons.length) % buttons.length]
            : buttons[(index - 1 + buttons.length) % buttons.length];
        next.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('resize', onClose);
    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('resize', onClose);
      if (previous instanceof HTMLElement && document.contains(previous)) previous.focus({ preventScroll: true });
    };
  }, [onClose]);

  const items: Array<{ label: string; icon: IconName; action: () => void; danger?: boolean }> = [
    { label: 'Open family tree', icon: 'arrowLeft', action: onOpen },
    { label: 'Rename', icon: 'pencil', action: onRename },
    { label: 'Duplicate', icon: 'copy', action: onDuplicate },
    { label: 'Export backup (.json)', icon: 'download', action: onExportBackup },
    { label: 'Delete tree…', icon: 'trash', action: onDelete, danger: true },
  ];

  return (
    <div className="menu-layer" onPointerDown={(event) => event.target === event.currentTarget && onClose()}>
      <div
        ref={menuRef}
        className="project-menu"
        role="menu"
        aria-label={`Actions for ${summary.name}`}
        style={{ left: position.left, top: position.top, width: WIDTH }}
      >
        <div className="project-menu-head">
          <span className="project-menu-kicker">FAMILY TREE</span>
          <strong>{summary.name}</strong>
        </div>
        <div className="menu-list">
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              className={`menu-item ${item.danger ? 'menu-item--danger' : ''}`}
              onClick={() => {
                onClose();
                item.action();
              }}
            >
              <span className="menu-item-icon">
                <Icon name={item.icon} size={18} />
              </span>
              <span className="menu-item-label">{item.label}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

/* ───────────────────────────── library page ────────────────────────────────── */

export function LibraryPage() {
  const navigate = useNavigate();
  const { toast, show: showToast, dismiss: dismissToast } = useToast();
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [nameDialog, setNameDialog] = useState<{ mode: 'create' } | { mode: 'rename'; project: ProjectSummary } | null>(null);
  const [menuFor, setMenuFor] = useState<{ project: ProjectSummary; x: number; y: number } | null>(null);
  const [deleting, setDeleting] = useState<ProjectSummary | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [demoBusy, setDemoBusy] = useState(false);
  const [importing, setImporting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const demoPreview = useMemo(() => previewFromProject(createDemoProject()), []);
  const demoCount = demoPreview.people.length;

  const loadProjects = useCallback(async (showLoading = false) => {
    if (showLoading) setLoading(true);
    try {
      const list = await api.listProjects();
      setProjects(list);
      setLoadError(null);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'The library could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadProjects(true);
  }, [loadProjects]);

  const sortProjects = (list: ProjectSummary[]) =>
    [...list].sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : a.name.localeCompare(b.name)));

  const handleCreate = async (name: string) => {
    const project = await api.createProject({ template: 'empty', name });
    navigate(`/project/${project.id}`);
  };

  const handleRename = async (name: string) => {
    if (!nameDialog || nameDialog.mode !== 'rename') return;
    const target = nameDialog.project;
    const updated = await api.renameProject(target.id, name);
    setProjects((list) =>
      sortProjects(
        list.map((summary) =>
          summary.id === updated.id
            ? { ...summary, name: updated.name, updatedAt: updated.updatedAt, revision: updated.revision }
            : summary,
        ),
      ),
    );
    setNameDialog(null);
    showToast(`Renamed to “${updated.name}”.`, { tone: 'success' });
  };

  const handleDemo = async () => {
    if (demoBusy) return;
    setDemoBusy(true);
    try {
      const project = await api.createProject({ template: 'demo' });
      navigate(`/project/${project.id}`);
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'The demo family could not be created.', { tone: 'error' });
      setDemoBusy(false);
    }
  };

  const handleDuplicate = async (summary: ProjectSummary) => {
    try {
      const copy = await api.duplicateProject(summary.id);
      await loadProjects();
      showToast(`Duplicated as “${copy.name}”.`, { tone: 'success' });
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'The tree could not be duplicated.', { tone: 'error' });
    }
  };

  const handleExportBackup = async (summary: ProjectSummary) => {
    try {
      const full = await api.getProject(summary.id);
      const blob = new Blob([`${JSON.stringify(full, null, 2)}\n`], { type: 'application/json' });
      downloadBlob(blob, `${sanitizeFilename(summary.name)}.rootline.json`);
      showToast('Backup downloaded — keep it somewhere safe.', { tone: 'success' });
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'The backup could not be downloaded.', { tone: 'error' });
    }
  };

  const handleImportFile = async (file: File | undefined) => {
    if (!file || importing) return;
    if (file.size > 30 * 1024 * 1024) {
      showToast('That backup is larger than 30 MB. Export a fresh backup from the latest Rootline version.', { tone: 'error' });
      return;
    }
    setImporting(true);
    try {
      const text = await file.text();
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        throw new Error('That file is not valid JSON. Choose a .rootline.json backup exported from Rootline.');
      }
      const project = await api.importProject(parsed);
      navigate(`/project/${project.id}`);
    } catch (error) {
      showToast(
        error instanceof Error ? error.message : 'The backup could not be imported.',
        { tone: 'error' },
      );
      setImporting(false);
    }
  };

  const handleDeleteConfirm = async () => {
    if (!deleting || deleteBusy) return;
    setDeleteBusy(true);
    setDeleteError(null);
    try {
      const target = deleting;
      await api.deleteProject(target.id);
      setProjects((list) => list.filter((summary) => summary.id !== target.id));
      setDeleting(null);
      showToast(`“${target.name}” was deleted.`, { tone: 'default' });
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : 'The tree could not be deleted.');
    } finally {
      setDeleteBusy(false);
    }
  };

  const totalPeople = projects.reduce((sum, project) => sum + project.peopleCount, 0);
  const hasProjects = projects.length > 0;

  return (
    <div className="library-page">
      <header className="library-nav">
        <Link to="/" className="brand-link" aria-label="Rootline home">
          <BrandMark size={38} withWordmark />
        </Link>
        <div className="library-nav-right">
          <span className="privacy-pill">
            <Icon name="cloudCheck" size={16} /> Self-hosted · private
          </span>
          <button
            type="button"
            className="btn btn-soft btn-small nav-import"
            onClick={() => fileInputRef.current?.click()}
            disabled={importing}
          >
            {importing ? <span className="spinner spinner--sm" aria-hidden="true" /> : <Icon name="upload" size={16} />}
            {importing ? 'Importing…' : 'Import backup'}
          </button>
        </div>
      </header>

      <main className="library-main">
        {(loading || hasProjects || Boolean(loadError)) && (
          <section className="library-welcome">
            <div className="library-welcome-copy">
              <p className="eyebrow">YOUR FAMILY ARCHIVE</p>
              <h1 id="library-heading">
                {loading ? 'Opening your archive…' : hasProjects ? 'The family archives.' : 'Your trees live here.'}
              </h1>
              {!loading && hasProjects && (
                <p className="library-welcome-sub">
                  {projects.length} {projects.length === 1 ? 'family tree' : 'family trees'} · {totalPeople}{' '}
                  {totalPeople === 1 ? 'person' : 'people'} preserved on this server — everything saves automatically
                  as you edit.
                </p>
              )}
            </div>
            {hasProjects && (
              <div className="library-welcome-actions">
                <button
                  type="button"
                  className="btn btn-primary btn-lg"
                  onClick={() => setNameDialog({ mode: 'create' })}
                >
                  <Icon name="plus" size={19} /> New family tree
                </button>
                <button
                  type="button"
                  className="btn btn-soft btn-lg"
                  onClick={() => void handleDemo()}
                  disabled={demoBusy}
                >
                  {demoBusy ? <span className="spinner spinner--sm" aria-hidden="true" /> : <Icon name="sparkles" size={18} />}
                  {demoBusy ? 'Building demo…' : 'Demo family'}
                </button>
              </div>
            )}
          </section>
        )}

        {!loading && !hasProjects && !loadError && (
          <section className="hero">
            <div className="hero-copy">
              <p className="eyebrow">FAMILY ARCHIVE</p>
              <h1>
                Every family has a story. <em>Draw yours.</em>
              </h1>
              <p className="hero-sub">
                Rootline turns names, dates and half-remembered stories into a clear, beautiful family tree — saved on
                your own server and ready to export as print-quality art.
              </p>
              <div className="hero-actions">
                <button type="button" className="btn btn-primary btn-lg" onClick={() => setNameDialog({ mode: 'create' })}>
                  <Icon name="plus" size={19} /> New family tree
                </button>
                <button type="button" className="btn btn-soft btn-lg" onClick={() => void handleDemo()} disabled={demoBusy}>
                  {demoBusy ? <span className="spinner spinner--sm" aria-hidden="true" /> : <Icon name="sparkles" size={18} />}
                  {demoBusy ? 'Building demo…' : 'Explore demo family'}
                </button>
                <button
                  type="button"
                  className="text-btn hero-import"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={importing}
                >
                  <Icon name="upload" size={15} /> Import .json backup
                </button>
              </div>
            </div>

            <div className="hero-art" aria-hidden="true">
              <div className="hero-board">
                <div className="hero-board-head">
                  <span className="hero-board-kicker">SAMPLE ARCHIVE</span>
                  <strong>The Marchetti–Novák Family</strong>
                  <span className="hero-board-meta">{demoCount} people · 4 generations · 5 remembered</span>
                </div>
                <div className="hero-board-canvas">
                  <MiniPreview preview={demoPreview} />
                </div>
                <div className="hero-board-foot">
                  <span className="tag tag--living">
                    <i /> Living
                  </span>
                  <span className="tag tag--deceased">
                    <i /> Deceased
                  </span>
                  <span className="tag">PNG · PDF · SVG</span>
                </div>
              </div>
              <div className="hero-stamp">
                <BrandMark size={38} />
                <span>
                  Saved on
                  <br />
                  your server
                </span>
              </div>
            </div>
          </section>
        )}

        <section
          className={hasProjects || loading ? 'library-section library-section--grid' : 'library-section'}
          aria-label="Family archives"
        >
          {!hasProjects && !loading && !loadError && (
            <div className="section-head">
              <div>
                <p className="eyebrow">YOUR TREES</p>
                <h2>Your first tree starts here</h2>
              </div>
            </div>
          )}

          {loading ? (
            <div className="project-grid" aria-label="Loading family trees" aria-busy="true">
              {[0, 1, 2].map((index) => (
                <div className="project-card project-card--skeleton" key={index}>
                  <div className="skeleton-cover shimmer" />
                  <div className="project-body">
                    <div className="skeleton-line skeleton-line--title shimmer" />
                    <div className="skeleton-line shimmer" />
                    <div className="skeleton-line skeleton-line--short shimmer" />
                  </div>
                </div>
              ))}
            </div>
          ) : loadError && !hasProjects ? (
            <div className="library-error" role="alert">
              <span className="library-error-icon">
                <Icon name="alert" size={24} />
              </span>
              <div>
                <h3>The library couldn’t be loaded</h3>
                <p>{loadError}</p>
              </div>
              <button type="button" className="btn btn-primary" onClick={() => void loadProjects(true)}>
                <Icon name="refresh" size={17} /> Try again
              </button>
            </div>
          ) : hasProjects ? (
            <>
              {loadError && (
                <div className="library-banner" role="alert">
                  <Icon name="alert" size={16} /> {loadError}
                  <button type="button" className="text-btn" onClick={() => void loadProjects()}>
                    Retry
                  </button>
                </div>
              )}
              <div className="project-grid">
                {projects.map((project) => (
                  <article className="project-card" key={project.id}>
                    <Link
                      to={`/project/${project.id}`}
                      className="project-cover"
                      aria-label={`Open ${project.name}`}
                    >
                      <MiniPreview preview={project.preview} />
                      <span className="project-cover-cta">
                        Open tree <Icon name="chevronRight" size={15} />
                      </span>
                    </Link>
                    <div className="project-body">
                      <div className="project-title-row">
                        <Link to={`/project/${project.id}`} className="project-title-link">
                          <h3>{project.name}</h3>
                        </Link>
                        <button
                          type="button"
                          className="icon-btn project-more"
                          aria-label={`Actions for ${project.name}`}
                          onClick={(event) => {
                            const rect = event.currentTarget.getBoundingClientRect();
                            setMenuFor({ project, x: rect.right, y: rect.bottom + 6 });
                          }}
                        >
                          <Icon name="moreHorizontal" size={20} />
                        </button>
                      </div>
                      <p className={`project-desc ${project.description ? '' : 'project-desc--empty'}`}>
                        {project.description || 'No description yet.'}
                      </p>
                      <div className="project-meta">
                        <span title="People in this tree">
                          <Icon name="user" size={14} /> {project.peopleCount}{' '}
                          {project.peopleCount === 1 ? 'person' : 'people'}
                        </span>
                        <span title="Generations">
                          <Icon name="sprout" size={14} /> {project.generations}{' '}
                          {project.generations === 1 ? 'generation' : 'generations'}
                        </span>
                        <span className="project-edited" title={`Last edited ${new Date(project.updatedAt).toLocaleString()}`}>
                          {project.peopleCount === 0 ? 'New · ' : ''}edited {formatRelative(project.updatedAt)}
                        </span>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            </>
          ) : (
            <div className="library-empty">
              <div className="steps-grid">
                <div className="step-card">
                  <span className="step-number">01</span>
                  <div>
                    <h3>Add your people</h3>
                    <p>Start with yourself or the oldest ancestor you know. A name is enough — dates, places, photos and stories can follow later.</p>
                  </div>
                </div>
                <div className="step-card">
                  <span className="step-number">02</span>
                  <div>
                    <h3>Connect the branches</h3>
                    <p>Right-click any card — or tap its ••• button — to add a partner, child or parent. Already have them in the tree? Link them instead.</p>
                  </div>
                </div>
                <div className="step-card">
                  <span className="step-number">03</span>
                  <div>
                    <h3>Save &amp; share the story</h3>
                    <p>Every change saves automatically on your server. When you are ready, export a high-resolution PNG, a poster PDF or an SVG.</p>
                  </div>
                </div>
              </div>
              <div className="library-empty-cta">
                <button type="button" className="btn btn-primary" onClick={() => setNameDialog({ mode: 'create' })}>
                  <Icon name="plus" size={18} /> Start your first tree
                </button>
                <span>or explore the demo family above — it is fully editable.</span>
              </div>
            </div>
          )}
        </section>
      </main>

      <footer className="library-footer">
        <BrandMark size={22} />
        <span>Rootline — family trees, drawn with care. Every tree is stored privately on this server.</span>
      </footer>

      <input
        ref={fileInputRef}
        type="file"
        accept=".json,application/json"
        className="visually-hidden"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          void handleImportFile(file);
        }}
      />

      {nameDialog && (
        <NameDialog
          mode={nameDialog.mode}
          initialName={nameDialog.mode === 'rename' ? nameDialog.project.name : ''}
          onClose={() => setNameDialog(null)}
          onSubmit={nameDialog.mode === 'create' ? handleCreate : handleRename}
        />
      )}

      {menuFor && (
        <ProjectMenu
          summary={menuFor.project}
          anchor={{ x: menuFor.x, y: menuFor.y }}
          onClose={() => setMenuFor(null)}
          onOpen={() => navigate(`/project/${menuFor.project.id}`)}
          onRename={() => setNameDialog({ mode: 'rename', project: menuFor.project })}
          onDuplicate={() => void handleDuplicate(menuFor.project)}
          onExportBackup={() => void handleExportBackup(menuFor.project)}
          onDelete={() => {
            setDeleteError(null);
            setDeleting(menuFor.project);
          }}
        />
      )}

      {deleting && (
        <ConfirmDialog
          title={`Delete “${deleting.name}”?`}
          message={
            <>
              <p>
                This permanently deletes the family tree and its {deleting.peopleCount}{' '}
                {deleting.peopleCount === 1 ? 'person' : 'people'} from this server. Any PNG, PDF or backup files you
                already downloaded are not affected.
              </p>
              <p className="confirm-note">This cannot be undone.</p>
            </>
          }
          confirmLabel="Delete family tree"
          danger
          busy={deleteBusy}
          error={deleteError}
          onConfirm={() => void handleDeleteConfirm()}
          onClose={() => {
            if (deleteBusy) return;
            setDeleting(null);
            setDeleteError(null);
          }}
        />
      )}

      <Toast toast={toast} onDismiss={dismissToast} />
    </div>
  );
}
