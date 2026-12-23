import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { t } from '../shared/i18n';
import type { FamilyProject } from '../shared/types';
import { ApiError, api } from './api';

export type SaveState = 'saved' | 'dirty' | 'saving' | 'error' | 'conflict';

export interface SaveInfo {
  state: SaveState;
  lastSavedAt: string | null;
  error: string | null;
}

interface HistoryState {
  past: FamilyProject[];
  present: FamilyProject;
  future: FamilyProject[];
  coalesceKey: string | null;
  coalesceTime: number;
}

type HistoryAction =
  | { type: 'commit'; next: FamilyProject; coalesceKey?: string; now: number }
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'reset'; project: FamilyProject };

const HISTORY_LIMIT = 80;
const COALESCE_MS = 1400;

function historyReducer(state: HistoryState, action: HistoryAction): HistoryState {
  switch (action.type) {
    case 'commit': {
      if (action.next === state.present) return state;
      const shouldCoalesce =
        Boolean(action.coalesceKey) &&
        state.coalesceKey === action.coalesceKey &&
        state.past.length > 0 &&
        action.now - state.coalesceTime <= COALESCE_MS;
      if (shouldCoalesce) {
        return {
          ...state,
          present: action.next,
          future: [],
          coalesceTime: action.now,
        };
      }
      return {
        past: [...state.past, state.present].slice(-HISTORY_LIMIT),
        present: action.next,
        future: [],
        coalesceKey: action.coalesceKey ?? null,
        coalesceTime: action.now,
      };
    }
    case 'undo': {
      if (state.past.length === 0) return state;
      const previous = state.past[state.past.length - 1];
      return {
        past: state.past.slice(0, -1),
        present: previous,
        future: [state.present, ...state.future],
        coalesceKey: null,
        coalesceTime: 0,
      };
    }
    case 'redo': {
      if (state.future.length === 0) return state;
      const next = state.future[0];
      return {
        past: [...state.past, state.present].slice(-HISTORY_LIMIT),
        present: next,
        future: state.future.slice(1),
        coalesceKey: null,
        coalesceTime: 0,
      };
    }
    case 'reset':
      return { past: [], present: action.project, future: [], coalesceKey: null, coalesceTime: 0 };
    default:
      return state;
  }
}

interface SaveOptions {
  force?: boolean;
  ignoreConflict?: boolean;
}

/**
 * Editor document store: undo/redo history, debounced auto-save to the server,
 * optimistic-concurrency conflict handling and a serialized save queue.
 */
