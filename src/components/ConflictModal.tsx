import { useState } from 'react';
import type { FamilyProject } from '../shared/types';
import { formatClock } from '../shared/dates';
import { Modal } from './Modal';
import { Icon } from './Icon';

interface ConflictModalProps {
  localProject: FamilyProject;
  conflict: FamilyProject;
  /** Replace local edits with the newer version stored on the server. */
  onReload: () => void;
  /** Force-save local edits over the server version. Resolves true on success. */
  onOverwrite: () => Promise<boolean>;
  /** Import local edits as a new project (navigates away on success). */
  onSaveCopy: (name: string) => Promise<void>;
}

/**
 * Optimistic-concurrency guard: another tab or browser saved this tree after this
 * editor loaded it. The user chooses how to reconcile — never silently lose work.
 */
export function ConflictModal({ localProject, conflict, onReload, onOverwrite, onSaveCopy }: ConflictModalProps) {
  const [busy, setBusy] = useState<'overwrite' | 'copy' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleOverwrite = async () => {
    setError(null);
    setBusy('overwrite');
    const ok = await onOverwrite();
    if (!ok) {
      setError('Your changes could not be saved over the newer version. Check your connection and try again, or save a copy.');
      setBusy(null);
    }
  };

  const handleCopy = async () => {
    setError(null);
    setBusy('copy');
    try {
      const name = `${localProject.name.replace(/\s+\(copy\)$/i, '')} (copy)`.slice(0, 100);
      await onSaveCopy(name);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The copy could not be saved.');
      setBusy(null);
    }
  };

  const serverTime = conflict.updatedAt ? formatClock(conflict.updatedAt) : '';

  return (
    <Modal
      title="This tree was saved somewhere else"
      eyebrow="SAVE CONFLICT"
      onClose={() => undefined}
      size="md"
      dismissible={false}
      className="conflict-modal"
    >
      <div className="conflict-copy">
        <div className="conflict-icon">
          <Icon name="alert" size={24} />
        </div>
        <p>
          A newer version of <strong>{conflict.name}</strong> was saved
          {serverTime ? ` at ${serverTime}` : ''} from another tab or browser
          {conflict.revision > localProject.revision ? ` (version ${conflict.revision})` : ''}. Your edits in this tab
          are still here and nothing has been lost yet.
        </p>
        <p className="conflict-sub">
          Choose how to continue. To keep both versions, save your edits as a separate copy.
        </p>
      </div>

      {error && (
        <p className="form-error" role="alert">
          <Icon name="alert" size={15} /> {error}
        </p>
      )}

      <div className="conflict-actions">
        <button type="button" className="btn btn-ghost" onClick={onReload} disabled={busy !== null}>
          Load the newer version
        </button>
        <button type="button" className="btn btn-soft" onClick={() => void handleCopy()} disabled={busy !== null}>
          {busy === 'copy' ? <span className="spinner spinner--sm" aria-hidden="true" /> : <Icon name="copy" size={17} />}
          Save mine as a copy
        </button>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => void handleOverwrite()}
          disabled={busy !== null}
        >
          {busy === 'overwrite' ? <span className="spinner spinner--sm" aria-hidden="true" /> : <Icon name="save" size={17} />}
          Overwrite with mine
        </button>
      </div>
      <p className="conflict-footnote">
        “Load the newer version” discards edits made in this tab. “Overwrite” replaces the server version with what you
        see here. “Save as a copy” keeps both.
      </p>
    </Modal>
  );
}
