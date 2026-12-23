import { useCallback, useEffect, useState } from 'react';
import { Icon } from './Icon';
import { useI18n } from '../lib/locale';

export interface ToastData {
  id: number;
  message: string;
  tone?: 'default' | 'success' | 'error';
  actionLabel?: string;
  onAction?: () => void;
}

export function useToast() {
  const [toast, setToast] = useState<ToastData | null>(null);
  const show = useCallback((message: string, options: Omit<ToastData, 'id' | 'message'> = {}) => {
    setToast({ id: Date.now() + Math.floor(Math.random() * 1000), message, ...options });
  }, []);
  const dismiss = useCallback(() => setToast(null), []);
  return { toast, show, dismiss };
}

interface ToastProps {
  toast: ToastData | null;
  onDismiss: () => void;
}

export function Toast({ toast, onDismiss }: ToastProps) {
  const { t } = useI18n();
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(onDismiss, toast.tone === 'error' ? 7500 : toast.actionLabel ? 6500 : 4200);
    return () => window.clearTimeout(timer);
  }, [toast, onDismiss]);

  if (!toast) return null;
  return (
    <div className={`toast toast--${toast.tone ?? 'default'}`} role="status" aria-live="polite">
      {toast.tone === 'success' && (
        <span className="toast-icon">
          <Icon name="check" size={16} strokeWidth={2.2} />
        </span>
      )}
      {toast.tone === 'error' && (
        <span className="toast-icon toast-icon--error">
          <Icon name="alert" size={16} strokeWidth={2} />
        </span>
      )}
      <span className="toast-message">{toast.message}</span>
      {toast.actionLabel && toast.onAction && (
        <button
          type="button"
          className="toast-action"
          onClick={() => {
            // Dismiss first so an action that shows a follow-up toast keeps it visible.
            onDismiss();
            toast.onAction?.();
          }}
        >
          {toast.actionLabel}
        </button>
      )}
      <button type="button" className="toast-close" onClick={onDismiss} aria-label={t('common.dismissNotification')}>
        <Icon name="x" size={15} />
      </button>
    </div>
  );
}
