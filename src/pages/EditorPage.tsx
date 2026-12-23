import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Link, useBlocker, useNavigate, useParams } from 'react-router-dom';
import type { FamilyProject, RelationKind } from '../shared/types';
import { displayName, shortName } from '../shared/model';
import { formatClock } from '../shared/dates';
import {
  LAYOUT_MODES,
  buildLayout,
  layoutTopologyKey,
  type FamilyLayout,
  type LayoutMode,
} from '../shared/layout';
import { renderTreeSvg } from '../shared/render';
import {
  collapsedKeysHiding,
  expandFamilies,
  familyToggles,
  hiddenPeopleFor,
  toggleCollapsedFamily,
  visibleProject,
} from '../shared/collapse';
import {
  addChild,
  addChildren,
  addParent,
  addPartner,
  addStandalonePerson,
  deletePerson,
  getParents,
  linkChild,
  linkParent,
  linkPartner,
  ModelError,
  renameProject,
  unlinkChild,
  unlinkPartner,
  updatePerson,
} from '../shared/ops';
import { ApiError, api } from '../lib/api';
import { useEditorStore } from '../lib/useEditorStore';
import { useMediaQuery } from '../lib/useMediaQuery';
import { TreeCanvas, type TreeCanvasHandle } from '../components/TreeCanvas';
import { BrandMark } from '../components/BrandMark';
import { Icon } from '../components/Icon';
import { Toast, useToast } from '../components/Toast';
import { Inspector } from '../components/Inspector';
import { PersonMenu } from '../components/PersonMenu';
import { AddRelationModal, type AddKind, type AddPayload } from '../components/AddRelationModal';
import { ExportModal } from '../components/ExportModal';
import { SearchBox } from '../components/SearchBox';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { HelpModal } from '../components/HelpModal';
import { ConflictModal } from '../components/ConflictModal';
import type { ExportResult } from '../lib/exportClient';

const PANEL_INSET = 418;

/* ───────────────────────────── tiny helpers ────────────────────────────────── */

function TitleEditor({
  name,
  onRename,
}: {
  name: string;
  onRename: (value: string) => void;
}) {
  const [draft, setDraft] = useState(name);
  const focusedRef = useRef(false);

  useEffect(() => {
    if (!focusedRef.current) setDraft(name);
  }, [name]);

  return (
    <input
      className="title-input"
      value={draft}
      onChange={(event) => {
        const next = event.target.value;
        setDraft(next);
        if (next.trim()) onRename(next);
      }}
      onFocus={() => {
        focusedRef.current = true;
      }}
      onBlur={() => {
        focusedRef.current = false;
        const clean = draft.trim().slice(0, 100) || 'Untitled family';
        setDraft(clean);
        onRename(clean);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur();
      }}
      placeholder="Untitled family"
      aria-label="Family tree name"
      maxLength={100}
      spellCheck={false}
      autoComplete="off"
    />
  );
}

function EmptyTreeArt() {
  return (
    <svg className="empty-art" width="300" height="158" viewBox="0 0 300 158" aria-hidden="true">
      <ellipse cx="150" cy="80" rx="140" ry="72" fill="#EFE6D8" opacity="0.65" />
      <ellipse cx="150" cy="82" rx="100" ry="50" fill="#F7F1E7" />
      <path d="M150 58V76M92 76H208M92 76V92M208 76V92" fill="none" stroke="#B7A996" strokeWidth="2" strokeLinecap="round" />
      <g transform="translate(104 18)">
        <rect width="92" height="40" rx="11" fill="#FFFFFF" stroke="#D6E7DC" />
        <rect x="2" y="9" width="3" height="22" rx="1.5" fill="#2E8B68" />
        <circle cx="20" cy="20" r="10" fill="#EAF6F0" />
        <text x="20" y="24" textAnchor="middle" fontFamily="Georgia, serif" fontSize="9" fontWeight="700" fill="#1E6B4F">EM</text>
        <rect x="36" y="11" width="40" height="6" rx="3" fill="#D9D2C7" />
        <rect x="36" y="22" width="26" height="5" rx="2.5" fill="#EAE4DA" />
      </g>
      <g transform="translate(42 92)">
        <rect width="96" height="42" rx="11" fill="#FFFFFF" stroke="#EBD4CF" />
        <rect x="2" y="9" width="3" height="24" rx="1.5" fill="#B4524F" />
        <circle cx="21" cy="21" r="10.5" fill="#FBEEEB" />
        <text x="21" y="25" textAnchor="middle" fontFamily="Georgia, serif" fontSize="9" fontWeight="700" fill="#8E3C3A">GB</text>
        <rect x="38" y="12" width="42" height="6" rx="3" fill="#D9D2C7" />
        <rect x="38" y="23" width="28" height="5" rx="2.5" fill="#EAE4DA" />
      </g>
      <g transform="translate(162 92)">
        <rect width="96" height="42" rx="11" fill="#FFFFFF" stroke="#D6E7DC" />
        <rect x="2" y="9" width="3" height="24" rx="1.5" fill="#2E8B68" />
        <circle cx="21" cy="21" r="10.5" fill="#EAF6F0" />
        <text x="21" y="25" textAnchor="middle" fontFamily="Georgia, serif" fontSize="9" fontWeight="700" fill="#1E6B4F">AR</text>
        <rect x="38" y="12" width="42" height="6" rx="3" fill="#D9D2C7" />
        <rect x="38" y="23" width="28" height="5" rx="2.5" fill="#EAE4DA" />
      </g>
      <g transform="translate(236 30) rotate(12)">
        <circle cx="12" cy="12" r="12" fill="#1F3A32" />
        <path d="M12 6v12M6 12h12" stroke="#F7F2E8" strokeWidth="2" strokeLinecap="round" />
      </g>
      <circle cx="46" cy="40" r="4" fill="#EAC58B" opacity="0.8" />
      <circle cx="258" cy="112" r="3" fill="#EAC58B" opacity="0.7" />
    </svg>
  );
}

