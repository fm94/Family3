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
import { LanguageSwitch } from '../components/LanguageSwitch';
import { Toast, useToast } from '../components/Toast';
import { useI18n } from '../lib/locale';

/* ───────────────────────────── name dialog ─────────────────────────────────── */

interface NameDialogProps {
  mode: 'create' | 'rename';
  initialName?: string;
  onClose: () => void;
  onSubmit: (name: string) => Promise<void>;
}

function NameDialog({ mode, initialName = '', onClose, onSubmit }: NameDialogProps) {
  const { t } = useI18n();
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
      setError(t('library.nameRequired'));
      inputRef.current?.focus();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onSubmit(clean);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('library.genericError'));
      setBusy(false);
    }
  };

  return (
    <Modal
      title={isCreate ? t('library.createDialogTitle') : t('library.renameDialogTitle')}
      eyebrow={isCreate ? t('library.createDialogEyebrow') : t('library.renameDialogEyebrow')}
      subtitle={
        isCreate
          ? t('library.createDialogSubtitle')
          : t('library.renameDialogSubtitle')
      }
      onClose={busy ? () => undefined : onClose}
      size="sm"
      dismissible={!busy}
    >
      <form onSubmit={submit} noValidate>
        <label className="field">
          <span className="field-label">{t('library.nameLabel')}</span>
          <input
            ref={inputRef}
            className="input input--lg"
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              if (error) setError(null);
            }}
            placeholder={t('library.namePlaceholder')}
            maxLength={100}
            autoComplete="off"
            data-autofocus="true"
            disabled={busy}
          />
        </label>
        <p className="field-hint">
          {isCreate ? t('library.createNameHint') : t('library.nameCounter', { count: name.trim().length })}
        </p>
        {error && (
          <p className="form-error" role="alert">
            <Icon name="alert" size={15} /> {error}
          </p>
        )}
        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? <span className="spinner spinner--sm" aria-hidden="true" /> : isCreate ? <Icon name="plus" size={18} /> : <Icon name="check" size={18} />}
            {isCreate ? t('library.createSubmit') : t('library.saveName')}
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
  const { t } = useI18n();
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
    { label: t('library.menuOpen'), icon: 'arrowLeft', action: onOpen },
    { label: t('library.menuRename'), icon: 'pencil', action: onRename },
    { label: t('library.menuDuplicate'), icon: 'copy', action: onDuplicate },
    { label: t('library.menuExportBackup'), icon: 'download', action: onExportBackup },
    { label: t('library.menuDelete'), icon: 'trash', action: onDelete, danger: true },
  ];

  return (
    <div className="menu-layer" onPointerDown={(event) => event.target === event.currentTarget && onClose()}>
      <div
        ref={menuRef}
        className="project-menu"
        role="menu"
        aria-label={t('library.actionsFor', { name: summary.name })}
        style={{ left: position.left, top: position.top, width: WIDTH }}
      >
        <div className="project-menu-head">
          <span className="project-menu-kicker">{t('library.familyTreeKicker')}</span>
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
  const { t, tp } = useI18n();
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
      setLoadError(error instanceof Error ? error.message : t('library.loadFailed'));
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
    showToast(t('library.renamedToast', { name: updated.name }), { tone: 'success' });
  };

  const handleDemo = async () => {
    if (demoBusy) return;
    setDemoBusy(true);
    try {
      const project = await api.createProject({ template: 'demo' });
      navigate(`/project/${project.id}`);
    } catch (error) {
      showToast(error instanceof Error ? error.message : t('library.demoFailed'), { tone: 'error' });
      setDemoBusy(false);
    }
  };

  const handleDuplicate = async (summary: ProjectSummary) => {
    try {
      const copy = await api.duplicateProject(summary.id);
      await loadProjects();
      showToast(t('library.duplicatedToast', { name: copy.name }), { tone: 'success' });
    } catch (error) {
      showToast(error instanceof Error ? error.message : t('library.duplicateFailed'), { tone: 'error' });
    }
  };

  const handleExportBackup = async (summary: ProjectSummary) => {
    try {
      const full = await api.getProject(summary.id);
      const blob = new Blob([`${JSON.stringify(full, null, 2)}\n`], { type: 'application/json' });
      downloadBlob(blob, `${sanitizeFilename(summary.name)}.rootline.json`);
      showToast(t('library.backupDownloaded'), { tone: 'success' });
    } catch (error) {
      showToast(error instanceof Error ? error.message : t('library.backupDownloadFailed'), { tone: 'error' });
    }
  };

  const handleImportFile = async (file: File | undefined) => {
    if (!file || importing) return;
    if (file.size > 30 * 1024 * 1024) {
      showToast(t('library.backupTooLarge'), { tone: 'error' });
      return;
    }
    setImporting(true);
    try {
      const text = await file.text();
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        throw new Error(t('library.invalidJson'));
      }
      const project = await api.importProject(parsed);
      navigate(`/project/${project.id}`);
    } catch (error) {
      showToast(
        error instanceof Error ? error.message : t('library.importFailed'),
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
      showToast(t('library.deletedToast', { name: target.name }), { tone: 'default' });
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : t('library.deleteFailed'));
    } finally {
      setDeleteBusy(false);
    }
  };

  const totalPeople = projects.reduce((sum, project) => sum + project.peopleCount, 0);
  const hasProjects = projects.length > 0;

  return (
    <div className="library-page">
      <header className="library-nav">
        <Link to="/" className="brand-link" aria-label={t('library.homeLabel')}>
          <BrandMark size={38} withWordmark />
        </Link>
        <div className="library-nav-right">
          <LanguageSwitch />
          <span className="privacy-pill">
            <Icon name="cloudCheck" size={16} /> {t('library.privacyPill')}
          </span>
          <button
            type="button"
            className="btn btn-soft btn-small nav-import"
            onClick={() => fileInputRef.current?.click()}
            disabled={importing}
          >
            {importing ? <span className="spinner spinner--sm" aria-hidden="true" /> : <Icon name="upload" size={16} />}
            {importing ? t('library.importing') : t('library.importBackup')}
          </button>
        </div>
      </header>

      <main className="library-main">
        {(loading || hasProjects || Boolean(loadError)) && (
          <section className="library-welcome">
            <div className="library-welcome-copy">
              <p className="eyebrow">{t('library.welcomeEyebrow')}</p>
              <h1 id="library-heading">
                {loading ? t('library.openingArchive') : hasProjects ? t('library.archivesTitle') : t('library.emptyTitle')}
              </h1>
              {!loading && hasProjects && (
                <p className="library-welcome-sub">
                  {t('library.welcomeSummary', {
                    trees: tp('library.treeCount', projects.length),
                    people: tp('library.peopleCount', totalPeople),
                  })}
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
                  <Icon name="plus" size={19} /> {t('library.newTree')}
                </button>
                <button
                  type="button"
                  className="btn btn-soft btn-lg"
                  onClick={() => void handleDemo()}
                  disabled={demoBusy}
                >
                  {demoBusy ? <span className="spinner spinner--sm" aria-hidden="true" /> : <Icon name="sparkles" size={18} />}
                  {demoBusy ? t('library.buildingDemo') : t('library.demoFamily')}
                </button>
              </div>
            )}
          </section>
        )}

        {!loading && !hasProjects && !loadError && (
          <section className="hero">
            <div className="hero-copy">
              <p className="eyebrow">{t('library.heroEyebrow')}</p>
              <h1>
                {t('library.heroTitleLead')} <em>{t('library.heroTitleEm')}</em>
              </h1>
              <p className="hero-sub">
                {t('library.heroSub')}
              </p>
              <div className="hero-actions">
                <button type="button" className="btn btn-primary btn-lg" onClick={() => setNameDialog({ mode: 'create' })}>
                  <Icon name="plus" size={19} /> {t('library.newTree')}
                </button>
                <button type="button" className="btn btn-soft btn-lg" onClick={() => void handleDemo()} disabled={demoBusy}>
                  {demoBusy ? <span className="spinner spinner--sm" aria-hidden="true" /> : <Icon name="sparkles" size={18} />}
                  {demoBusy ? t('library.buildingDemo') : t('library.exploreDemo')}
                </button>
                <button
                  type="button"
                  className="text-btn hero-import"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={importing}
                >
                  <Icon name="upload" size={15} /> {t('library.importJsonBackup')}
                </button>
              </div>
            </div>

            <div className="hero-art" aria-hidden="true">
              <div className="hero-board">
                <div className="hero-board-head">
                  <span className="hero-board-kicker">{t('library.sampleArchive')}</span>
                  <strong>The Marchetti–Novák Family</strong>
                  <span className="hero-board-meta">{t('library.heroBoardMeta', { count: demoCount })}</span>
                </div>
                <div className="hero-board-canvas">
                  <MiniPreview preview={demoPreview} />
                </div>
                <div className="hero-board-foot">
                  <span className="tag tag--living">
                    <i /> {t('library.tagLiving')}
                  </span>
                  <span className="tag tag--deceased">
                    <i /> {t('library.tagDeceased')}
                  </span>
                  <span className="tag">PNG · PDF · SVG</span>
                </div>
              </div>
              <div className="hero-stamp">
                <BrandMark size={38} />
                <span>
                  {t('library.stampLine1')}
                  <br />
                  {t('library.stampLine2')}
                </span>
              </div>
            </div>
          </section>
        )}

        <section
          className={hasProjects || loading ? 'library-section library-section--grid' : 'library-section'}
          aria-label={t('library.archivesSectionLabel')}
        >
          {!hasProjects && !loading && !loadError && (
            <div className="section-head">
              <div>
                <p className="eyebrow">{t('library.yourTreesEyebrow')}</p>
                <h2>{t('library.firstTreeTitle')}</h2>
              </div>
            </div>
          )}

          {loading ? (
            <div className="project-grid" aria-label={t('library.loadingTrees')} aria-busy="true">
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
                <h3>{t('library.loadErrorTitle')}</h3>
                <p>{loadError}</p>
              </div>
              <button type="button" className="btn btn-primary" onClick={() => void loadProjects(true)}>
                <Icon name="refresh" size={17} /> {t('common.retry')}
              </button>
            </div>
          ) : hasProjects ? (
            <>
              {loadError && (
                <div className="library-banner" role="alert">
                  <Icon name="alert" size={16} /> {loadError}
                  <button type="button" className="text-btn" onClick={() => void loadProjects()}>
                    {t('library.retry')}
                  </button>
                </div>
              )}
              <div className="project-grid">
                {projects.map((project) => (
                  <article className="project-card" key={project.id}>
                    <Link
                      to={`/project/${project.id}`}
                      className="project-cover"
                      aria-label={t('library.openProject', { name: project.name })}
                    >
                      <MiniPreview preview={project.preview} />
                      <span className="project-cover-cta">
                        {t('library.openTree')} <Icon name="chevronRight" size={15} />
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
                          aria-label={t('library.actionsFor', { name: project.name })}
                          onClick={(event) => {
                            const rect = event.currentTarget.getBoundingClientRect();
                            setMenuFor({ project, x: rect.right, y: rect.bottom + 6 });
                          }}
                        >
                          <Icon name="moreHorizontal" size={20} />
                        </button>
                      </div>
                      <p className={`project-desc ${project.description ? '' : 'project-desc--empty'}`}>
                        {project.description || t('library.noDescription')}
                      </p>
                      <div className="project-meta">
                        <span title={t('library.peopleInTreeTitle')}>
                          <Icon name="user" size={14} /> {tp('library.peopleCount', project.peopleCount)}
                        </span>
                        <span title={t('library.generationsTitle')}>
                          <Icon name="sprout" size={14} /> {tp('library.generationCount', project.generations)}
                        </span>
                        <span
                          className="project-edited"
                          title={t('library.lastEditedTitle', { date: new Date(project.updatedAt).toLocaleString() })}
                        >
                          {project.peopleCount === 0 ? t('library.newPrefix') : ''}{t('library.editedAgo', { relative: formatRelative(project.updatedAt) })}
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
                    <h3>{t('library.step1Title')}</h3>
                    <p>{t('library.step1Body')}</p>
                  </div>
                </div>
                <div className="step-card">
                  <span className="step-number">02</span>
                  <div>
                    <h3>{t('library.step2Title')}</h3>
                    <p>{t('library.step2Body')}</p>
                  </div>
                </div>
                <div className="step-card">
                  <span className="step-number">03</span>
                  <div>
                    <h3>{t('library.step3Title')}</h3>
                    <p>{t('library.step3Body')}</p>
                  </div>
                </div>
              </div>
              <div className="library-empty-cta">
                <button type="button" className="btn btn-primary" onClick={() => setNameDialog({ mode: 'create' })}>
                  <Icon name="plus" size={18} /> {t('library.startFirstTree')}
                </button>
                <span>{t('library.emptyDemoHint')}</span>
              </div>
            </div>
          )}
        </section>
      </main>

      <footer className="library-footer">
        <BrandMark size={22} />
        <span>{t('library.footer')}</span>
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
          title={t('library.deleteTitle', { name: deleting.name })}
          message={
            <>
              <p>{t('library.deleteBody', { people: tp('library.peopleCount', deleting.peopleCount) })}</p>
              <p className="confirm-note">{t('library.irreversible')}</p>
            </>
          }
          confirmLabel={t('library.deleteConfirm')}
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