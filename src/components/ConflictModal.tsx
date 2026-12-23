import { useState } from 'react';
import type { FamilyProject } from '../shared/types';
import { formatClock } from '../shared/dates';
import { Modal } from './Modal';
import { Icon } from './Icon';
import { useI18n } from '../lib/locale';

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
  const { t } = useI18n();
  const [busy, setBusy] = useState<'overwrite' | 'copy' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleOverwrite = async () => {
    setError(null);
    setBusy('overwrite');
    const ok = await onOverwrite();
    if (!ok) {
      setError(t('conflict.overwriteFailed'));
      setBusy(null);
    }
  };

  const handleCopy = async () => {
    setError(null);
    setBusy('copy');
    try {
      const name = `${localProject.name.replace(/\s+\((?:copy|copie)\)$/i, '')}${t('conflict.copySuffix')}`.slice(0, 100);
      await onSaveCopy(name);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('conflict.copyFailed'));
      setBusy(null);
    }
  };

  const serverTime = conflict.updatedAt ? formatClock(conflict.updatedAt) : '';

  return (
    <Modal
      title={t('conflict.title')}
      eyebrow={t('conflict.eyebrow')}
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
          {t('conflict.bodyPrefix')} <strong>{conflict.name}</strong>{t('conflict.bodySaved')}
          {serverTime ? t('conflict.bodyAt', { time: serverTime }) : ''}
          {t('conflict.bodyFrom')}
          {conflict.revision > localProject.revision ? t('conflict.bodyVersion', { version: conflict.revision }) : ''}
          {t('conflict.bodySuffix')}
        </p>
        <p className="conflict-sub">{t('conflict.subtitle')}</p>
      </div>

      {error && (
        <p className="form-error" role="alert">
          <Icon name="alert" size={15} /> {error}
        </p>
      )}

      <div className="conflict-actions">
        <button type="button" className="btn btn-ghost" onClick={onReload} disabled={busy !== null}>
          {t('conflict.reload')}
        </button>
        <button type="button" className="btn btn-soft" onClick={() => void handleCopy()} disabled={busy !== null}>
          {busy === 'copy' ? <span className="spinner spinner--sm" aria-hidden="true" /> : <Icon name="copy" size={17} />}
          {t('conflict.saveCopy')}
        </button>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => void handleOverwrite()}
          disabled={busy !== null}
        >
          {busy === 'overwrite' ? <span className="spinner spinner--sm" aria-hidden="true" /> : <Icon name="save" size={17} />}
          {t('conflict.overwrite')}
        </button>
      </div>
      <p className="conflict-footnote">{t('conflict.footnote')}</p>
    </Modal>
  );
}