function EditorLoading() {
  return (
    <div className="editor-root">
      <header className="topbar topbar--ghost">
        <div className="topbar-left">
          <BrandMark size={34} withWordmark />
        </div>
      </header>
      <div className="editor-loading" role="status" aria-live="polite">
        <div className="loading-paper">
          <span className="spinner" aria-hidden="true" />
          <p>Opening your family archive…</p>
        </div>
      </div>
    </div>
  );
}

function EditorProblem({
  kind,
  message,
  onRetry,
}: {
  kind: 'missing' | 'error';
  message?: string;
  onRetry?: () => void;
}) {
  return (
    <div className="problem-page">
      <div className="problem-card">
        <BrandMark size={46} />
        <p className="eyebrow">{kind === 'missing' ? 'NOT IN THE ARCHIVE' : 'SOMETHING WENT WRONG'}</p>
        <h1>{kind === 'missing' ? 'We couldn’t find that family tree' : 'This tree could not be opened'}</h1>
        <p>
          {kind === 'missing'
            ? 'It may have been deleted, or the link is incomplete. Your other projects are safe in the library.'
            : message || 'The server did not answer as expected. Check that it is running and try again.'}
        </p>
        <div className="problem-actions">
          {onRetry && (
            <button type="button" className="btn btn-primary" onClick={onRetry}>
              <Icon name="refresh" size={18} /> Try again
            </button>
          )}
          <Link to="/" className="btn btn-soft">
            <Icon name="arrowLeft" size={18} /> Back to projects
          </Link>
        </div>
      </div>
    </div>
  );
}

/* ───────────────────────────── confirm state ───────────────────────────────── */

type ConfirmSpec =
  | { kind: 'delete'; personId: string; name: string }
  | {
      kind: 'unlink-partner';
      personId: string;
      unionId: string;
      anchorName: string;
      partnerName: string;
      childCount: number;
    }
  | { kind: 'unlink-single'; personId: string; unionId: string; anchorName: string; childCount: number }
  | { kind: 'unlink-parents'; personId: string; name: string; parentNames: string };

type ModalState =
  | { kind: 'add'; addKind: AddKind; anchorId?: string }
  | { kind: 'export' }
  | { kind: 'help' }
  | null;

interface FocusRequest {
  personId: string;
  zoom?: number;
  animate: boolean;
  nonce: number;
}

/* ───────────────────────────── editor ─────────────────────────────────────── */

