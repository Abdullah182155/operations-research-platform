import { ClipboardCheck, BarChart3, ShieldAlert } from 'lucide-react';
import { useI18n } from '../../i18n';

export function ExecutionPlaceholderPage() {
  const { t } = useI18n();
  return (
    <div className="stack">
      <div className="page-header">
        <div className="page-title-block">
          <div className="row">
            <h1 className="page-title">{t('placeholders.executionTitle')}</h1>
            <span className="badge badge-neutral">{t('placeholders.executionTag')}</span>
          </div>
        </div>
      </div>

      <div className="panel">
        <div className="panel-body stack">
          <div className="row" style={{ gap: 10 }}>
            <ClipboardCheck size={20} color="#475861" />
            <span className="fw-600">{t('placeholders.executionTag')}</span>
          </div>
          <p className="text-secondary" style={{ margin: 0, maxWidth: 720 }}>
            {t('placeholders.executionBody')}
          </p>
          <div className="banner banner-info">
            <ShieldAlert size={16} style={{ flexShrink: 0, marginTop: 1 }} />
            <div className="banner-content">{t('placeholders.executionExcluded')}</div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function ReportsPlaceholderPage() {
  const { t } = useI18n();
  return (
    <div className="stack">
      <div className="page-header">
        <div className="page-title-block">
          <div className="row">
            <h1 className="page-title">{t('placeholders.reportsTitle')}</h1>
            <span className="badge badge-neutral">{t('placeholders.reportsTag')}</span>
          </div>
        </div>
      </div>

      <div className="panel">
        <div className="panel-body stack">
          <div className="row" style={{ gap: 10 }}>
            <BarChart3 size={20} color="#475861" />
            <span className="fw-600">{t('placeholders.reportsTag')}</span>
          </div>
          <p className="text-secondary" style={{ margin: 0, maxWidth: 720 }}>
            {t('placeholders.reportsBody')}
          </p>
          <div className="banner">
            <div className="banner-content text-secondary">{t('placeholders.reportsNoFakeData')}</div>
          </div>
        </div>
      </div>
    </div>
  );
}
