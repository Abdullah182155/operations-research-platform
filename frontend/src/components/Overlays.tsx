import React, { useEffect } from 'react';
import { X, AlertTriangle, ShieldAlert } from 'lucide-react';
import { ApiError } from '../api/errors';
import { useI18n } from '../i18n';
import { BidiText } from './BidiText';

export function Modal({
  open,
  title,
  onClose,
  wide = false,
  drawer = false,
  children,
  footer,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  wide?: boolean;
  drawer?: boolean;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  const { t } = useI18n();
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div
      className={`overlay-backdrop ${drawer ? 'drawer-mode' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className={drawer ? 'drawer' : `dialog ${wide ? 'wide' : ''}`}>
        <div className="dialog-header">
          <h2 className="dialog-title">{title}</h2>
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            onClick={onClose}
            aria-label={t('app.close')}
          >
            <X size={16} />
          </button>
        </div>
        <div className="dialog-body">{children}</div>
        {footer && <div className="dialog-footer">{footer}</div>}
      </div>
    </div>
  );
}

export function ErrorBanner({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const { t } = useI18n();
  if (!error) return null;
  const apiErr = error instanceof ApiError ? error : null;
  const message =
    apiErr?.message ?? (error instanceof Error ? error.message : 'Unexpected error occurred.');
  return (
    <div className="banner banner-danger" role="alert">
      <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
      <div className="banner-content">
        <div className="banner-title">
          {t('app.errorPrefix')}:{' '}
          {apiErr ? <BidiText mono>{apiErr.code}</BidiText> : 'REQUEST_ERROR'}
        </div>
        <div>{message}</div>
        {apiErr?.details && apiErr.details.length > 0 && (
          <ul style={{ margin: '6px 0 0', paddingInlineStart: 18 }}>
            {apiErr.details.map((d, i) => (
              <li key={i} className="fs-sm">
                <BidiText mono>{d.path}</BidiText>: {d.message}
                {d.source ? (
                  <span className="text-muted"> ({d.source})</span>
                ) : null}
              </li>
            ))}
          </ul>
        )}
        {apiErr?.requestId && (
          <div className="fs-xs" style={{ marginTop: 4, opacity: 0.85 }}>
            {t('app.requestId')}: <BidiText mono>{apiErr.requestId}</BidiText>
          </div>
        )}
      </div>
      {onRetry && (
        <button type="button" className="btn btn-sm" onClick={onRetry}>
          {t('app.retry')}
        </button>
      )}
    </div>
  );
}

export function AccessDenied() {
  const { t } = useI18n();
  return (
    <div className="panel">
      <div className="panel-body stack">
        <div className="banner banner-danger">
          <ShieldAlert size={18} style={{ flexShrink: 0 }} />
          <div className="banner-content">
            <div className="banner-title">{t('app.accessDeniedTitle')}</div>
            <div>{t('app.accessDeniedBody')}</div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function LoadingState({ label }: { label?: string }) {
  const { t } = useI18n();
  return <div className="empty-state">{label ?? t('app.loading')}</div>;
}