function Editor({ initialProject }: { initialProject: FamilyProject }) {
  const navigate = useNavigate();
  const store = useEditorStore(initialProject.id, initialProject);
  const project = store.project;
  const saveInfo = store.saveInfo;
  const { toast, show: showToast, dismiss: dismissToast } = useToast();
  const isDesktop = useMediaQuery('(min-width: 961px)');

  /* Save-on-navigate: any link, browser Back or swipe that would leave a dirty editor
     is held until the latest changes are safely on the server. */
  const allowLeaveRef = useRef(false);
  const dirtyRef = useRef(false);
  dirtyRef.current =
    saveInfo.state === 'dirty' ||
    saveInfo.state === 'saving' ||
    saveInfo.state === 'error' ||
    saveInfo.state === 'conflict';
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      !allowLeaveRef.current && currentLocation.pathname !== nextLocation.pathname && dirtyRef.current,
  );
  const flushSaveRef = useRef(store.flushSave);
  flushSaveRef.current = store.flushSave;

  const treeRef = useRef<TreeCanvasHandle>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedUnionId, setSelectedUnionId] = useState<string | null>(null);
  const selectedIdRef = useRef<string | null>(null);
  selectedIdRef.current = selectedId;

  const [menu, setMenu] = useState<{ personId: string; x: number; y: number } | null>(null);
  const [modal, setModal] = useState<ModalState>(null);
  const [confirm, setConfirm] = useState<ConfirmSpec | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [focusRequest, setFocusRequest] = useState<FocusRequest | null>(null);

  const [layoutMode, setLayoutMode] = useState<LayoutMode>(readStoredLayoutMode);
  const activeLayoutMode = LAYOUT_MODES.find((option) => option.id === layoutMode) ?? LAYOUT_MODES[0];

  /* Layout only depends on family topology and the chosen arrangement mode, so typing names
     never re-runs it. Folded families are cut out of the project the diagram is built from, so
     the remaining families close up and the whole tree is laid out again. */
  const foldedSignature = (project.collapsedFamilies ?? []).join('|');
  const viewProject = useMemo(() => visibleProject(project), [project, foldedSignature]);
  const viewTopologyKey = layoutTopologyKey(viewProject);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const layout: FamilyLayout = useMemo(
    () => buildLayout(viewProject, layoutMode),
    [viewTopologyKey, foldedSignature, layoutMode],
  );
  const toggles = useMemo(() => familyToggles(project, layout), [project, layout, foldedSignature]);
  const hiddenCount = project.people.length - viewProject.people.length;
  const svg = useMemo(
    () =>
      layout.empty
        ? ''
        : renderTreeSvg(viewProject, layout, {
            interactive: true,
            selectedId,
            selectedUnionId,
            familyToggles: toggles,
          }),
    [viewProject, layout, selectedId, selectedUnionId, toggles],
  );

  const selectedPerson = selectedId ? viewProject.people.find((person) => person.id === selectedId) ?? null : null;
  const selectedLink = useMemo(() => {
    if (!selectedUnionId) return null;
    const union = layout.unions.find((item) => item.id === selectedUnionId);
    if (!union) return null;
    const nameOf = (id: string) => {
      const person = viewProject.people.find((item) => item.id === id);
      return person ? displayName(person) : 'Unknown';
    };
    const partners = union.partners.map(nameOf);
    const children = union.children.map(nameOf);
    const shown = children.slice(0, 3);
    const more = children.length - shown.length;
    return {
      title: partners.join(' & '),
      detail:
        children.length === 0
          ? 'Partners'
          : `Parent of ${shown.join(', ')}${more > 0 ? ` +${more} more` : ''}`,
    };
  }, [layout, viewProject.people, selectedUnionId]);
  const selectedLinkRef = useRef<typeof selectedLink>(null);
  selectedLinkRef.current = selectedLink;
  const menuPerson = menu ? viewProject.people.find((person) => person.id === menu.personId) ?? null : null;
  const fitRightInset = isDesktop && selectedPerson ? PANEL_INSET : 0;

  const peopleCount = viewProject.people.length;
  const livingCount = viewProject.people.filter((person) => !person.deceased).length;
  const deceasedCount = peopleCount - livingCount;
  const generations = layout.empty ? 0 : layout.maxLevel + 1;

  /* Keep selection/menu valid after undo, delete, folding a branch, or loading another version. */
  useEffect(() => {
    if (selectedId && !layout.people.has(selectedId)) setSelectedId(null);
    if (selectedUnionId && !layout.unions.some((union) => union.id === selectedUnionId)) setSelectedUnionId(null);
    if (menu && !layout.people.has(menu.personId)) setMenu(null);
  }, [selectedId, selectedUnionId, layout, menu]);

  /* Execute focus requests once the new layout has rendered. */
  useEffect(() => {
    if (!focusRequest) return;
    const timer = window.setTimeout(() => {
      treeRef.current?.centerOn(focusRequest.personId, {
        zoom: focusRequest.zoom,
        rightInset: isDesktop ? PANEL_INSET : 0,
        animate: focusRequest.animate,
      });
    }, 45);
    return () => window.clearTimeout(timer);
  }, [focusRequest, isDesktop]);

  /* Changing mode rearranges every card — fit the new arrangement cleanly on screen once. */
  const lastLayoutModeRef = useRef(layoutMode);
  useEffect(() => {
    if (lastLayoutModeRef.current === layoutMode) return;
    lastLayoutModeRef.current = layoutMode;
    const timer = window.setTimeout(() => {
      treeRef.current?.fit({
        rightInset: isDesktop && selectedIdRef.current ? PANEL_INSET : 0,
        animate: true,
        minZoom: 0,
      });
    }, 55);
    return () => window.clearTimeout(timer);
  }, [layoutMode, isDesktop]);

  /* Folding or unfolding a branch regenerates the tree — bring the new arrangement into view. */
  const lastFoldedSignatureRef = useRef(foldedSignature);
  useEffect(() => {
    if (lastFoldedSignatureRef.current === foldedSignature) return;
    lastFoldedSignatureRef.current = foldedSignature;
    const timer = window.setTimeout(() => {
      treeRef.current?.fit({
        rightInset: isDesktop && selectedIdRef.current ? PANEL_INSET : 0,
        animate: true,
        minZoom: 0,
      });
    }, 55);
    return () => window.clearTimeout(timer);
  }, [foldedSignature, isDesktop]);

  const handleShowAllFamilies = useCallback(() => {
    if ((store.projectRef.current.collapsedFamilies ?? []).length === 0) return;
    store.mutate((current) => ({ ...current, collapsedFamilies: [] }));
    showToast('All folded branches are shown again.', { tone: 'success' });
  }, [store, showToast]);

  const changeLayoutMode = (next: LayoutMode): void => {
    setLayoutMode(next);
    try {
      window.localStorage.setItem(LAYOUT_MODE_STORAGE_KEY, next);
    } catch {
      // Storage is optional; the mode still applies for this session.
    }
  };

  /* Resolve a blocked navigation: save first, then continue (or stay and show the error). */
  useEffect(() => {
    if (blocker.state !== 'blocked') return;
    const blocked = blocker;
    let cancelled = false;
    void (async () => {
      const ok = await flushSaveRef.current();
      if (cancelled) return;
      if (ok) {
        allowLeaveRef.current = true;
        blocked.proceed();
      } else {
        blocked.reset();
      }
    })();
    return () => {
      cancelled = true;
    };
    // Only run when the blocker enters the "blocked" state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blocker.state]);

  const selectPerson = useCallback(
    (personId: string, options: { center?: boolean; zoom?: number; animate?: boolean } = {}) => {
      // A person picked from search or the inspector may sit in a folded branch: open it first.
      const hiding = collapsedKeysHiding(store.projectRef.current, personId);
      if (hiding.length > 0) store.mutate((current) => expandFamilies(current, hiding));
      setMenu(null);
      setSelectedUnionId(null);
      setSelectedId(personId);
      if (options.center) {
        setFocusRequest({
          personId,
          zoom: options.zoom,
          animate: options.animate ?? true,
          nonce: Date.now() + Math.random(),
        });
      }
    },
    [store],
  );

  const handleRename = useCallback(
    (value: string) => {
      const clean = value.trim().slice(0, 100) || 'Untitled family';
      if (clean === store.projectRef.current.name) return;
      store.mutate((current) => renameProject(current, clean), 'project-title');
    },
    [store],
  );

  const handleCanvasSelect = useCallback(
    (personId: string) => {
      setSearchOpen(false);
      selectPerson(personId, { center: isDesktop, animate: true });
    },
    [isDesktop, selectPerson],
  );

  const handleSearchPick = useCallback(
    (personId: string) => {
      setSearchOpen(false);
      selectPerson(personId, { center: true, zoom: 1, animate: true });
    },
    [selectPerson],
  );

  const handleSelectFromInspector = useCallback(
    (personId: string) => {
      selectPerson(personId, { center: isDesktop, animate: true });
    },
    [isDesktop, selectPerson],
  );

  const handleDoubleClickPerson = useCallback(
    (personId: string) => {
      treeRef.current?.centerOn(personId, {
        zoom: Math.max(treeRef.current.getZoom(), 1),
        rightInset: isDesktop && selectedIdRef.current ? PANEL_INSET : 0,
        animate: true,
      });
    },
    [isDesktop],
  );

  const closeMenu = useCallback(() => setMenu(null), []);

  const handleOpenMenu = useCallback((personId: string, anchor: { x: number; y: number }) => {
    setMenu({ personId, x: anchor.x, y: anchor.y });
  }, []);

  const handleBackgroundClick = useCallback(() => {
    setMenu(null);
    setSelectedId(null);
    setSelectedUnionId(null);
  }, []);

  const handleUnionSelect = useCallback((unionId: string) => {
    setMenu(null);
    setSearchOpen(false);
    setSelectedId(null);
    setSelectedUnionId(unionId);
  }, []);

  const handleToggleFamily = useCallback(
    (familyKey: string) => {
      const current = store.projectRef.current;
      const folding = !(current.collapsedFamilies ?? []).includes(familyKey);
      const hidden = folding ? hiddenPeopleFor(current, [familyKey]).size : 0;
      store.mutate((projectNow) => toggleCollapsedFamily(projectNow, familyKey));
      setMenu(null);
      setSelectedUnionId(null);
      if (folding) {
        showToast(
          hidden > 0
            ? `Folded ${hidden} ${hidden === 1 ? 'person' : 'people'} away — the tree was redrawn.`
            : 'Branch folded — the tree was redrawn.',
          { tone: 'success' },
        );
      } else {
        showToast('Branch shown again.', { tone: 'success' });
      }
    },
    [store, showToast],
  );

  const openAdd = useCallback((addKind: AddKind, anchorId?: string) => {
    setMenu(null);
    setSearchOpen(false);
    setModal({ kind: 'add', addKind, anchorId });
  }, []);

  /* ── Adding & linking people ─────────────────────────────────────────────── */

  const finishAdd = useCallback(
    (personId: string, message: string) => {
      setModal(null);
      setMenu(null);
      setSearchOpen(false);
      const currentZoom = treeRef.current?.getZoom() ?? 1;
      const zoom = currentZoom < 0.9 ? 0.95 : Math.min(currentZoom, 1.25);
      setSelectedUnionId(null);
      setSelectedId(personId);
      setFocusRequest({ personId, zoom, animate: true, nonce: Date.now() + Math.random() });
      showToast(message, { tone: 'success' });
    },
    [showToast],
  );

  const handleAddSubmit = useCallback(
    (anchorId: string | undefined, payload: AddPayload): string | null => {
      const current = store.projectRef.current;
      if (payload.kind !== 'standalone' && !anchorId) return 'Missing the person this should be attached to.';
      try {
        let next: FamilyProject;
        let resultPersonId: string;
        let addedChildren = 0;
        const anchor = anchorId ? current.people.find((person) => person.id === anchorId) : undefined;

        if (payload.mode === 'new') {
          const inputs = payload.inputs;
          if (inputs.length === 0) return 'Add at least one person.';
          if (payload.kind === 'standalone') {
            const result = addStandalonePerson(current, inputs[0]);
            next = result.project;
            resultPersonId = result.personId;
          } else if (payload.kind === 'partner') {
            const result = addPartner(current, anchorId as string, inputs[0]);
            next = result.project;
            resultPersonId = result.personId;
          } else if (payload.kind === 'child') {
            if (inputs.length > 1) {
              const result = addChildren(current, anchorId as string, payload.otherParentId, inputs);
              next = result.project;
              resultPersonId = result.personIds[0];
              addedChildren = result.personIds.length;
            } else {
              const result = addChild(current, anchorId as string, payload.otherParentId, inputs[0]);
              next = result.project;
              resultPersonId = result.personId;
            }
          } else {
            const result = addParent(current, anchorId as string, inputs[0]);
            next = result.project;
            resultPersonId = result.personId;
          }
        } else {
          if (payload.kind === 'partner') {
            next = linkPartner(current, anchorId as string, payload.existingId).project;
          } else if (payload.kind === 'child') {
            next = linkChild(current, anchorId as string, payload.otherParentId, payload.existingId).project;
          } else {
            next = linkParent(current, anchorId as string, payload.existingId).project;
          }
          resultPersonId = payload.existingId;
        }

        store.commit(next);
        const added = next.people.find((person) => person.id === resultPersonId);
        const addedName = added ? displayName(added) : 'Person';
        let message: string;
        if (payload.mode === 'link') {
          message = `Linked ${addedName} as ${payload.kind === 'partner' ? 'partner' : payload.kind === 'child' ? 'child' : 'parent'}.`;
        } else if (payload.kind === 'standalone') {
          message = peopleCount === 0 ? `${addedName} is the first branch of this tree.` : `Added ${addedName}.`;
        } else if (payload.kind === 'child' && addedChildren > 1) {
          message = `Added ${addedChildren} children to ${anchor ? shortName(anchor) : 'the family'}.`;
        } else {
          message = `Added ${addedName} as ${payload.kind === 'partner' ? `${anchor ? shortName(anchor) : 'a'}'s partner` : payload.kind}.`;
        }
        finishAdd(resultPersonId, message);
        return null;
      } catch (error) {
        if (error instanceof ModelError) return error.message;
        return error instanceof Error ? error.message : 'Could not complete that change.';
      }
    },
    [store, finishAdd, peopleCount],
  );

  /* ── Save controls ───────────────────────────────────────────────────────── */

  const handleManualSave = useCallback(async () => {
    const state = store.saveInfo.state;
    if (state === 'saved' || state === 'saving' || state === 'conflict') return;
    const ok = await store.saveNow();
    if (ok) {
      showToast('All changes saved.', { tone: 'success' });
    } else {
      showToast('Saving failed — your changes are still here. Use the save status above the tree to retry.', { tone: 'error' });
    }
  }, [showToast, store]);

  const handleBack = useCallback(async () => {
    const ok = await store.flushSave();
    if (ok) {
      allowLeaveRef.current = true;
      navigate('/');
    } else {
      showToast('Your latest changes could not be saved yet. Please resolve the save status, then try again.', { tone: 'error' });
    }
  }, [navigate, showToast, store]);

  /* ── Undo / redo ─────────────────────────────────────────────────────────── */

  const handleUndo = useCallback(() => {
    store.undo();
  }, [store]);

  const handleRedo = useCallback(() => {
    store.redo();
  }, [store]);

  /* ── Delete & unlink confirmations ───────────────────────────────────────── */

  const announceUndoable = useCallback(
    (message: string, targetDepth: number) => {
      showToast(message, {
        actionLabel: 'Undo',
        onAction: () => {
          if (store.historyDepthRef.current === targetDepth) {
            store.undo();
            showToast('Undone.', { tone: 'success' });
          } else {
            showToast('Newer edits happened after that action — use the Undo button to step back safely.', { tone: 'error' });
          }
        },
      });
    },
    [showToast, store],
  );

  const executeConfirm = useCallback(() => {
    if (!confirm) return;
    const current = store.projectRef.current;
    const targetDepth = store.historyDepthRef.current + 1;
    try {
      if (confirm.kind === 'delete') {
        store.commit(deletePerson(current, confirm.personId));
        if (selectedIdRef.current === confirm.personId) setSelectedId(null);
        setMenu(null);
        setConfirm(null);
        announceUndoable(`${confirm.name} was removed from the tree.`, targetDepth);
      } else if (confirm.kind === 'unlink-partner') {
        store.commit(unlinkPartner(current, confirm.unionId, confirm.personId).project);
        setConfirm(null);
        announceUndoable(
          confirm.childCount > 0
            ? `${confirm.anchorName} and ${confirm.partnerName} are no longer linked as partners; the children stay with ${confirm.partnerName}.`
            : `${confirm.anchorName} and ${confirm.partnerName} are no longer linked as partners.`,
          targetDepth,
        );
      } else if (confirm.kind === 'unlink-single') {
        store.commit(unlinkPartner(current, confirm.unionId, confirm.personId).project);
        setConfirm(null);
        announceUndoable(`The single-parent family around ${confirm.anchorName} was removed.`, targetDepth);
      } else {
        store.commit(unlinkChild(current, confirm.personId).project);
        setConfirm(null);
        announceUndoable(`${confirm.name} is no longer linked to their parents.`, targetDepth);
      }
    } catch (error) {
      setConfirm(null);
      showToast(error instanceof Error ? error.message : 'Could not complete that change.', { tone: 'error' });
    }
  }, [announceUndoable, confirm, showToast, store]);

  /* ── Conflict resolution ─────────────────────────────────────────────────── */

  const handleConflictReload = useCallback(() => {
    store.resolveConflictReload();
    showToast('Loaded the latest saved version.', { tone: 'success' });
  }, [showToast, store]);

  const handleConflictOverwrite = useCallback(() => store.resolveConflictOverwrite(), [store]);

  const handleConflictSaveCopy = useCallback(
    async (name: string) => {
      const local = store.projectRef.current;
      const copy = await api.importProject({ ...local, name });
      allowLeaveRef.current = true;
      navigate(`/project/${copy.id}`);
    },
    [navigate, store],
  );

  /* ── Keyboard shortcuts ──────────────────────────────────────────────────── */

  const anyModalOpen = Boolean(modal || confirm || store.conflict);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing =
        target !== null &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      const mod = event.metaKey || event.ctrlKey;
      const key = event.key.toLowerCase();

      if (mod && key === 's') {
        event.preventDefault();
        if (!anyModalOpen) void handleManualSave();
        return;
      }
      if (anyModalOpen) return;
      if (mod && key === 'z') {
        if (typing) return;
        event.preventDefault();
        if (event.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if (mod && key === 'y') {
        if (typing) return;
        event.preventDefault();
        handleRedo();
        return;
      }
      if (typing || mod || event.altKey) return;
      if (key === 'escape') {
        if (selectedLinkRef.current || selectedIdRef.current) {
          setMenu(null);
          setSelectedId(null);
          setSelectedUnionId(null);
        }
        return;
      }
      if (key === 'f') {
        event.preventDefault();
        treeRef.current?.fit({ rightInset: fitRightInset, animate: true });
      } else if (key === '+' || key === '=') {
        event.preventDefault();
        treeRef.current?.zoomBy(1.25);
      } else if (key === '-' || key === '_') {
        event.preventDefault();
        treeRef.current?.zoomBy(1 / 1.25);
      } else if (key === '?' || key === '/') {
        event.preventDefault();
        setModal({ kind: 'help' });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [anyModalOpen, fitRightInset, handleManualSave, handleRedo, handleUndo]);

  /* ── Derived display bits ────────────────────────────────────────────────── */

  let saveLabel: string;
  let saveTitle: string;
  let saveIcon: ReactNode;
  if (saveInfo.state === 'saved') {
    saveLabel = saveInfo.lastSavedAt ? `Saved ${formatClock(saveInfo.lastSavedAt)}` : 'Saved';
    saveTitle = 'All changes are saved on your server';
    saveIcon = <Icon name="check" size={13} strokeWidth={2.3} />;
  } else if (saveInfo.state === 'dirty') {
    saveLabel = 'Unsaved changes · Save now';
    saveTitle = 'Save now (Ctrl/⌘ S) — changes also save automatically';
    saveIcon = <span className="save-dot" />;
  } else if (saveInfo.state === 'saving') {
    saveLabel = 'Saving…';
    saveTitle = 'Saving to your server';
    saveIcon = <span className="spinner spinner--xs" aria-hidden="true" />;
  } else if (saveInfo.state === 'conflict') {
    saveLabel = 'Save conflict · Resolve';
    saveTitle = 'Resolve the save conflict';
    saveIcon = <Icon name="alert" size={13} />;
  } else {
    saveLabel = 'Save failed · Retry';
    saveTitle = saveInfo.error || 'Saving failed — click to retry';
    saveIcon = <Icon name="alert" size={13} />;
  }

  let confirmDialog: ReactNode = null;
  if (confirm) {
    let title = '';
    let message: ReactNode = null;
    let confirmLabel = 'Confirm';
    if (confirm.kind === 'delete') {
      title = `Delete ${confirm.name}?`;
      message = (
        <>
          <p>
            This removes <strong>{confirm.name}</strong> from the tree and every relationship they are part of.
            Relatives stay in the family — children remain linked to their other parent where possible.
          </p>
          <p className="confirm-note">You can undo this straight afterwards.</p>
        </>
      );
      confirmLabel = 'Delete person';
    } else if (confirm.kind === 'unlink-partner') {
      title = 'Unlink this partner?';
      message = (
        <>
          <p>
            <strong>{confirm.anchorName}</strong> and <strong>{confirm.partnerName}</strong> will no longer be shown
            as partners. Both people stay in the tree.
          </p>
          {confirm.childCount > 0 && (
            <p>
              Their {confirm.childCount === 1 ? 'child stays' : `${confirm.childCount} children stay`} linked to{' '}
              <strong>{confirm.partnerName}</strong> as a single parent. Nothing is deleted.
            </p>
          )}
          <p className="confirm-note">You can undo this straight afterwards.</p>
        </>
      );
      confirmLabel = 'Unlink partner';
    } else if (confirm.kind === 'unlink-single') {
      title = 'Remove this single-parent family?';
      message = (
        <>
          <p>
            This removes the single-parent family connecting <strong>{confirm.anchorName}</strong> and{' '}
            {confirm.childCount === 1 ? 'their child' : `their ${confirm.childCount} children`}. Everyone stays in the
            tree, but {confirm.childCount === 1 ? 'the child' : 'the children'} will no longer be shown as children of{' '}
            {confirm.anchorName}.
          </p>
          <p className="confirm-note">You can undo this straight afterwards.</p>
        </>
      );
      confirmLabel = 'Remove family';
    } else {
      title = `Unlink ${confirm.name} from their parents?`;
      message = (
        <>
          <p>
            <strong>{confirm.name}</strong> will no longer be shown as the child of{' '}
            <strong>{confirm.parentNames}</strong>. {confirm.name} — and any partner or children they have — stay
            exactly as they are.
          </p>
          <p className="confirm-note">You can undo this straight afterwards.</p>
        </>
      );
      confirmLabel = 'Unlink parents';
    }
    confirmDialog = (
      <ConfirmDialog
        title={title}
        message={message}
        confirmLabel={confirmLabel}
        danger
        onConfirm={executeConfirm}
        onClose={() => setConfirm(null)}
      />
    );
  }

  const handleExported = (result: ExportResult) => {
    setModal(null);
    let detail: string;
    if (result.plan.format === 'png') detail = `${result.plan.pixelWidth.toLocaleString()} × ${result.plan.pixelHeight.toLocaleString()} px`;
    else if (result.plan.format === 'pdf') {
      detail = `${(result.plan.pdfPageWidthPt / 72).toFixed(1)} × ${(result.plan.pdfPageHeightPt / 72).toFixed(1)} in poster`;
    } else detail = `${result.plan.svgWidth.toLocaleString()} × ${result.plan.svgHeight.toLocaleString()} vector units`;
    const label = result.plan.format.toUpperCase();
    showToast(`${label} exported · ${detail}${result.plan.capped ? ' · adjusted to fit browser limits' : ''}`, {
      tone: 'success',
    });
  };

  return (
    <div className="editor-root">
      <header className="topbar">
        <div className="topbar-left">
          <Link to="/" className="brand-link" aria-label="Rootline — all projects">
            <BrandMark size={34} withWordmark />
          </Link>
          <span className="topbar-divider brand-divider" aria-hidden="true" />
          <button
            type="button"
            className="topbar-back"
            onClick={() => void handleBack()}
            title="Save and go back to all projects"
            aria-label="Back to all projects"
          >
            <Icon name="arrowLeft" size={19} />
            <span className="back-label">Projects</span>
          </button>
          <div className="title-block">
            <TitleEditor name={project.name} onRename={handleRename} />
            <button
              type="button"
              className={`save-chip save-chip--${saveInfo.state}`}
              onClick={() => void handleManualSave()}
              title={saveTitle}
              aria-label={saveTitle}
            >
              {saveIcon}
              <span>{saveLabel}</span>
            </button>
          </div>
        </div>

        <div className="topbar-right">
          <div className="topbar-search">
            <SearchBox project={project} onPick={handleSearchPick} />
          </div>
          <button
            type="button"
            className="icon-btn topbar-search-mobile"
            onClick={() => setSearchOpen(true)}
            aria-label="Search people in this tree"
          >
            <Icon name="search" size={20} />
          </button>
          <span className="topbar-divider topbar-divider--soft" aria-hidden="true" />
          <button
            type="button"
            className="icon-btn"
            onClick={handleUndo}
            disabled={!store.canUndo}
            aria-label="Undo"
            title="Undo (Ctrl/⌘ Z)"
          >
            <Icon name="undo" size={20} />
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={handleRedo}
            disabled={!store.canRedo}
            aria-label="Redo"
            title="Redo (Ctrl/⌘ Shift Z)"
          >
            <Icon name="redo" size={20} />
          </button>
          <button
            type="button"
            className="icon-btn topbar-help"
            onClick={() => setModal({ kind: 'help' })}
            aria-label="How Rootline works"
            title="How it works & shortcuts (?)"
          >
            <Icon name="help" size={20} />
          </button>
          <button
            type="button"
            className="btn btn-primary topbar-export"
            onClick={() => setModal({ kind: 'export' })}
            disabled={layout.empty}
            title={layout.empty ? 'Add someone before exporting' : 'Export as image, PDF or SVG'}
          >
            <Icon name="download" size={18} />
            <span className="export-btn-label">Export</span>
          </button>
        </div>
      </header>

      <div className="editor-body">
        <TreeCanvas
          ref={treeRef}
          project={project}
          layout={layout}
          svg={svg}
          selectedId={selectedId}
          fitRightInset={fitRightInset}
          onSelect={handleCanvasSelect}
          onSelectUnion={handleUnionSelect}
          onOpenMenu={handleOpenMenu}
          onToggleFamily={handleToggleFamily}
          onBackgroundClick={handleBackgroundClick}
          onDoubleClickPerson={handleDoubleClickPerson}
        />

        {!layout.empty && (
          <>
            <div className="canvas-topbar">
              <button type="button" className="btn btn-dark add-person-btn" onClick={() => openAdd('standalone')}>
                <Icon name="plus" size={18} />
                <span>Add person</span>
              </button>
              <div className="canvas-stats" aria-label="Tree summary">
                <span>
                  <strong>{peopleCount}</strong> {peopleCount === 1 ? 'person' : 'people'}
                </span>
                <i aria-hidden="true" />
                <span>
                  <strong>{generations}</strong> {generations === 1 ? 'generation' : 'generations'}
                </span>
                <i aria-hidden="true" className="stats-extra" />
                <span className="stats-extra">
                  <strong>{livingCount}</strong> living
                </span>
                <i aria-hidden="true" className="stats-extra" />
                <span className="stats-extra">
                  <strong>{deceasedCount}</strong> deceased
                </span>
              </div>
              <label
                className="layout-mode-picker"
                title={activeLayoutMode?.description ?? 'Change how the tree is arranged'}
              >
                <span className="layout-mode-label">Layout</span>
                <select
                  className="layout-mode-select"
                  aria-label="Layout mode"
                  value={layoutMode}
                  onChange={(event) => changeLayoutMode(event.target.value as LayoutMode)}
                >
                  {LAYOUT_MODES.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.label}
                    </option>
                  ))}
                </select>
                <Icon name="chevronDown" size={14} />
              </label>
              {hiddenCount > 0 && (
                <button
                  type="button"
                  className="canvas-show-all"
                  onClick={handleShowAllFamilies}
                  title="Show every folded branch again"
                  aria-label={`Show all folded branches (${hiddenCount} hidden) on this tree`}
                >
                  <Icon name="eye" size={15} />
                  <span>Show all</span>
                  <span className="canvas-show-all-count">{hiddenCount} hidden</span>
                </button>
              )}
            </div>

            <div
              className="canvas-legend"
              style={{ right: isDesktop && selectedPerson ? PANEL_INSET : undefined }}
              aria-label="Card colours"
            >
              <span className="legend-item">
                <span className="legend-dot legend-dot--living" /> Living
              </span>
              <span className="legend-item">
                <span className="legend-dot legend-dot--deceased" /> Deceased
              </span>
            </div>

            {isDesktop && !selectedPerson && !selectedLink && (
              <div className="canvas-hint" aria-hidden="true">
                <Icon name="info" size={14} />
                Right-click a card for actions · Drag to pan · Scroll to zoom
              </div>
            )}

            {selectedLink && (
              <div className="link-chip" role="status" aria-live="polite">
                <span className="link-chip-dot" aria-hidden="true" />
                <span className="link-chip-text">
                  <strong>{selectedLink.title}</strong>
                  <span>{selectedLink.detail}</span>
                </span>
                <button
                  type="button"
                  className="icon-btn link-chip-close"
                  aria-label="Clear highlighted connection"
                  title="Clear highlighted connection (Esc)"
                  onClick={() => setSelectedUnionId(null)}
                >
                  <Icon name="x" size={15} />
                </button>
              </div>
            )}
          </>
        )}

        {layout.empty && (
          <div className="canvas-empty">
            <div className="empty-card">
              <EmptyTreeArt />
              <p className="eyebrow">YOUR FAMILY ARCHIVE</p>
              <h2>Start with one person</h2>
              <p className="empty-copy">
                Every family tree begins with a single name. Add a parent, a grandparent or yourself — then right-click
                any card (or use its ••• button) to add partners, children and parents around it.
              </p>
              <div className="empty-actions">
                <button type="button" className="btn btn-primary btn-lg" onClick={() => openAdd('standalone')}>
                  <Icon name="userPlus" size={19} /> Add the first person
                </button>
                <button type="button" className="btn btn-ghost btn-lg" onClick={() => setModal({ kind: 'help' })}>
                  <Icon name="help" size={18} /> How it works
                </button>
              </div>
              <div className="empty-tips">
                <span>
                  <Icon name="check" size={14} /> Dates, places and photos can be added afterwards
                </span>
                <span>
                  <Icon name="check" size={14} /> Everything saves automatically
                </span>
                <span>
                  <Icon name="check" size={14} /> Export as PNG, PDF or SVG whenever you like
                </span>
              </div>
            </div>
          </div>
        )}

        {selectedPerson && (
          <Inspector
            key={selectedPerson.id}
            project={project}
            person={selectedPerson}
            onClose={() => setSelectedId(null)}
            onUpdate={(personId, patch, fieldKey) =>
              store.mutate(
                (current) => updatePerson(current, personId, patch),
                `edit:${personId}:${fieldKey}`,
              )
            }
            onAdd={(kind: RelationKind) => openAdd(kind, selectedPerson.id)}
            onSelectPerson={handleSelectFromInspector}
            onUnlinkPartner={(link) => {
              if (link.partner) {
                setConfirm({
                  kind: 'unlink-partner',
                  personId: selectedPerson.id,
                  unionId: link.union.id,
                  anchorName: displayName(selectedPerson),
                  partnerName: displayName(link.partner),
                  childCount: link.children.length,
                });
              } else {
                setConfirm({
                  kind: 'unlink-single',
                  personId: selectedPerson.id,
                  unionId: link.union.id,
                  anchorName: displayName(selectedPerson),
                  childCount: link.children.length,
                });
              }
            }}
            onUnlinkParents={() => {
              const parents = getParents(project, selectedPerson.id);
              setConfirm({
                kind: 'unlink-parents',
                personId: selectedPerson.id,
                name: displayName(selectedPerson),
                parentNames: parents.map((parent) => displayName(parent)).join(' & ') || 'their parents',
              });
            }}
            onDelete={() =>
              setConfirm({ kind: 'delete', personId: selectedPerson.id, name: displayName(selectedPerson) })
            }
          />
        )}

        {menu && menuPerson && (
          <PersonMenu
            person={menuPerson}
            anchor={{ x: menu.x, y: menu.y }}
            canAddParent={getParents(project, menuPerson.id).length < 2}
            onClose={closeMenu}
            onEdit={() => {
              const id = menuPerson.id;
              setMenu(null);
              selectPerson(id, { center: isDesktop, animate: true });
            }}
            onAdd={(kind) => openAdd(kind, menuPerson.id)}
            onFocus={() => {
              const id = menuPerson.id;
              setMenu(null);
              treeRef.current?.centerOn(id, {
                rightInset: isDesktop && selectedIdRef.current ? PANEL_INSET : 0,
                animate: true,
              });
            }}
            onDelete={() => {
              const target = menuPerson;
              setMenu(null);
              setConfirm({ kind: 'delete', personId: target.id, name: displayName(target) });
            }}
          />
        )}

        {searchOpen && (
          <div
            className="search-overlay"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) setSearchOpen(false);
            }}
          >
            <div className="search-overlay-panel" role="dialog" aria-modal="true" aria-label="Find someone in this tree">
              <SearchBox
                project={project}
                autoFocus
                onPick={handleSearchPick}
                onClose={() => setSearchOpen(false)}
              />
              <button type="button" className="text-btn search-overlay-cancel" onClick={() => setSearchOpen(false)}>
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>

      {modal?.kind === 'add' && (
        <AddRelationModal
          project={project}
          kind={modal.addKind}
          anchorId={modal.anchorId}
          onClose={() => setModal(null)}
          onSubmit={(payload) => handleAddSubmit(modal.anchorId, payload)}
        />
      )}
      {modal?.kind === 'export' && (
        <ExportModal
          project={viewProject}
          layout={layout}
          initialFanPersonId={selectedId}
          onClose={() => setModal(null)}
          onExported={handleExported}
        />
      )}
      {modal?.kind === 'help' && <HelpModal onClose={() => setModal(null)} />}
      {confirmDialog}
      {store.conflict && (
        <ConflictModal
          localProject={project}
          conflict={store.conflict}
          onReload={handleConflictReload}
          onOverwrite={handleConflictOverwrite}
          onSaveCopy={handleConflictSaveCopy}
        />
      )}
      <Toast toast={toast} onDismiss={dismissToast} />
    </div>
  );
}