export function useEditorStore(projectId: string, initialProject: FamilyProject) {
  const [history, dispatch] = useReducer(historyReducer, initialProject, (project) => ({
    past: [],
    present: project,
    future: [],
    coalesceKey: null,
    coalesceTime: 0,
  }));

  const presentRef = useRef(history.present);
  presentRef.current = history.present;
  const historyDepthRef = useRef(history.past.length);
  historyDepthRef.current = history.past.length;

  const savedRef = useRef(initialProject);
  const revisionRef = useRef(initialProject.revision);
  const saveInfoRef = useRef<SaveInfo>({ state: 'saved', lastSavedAt: initialProject.updatedAt, error: null });
  const [saveInfo, setSaveInfoState] = useState<SaveInfo>(saveInfoRef.current);
  const [conflict, setConflict] = useState<FamilyProject | null>(null);
  const conflictRef = useRef(false);
  const timerRef = useRef<number | null>(null);
  const saveChainRef = useRef<Promise<boolean>>(Promise.resolve(true));
  const saveRef = useRef<(options?: SaveOptions) => Promise<boolean>>(async () => true);

  const updateSaveInfo = useCallback((next: SaveInfo) => {
    saveInfoRef.current = next;
    setSaveInfoState(next);
  }, []);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const save = useCallback(
    (options: SaveOptions = {}): Promise<boolean> => {
      const run = async (): Promise<boolean> => {
        if (options.ignoreConflict) {
          conflictRef.current = false;
          setConflict(null);
        } else if (conflictRef.current) {
          return false;
        }
        const sent = presentRef.current;
        if (!options.force && sent === savedRef.current) {
          if (saveInfoRef.current.state === 'dirty' || saveInfoRef.current.state === 'error') {
            updateSaveInfo({ ...saveInfoRef.current, state: 'saved', error: null });
          }
          return true;
        }
        clearTimer();
        updateSaveInfo({ ...saveInfoRef.current, state: 'saving', error: null });
        try {
          const saved = await api.updateProject(projectId, sent, revisionRef.current, options.force === true);
          revisionRef.current = saved.revision;
          savedRef.current = sent;
          const latest = presentRef.current === sent;
          updateSaveInfo({ state: latest ? 'saved' : 'dirty', lastSavedAt: saved.updatedAt, error: null });
          if (!latest) {
            clearTimer();
            timerRef.current = window.setTimeout(() => {
              timerRef.current = null;
              void saveRef.current();
            }, 300);
          }
          return true;
        } catch (error) {
          if (error instanceof ApiError && error.status === 409 && error.current) {
            conflictRef.current = true;
            setConflict(error.current);
            updateSaveInfo({ ...saveInfoRef.current, state: 'conflict', error: error.message });
            return false;
          }
          const message = error instanceof Error ? error.message : t('client.saveFailed');
          updateSaveInfo({ ...saveInfoRef.current, state: 'error', error: message });
          return false;
        }
      };
      const chained = saveChainRef.current.catch(() => false).then(run);
      saveChainRef.current = chained;
      return chained;
    },
    [clearTimer, projectId, updateSaveInfo],
  );
  saveRef.current = save;

  // Auto-save whenever the working document changes (coalesced via a 900 ms debounce).
  useEffect(() => {
    if (history.present === savedRef.current) {
      if (saveInfoRef.current.state === 'dirty' || saveInfoRef.current.state === 'error') {
        updateSaveInfo({ ...saveInfoRef.current, state: 'saved', error: null });
      }
      return;
    }
    if (conflictRef.current) return;
    clearTimer();
    if (saveInfoRef.current.state !== 'saving') {
      updateSaveInfo({ ...saveInfoRef.current, state: 'dirty', error: null });
    }
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      void saveRef.current();
    }, 900);
    return clearTimer;
  }, [history.present, clearTimer, updateSaveInfo]);

  const commit = useCallback(
    (next: FamilyProject, coalesceKey?: string) => {
      if (next === presentRef.current) return;
      presentRef.current = next;
      dispatch({ type: 'commit', next, coalesceKey, now: Date.now() });
    },
    [],
  );

  const mutate = useCallback(
    (updater: (project: FamilyProject) => FamilyProject, coalesceKey?: string) => {
      const current = presentRef.current;
      const next = updater(current);
      if (next !== current) commit(next, coalesceKey);
    },
    [commit],
  );

  const undo = useCallback(() => {
    dispatch({ type: 'undo' });
  }, []);

  const redo = useCallback(() => {
    dispatch({ type: 'redo' });
  }, []);

  const saveNow = useCallback(() => saveRef.current(), []);

  const flushSave = useCallback(() => {
    clearTimer();
    return saveRef.current();
  }, [clearTimer]);

  const resolveConflictReload = useCallback(() => {
    const server = conflict;
    if (!server) return;
    clearTimer();
    conflictRef.current = false;
    setConflict(null);
    revisionRef.current = server.revision;
    savedRef.current = server;
    presentRef.current = server;
    dispatch({ type: 'reset', project: server });
    updateSaveInfo({ state: 'saved', lastSavedAt: server.updatedAt, error: null });
  }, [clearTimer, conflict, updateSaveInfo]);

  const resolveConflictOverwrite = useCallback(() => {
    clearTimer();
    return saveRef.current({ force: true, ignoreConflict: true });
  }, [clearTimer]);

  // Keep unsaved work safe when the tab is closed, refreshed, or hidden on mobile.
  useEffect(() => {
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (presentRef.current !== savedRef.current && !conflictRef.current) {
        event.preventDefault();
        event.returnValue = '';
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden' && presentRef.current !== savedRef.current && !conflictRef.current) {
        clearTimer();
        void saveRef.current();
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      document.removeEventListener('visibilitychange', onVisibility);
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, [clearTimer]);

  return {
    project: history.present,
    projectRef: presentRef,
    commit,
    mutate,
    undo,
    redo,
    canUndo: history.past.length > 0,
    canRedo: history.future.length > 0,
    historyDepthRef,
    saveNow,
    flushSave,
    saveInfo,
    conflict,
    resolveConflictReload,
    resolveConflictOverwrite,
  };
}
