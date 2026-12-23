import type { ReactNode } from 'react';
import { Modal } from './Modal';
import { Icon } from './Icon';
import { useI18n } from '../lib/locale';

interface ConfirmDialogProps {
  title: string;
  message: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  danger?: boolean;
  busy?: boolean;
  error?: string | null;
  onConfirm: () => void;
  onClose: () => void;
}

export function ConfirmDialog({
  title,
  message,
  confirmLabel,
  cancelLabel,
  danger = false,
  busy = false,
  error,
  onConfirm,
  onClose,
}: ConfirmDialogProps) {
  const { t } = useI18n();
  const cancelText = cancelLabel ?? t('common.cancel');
  return (
    <Modal title={title} onClose={busy ? () => undefined : onClose} size="sm" dismissible={!busy}>
      <div className="confirm-body">{message}</div>
      {error && (
        <p className="form-error" role="alert">
          <Icon name="alert" size={15} /> {error}
        </p>
      )}
      <div className="modal-actions">
        <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
          {cancelText}
        </button>
        <button
          type="button"
          className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`}
          onClick={onConfirm}
          disabled={busy}
          data-autofocus="true"
        >
          {busy ? <span className="spinner spinner--sm" aria-hidden="true" /> : null}
          {confirmLabel}
        </button>
      </div>
    </Modal>
  );
}