/* ───────────────────────────── route component ────────────────────────────── */

type LoadState =
  | { status: 'loading' }
  | { status: 'ready'; project: FamilyProject }
  | { status: 'missing' }
  | { status: 'error'; message: string };

const LAYOUT_MODE_STORAGE_KEY = 'rootline:layout-mode';

function readStoredLayoutMode(): LayoutMode {
  try {
    const saved = window.localStorage.getItem(LAYOUT_MODE_STORAGE_KEY);
    if (saved && LAYOUT_MODES.some((mode) => mode.id === saved)) return saved as LayoutMode;
  } catch {
    // Private browsing or disabled storage: fall back to the default mode.
  }
  return 'generations';
}

export function EditorPage() {
  const { projectId } = useParams<{ projectId: string }>();
  const [state, setState] = useState<LoadState>({ status: 'loading' });
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    if (!projectId) {
      setState({ status: 'missing' });
      return;
    }
    setState({ status: 'loading' });
    api
      .getProject(projectId)
      .then((project) => {
        if (!cancelled) setState({ status: 'ready', project });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        if (error instanceof ApiError && error.status === 404) setState({ status: 'missing' });
        else
          setState({
            status: 'error',
            message: error instanceof Error ? error.message : 'The tree could not be loaded.',
          });
      });
    return () => {
      cancelled = true;
    };
  }, [projectId, reloadKey]);

  if (state.status === 'loading') return <EditorLoading />;
  if (state.status === 'missing') return <EditorProblem kind="missing" />;
  if (state.status === 'error')
    return <EditorProblem kind="error" message={state.message} onRetry={() => setReloadKey((key) => key + 1)} />;
  return <Editor key={state.project.id} initialProject={state.project} />;
}